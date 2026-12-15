'use strict';

/**
 * Product analytics writer and client ingestion (spec §4.1, §4.4).
 *
 *  - record(): the one place rows are written. Idempotent on event_id (insert … on conflict do
 *    nothing), never throws into the caller: telemetry must not break product actions.
 *  - ingestClient(): validates a browser batch. Identity, role, brand access, environment and
 *    received_at come from the server; the client can only describe intent/navigation.
 *  - Sessions are estimates: 30-minute inactivity, active time only from visible+active
 *    heartbeats at most once per 30 s per session (several tabs do not add up).
 */
const crypto = require('node:crypto');
const C = require('./catalog');
const { flag } = require('../platform/capabilities');

const EVENTS_TABLE = 'analytics_events';
const SESSIONS_TABLE = 'analytics_sessions';
const MAX_BATCH = 50;
const MAX_BYTES = 64 * 1024;
const FUTURE_SKEW_MS = 5 * 60_000;
const STALE_MS = 24 * 3600_000;
const SESSION_IDLE_MS = 30 * 60_000;
const CLIENT_FIELDS = new Set(['event_id', 'event_name', 'occurred_at', 'brand_id', 'entity_id', 'properties', 'schema_version']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const environment = () => String(process.env.APP_ENV || process.env.NODE_ENV || 'development').slice(0, 20);
const pseudonymKey = () => process.env.ANALYTICS_PSEUDONYM_KEY || process.env.JWT_SECRET || 'plannity-analytics';
/** Opaque staff-facing reference for a user (stable, not reversible without the key). */
const actorRef = (userId) => (userId ? `u_${crypto.createHmac('sha256', pseudonymKey()).update(String(userId)).digest('hex').slice(0, 10)}` : null);
const docId = () => crypto.randomBytes(12).toString('hex').slice(0, 24);

/** Coarse device class from the user agent; the raw string is never stored. */
function deviceCategory(ua) {
  const s = String(ua || '');
  if (!s) return 'other';
  if (/ipad|tablet|kindle|silk/i.test(s)) return 'tablet';
  if (/mobi|iphone|android/i.test(s)) return 'mobile';
  if (/windows|macintosh|x11|cros|linux/i.test(s)) return 'desktop';
  return 'other';
}

// --- small per-process caches ---------------------------------------------------------------
const cache = new Map();
async function cached(k, ttlMs, fn) {
  const hit = cache.get(k);
  if (hit && hit.at > Date.now() - ttlMs) return hit.v;
  const v = await fn();
  cache.set(k, { v, at: Date.now() });
  if (cache.size > 5000) cache.delete(cache.keys().next().value);
  return v;
}

/** Platform role of a user right now: creator / brand_owner / team_member / none (+ combos). */
async function roleOf(strapi, userId) {
  if (!userId) return 'anonymous';
  return cached(`role:${userId}`, 5 * 60_000, async () => {
    const knex = strapi.db.connection;
    const id = Number(userId);
    const [owner, member, creator] = await Promise.all([
      knex('brands_owner_lnk').where({ user_id: id }).first('brand_id').catch(() => null),
      knex('brand_memberships_user_lnk as u').join('brand_memberships as m', 'm.id', 'u.brand_membership_id').where('u.user_id', id).where('m.status', 'active').whereNot('m.role', 'owner').first('m.id').catch(() => null),
      knex('cb_creator_profiles_user_lnk').where({ user_id: id }).first('creator_profile_id').catch(() => null),
    ]);
    const roles = [owner && 'brand_owner', !owner && member && 'team_member', creator && 'creator'].filter(Boolean);
    return roles.join('+') || 'none';
  });
}

/** May this user attribute events to this brand (owner or active member)? */
async function canUseBrand(strapi, userId, brandDocId) {
  if (!userId || !brandDocId) return false;
  return cached(`brand:${userId}:${brandDocId}`, 5 * 60_000, async () => {
    const knex = strapi.db.connection;
    const b = await knex('brands').where({ document_id: brandDocId }).first('id').catch(() => null);
    if (!b) return false;
    const owner = await knex('brands_owner_lnk').where({ brand_id: b.id, user_id: Number(userId) }).first('id');
    if (owner) return true;
    const m = await knex('brand_memberships_brand_lnk as b').join('brand_memberships_user_lnk as u', 'u.brand_membership_id', 'b.brand_membership_id')
      .join('brand_memberships as m', 'm.id', 'b.brand_membership_id').where({ 'b.brand_id': b.id, 'u.user_id': Number(userId), 'm.status': 'active' }).first('m.id');
    return Boolean(m);
  });
}

/** Writes events (already validated). Returns how many were new. Never throws. */
async function record(strapi, events) {
  const list = (Array.isArray(events) ? events : [events]).filter(Boolean);
  if (!list.length) return 0;
  const now = new Date();
  const rows = [];
  for (const e of list) {
    const def = C.EVENTS[e.name];
    if (!def) continue;
    const actorId = e.actorId ? String(e.actorId) : null;
    rows.push({
      document_id: docId(), event_id: String(e.eventId || crypto.randomUUID()).slice(0, 64), schema_version: C.SCHEMA_VERSION,
      event_name: e.name, source: def.source, actor_id: actorId, actor_ref: actorRef(actorId), anonymous_id: e.anonymousId ?? null,
      session_id: e.sessionId ?? null, brand_id: e.brandId ?? null, entity_type: e.entityType ?? def.entity ?? null, entity_id: e.entityId ?? null,
      occurred_at: e.occurredAt ? new Date(e.occurredAt) : now, received_at: now, environment: environment(),
      role_snapshot: e.role ?? (actorId ? await roleOf(strapi, actorId).catch(() => null) : 'anonymous'),
      feature: def.feature, meaningful: Boolean(def.meaningful), properties: JSON.stringify(e.props ?? {}),
      created_at: now, updated_at: now, published_at: now,
    });
  }
  try {
    const res = await strapi.db.connection(EVENTS_TABLE).insert(rows).onConflict('event_id').ignore().returning('id');
    return res.length;
  } catch (err) {
    strapi.log.warn(`[analytics] could not record ${rows.length} event(s): ${err.message}`);
    return 0;
  }
}

/** Server outcome helper: record only when analytics is on. */
async function recordServer(strapi, name, fields = {}) {
  if (!flag('analytics_enabled')) return 0;
  return record(strapi, { ...fields, name });
}

// --- client ingestion -----------------------------------------------------------------------
const rate = new Map(); // `${session}` → { minute, n }
function rateLimited(sessionKey, n) {
  const limit = Math.max(10, Number(process.env.ANALYTICS_EVENTS_PER_MINUTE) || 120);
  const minute = Math.floor(Date.now() / 60_000);
  const cur = rate.get(sessionKey);
  const used = cur && cur.minute === minute ? cur.n : 0;
  if (used + n > limit) return Math.max(0, limit - used);
  rate.set(sessionKey, { minute, n: used + n });
  if (rate.size > 20000) for (const [k, v] of rate) if (v.minute < minute) rate.delete(k);
  return n;
}

/**
 * Validates and stores a browser batch.
 * input = { sessionId, anonymousId?, events: [{ event_id, event_name, occurred_at, brand_id?, entity_id?, properties }] }
 * Returns { accepted, rejected, duplicates, reasons: { code: count } } (no internals).
 */
async function ingestClient(strapi, { user, input, rawBytes, userAgent }) {
  const out = { accepted: 0, rejected: 0, duplicates: 0, reasons: {} };
  const reject = (code, n = 1) => { out.rejected += n; out.reasons[code] = (out.reasons[code] ?? 0) + n; };
  const list = Array.isArray(input?.events) ? input.events : null;
  if (!list) { reject('invalid_batch'); return out; }
  if (rawBytes > MAX_BYTES || list.length > MAX_BATCH) { reject('batch_too_large', list.length || 1); return out; }
  const sessionId = typeof input.sessionId === 'string' && UUID.test(input.sessionId) ? input.sessionId : null;
  if (!sessionId) { reject('invalid_session', list.length); return out; }
  // Anonymous visitors: only with a random first-party id; signed-in users may also send it (link at signup when consented).
  const anonymousId = typeof input.anonymousId === 'string' && UUID.test(input.anonymousId) ? input.anonymousId : null;
  if (!user && !anonymousId) { reject('anonymous_without_id', list.length); return out; }
  const allowed = rateLimited(sessionId, list.length);
  if (allowed < list.length) reject('rate_limited', list.length - allowed);

  const now = Date.now();
  const good = [];
  for (const raw of list.slice(0, allowed)) {
    const name = String(raw?.event_name ?? '');
    const def = C.EVENTS[name];
    if (!def) { reject('unknown_event'); continue; }
    if (def.source !== 'client') { reject('server_event_name'); continue; }
    if (!raw.event_id || !UUID.test(String(raw.event_id))) { reject('invalid_event_id'); continue; }
    const at = Date.parse(raw.occurred_at);
    if (!Number.isFinite(at) || at > now + FUTURE_SKEW_MS || at < now - STALE_MS) { reject('bad_timestamp'); continue; }
    if (Object.keys(raw).some((k) => !CLIENT_FIELDS.has(k))) { reject('unexpected_field'); continue; }
    if (raw.schema_version !== undefined && raw.schema_version !== C.SCHEMA_VERSION) { reject('unsupported_version'); continue; }
    const { props, error } = C.cleanProps(name, raw.properties);
    if (error) { reject(error.split(':')[0]); continue; }
    let brandId = null;
    if (raw.brand_id !== undefined && raw.brand_id !== null) {
      if (!user || typeof raw.brand_id !== 'string' || !C.OPAQUE.test(raw.brand_id) || !(await canUseBrand(strapi, user.id, raw.brand_id))) { reject('brand_not_allowed'); continue; }
      brandId = raw.brand_id;
    }
    let entityId = null;
    if (raw.entity_id !== undefined && raw.entity_id !== null) {
      if (!def.entity || typeof raw.entity_id !== 'string' || !C.OPAQUE.test(raw.entity_id)) { reject('entity_not_allowed'); continue; }
      entityId = raw.entity_id;
    }
    good.push({ eventId: raw.event_id, name, occurredAt: new Date(at).toISOString(), actorId: user?.id ?? null, anonymousId, sessionId, brandId, entityId, props });
  }
  if (good.length) {
    const fresh = await record(strapi, good);
    out.accepted = fresh;
    out.duplicates = good.length - fresh;
    await touchSession(strapi, { sessionId, user, anonymousId, events: good, userAgent }).catch((e) => strapi.log.warn(`[analytics] session ${e.message}`));
  }
  return out;
}

/** Upserts the session estimate from a batch. */
async function touchSession(strapi, { sessionId, user, anonymousId, events, userAgent }) {
  const knex = strapi.db.connection;
  const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const routeOf = (e) => e?.props?.route_key ?? null;
  const start = sorted.find((e) => e.name === 'session_started');
  const now = new Date();
  let row = await knex(SESSIONS_TABLE).where({ session_id: sessionId }).first();
  if (row && row.actor_id && user && String(row.actor_id) !== String(user.id)) return; // session ids rotate at sign-in; never re-attribute
  if (!row) {
    await knex(SESSIONS_TABLE).insert({
      document_id: docId(), session_id: sessionId, actor_id: user ? String(user.id) : null, anonymous_id: anonymousId,
      started_at: new Date(first.occurredAt), last_seen_at: new Date(last.occurredAt), entry_route: routeOf(start) ?? routeOf(first),
      exit_route: routeOf([...sorted].reverse().find(routeOf)), acquisition_channel: start?.props?.channel ?? null,
      device_category: start?.props?.device_category ?? deviceCategory(userAgent), active_seconds: 0, event_count: events.length,
      environment: environment(), created_at: now, updated_at: now, published_at: now,
    }).onConflict('session_id').ignore();
    row = await knex(SESSIONS_TABLE).where({ session_id: sessionId }).first();
    if (!row) return;
  }
  let active = Number(row.active_seconds ?? 0);
  let lastHb = row.last_heartbeat_at ? new Date(row.last_heartbeat_at).getTime() : null;
  for (const e of sorted) {
    if (e.name !== 'session_heartbeat' || !e.props.visible || !e.props.active) continue;
    const t = Date.parse(e.occurredAt);
    if (lastHb && t - lastHb < 30_000) continue; // another tab already counted this slice
    active += lastHb && t - lastHb <= 90_000 ? Math.round((t - lastHb) / 1000) : 30;
    lastHb = t;
  }
  const lastSeen = Math.max(new Date(row.last_seen_at).getTime(), Date.parse(last.occurredAt));
  await knex(SESSIONS_TABLE).where({ id: row.id }).update({
    last_seen_at: new Date(lastSeen), exit_route: routeOf([...sorted].reverse().find(routeOf)) ?? row.exit_route,
    actor_id: row.actor_id ?? (user ? String(user.id) : null), active_seconds: active, event_count: Number(row.event_count ?? 0) + events.length,
    last_heartbeat_at: lastHb ? new Date(lastHb) : null, updated_at: now,
  });
}

// Rejected-event counters since this process started (shown on the Data health tab).
const rejections = {};
const countRejections = (reasons = {}) => { for (const [k, n] of Object.entries(reasons)) rejections[k] = (rejections[k] ?? 0) + n; };
const rejectionCounts = () => ({ ...rejections });

module.exports = { countRejections, rejectionCounts, record, recordServer, ingestClient, roleOf, canUseBrand, actorRef, deviceCategory, environment, EVENTS_TABLE, SESSIONS_TABLE, MAX_BATCH, MAX_BYTES, SESSION_IDLE_MS, UUID };
