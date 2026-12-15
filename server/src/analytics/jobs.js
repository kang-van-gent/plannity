'use strict';

/**
 * Analytics background work (spec §4.4, §8). One process-wide timer; every step is idempotent and
 * safe with several API processes (upserts on a unique key, bounded deletes).
 *
 *  - rollups: daily aggregates (Asia/Bangkok days) for the last 3 days, so late events are counted.
 *  - purge: raw events / sessions older than ANALYTICS_RAW_RETENTION_DAYS (default 90),
 *    rollups older than ANALYTICS_ROLLUP_RETENTION_DAYS (default 365).
 *  - account deletion: removes that user's events and sessions (spec §8 deletion rights).
 */
const crypto = require('node:crypto');
const T = require('./time');
const { flag } = require('../platform/capabilities');

const ROLLUP = 'analytics_daily_rollups';
const days = (v, def, min) => Math.max(min, Number(v) || def);

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const knex = strapi.db.connection;
  const run = (sql) => knex.raw(sql).catch((e) => strapi.log.warn(`[analytics] ${sql.slice(0, 70)}…: ${e.message}`));
  await run('create unique index if not exists analytics_events_event_uq on analytics_events (event_id)');
  await run('create index if not exists analytics_events_name_time_idx on analytics_events (event_name, occurred_at)');
  await run('create index if not exists analytics_events_actor_time_idx on analytics_events (actor_id, occurred_at)');
  await run('create index if not exists analytics_events_brand_time_idx on analytics_events (brand_id, occurred_at)');
  await run('create index if not exists analytics_events_session_time_idx on analytics_events (session_id, occurred_at)');
  await run('create index if not exists analytics_events_received_idx on analytics_events (received_at, event_id)');
  await run('create index if not exists analytics_events_ref_idx on analytics_events (actor_ref)');
  await run('create index if not exists analytics_events_meaningful_idx on analytics_events (occurred_at, actor_id) where meaningful');
  await run('create unique index if not exists analytics_sessions_sid_uq on analytics_sessions (session_id)');
  await run('create index if not exists analytics_sessions_seen_idx on analytics_sessions (last_seen_at)');
  await run('create index if not exists analytics_sessions_actor_idx on analytics_sessions (actor_id, started_at)');
  await run(`create unique index if not exists ${ROLLUP}_uq on ${ROLLUP} (date_bucket, metric, dimension_key, dimension_value)`);
}

/** Recomputes the rollups of the last `back` reporting days (today included, marked partial by date). */
async function rollup(strapi, { back = 3, tz = T.DEFAULT_TZ } = {}) {
  const knex = strapi.db.connection;
  const today = T.dateIn(Date.now(), tz);
  const now = new Date();
  let written = 0;
  for (let i = back - 1; i >= 0; i -= 1) {
    const d = T.addDays(today, -i);
    const a = T.midnight(d, tz);
    const b = T.midnight(T.addDays(d, 1), tz);
    const ev = () => knex('analytics_events').where('occurred_at', '>=', a).where('occurred_at', '<', b);
    const one = async (q) => Number((await q.first())?.n ?? 0);
    const metrics = [
      ['events_total', 'all', 'all', await one(ev().count('* as n'))],
      ['meaningful_actions', 'all', 'all', await one(ev().where('meaningful', true).count('* as n'))],
      ['active_users', 'all', 'all', await one(ev().where('meaningful', true).whereNotNull('actor_id').countDistinct('actor_id as n'))],
      ['sessions', 'all', 'all', await one(knex('analytics_sessions').where('started_at', '>=', a).where('started_at', '<', b).count('* as n'))],
      ['signups', 'all', 'all', await one(knex('up_users').where('created_at', '>=', a).where('created_at', '<', b).count('* as n'))],
      ['brands_created', 'all', 'all', await one(knex('brands').where('created_at', '>=', a).where('created_at', '<', b).count('* as n'))],
    ];
    for (const r of await ev().groupBy('event_name').select('event_name').count('* as n')) metrics.push(['events', 'event_name', r.event_name, Number(r.n)]);
    for (const r of await ev().where('meaningful', true).whereNotNull('actor_id').groupBy('feature').select('feature').countDistinct('actor_id as n')) metrics.push(['feature_users', 'feature', r.feature ?? 'none', Number(r.n)]);
    const rows = metrics.map(([metric, dimensionKey, dimensionValue, value]) => ({
      document_id: crypto.randomBytes(12).toString('hex'), date_bucket: d, metric, dimension_key: dimensionKey, dimension_value: String(dimensionValue).slice(0, 80), value,
      computed_at: now, created_at: now, updated_at: now, published_at: now,
    }));
    if (rows.length) {
      await knex(ROLLUP).insert(rows).onConflict(['date_bucket', 'metric', 'dimension_key', 'dimension_value']).merge(['value', 'computed_at', 'updated_at']);
      written += rows.length;
    }
  }
  return written;
}

