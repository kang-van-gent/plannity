'use strict';

/**
 * Storage reconciliation (plannity-context-backblaze-b2.md §10, §17, Appendix A §11).
 *
 *  - counters(): recompute every account's used/reserved from versions and
 *    upload sessions and compare with the stored counters. A difference is only
 *    reported as drift if it is still there on a second look (uploads in flight
 *    move the numbers between two reads). Drift on the platform row pauses new
 *    uploads (§7: when the books are unknown, pause rather than assume).
 *  - inventory(): list the buckets in pages and compare with the keys the
 *    database expects — missing objects and unreferenced ("orphan") bytes. On
 *    versioned buckets (B2) every stored version is listed: hidden and
 *    noncurrent versions still take billed space and are reported too.
 *  - repair(): fixes drifted totals through the ledger (audited, idempotent),
 *    skipping accounts that have uploads in progress. Never deletes objects.
 */
const quota = require('./quota');
const { storage } = require('./providers');

const VERSION = 'api::media.media-version';
const SESSION = 'api::media.media-upload';
const ACTIVE = ['reserved', 'uploading', 'verifying'];
const n = (v) => Number(v ?? 0) || 0;
const ORPHAN_MIN_AGE_MS = 48 * 3600_000;

/** Expected { used, reserved } per ownerKey from the source rows. */
async function expected(strapi) {
  const [versions, sessions, staging] = await Promise.all([
    strapi.db.query(VERSION).findMany({ where: { status: { $in: ['ready', 'deleting'] } }, select: ['bytes', 'thumbnailBytes'], populate: { asset: { select: ['ownerId'] } } }),
    strapi.db.query(SESSION).findMany({ where: { state: { $in: ACTIVE } }, select: ['ownerId', 'reservedBytes'] }),
    strapi.db.query(SESSION).findMany({ where: { stagingReleasedAt: { $null: true } }, select: ['reservedBytes'] }),
  ]);
  const out = new Map();
  const add = (key, field, v) => { const e = out.get(key) ?? { used: 0, reserved: 0 }; e[field] += v; out.set(key, e); };
  add(quota.GLOBAL, 'used', 0);
  for (const v of versions) {
    if (!v.asset) continue;
    const b = n(v.bytes) + n(v.thumbnailBytes);
    add(quota.ownerKeyOf(v.asset.ownerId), 'used', b);
    add(quota.GLOBAL, 'used', b);
  }
  for (const s of sessions) add(quota.ownerKeyOf(s.ownerId), 'reserved', n(s.reservedBytes));
  for (const s of staging) add(quota.GLOBAL, 'reserved', n(s.reservedBytes));
  return { map: out, activeOwners: new Set(sessions.map((s) => quota.ownerKeyOf(s.ownerId))) };
}

async function diff(strapi) {
  const { map, activeOwners } = await expected(strapi);
  const accounts = await strapi.db.query(quota.ACCOUNT).findMany({ select: ['ownerKey', 'usedBytes', 'reservedBytes'] });
  for (const a of accounts) if (!map.has(a.ownerKey)) map.set(a.ownerKey, { used: 0, reserved: 0 });
  const rows = [];
  for (const [ownerKey, e] of map) {
    const a = accounts.find((x) => x.ownerKey === ownerKey);
    const stored = { used: n(a?.usedBytes), reserved: n(a?.reservedBytes) };
    rows.push({ ownerKey, exists: !!a, stored, expected: e, usedDelta: e.used - stored.used, reservedDelta: e.reserved - stored.reserved, active: activeOwners.has(ownerKey) });
  }
  return rows;
}
const drifted = (rows) => rows.filter((r) => r.exists && (r.usedDelta || r.reservedDelta));
const sameDrift = (a, b) => a.length === b.length && a.every((x) => b.some((y) => y.ownerKey === x.ownerKey && y.usedDelta === x.usedDelta && y.reservedDelta === x.reservedDelta));

async function setGlobal(strapi, data) {
  const docs = strapi.documents(quota.ACCOUNT);
  const row = await docs.findFirst({ filters: { ownerKey: quota.GLOBAL } });
  if (row) await docs.update({ documentId: row.documentId, data });
  else await docs.create({ data: { ownerKey: quota.GLOBAL, limitBytes: '0', usedBytes: '0', reservedBytes: '0', ...data } });
}

/**
 * Checks the counters and records the result on the platform row.
 * @returns {Promise<{ status: 'ok' | 'drift', drift: object[] }>}
 */
