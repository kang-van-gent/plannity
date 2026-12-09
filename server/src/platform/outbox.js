'use strict';

/**
 * Transactional outbox + in-process dispatcher (00-shared-integration-contract.md §3).
 *
 *  - `append(event)` writes the event in the CURRENT database transaction (Strapi's
 *    documents service joins the ambient `strapi.db.transaction`), so the event exists
 *    only if the change it describes was committed. Never call the network from there.
 *  - The dispatcher leases committed PENDING rows (FOR UPDATE SKIP LOCKED, so several
 *    API processes can run it), hands each event to every registered consumer for its
 *    type, and records a ConsumerReceipt per (consumer, event): each consumer runs at
 *    most once per event, retries on its own, and a failing consumer never undoes the
 *    source change. Events failing past MAX_ATTEMPTS, or with an unknown version, are
 *    QUARANTINED; staff replay them by their original id.
 *  - Postgres is the source of truth. Redis/BullMQ are not required (none run today).
 */
const crypto = require('node:crypto');
const { validate, SCHEMA_VERSION } = require('./catalog');

const OUTBOX = 'api::platform.domain-outbox';
const RECEIPT = 'api::platform.consumer-receipt';
const MAX_ATTEMPTS = 8;
const LEASE_SECONDS = 60;
const BATCH = 50;

class EventError extends Error {}

/** Builds an envelope. `actorUserId`/`brandId` must come from the server, never the client. */
function createEvent({ type, aggregateType, aggregateId, aggregateVersion, actorUserId, brandId, correlationId, causationId, data = {} }) {
  const env = {
    id: crypto.randomUUID(), type, schemaVersion: SCHEMA_VERSION, occurredAt: new Date().toISOString(),
    aggregateType, aggregateId: String(aggregateId),
    ...(aggregateVersion !== undefined ? { aggregateVersion } : {}),
    ...(actorUserId ? { actorUserId: String(actorUserId) } : {}),
    ...(brandId ? { brandId: String(brandId) } : {}),
    correlationId: correlationId || crypto.randomUUID(),
    ...(causationId ? { causationId } : {}),
    data,
  };
  const problem = validate(env);
  if (problem) throw new EventError(`Invalid ${type} event: ${problem}`);
  return env;
}

/** Exponential backoff in seconds: 2, 4, 8 … capped at 15 minutes. */
const backoffSeconds = (attempts) => Math.min(900, 2 ** Math.max(1, attempts));

const consumers = new Map();

/**
 * Registers a consumer: { key: 'notifications.inbox', types: ['campaign.offer.created', …], handle(event, { strapi }) }.
 * Handlers must be idempotent on their own data too (at-least-once delivery).
 */
function registerConsumer(consumer) {
  if (!consumer?.key || !Array.isArray(consumer.types) || typeof consumer.handle !== 'function') throw new EventError('Consumer needs key, types and handle');
  consumers.set(consumer.key, consumer);
}
const consumersFor = (type) => [...consumers.values()].filter((c) => c.types.includes(type) && (c.enabled ? c.enabled() : true));