/** Deletes expired rows in bounded batches. Returns counts. */
async function purge(strapi) {
  const knex = strapi.db.connection;
  const rawDays = days(process.env.ANALYTICS_RAW_RETENTION_DAYS, 90, 7);
  const rollDays = days(process.env.ANALYTICS_ROLLUP_RETENTION_DAYS, 365, 30);
  const rawCut = new Date(Date.now() - rawDays * T.DAY);
  const out = { events: 0, sessions: 0, rollups: 0 };
  const batch = async (table, col, cut) => {
    let total = 0;
    for (let i = 0; i < 50; i += 1) {
      const n = (await knex.raw(`delete from ${table} where id in (select id from ${table} where ${col} < ? limit 5000)`, [cut])).rowCount ?? 0;
      total += n;
      if (n < 5000) break;
    }
    return total;
  };
  out.events = await batch('analytics_events', 'occurred_at', rawCut);
  out.sessions = await batch('analytics_sessions', 'last_seen_at', rawCut);
  out.rollups = await batch(ROLLUP, 'date_bucket', T.addDays(T.dateIn(Date.now(), T.DEFAULT_TZ), -rollDays));
  return out;
}

/** Removes a deleted account's user-level telemetry (aggregates stay; they hold no user ids). */
async function forgetUser(strapi, userId) {
  const knex = strapi.db.connection;
  const id = String(userId);
  await knex('analytics_events').where({ actor_id: id }).del().catch((e) => strapi.log.warn(`[analytics] forget events ${e.message}`));
  await knex('analytics_sessions').where({ actor_id: id }).del().catch((e) => strapi.log.warn(`[analytics] forget sessions ${e.message}`));
}

let timer;
let lastPurgeDay = null;
function start(strapi, intervalMs = 10 * 60_000) {
  clearInterval(timer);
  const tick = async () => {
    // Retention applies even while analytics is switched off; rollups only while it is on.
    if (flag('analytics_enabled')) { try { await rollup(strapi); } catch (e) { strapi.log.warn(`[analytics] rollup: ${e.message}`); } }
    const today = T.dateIn(Date.now(), T.DEFAULT_TZ);
    if (lastPurgeDay !== today) {
      lastPurgeDay = today;
      try { const r = await purge(strapi); if (r.events || r.sessions || r.rollups) strapi.log.info(`[analytics] purge ${JSON.stringify(r)}`); } catch (e) { strapi.log.warn(`[analytics] purge: ${e.message}`); }
    }
  };
  timer = setInterval(tick, intervalMs);
  timer.unref?.();
  setTimeout(tick, 30_000).unref?.();
}
const stop = () => clearInterval(timer);

function subscribeDeletes(strapi) {
  strapi.db.lifecycles.subscribe({
    models: ['plugin::users-permissions.user'],
    afterDelete: async (event) => { if (event.result?.id) await forgetUser(strapi, event.result.id); },
  });
}

module.exports = { guards, rollup, purge, forgetUser, start, stop, subscribeDeletes };
