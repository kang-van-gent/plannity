'use strict';

/**
 * Staff analytics read model (spec §5). Every response carries as_of, coverage_start, timezone,
 * definition_version and partial_data. Metric definitions live here and in catalog.js:
 *
 *  - meaningful-active user: a non-internal signed-in actor with ≥1 `meaningful` event
 *    (catalog v1) in the window. Page views, heartbeats, logins and staff actions never count.
 *  - signups / brands: authoritative database rows (source "database"), so they are correct even
 *    before instrumentation started; everything else comes from analytics events (source "events").
 *  - activation (v1): a value event (catalog VALUE_EVENTS for the user's role) within 24 h / 7 d
 *    of signup. A hypothesis to validate, not proof of value.
 *  - retention: exact calendar day N after signup in the reporting time zone; a cohort-day is
 *    "pending" until day N has fully passed.
 *
 * Raw-event queries are bounded to MAX_RANGE_DAYS. Internal/test accounts are excluded unless
 * includeInternal=true. Results never contain names, emails, content or free text.
 */
const crypto = require('node:crypto');
const C = require('./catalog');
const T = require('./time');
const ingest = require('./ingest');
const { AdminError } = require('../platform/admin');

const EV = 'analytics_events';
const SES = 'analytics_sessions';
const MAX_RANGE_DAYS = 92;
const fail = (status, code, message, fieldErrors) => { throw new AdminError(status, code, message, fieldErrors); };
const num = (v) => Number(v ?? 0);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null); // null = N/A
const median = (xs) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const brandRef = (id) => (id ? `b_${crypto.createHash('sha256').update(`brand:${id}`).digest('hex').slice(0, 8)}` : null);
const shortRef = (id) => (id ? String(id).replace(/-/g, '').slice(0, 8) : null);
const ROLE_FILTERS = ['creator', 'brand_owner', 'team_member', 'none', 'anonymous'];

