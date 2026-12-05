'use strict';

/**
 * Durable media jobs (spec §4, §6): rows in storage_jobs, claimed with a lease
 * by a conditional update — so a crashed or restarted server picks the work up
 * again and two servers never run the same job at once. Retries back off
 * (5s, 30s, 2m, 10m, with jitter) up to 5 attempts. Handlers deal with
 * permanent failures themselves; anything they throw is treated as temporary.
 */
const { mediaConfig } = require('./config');
const { createWakeBus } = require('./wake-bus');

let wakeBus;
function bus(strapi) {
  if (!process.env.PLANNITY_AMQP_URL) return null;
  if (!wakeBus) {
    wakeBus = createWakeBus({
      url: process.env.PLANNITY_AMQP_URL,
      connect: (...args) => require('amqplib').connect(...args),
      log: (message) => strapi.log.warn(message),
    });
  }
  return wakeBus;
}

const JOB = 'api::media.storage-job';
const BACKOFF_SECONDS = [5, 30, 120, 600];
const LEASE_MS = 3 * 60_000;
const TICK_MS = 3000;
const SWEEP_MS = 5 * 60_000;

const handlers = new Map();
/** @param {string} type @param {{ run: (strapi, payload, job) => Promise<void>, gaveUp?: (strapi, payload) => Promise<void> }} h */
function register(type, h) { handlers.set(type, h); }

/** Adds a job unless one with the same operationKey exists (idempotent). Joins the caller's transaction. */
async function enqueue(strapi, { type, operationKey, payload = {}, runAt = new Date() }) {
  const docs = strapi.documents(JOB);
  const existing = await docs.findFirst({ filters: { operationKey }, fields: ['id'] });
  if (existing) return false;
  await docs.create({ data: { type, operationKey, payload, status: 'queued', attempts: 0, nextRunAt: runAt } });
  return true;
}

/** Claims one job: only if nobody else has (status/attempts unchanged, lease free). */
async function claim(strapi, job) {
  const now = new Date();
  const r = await strapi.db.query(JOB).updateMany({
    where: {
      id: job.id, attempts: job.attempts,
      $or: [{ status: 'queued' }, { status: 'running', leaseUntil: { $lt: now } }],
    },
    data: { status: 'running', attempts: (job.attempts ?? 0) + 1, leaseUntil: new Date(now.getTime() + LEASE_MS) },
  });
  return r.count === 1;
}

const backoff = (attempt) => {
  const base = BACKOFF_SECONDS[Math.min(attempt - 1, BACKOFF_SECONDS.length - 1)] * 1000;
  return base + Math.floor(Math.random() * base * 0.2);
};

async function runJob(strapi, job) {
  const h = handlers.get(job.type);
  const attempts = (job.attempts ?? 0) + 1;
  const q = strapi.db.query(JOB);
  if (!h) {
    await q.update({ where: { id: job.id }, data: { status: 'failed', lastError: 'no handler' } });
    return;
  }
  try {
    await h.run(strapi, job.payload ?? {}, { ...job, attempts });
    await q.update({ where: { id: job.id }, data: { status: 'done', leaseUntil: null, lastError: null } });
  } catch (e) {
    const detail = String(e?.detail || e?.message || e).slice(0, 480);
    const max = mediaConfig().jobMaxAttempts;
    if (attempts >= max) {
      strapi.log.error(`[media] job ${job.type} ${job.operationKey} gave up after ${attempts} attempts: ${detail}`);
      await q.update({ where: { id: job.id }, data: { status: 'failed', leaseUntil: null, lastError: detail } });
      try { await h.gaveUp?.(strapi, job.payload ?? {}); } catch (e2) { strapi.log.error(`[media] ${job.type} give-up handling failed: ${e2.message}`); }
    } else {
      strapi.log.warn(`[media] job ${job.type} ${job.operationKey} attempt ${attempts} failed, retrying: ${detail}`);
      await q.update({ where: { id: job.id }, data: { status: 'queued', leaseUntil: null, lastError: detail, nextRunAt: new Date(Date.now() + backoff(attempts)) } });
    }
  }
}