function createOutbox(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const knex = () => strapi.db.connection;
  const isPg = () => strapi.db.config.connection.client === 'postgres';

  /** EventPublisher.append — call inside the source transaction. */
  async function append(event) {
    const env = event?.id ? event : createEvent(event);
    await docs(OUTBOX).create({ data: { eventId: env.id, type: env.type, schemaVersion: env.schemaVersion, status: 'PENDING', attempts: 0, availableAt: env.occurredAt, envelope: env } });
    return env;
  }

  /** Leases a batch of committed, due events. */
  async function lease() {
    const now = new Date();
    const until = new Date(now.getTime() + LEASE_SECONDS * 1000);
    if (isPg()) {
      const rows = await knex().raw(
        `update platform_domain_outbox set lease_until = ? where id in (
           select id from platform_domain_outbox
           where status = 'PENDING' and (available_at is null or available_at <= ?) and (lease_until is null or lease_until < ?)
           order by id limit ? for update skip locked)
         returning id, document_id, event_id, attempts, envelope`, [until, now, now, BATCH]);
      return rows.rows.map((r) => ({ documentId: r.document_id, eventId: r.event_id, attempts: r.attempts, envelope: typeof r.envelope === 'string' ? JSON.parse(r.envelope) : r.envelope }));
    }
    const rows = await docs(OUTBOX).findMany({ filters: { status: 'PENDING', availableAt: { $lte: now.toISOString() } }, limit: BATCH, sort: 'id:asc' });
    return rows.filter((r) => !r.leaseUntil || new Date(r.leaseUntil) < now);
  }

  async function runConsumer(consumer, env) {
    const receiptKey = `${consumer.key}:${env.id}`;
    const existing = await docs(RECEIPT).findFirst({ filters: { receiptKey } });
    if (existing?.status === 'DONE') return true;
    try {
      // Effects + receipt commit together where the consumer writes to this database.
      await strapi.db.transaction(async () => {
        await consumer.handle(env, { strapi });
        const data = { status: 'DONE', attempts: n(existing?.attempts) + 1, processedAt: new Date().toISOString(), lastError: null };
        if (existing) await docs(RECEIPT).update({ documentId: existing.documentId, data });
        else await docs(RECEIPT).create({ data: { receiptKey, consumerKey: consumer.key, eventId: env.id, ...data } });
      });
      return true;
    } catch (e) {
      const data = { status: 'FAILED', attempts: n(existing?.attempts) + 1, lastError: String(e?.message || e).slice(0, 250) };
      if (existing) await docs(RECEIPT).update({ documentId: existing.documentId, data });
      else await docs(RECEIPT).create({ data: { receiptKey, consumerKey: consumer.key, eventId: env.id, ...data } }).catch(() => {});
      strapi.log.warn(`[outbox] ${consumer.key} failed on ${env.type} ${env.id}: ${data.lastError}`);
      return false;
    }
  }

  /** One dispatch pass. Returns how many events were processed. */
  async function dispatch() {
    const batch = await lease();
    for (const row of batch) {
      const env = row.envelope;
      const problem = validate(env);
      if (problem) {
        // Unknown type/version or a bad payload: never guess, park it for staff.
        await docs(OUTBOX).update({ documentId: row.documentId, data: { status: 'QUARANTINED', lastErrorCode: problem.slice(0, 120), leaseUntil: null } });
        continue;
      }
      let ok = true;
      for (const c of consumersFor(env.type)) ok = (await runConsumer(c, env)) && ok;
      const attempts = n(row.attempts) + (ok ? 0 : 1);
      if (ok) await docs(OUTBOX).update({ documentId: row.documentId, data: { status: 'DONE', leaseUntil: null, lastErrorCode: null } });
      else if (attempts >= MAX_ATTEMPTS) await docs(OUTBOX).update({ documentId: row.documentId, data: { status: 'QUARANTINED', attempts, leaseUntil: null, lastErrorCode: 'consumer_failed' } });
      else await docs(OUTBOX).update({ documentId: row.documentId, data: { attempts, leaseUntil: null, availableAt: new Date(Date.now() + backoffSeconds(attempts) * 1000).toISOString(), lastErrorCode: 'consumer_failed' } });
    }
    return batch.length;
  }

  /** Staff replay: puts a quarantined event back in the queue under its ORIGINAL id. */
  async function replay(eventId) {
    const row = await docs(OUTBOX).findFirst({ filters: { eventId } });
    if (!row) return null;
    return docs(OUTBOX).update({ documentId: row.documentId, data: { status: 'PENDING', attempts: 0, availableAt: new Date().toISOString(), leaseUntil: null, lastErrorCode: null } });
  }

  /** Backlog health for the admin overview. */
  async function health() {
    const count = (filters) => docs(OUTBOX).count({ filters });
    const stale = new Date(Date.now() - 10 * 60_000).toISOString();
    return {
      pending: await count({ status: 'PENDING' }),
      pendingOverTenMinutes: await count({ status: 'PENDING', createdAt: { $lt: stale } }),
      quarantined: await count({ status: 'QUARANTINED' }),
      failedReceipts: await docs(RECEIPT).count({ filters: { status: 'FAILED' } }),
      consumers: [...consumers.keys()],
    };
  }

  let timer;
  let running = false;
  function start(intervalMs = 3000) {
    clearInterval(timer);
    timer = setInterval(async () => {
      if (running) return;
      running = true;
      try { while ((await dispatch()) === BATCH); } catch (e) { strapi.log.error(`[outbox] dispatch: ${e.message}`); } finally { running = false; }
    }, intervalMs);
    timer.unref?.();
  }
  const stop = () => clearInterval(timer);

  return { append, dispatch, replay, health, start, stop };
}

const n = (v) => Number(v ?? 0);

module.exports = { createEvent, createOutbox, registerConsumer, backoffSeconds, EventError, OUTBOX, RECEIPT, MAX_ATTEMPTS, _consumers: consumers };