function createQueries(strapi) {
  const knex = () => strapi.db.connection;

  // ---------------------------------------------------------------- filters
  /** Parsed filters + the internal-account list (loaded once per request). */
  async function prepared(q = {}) {
    const F = filters(q);
    F.internal = F.includeInternal ? [] : await internalIds();
    return F;
  }
  function filters(q = {}) {
    const tz = q.tz ? String(q.tz) : T.DEFAULT_TZ;
    if (!T.validTz(tz)) fail(400, 'INVALID_INPUT', 'Unknown time zone', { tz: 'invalid' });
    const today = T.dateIn(Date.now(), tz);
    const to = q.to ? String(q.to) : T.addDays(today, 1); // exclusive
    const from = q.from ? String(q.from) : T.addDays(to, -30);
    if (!T.DATE.test(from) || !T.DATE.test(to)) fail(400, 'INVALID_INPUT', 'Dates must be YYYY-MM-DD', { from: 'invalid' });
    const days = T.daysBetween(from, to);
    if (days < 1) fail(400, 'INVALID_INPUT', '"to" must be after "from"', { to: 'invalid' });
    if (days > MAX_RANGE_DAYS) fail(400, 'RANGE_TOO_LONG', `Pick ${MAX_RANGE_DAYS} days or fewer`, { from: 'too_long' });
    const pick = (v, list) => (v && list.includes(String(v)) ? String(v) : null);
    const prevFrom = T.addDays(from, -days);
    return {
      tz, from, to, days, today,
      fromTs: T.midnight(from, tz), toTs: T.midnight(to, tz), prevFromTs: T.midnight(prevFrom, tz),
      role: pick(q.role, ROLE_FILTERS), feature: pick(q.feature, C.FEATURES),
      device: pick(q.device, ['mobile', 'tablet', 'desktop', 'other']),
      channel: pick(q.channel, ['direct', 'search', 'social', 'referral', 'email', 'campaign', 'internal', 'unknown']),
      environment: q.environment === 'all' ? null : String(q.environment || ingest.environment()).slice(0, 20),
      includeInternal: q.includeInternal === 'true' || q.includeInternal === true,
    };
  }

  // Internal / test accounts: active staff + configured email domains (cached 60 s).
  let internalCache = { at: 0, ids: [] };
  async function internalIds() {
    if (Date.now() - internalCache.at < 60_000) return internalCache.ids;
    const domains = String(process.env.ANALYTICS_INTERNAL_EMAIL_DOMAINS ?? 'plannity.test,plannity.example').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
    const staff = await knex()('platform_staff').where({ status: 'ACTIVE' }).pluck('user_key').catch(() => []);
    const byDomain = domains.length
      ? await knex()('up_users').where((w) => { for (const d of domains) w.orWhere('email', 'ilike', `%@${d}`); }).pluck('id').catch(() => [])
      : [];
    internalCache = { at: Date.now(), ids: [...new Set([...staff.map(String), ...byDomain.map(String)])] };
    return internalCache.ids;
  }

  /** Base event query for the filters (and an optional [a, b) window instead of the range). Sync: returns a builder. */
  function events(F, { from = F.fromTs, to = F.toTs, names, meaningful, signedIn } = {}) {
    const q = knex()(`${EV} as e`).where('e.occurred_at', '>=', from).where('e.occurred_at', '<', to);
    if (F.environment) q.where('e.environment', F.environment);
    if (F.role) q.where('e.role_snapshot', 'like', `%${F.role}%`);
    if (F.feature) q.where('e.feature', F.feature);
    if (names) q.whereIn('e.event_name', names);
    if (meaningful) q.where('e.meaningful', true);
    if (signedIn) q.whereNotNull('e.actor_id');
    if (F.device || F.channel) {
      q.whereIn('e.session_id', function sub() {
        this.select('session_id').from(SES);
        if (F.device) this.where('device_category', F.device);
        if (F.channel) this.where('acquisition_channel', F.channel);
      });
    }
    if (!F.includeInternal && F.internal?.length) q.where((w) => w.whereNull('e.actor_id').orWhereNotIn('e.actor_id', F.internal));
    return q;
  }

  /** Users (DB) signed up in [a, b), internal excluded. */
  async function signupRows(F, a = F.fromTs, b = F.toTs) {
    const q = knex()('up_users').where('created_at', '>=', a).where('created_at', '<', b).select('id', 'created_at', 'provider');
    if (!F.includeInternal) { const ids = await internalIds(); if (ids.length) q.whereNotIn('id', ids.map(Number)); }
    return q;
  }

  let coverage = { at: 0, v: null };
  async function coverageStart() {
    if (Date.now() - coverage.at < 60_000) return coverage.v;
    const r = await knex()(EV).min('occurred_at as m').first().catch(() => null);
    coverage = { at: Date.now(), v: r?.m ? new Date(r.m).toISOString() : null };
    return coverage.v;
  }

  async function meta(F, extra = {}) {
    const cov = await coverageStart();
    return {
      as_of: new Date().toISOString(), coverage_start: cov, timezone: F.tz, from: F.from, to: F.to,
      definition_version: { active: C.ACTIVE_DEFINITION_VERSION, activation: C.ACTIVATION_DEFINITION_VERSION, catalog: C.SCHEMA_VERSION },
      partial_data: !cov || new Date(cov) > F.fromTs, internal_excluded: !F.includeInternal, ...extra,
    };
  }

  const distinct = async (q, col = 'e.actor_id') => num((await q.clone().select(knex().raw(`count(distinct ${col}) as n`)).first())?.n);

  /** userId → first value-event time (within [a, b)). */
  async function firstValue(F, userIds, a, b) {
    if (!userIds.length) return new Map();
    const rows = await knex()(EV).whereIn('actor_id', userIds.map(String)).whereIn('event_name', C.ALL_VALUE)
      .where('occurred_at', '>=', a).where('occurred_at', '<', b).groupBy('actor_id').select('actor_id').min('occurred_at as t');
    return new Map(rows.map((r) => [String(r.actor_id), new Date(r.t).getTime()]));
  }

  // ---------------------------------------------------------------- overview
  async function overview(q) {
    const F = await prepared(q);
    const prev = { ...F, fromTs: F.prevFromTs, toTs: F.fromTs };
    const now = new Date();
    const endTs = F.toTs < now ? F.toTs : now;
    const day = (n) => new Date(endTs.getTime() - n * T.DAY);

    const period = async (P) => {
      const signups = await signupRows(F, P.fromTs, P.toTs);
      const ids = signups.map((s) => s.id);
      const brands = await knex()('brands as b').leftJoin('brands_owner_lnk as o', 'o.brand_id', 'b.id').where('b.created_at', '>=', P.fromTs).where('b.created_at', '<', P.toTs)
        .select('b.id', 'o.user_id');
      const internal = F.includeInternal ? new Set() : new Set(await internalIds());
      const realBrands = brands.filter((b) => !internal.has(String(b.user_id)));
      const first = await firstValue(F, ids, P.fromTs, new Date(P.toTs.getTime() + 7 * T.DAY));
      // Activation needs events from signup onward: users who signed up before coverage are not eligible.
      const cov = await coverageStart();
      const eligibleSignups = cov ? signups.filter((s) => new Date(s.created_at) >= new Date(cov)) : [];
      const activated7 = eligibleSignups.filter((s) => first.has(String(s.id)) && first.get(String(s.id)) - new Date(s.created_at).getTime() <= 7 * T.DAY).length;
      const activated24 = eligibleSignups.filter((s) => first.has(String(s.id)) && first.get(String(s.id)) - new Date(s.created_at).getTime() <= T.DAY).length;
      const ttv = eligibleSignups.filter((s) => first.has(String(s.id))).map((s) => Math.round((first.get(String(s.id)) - new Date(s.created_at).getTime()) / 1000));
      const ev = events(F, { from: P.fromTs, to: P.toTs });
      const sessions = await knex()(SES).where('started_at', '>=', P.fromTs).where('started_at', '<', P.toTs).modify((w) => { if (F.environment) w.where('environment', F.environment); }).select('active_seconds', 'actor_id');
      const realSessions = sessions.filter((s) => !s.actor_id || !internal.has(String(s.actor_id)));
      return {
        uniqueVisitors: await distinct((events(F, { from: P.fromTs, to: P.toTs })).where('e.source', 'client'), "coalesce(e.anonymous_id, 'u:' || e.actor_id)"),
        signups: signups.length,
        brandsCreated: realBrands.length,
        brandCreators: new Set(realBrands.map((b) => b.user_id).filter(Boolean)).size,
        activeUsers: await distinct((events(F, { from: P.fromTs, to: P.toTs, meaningful: true, signedIn: true }))),
        activated: activated7,
        activationEligible: eligibleSignups.length,
        activationRate: pct(activated7, eligibleSignups.length),
        activationRate24h: pct(activated24, eligibleSignups.length),
        medianSecondsToFirstValue: median(ttv),
        meaningfulActions: num((await ev.clone().where('e.meaningful', true).count('* as n').first())?.n),
        totalEvents: num((await ev.clone().count('* as n').first())?.n),
        sessions: realSessions.length,
        medianActiveSeconds: median(realSessions.map((s) => num(s.active_seconds))),
      };
    };
    const [cur, before] = [await period(F), await period(prev)];
    const active = async (n) => distinct(events(F, { from: day(n), to: endTs, meaningful: true, signedIn: true }));
    const ret = await retention({ ...q, from: F.from, to: F.to, tz: F.tz });

    // daily series
    const dayCol = T.dayExpr('e.occurred_at');
    const activeSeries = await (events(F, { meaningful: true, signedIn: true })).select(knex().raw(`${dayCol} as d`, [T.PROC_TZ, F.tz])).countDistinct('e.actor_id as n').groupByRaw('1');
    const signupSeries = await knex()('up_users').where('created_at', '>=', F.fromTs).where('created_at', '<', F.toTs)
      .whereNotIn('id', F.includeInternal ? [] : (await internalIds()).map(Number))
      .select(knex().raw(`${T.dayExpr('created_at')} as d`, [T.PROC_TZ, F.tz])).count('* as n').groupByRaw('1');
    const brandSeries = await knex()('brands').where('created_at', '>=', F.fromTs).where('created_at', '<', F.toTs)
      .select(knex().raw(`${T.dayExpr('created_at')} as d`, [T.PROC_TZ, F.tz])).count('* as n').groupByRaw('1');
    const series = [];
    const map = (rows) => new Map(rows.map((r) => [String(r.d), num(r.n)]));
    const [a, s, b] = [map(activeSeries), map(signupSeries), map(brandSeries)];
    for (let i = 0; i < F.days; i += 1) { const d = T.addDays(F.from, i); series.push({ date: d, activeUsers: a.get(d) ?? 0, signups: s.get(d) ?? 0, brandsCreated: b.get(d) ?? 0 }); }

    const featureRows = await (events(F, { meaningful: true, signedIn: true })).select('e.feature').countDistinct('e.actor_id as users').count('* as actions').groupBy('e.feature');
    const roleRows = await (events(F, { meaningful: true, signedIn: true })).select('e.role_snapshot as role').countDistinct('e.actor_id as users').groupBy('e.role_snapshot');
    const channelRows = await knex()(SES).where('started_at', '>=', F.fromTs).where('started_at', '<', F.toTs).modify((w) => { if (F.environment) w.where('environment', F.environment); })
      .select(knex().raw("coalesce(acquisition_channel, 'unknown') as channel")).count('* as sessions').groupByRaw('1');
    const funnel = await funnels({ ...q, preset: 'brand_onboarding', from: F.from, to: F.to, tz: F.tz });

    return {
      ...(await meta(F)),
      kpis: {
        current: { ...cur, dau: await active(1), wau: await active(7), mau: await active(30), d1: ret.totals.d1, d7: ret.totals.d7 },
        previous: before,
      },
      sources: { signups: 'database', brandsCreated: 'database', brandCreators: 'database', other: 'events' },
      series,
      funnel: funnel.steps,
      features: featureRows.map((r) => ({ feature: r.feature, users: num(r.users), actions: num(r.actions) })).sort((x, y) => y.users - x.users),
      roles: roleRows.map((r) => ({ role: r.role || 'none', users: num(r.users) })).sort((x, y) => y.users - x.users),
      channels: channelRows.map((r) => ({ channel: r.channel, sessions: num(r.sessions) })).sort((x, y) => y.sessions - x.sessions),
      recent: (await feed({ ...q, limit: 10, meaningful: 'true' })).items,
      errors: (await errorsSummary(F)).slice(0, 5),
    };
  }

  // ---------------------------------------------------------------- feed / live
  const view = (r) => ({
    id: String(r.id), at: new Date(r.occurred_at).toISOString(), receivedAt: new Date(r.received_at).toISOString(),
    event: r.event_name, source: r.source, feature: r.feature, actorRef: r.actor_ref ?? (r.anonymous_id ? `a_${shortRef(r.anonymous_id)}` : null),
    role: r.role_snapshot, brandRef: brandRef(r.brand_id), entityType: r.entity_type, entityRef: shortRef(r.entity_id), sessionRef: shortRef(r.session_id),
    outcome: /failed|error/.test(r.event_name) ? 'failure' : 'ok', meaningful: Boolean(r.meaningful),
    properties: typeof r.properties === 'string' ? JSON.parse(r.properties) : (r.properties ?? {}),
  });

  async function feed(q = {}) {
    const F = await prepared({ ...q, from: q.from ?? T.addDays(T.dateIn(Date.now(), q.tz && T.validTz(q.tz) ? q.tz : T.DEFAULT_TZ), -6) });
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 50));
    const query = (events(F)).orderBy('e.id', 'desc').limit(limit + 1).select('e.*');
    if (q.cursor && /^\d+$/.test(String(q.cursor))) query.where('e.id', '<', Number(q.cursor));
    if (q.since && /^\d+$/.test(String(q.since))) query.where('e.id', '>', Number(q.since));
    if (q.event && C.EVENTS[q.event]) query.where('e.event_name', q.event);
    if (q.source === 'client' || q.source === 'server') query.where('e.source', q.source);
    if (q.meaningful === 'true') query.where('e.meaningful', true);
    if (q.actor && /^u_[0-9a-f]{10}$/.test(String(q.actor))) query.where('e.actor_ref', String(q.actor));
    if (q.failures === 'true') query.where((w) => w.where('e.event_name', 'like', '%failed%').orWhere('e.event_name', 'client_error'));
    const rows = await query;
    const page = rows.slice(0, limit);
    const fiveMin = new Date(Date.now() - 5 * 60_000);
    const ids = F.includeInternal ? [] : await internalIds();
    const recent = knex()(EV).where('received_at', '>=', fiveMin).whereNotNull('actor_id').modify((w) => { if (ids.length) w.whereNotIn('actor_id', ids); });
    const lag = await knex()(EV).where('received_at', '>=', new Date(Date.now() - 3600_000)).where('source', 'client')
      .select(knex().raw('percentile_cont(0.5) within group (order by extract(epoch from (received_at - occurred_at))) as p50'))
      .select(knex().raw('percentile_cont(0.95) within group (order by extract(epoch from (received_at - occurred_at))) as p95')).first().catch(() => null);
    const last = await knex()(EV).max('received_at as t').first();
    return {
      ...(await meta(F)),
      items: page.map(view), next_cursor: rows.length > limit ? String(page[page.length - 1].id) : null,
      onlineEstimate: await distinct(recent.clone(), 'actor_id'),
      lastReceivedAt: last?.t ? new Date(last.t).toISOString() : null,
      ingestionDelaySeconds: lag?.p50 != null ? { p50: Math.round(num(lag.p50)), p95: Math.round(num(lag.p95)) } : null,
    };
  }

  // ---------------------------------------------------------------- users & timeline
  async function users(q = {}) {
    const F = await prepared(q);
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 50));
    const internal = F.includeInternal ? [] : (await internalIds()).map(Number);
    let ids;
    if (q.ref && /^u_[0-9a-f]{10}$/.test(String(q.ref))) {
      const r = await knex()(EV).where('actor_ref', String(q.ref)).first('actor_id');
      ids = r ? [Number(r.actor_id)] : [];
    }
    const base = knex()('up_users').orderBy('id', 'desc').limit(limit + 1).select('id', 'created_at', 'provider');
    if (ids) base.whereIn('id', ids);
    if (internal.length) base.whereNotIn('id', internal);
    if (q.cursor && /^\d+$/.test(String(q.cursor))) base.where('id', '<', Number(q.cursor));
    if (q.signedUp === 'range') base.where('created_at', '>=', F.fromTs).where('created_at', '<', F.toTs);
    const rows = await base;
    const page = rows.slice(0, limit);
    const keys = page.map((u) => String(u.id));
    const agg = keys.length ? await knex()(EV).whereIn('actor_id', keys).groupBy('actor_id').select('actor_id')
      .min('occurred_at as first').max('occurred_at as last').count('* as events')
      .select(knex().raw('sum(case when meaningful then 1 else 0 end) as meaningful')).select(knex().raw('max(role_snapshot) as role')) : [];
    const sess = keys.length ? await knex()(SES).whereIn('actor_id', keys).groupBy('actor_id').select('actor_id').count('* as n') : [];
    const brands = keys.length ? await knex()('brands_owner_lnk').whereIn('user_id', page.map((u) => u.id)).groupBy('user_id').select('user_id').count('* as n') : [];
    const fv = await firstValue(F, keys, new Date(0), new Date(Date.now() + T.DAY));
    const A = new Map(agg.map((r) => [String(r.actor_id), r]));
    const S = new Map(sess.map((r) => [String(r.actor_id), num(r.n)]));
    const B = new Map(brands.map((r) => [String(r.user_id), num(r.n)]));
    const items = [];
    for (const u of page) {
      const k = String(u.id);
      const a = A.get(k);
      const signup = new Date(u.created_at).getTime();
      const value = fv.get(k);
      items.push({
        ref: ingest.actorRef(k), role: a?.role ?? (await ingest.roleOf(strapi, k)), signedUpAt: new Date(u.created_at).toISOString(),
        authMethod: u.provider === 'local' || !u.provider ? 'email' : u.provider,
        firstActivityAt: a?.first ? new Date(a.first).toISOString() : null, lastActivityAt: a?.last ? new Date(a.last).toISOString() : null,
        brands: B.get(k) ?? 0, events: num(a?.events), meaningfulEvents: num(a?.meaningful), sessions: S.get(k) ?? 0,
        activation: value ? (value - signup <= 7 * T.DAY ? 'activated_7d' : 'activated_later') : 'not_yet',
        firstValueAt: value ? new Date(value).toISOString() : null,
      });
    }
    return { ...(await meta(F)), items, next_cursor: rows.length > limit ? String(page[page.length - 1].id) : null };
  }

  /** One user's journey by opaque ref. Caller audits the access. */
  async function timeline(ref, q = {}) {
    if (!/^u_[0-9a-f]{10}$/.test(String(ref))) fail(404, 'NOT_FOUND', 'Not found');
    const hit = await knex()(EV).where('actor_ref', ref).first('actor_id');
    let userId = hit?.actor_id ?? null;
    if (!userId) {
      // A user with no events yet: find by computing refs over recent signups (bounded).
      const recent = await knex()('up_users').orderBy('id', 'desc').limit(2000).pluck('id');
      userId = recent.map(String).find((id) => ingest.actorRef(id) === ref) ?? null;
    }
    if (!userId) fail(404, 'NOT_FOUND', 'Not found');
    const tz = q.tz && T.validTz(q.tz) ? q.tz : T.DEFAULT_TZ;
    const limit = Math.min(100, Math.max(1, Number(q.limit) || 50));
    const u = await knex()('up_users').where({ id: Number(userId) }).first('id', 'created_at', 'provider');
    if (!u) fail(404, 'NOT_FOUND', 'Not found');
    const evq = knex()(EV).where('actor_id', String(userId)).orderBy('id', 'desc').limit(limit + 1).select('*');
    if (q.cursor && /^\d+$/.test(String(q.cursor))) evq.where('id', '<', Number(q.cursor));
    const rows = await evq;
    const page = rows.slice(0, limit);
    const sessions = await knex()(SES).where('actor_id', String(userId)).orderBy('started_at', 'desc').limit(30)
      .select('session_id', 'started_at', 'last_seen_at', 'entry_route', 'exit_route', 'active_seconds', 'event_count', 'device_category', 'acquisition_channel');
    const featureRows = await knex()(EV).where('actor_id', String(userId)).where('meaningful', true).groupBy('feature').select('feature').count('* as n').min('occurred_at as first').max('occurred_at as last');
    const fv = await firstValue({}, [String(userId)], new Date(0), new Date(Date.now() + T.DAY));
    const failures = await knex()(EV).where('actor_id', String(userId)).where((w) => w.where('event_name', 'like', '%failed%').orWhere('event_name', 'client_error')).count('* as n').first();
    const onboarding = await knex()(EV).where('actor_id', String(userId)).whereIn('event_name', ['onboarding_step_viewed', 'onboarding_step_skipped', 'brand_creation_started', 'brand_created']).orderBy('occurred_at').limit(20).select('event_name', 'occurred_at', 'properties');
    const activeDays = new Set(sessions.map((s) => T.dateIn(new Date(s.started_at).getTime(), tz)));
    return {
      as_of: new Date().toISOString(), timezone: tz, coverage_start: await coverageStart(),
      user: {
        ref, role: await ingest.roleOf(strapi, userId), signedUpAt: new Date(u.created_at).toISOString(), authMethod: u.provider === 'local' || !u.provider ? 'email' : u.provider,
        firstValueAt: fv.get(String(userId)) ? new Date(fv.get(String(userId))).toISOString() : null,
        brands: num((await knex()('brands_owner_lnk').where({ user_id: Number(userId) }).count('* as n').first())?.n),
        failures: num(failures?.n), returnDays: Math.max(0, activeDays.size - 1),
      },
      features: featureRows.map((r) => ({ feature: r.feature, actions: num(r.n), firstAt: new Date(r.first).toISOString(), lastAt: new Date(r.last).toISOString() })),
      onboarding: onboarding.map((r) => ({ event: r.event_name, at: new Date(r.occurred_at).toISOString(), properties: typeof r.properties === 'string' ? JSON.parse(r.properties) : r.properties })),
      sessions: sessions.map((s) => ({
        ref: shortRef(s.session_id), startedAt: new Date(s.started_at).toISOString(), lastSeenAt: new Date(s.last_seen_at).toISOString(),
        entryRoute: s.entry_route, exitRoute: s.exit_route, estimatedActiveSeconds: num(s.active_seconds), events: num(s.event_count), device: s.device_category, channel: s.acquisition_channel,
      })),
      items: page.map(view), next_cursor: rows.length > limit ? String(page[page.length - 1].id) : null,
    };
  }

  // ---------------------------------------------------------------- funnels
  async function funnels(q = {}) {
    const F = await prepared(q);
    const preset = C.FUNNELS[q.preset] ? q.preset : 'brand_onboarding';
    const def = C.FUNNELS[preset];
    const windowDays = Math.min(30, Math.max(1, Number(q.window) || 7));
    const W = windowDays * T.DAY;
    const steps = def.steps;
    const keyCol = def.anonymous ? 'anonymous_id' : 'actor_id';
    // Step 1 cohort: earliest occurrence per actor inside the range.
    const firstRows = await (events(F, { names: [steps[0]] })).whereNotNull(`e.${keyCol}`).groupBy(`e.${keyCol}`).select(`e.${keyCol} as k`).min('e.occurred_at as t');
    const cohort = new Map(firstRows.map((r) => [String(r.k), new Date(r.t).getTime()]));
    const keys = [...cohort.keys()];
    // Later steps: all occurrences for the cohort within the conversion window (may pass "to").
    const later = keys.length ? await knex()(EV).whereIn(keyCol, keys).whereIn('event_name', steps.slice(1)).where('occurred_at', '>=', F.fromTs)
      .where('occurred_at', '<', new Date(F.toTs.getTime() + W)).select(keyCol, 'event_name', 'occurred_at', 'brand_id', 'anonymous_id', 'actor_id') : [];
    // Acquisition: signup_completed is a server event (actor only); link via anon ids seen with an actor.
    let anonToActor = new Map();
    if (def.anonymous && keys.length) {
      const links = await knex()(EV).whereIn('anonymous_id', keys).whereNotNull('actor_id').distinct('anonymous_id', 'actor_id');
      anonToActor = new Map(links.map((l) => [String(l.anonymous_id), String(l.actor_id)]));
      const actors = [...new Set(anonToActor.values())];
      if (actors.length) {
        const signups = await knex()(EV).whereIn('actor_id', actors).where('event_name', 'signup_completed').select('actor_id', 'occurred_at', 'event_name');
        for (const [anon, actor] of anonToActor) for (const s of signups) if (String(s.actor_id) === actor) later.push({ ...s, [keyCol]: anon });
      }
    }
    const byKey = new Map();
    for (const r of later) { const k = String(r[keyCol]); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r); }
    const now = Date.now();
    const counts = steps.map(() => 0);
    const gaps = steps.map(() => []);
    let pending = 0;
    for (const [k, t0] of cohort) {
      counts[0] += 1;
      let t = t0;
      let brand = null;
      const evs = (byKey.get(k) ?? []).map((r) => ({ name: r.event_name, t: new Date(r.occurred_at).getTime(), brand: r.brand_id })).sort((a, b) => a.t - b.t);
      let reached = 0;
      for (let i = 1; i < steps.length; i += 1) {
        // earliest valid occurrence after the previous step, inside the window, same brand where required
        const hit = evs.find((e) => e.name === steps[i] && e.t >= t && e.t - t0 <= W && (!(def.sameBrandFrom && i > def.sameBrandFrom && brand) || e.brand === brand));
        if (!hit) break;
        if (def.sameBrandFrom && i === def.sameBrandFrom) brand = hit.brand;
        gaps[i].push(Math.round((hit.t - t) / 1000));
        t = hit.t;
        counts[i] += 1;
        reached = i;
      }
      if (reached < steps.length - 1 && t0 + W > now) pending += 1;
    }
    let derived = null;
    if (def.derived === 'first_application') {
      // Brand-side marketplace outcome from relations, not actor order: published campaigns by the
      // cohort that received ≥1 application.
      const finishers = [...cohort.keys()];
      const rows = finishers.length ? await knex()('cb_campaigns_author_lnk as a').join('cb_campaigns as c', 'c.id', 'a.campaign_id')
        .whereIn('a.user_id', finishers.map(Number)).whereNotNull('c.listed_at').select('a.user_id', 'c.id', 'c.listed_at').catch(() => []) : [];
      const apps = rows.length ? await knex()('cb_campaign_applications_campaign_lnk').whereIn('campaign_id', rows.map((r) => r.id)).distinct('campaign_id').catch(() => []) : [];
      const withApp = new Set(apps.map((a) => a.campaign_id));
      derived = { label: 'campaign_received_application', source: 'database', users: new Set(rows.filter((r) => withApp.has(r.id)).map((r) => r.user_id)).size };
    }
    return {
      ...(await meta(F, { partial_data: true })),
      preset, windowDays, cohortSize: counts[0], pending, anonymousPartial: Boolean(def.anonymous),
      steps: steps.map((s, i) => ({
        event: s, users: counts[i], instrumented: C.EVENTS[s]?.instrumented !== false,
        stepConversion: i === 0 ? null : pct(counts[i], counts[i - 1]), dropOff: i === 0 ? null : counts[i - 1] - counts[i],
        medianSecondsFromPrevious: i === 0 ? null : median(gaps[i]),
      })),
      overallConversion: pct(counts[counts.length - 1], counts[0]),
      derived,
    };
  }

  // ---------------------------------------------------------------- retention
  async function retention(q = {}) {
    const F = await prepared(q);
    const signups = await signupRows(F);
    const activatedOnly = q.activatedOnly === 'true';
    const ids = signups.map((s) => String(s.id));
    let eligible = signups;
    if (activatedOnly && ids.length) {
      const fv = await firstValue(F, ids, F.fromTs, new Date(F.toTs.getTime() + 7 * T.DAY));
      eligible = signups.filter((s) => fv.has(String(s.id)) && fv.get(String(s.id)) - new Date(s.created_at).getTime() <= 7 * T.DAY);
    }
    const cohortDay = new Map(eligible.map((s) => [String(s.id), T.dateIn(new Date(s.created_at).getTime(), F.tz)]));
    const activeRows = cohortDay.size ? await knex()(EV).whereIn('actor_id', [...cohortDay.keys()]).where('meaningful', true)
      .where('occurred_at', '>=', F.fromTs).where('occurred_at', '<', new Date(F.toTs.getTime() + 31 * T.DAY))
      .modify((w) => { if (F.environment) w.where('environment', F.environment); })
      .select('actor_id', knex().raw(`${T.dayExpr('occurred_at')} as d`, [T.PROC_TZ, F.tz])).groupByRaw('1, 2') : [];
    const activeDays = new Map();
    for (const r of activeRows) {
      const k = String(r.actor_id);
      if (!activeDays.has(k)) activeDays.set(k, new Set());
      activeDays.get(k).add(String(r.d));
    }
    const DAYS = [1, 7, 14, 30];
    const cov = await coverageStart();
    const covDay = cov ? T.dateIn(Date.parse(cov), F.tz) : null;
    const byDay = new Map();
    for (const [k, d] of cohortDay) { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(k); }
    const cohorts = [];
    const tot = Object.fromEntries(DAYS.map((n) => [`d${n}`, { retained: 0, eligible: 0 }]));
    const weekly = [1, 2, 3, 4].map(() => ({ retained: 0, eligible: 0 }));
    for (const [d, members] of [...byDay.entries()].sort()) {
      const row = { date: d, size: members.length, partialCoverage: !covDay || d < covDay };
      if (row.partialCoverage) {
        // Signed up before instrumentation: activity is unknown, never "not retained".
        for (const n of DAYS) row[`d${n}`] = { status: 'no_coverage' };
        cohorts.push(row);
        continue;
      }
      for (const n of DAYS) {
        const target = T.addDays(d, n);
        if (target >= F.today) { row[`d${n}`] = { status: 'pending' }; continue; } // day N not complete yet
        const kept = members.filter((m) => activeDays.get(m)?.has(target)).length;
        row[`d${n}`] = { retained: kept, rate: pct(kept, members.length) };
        tot[`d${n}`].retained += kept;
        tot[`d${n}`].eligible += members.length;
      }
      for (let w = 1; w <= 4; w += 1) {
        const start = T.addDays(d, 7 * w);
        if (T.addDays(start, 7) > F.today) continue;
        const kept = members.filter((m) => [...(activeDays.get(m) ?? [])].some((x) => x >= start && x < T.addDays(start, 7))).length;
        weekly[w - 1].retained += kept;
        weekly[w - 1].eligible += members.length;
      }
      cohorts.push(row);
    }
    const totals = Object.fromEntries(DAYS.map((n) => [`d${n}`, tot[`d${n}`].eligible ? { ...tot[`d${n}`], rate: pct(tot[`d${n}`].retained, tot[`d${n}`].eligible) } : { status: 'pending' }]));
    // Returning users: meaningful-active in range with meaningful activity before the range.
    const inRange = await (events(F, { meaningful: true, signedIn: true })).distinct('e.actor_id').pluck('e.actor_id');
    const before = inRange.length ? await knex()(EV).whereIn('actor_id', inRange).where('meaningful', true).where('occurred_at', '<', F.fromTs).distinct('actor_id').pluck('actor_id') : [];
    return {
      ...(await meta(F)), activatedOnly, cohorts, totals,
      weekly: weekly.map((w, i) => ({ week: i + 1, ...w, rate: w.eligible ? pct(w.retained, w.eligible) : null })),
      returningUsers: before.length, activeUsers: inRange.length,
    };
  }

  // ---------------------------------------------------------------- features
  async function features(q = {}) {
    const F = await prepared(q);
    const eligible = await distinct(events({ ...F, feature: null }, { meaningful: true, signedIn: true }));
    const rows = await (events({ ...F, feature: null }, { meaningful: true, signedIn: true })).groupBy('e.feature').select('e.feature')
      .countDistinct('e.actor_id as users').count('* as actions').min('e.occurred_at as first').max('e.occurred_at as last');
    const repeat = await (events({ ...F, feature: null }, { meaningful: true, signedIn: true }))
      .select('e.feature', 'e.actor_id').select(knex().raw(`count(distinct ${T.dayExpr('e.occurred_at')}) as days`, [T.PROC_TZ, F.tz])).groupBy('e.feature', 'e.actor_id');
    const roles = await (events({ ...F, feature: null }, { meaningful: true, signedIn: true })).groupBy('e.feature', 'e.role_snapshot').select('e.feature', 'e.role_snapshot as role').countDistinct('e.actor_id as users');
    const R = new Map(rows.map((r) => [r.feature, r]));
    return {
      ...(await meta(F)), eligibleActiveUsers: eligible,
      items: C.FEATURES.filter((f) => !['navigation', 'reliability', 'account'].includes(f)).map((f) => {
        const r = R.get(f);
        const users = num(r?.users);
        const instrumented = Object.entries(C.EVENTS).some(([, d]) => d.feature === f && d.meaningful && d.instrumented !== false);
        return {
          feature: f, instrumented, users, actions: num(r?.actions), adoption: pct(users, eligible), actionsPerUser: users ? Math.round((num(r?.actions) / users) * 10) / 10 : null,
          repeatUsers: repeat.filter((x) => x.feature === f && num(x.days) >= 2).length,
          firstAt: r?.first ? new Date(r.first).toISOString() : null, lastAt: r?.last ? new Date(r.last).toISOString() : null,
          roles: roles.filter((x) => x.feature === f).map((x) => ({ role: x.role || 'none', users: num(x.users) })),
        };
      }),
    };
  }

  // ---------------------------------------------------------------- campboard (database)
  async function campboard(q = {}) {
    const F = await prepared(q);
    const k = knex();
    const published = await k('cb_campaigns').whereNotNull('listed_at').where('listed_at', '>=', F.fromTs).where('listed_at', '<', F.toTs).select('id', 'listed_at').catch(() => []);
    const apps = await k('cb_campaign_applications as a').join('cb_campaign_applications_campaign_lnk as l', 'l.campaign_application_id', 'a.id')
      .leftJoin('cb_campaign_applications_profile_lnk as p', 'p.campaign_application_id', 'a.id')
      .where('a.submitted_at', '>=', F.fromTs).where('a.submitted_at', '<', F.toTs).select('a.id', 'a.submitted_at', 'l.campaign_id', 'p.creator_profile_id').catch(() => []);
    const ids = published.map((c) => c.id);
    const firstApp = ids.length ? await k('cb_campaign_applications as a').join('cb_campaign_applications_campaign_lnk as l', 'l.campaign_application_id', 'a.id')
      .whereIn('l.campaign_id', ids).groupBy('l.campaign_id').select('l.campaign_id').min('a.submitted_at as t').catch(() => []) : [];
    const FA = new Map(firstApp.map((r) => [r.campaign_id, new Date(r.t).getTime()]));
    const activeCreators = num((await k('cb_creator_profiles').where('status', 'ACTIVE').count('* as n').first().catch(() => null))?.n);
    return {
      ...(await meta(F)), source: 'database',
      publishedCampaigns: published.length,
      campaignsWithApplications: published.filter((c) => FA.has(c.id)).length,
      campaignsWithoutApplicants: published.filter((c) => !FA.has(c.id)).length,
      applications: apps.length,
      uniqueApplicants: new Set(apps.map((a) => a.creator_profile_id).filter(Boolean)).size,
      activeCreatorProfiles: activeCreators,
      medianHoursToFirstApplication: (() => { const m = median(published.filter((c) => FA.has(c.id)).map((c) => (FA.get(c.id) - new Date(c.listed_at).getTime()) / 3600_000)); return m === null ? null : Math.round(m * 10) / 10; })(),
    };
  }

  // ---------------------------------------------------------------- errors & health
  async function errorsSummary(F) {
    const rows = await (events(F, { names: ['client_error', 'business_action_failed', 'post_publish_failed', 'form_validation_failed'] }))
      .select('e.event_name', 'e.feature', knex().raw("coalesce(e.properties->>'error_code', e.properties->>'field_key', 'unknown') as code"))
      .select(knex().raw("coalesce(e.properties->>'operation_key', e.properties->>'form_key', e.properties->>'route_key', '') as op"))
      .count('* as n').countDistinct('e.actor_id as users').min('e.occurred_at as first').max('e.occurred_at as last').groupByRaw('1, 2, 3, 4').orderBy('n', 'desc').limit(50);
    return rows.map((r) => ({ event: r.event_name, feature: r.feature, code: String(r.code).slice(0, 60), operation: String(r.op).slice(0, 80), count: num(r.n), users: num(r.users), firstAt: new Date(r.first).toISOString(), lastAt: new Date(r.last).toISOString() }));
  }

  async function health(q = {}, { rejections = {}, flags = {} } = {}) {
    const F = await prepared(q);
    const k = knex();
    const day = new Date(Date.now() - T.DAY);
    const bySource = await k(EV).where('received_at', '>=', day).groupBy('source').select('source').count('* as n');
    const last = await k(EV).max('received_at as t').first();
    const lag = await k(EV).where('received_at', '>=', new Date(Date.now() - 3600_000)).where('source', 'client')
      .select(k.raw('percentile_cont(0.95) within group (order by extract(epoch from (received_at - occurred_at))) as p95')).first().catch(() => null);
    const lastSeen = await k(EV).groupBy('event_name').select('event_name').max('received_at as t').count('* as n');
    const LS = new Map(lastSeen.map((r) => [r.event_name, r]));
    const rollup = await k('analytics_daily_rollups').max('computed_at as t').first().catch(() => null);
    const outbox = await k('platform_domain_outbox').where('type', 'product.activity').groupBy('status').select('status').count('* as n').catch(() => []);
    const failedReceipts = num((await k('platform_consumer_receipts').where({ consumer_key: 'analytics.events', status: 'FAILED' }).count('* as n').first().catch(() => null))?.n);
    // Error rate where attempts are instrumented: post publish attempts.
    const pubTry = await (events(F, { names: ['post_published', 'post_publish_failed'] })).groupBy('e.event_name').select('e.event_name').count('* as n');
    const P = Object.fromEntries(pubTry.map((r) => [r.event_name, num(r.n)]));
    const attempts = (P.post_published ?? 0) + (P.post_publish_failed ?? 0);
    return {
      ...(await meta(F)), flags,
      ingestion: {
        last24h: Object.fromEntries(bySource.map((r) => [r.source, num(r.n)])), lastReceivedAt: last?.t ? new Date(last.t).toISOString() : null,
        clientLagP95Seconds: lag?.p95 != null ? Math.round(num(lag.p95)) : null, rejectedSinceStart: rejections,
      },
      queue: { ...Object.fromEntries(outbox.map((r) => [String(r.status).toLowerCase(), num(r.n)])), failedReceipts },
      aggregation: { lastRollupAt: rollup?.t ? new Date(rollup.t).toISOString() : null },
      errors: await errorsSummary(F),
      publishFailureRate: { failed: P.post_publish_failed ?? 0, attempts, rate: pct(P.post_publish_failed ?? 0, attempts) },
      catalog: Object.entries(C.EVENTS).map(([name, d]) => ({
        event: name, source: d.source, feature: d.feature, meaningful: Boolean(d.meaningful), instrumented: d.instrumented !== false, note: d.note ?? null,
        lastSeenAt: LS.get(name)?.t ? new Date(LS.get(name).t).toISOString() : null, total: num(LS.get(name)?.n),
      })),
    };
  }

  return { filters, overview, feed, users, timeline, funnels, retention, features, campboard, health, internalIds, coverageStart, errorsSummary };
}

module.exports = { createQueries, MAX_RANGE_DAYS, brandRef };