/** One pass: claims due jobs up to the free concurrency and starts them. */
const state = { running: 0, timer: null, lastSweep: 0, ticking: false, strapi: null };
async function tick(strapi) {
  if (state.ticking) return;
  state.ticking = true;
  try {
    const c = mediaConfig();
    if (!c.ready) return; // reads/cleanup need a configured storage too; jobs wait for it
    if (Date.now() - state.lastSweep > SWEEP_MS) {
      state.lastSweep = Date.now();
      sweep(strapi).catch((e) => strapi.log.error(`[media] sweep failed: ${e.message}`));
    }
    const free = c.workerConcurrency - state.running;
    if (free <= 0) return;
    const now = new Date();
    const due = await strapi.db.query(JOB).findMany({
      where: { nextRunAt: { $lte: now }, $or: [{ status: 'queued' }, { status: 'running', leaseUntil: { $lt: now } }] },
      orderBy: { nextRunAt: 'asc' },
      limit: free * 2,
    });
    let started = 0;
    for (const job of due) {
      if (started >= free) break;
      if (!(await claim(strapi, job))) continue;
      started++;
      state.running++;
      runJob(strapi, job)
        .catch((e) => strapi.log.error(`[media] job ${job.type} crashed: ${e.message}`))
        .finally(() => { state.running--; if (started) kick(strapi); });
    }
  } catch (e) {
    strapi.log.error(`[media] worker tick failed: ${e.message}`);
  } finally {
    state.ticking = false;
  }
}

/**
 * Periodic housekeeping: expire abandoned uploads, empty old trash, prune finished
 * jobs, check the storage books (every 6 h; bucket listing daily) and alerts.
 */
const RECONCILE_EVERY_MS = 6 * 3600_000;
const INVENTORY_EVERY_MS = 24 * 3600_000;
let reconciling = false;
async function sweep(strapi) {
  const uploads = require('./uploads');
  const library = require('./library');
  const expired = await uploads.expireAbandoned(strapi);
  const purged = await library.purgeExpiredTrash(strapi);
  const old = new Date(Date.now() - 14 * 86400_000);
  await strapi.db.query(JOB).deleteMany({ where: { status: 'done', updatedAt: { $lt: old } } });
  if (expired || purged) strapi.log.info(`[media] sweep: ${expired} upload(s) expired, ${purged} trashed file(s) queued for deletion`);
  await books(strapi);
  await require('./monitor').check(strapi);
}

/** Reconciliation when due (never two at once). Drift found → alert. */
async function books(strapi, { force = false } = {}) {
  if (reconciling) return;
  reconciling = true;
  try {
    const capacity = require('./capacity');
    const reconcile = require('./reconcile');
    const monitor = require('./monitor');
    const g = await capacity.globalState(strapi);
    const age = (at) => (at ? Date.now() - Date.parse(at) : Infinity);
    if (force || age(g.lastReconciledAt) > RECONCILE_EVERY_MS || g.reconcileStatus !== 'ok') {
      const r = await reconcile.counters(strapi);
      if (r.status === 'drift' && g.reconcileStatus !== 'drift') {
        await monitor.send(strapi, 'ACCOUNTING DRIFT — new uploads paused', [
          ...r.drift.map((d) => `${d.ownerKey}: used ${d.stored.used} → ${d.expected.used}, reserved ${d.stored.reserved} → ${d.expected.reserved}`),
          'Fix: cd server && node scripts/media-reconcile.js --repair-usage',
        ]);
      }
    }
    if (force || age(g.inventoryAt) > INVENTORY_EVERY_MS) {
      const inv = await reconcile.inventory(strapi);
      if (inv.missing.length && !g.missingObjects) await monitor.send(strapi, `${inv.missing.length} STORED FILE(S) MISSING`, inv.missing.slice(0, 20));
    }
  } catch (e) {
    strapi.log.error(`[media] reconciliation failed: ${e.message}`);
  } finally {
    reconciling = false;
  }
}

/** Runs a tick soon (after a job is queued) instead of waiting for the timer. */
function kick(strapi) {
  bus(strapi)?.notify();
  if (!state.strapi) return; // another process may be the designated worker
  setImmediate(() => tick(strapi));
}

function start(strapi) {
  if (state.timer) return;
  state.strapi = strapi;
  bus(strapi)?.startConsumer(() => { if (state.strapi) setImmediate(() => tick(strapi)); });
  state.timer = setInterval(() => tick(strapi), TICK_MS);
  state.timer.unref?.();
  kick(strapi);
}

function stop() {
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
  state.strapi = null;
  if (wakeBus) { wakeBus.close().catch(() => {}); wakeBus = null; }
}

/** Tests: run every due job now, sequentially, until none are left. */
async function drain(strapi, { max = 50 } = {}) {
  for (let i = 0; i < max; i++) {
    const now = new Date();
    const [job] = await strapi.db.query(JOB).findMany({ where: { nextRunAt: { $lte: now }, status: 'queued' }, orderBy: { nextRunAt: 'asc' }, limit: 1 });
    if (!job) return i;
    if (await claim(strapi, job)) await runJob(strapi, job);
  }
  return max;
}

module.exports = { register, enqueue, claim, runJob, tick, sweep, books, kick, start, stop, drain, JOB, backoff };