async function counters(strapi, { confirmDelayMs = 30_000 } = {}) {
  let first = drifted(await diff(strapi));
  if (first.length && confirmDelayMs) {
    await new Promise((r) => setTimeout(r, confirmDelayMs));
    const second = drifted(await diff(strapi));
    first = sameDrift(first, second) ? second : []; // moved = uploads in flight, not drift
  }
  const status = first.length ? 'drift' : 'ok';
  const driftBytes = first.reduce((s, r) => s + Math.abs(r.usedDelta) + Math.abs(r.reservedDelta), 0);
  await setGlobal(strapi, { lastReconciledAt: new Date(), reconcileStatus: status, driftBytes: String(driftBytes) });
  if (first.length) strapi.log.error(`[media] storage accounting drift on ${first.map((r) => r.ownerKey).join(', ')} (${driftBytes} bytes) — new uploads paused until repaired (node scripts/media-reconcile.js --repair-usage)`);
  return { status, drift: first };
}

/** Fixes drifted totals through the ledger. Accounts with uploads in progress are left alone. */
async function repair(strapi) {
  const rows = drifted(await diff(strapi));
  const fixed = [];
  for (const r of rows) {
    if (r.active) continue;
    await strapi.db.transaction(async ({ trx }) => {
      await quota.applyDelta(strapi, trx, { ownerKey: r.ownerKey, usedDelta: r.usedDelta, reservedDelta: r.reservedDelta, eventId: `reconcile:${r.ownerKey}:${Date.now()}`, reason: 'reconcile_repair', ref: null });
    });
    fixed.push(r);
  }
  return { fixed, skipped: rows.filter((r) => r.active) };
}

/** Lists the buckets (paged) against the database. Report only — never deletes. */
async function inventory(strapi) {
  const st = storage(strapi);
  // Only what lives in these buckets: objects recorded in another provider/bucket are not expected here.
  const [versions, staging] = await Promise.all([
    strapi.db.query(VERSION).findMany({ where: { status: { $in: ['ready', 'deleting'] }, storageProvider: st.provider, bucket: st.media.name }, select: ['objectKey', 'thumbnailKey'] }),
    strapi.db.query(SESSION).findMany({ where: { stagingReleasedAt: { $null: true }, storageProvider: st.provider, stagingBucket: st.quarantine.name }, select: ['stagingKey'] }),
  ]);
  const known = new Set(versions.flatMap((v) => [v.objectKey, v.thumbnailKey].filter(Boolean)));
  const live = new Set(staging.map((s) => s.stagingKey));
  const found = new Set();
  const orphans = [];
  const isOld = (o) => o.modifiedAt && Date.now() - Date.parse(o.modifiedAt) > ORPHAN_MIN_AGE_MS;
  for (const [bucket, prefix, keep] of [[st.media, 'owners/', known], [st.quarantine, 'tmp/', live]]) {
    const versioned = typeof bucket.listVersions === 'function';
    let cursor = null;
    let pages = 0;
    do {
      const page = versioned ? await bucket.listVersions({ prefix, cursor, limit: 1000 }) : await bucket.list({ prefix, cursor, limit: 1000 });
      for (const o of page.items) {
        if (o.marker) continue; // hide/delete markers hold no bytes
        const current = !versioned || o.latest;
        if (current) found.add(o.key);
        if (!isOld(o)) continue;
        if (!keep.has(o.key)) orphans.push({ bucket: bucket.name, key: o.key, bytes: o.bytes, ...(versioned ? { versionId: o.versionId, current } : {}) });
        else if (!current) orphans.push({ bucket: bucket.name, key: o.key, bytes: o.bytes, versionId: o.versionId, current, note: 'old version of a kept object' });
      }
      cursor = page.cursor;
      if (++pages % 10 === 0) await new Promise((r) => setTimeout(r, 250)); // throttle (requests are billed)
    } while (cursor);
  }
  const missing = [...known].filter((k) => !found.has(k));
  const orphanBytes = orphans.reduce((s, o) => s + o.bytes, 0);
  await setGlobal(strapi, { inventoryAt: new Date(), orphanBytes: String(orphanBytes), missingObjects: missing.length });
  if (missing.length) strapi.log.error(`[media] ${missing.length} stored file(s) are missing from storage — check scripts/media-reconcile.js`);
  if (orphans.length) strapi.log.warn(`[media] ${orphans.length} unreferenced object version(s), ${orphanBytes} bytes (report only; nothing deleted)`);
  return { listed: found.size, missing, orphans, orphanBytes };
}

module.exports = { counters, repair, inventory, diff, expected };
