'use strict';

/**
 * TikTok sandbox access (TIKTOK_SANDBOX=true).
 *
 * A TikTok app in Sandbox only lets "target users" sign in: TikTok accounts someone added by hand
 * in the TikTok developer portal (Sandbox → Target users). There is no API for that, so:
 *   1. a brand owner/admin sends their TikTok username from Brand → Channels;
 *   2. staff add it in the developer portal, then mark the request ADDED in the staff console
 *      (TikTok access), optionally with a note for the customer;
 *   3. the brand is told (notification) and Connect with TikTok unlocks for that brand.
 * Staff can also REJECT a request, or mark an added account REMOVED after taking it off the list
 * (target-user slots are limited). One live request (PENDING or ADDED) per brand.
 * With the flag off nothing here gates anything.
 */
const crypto = require('node:crypto');
const tiktok = require('./tiktok');

const T = 'tiktok_access_requests';
const AUDIT = 'api::platform.admin-audit';
const PERMISSION = 'platform.integrations.manage';
const STATUSES = ['PENDING', 'ADDED', 'REJECTED', 'CANCELLED', 'REMOVED'];
const LIVE = ['PENDING', 'ADDED'];
const ACTIONS = { add: { from: ['PENDING'], to: 'ADDED' }, reject: { from: ['PENDING'], to: 'REJECTED' }, remove: { from: ['ADDED'], to: 'REMOVED' } };

class AccessError extends Error {
  constructor(status, code, message, fieldErrors) { super(message); this.status = status; this.code = code; this.fieldErrors = fieldErrors; }
}
const fail = (status, code, message, fieldErrors) => { throw new AccessError(status, code, message, fieldErrors); };
const num = (v) => Number(v ?? 0);
const iso = (d) => (d ? new Date(d).toISOString() : null);
const clean = (v, max) => {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
  return s || null;
};

/**
 * "@name", "name" or a profile link (tiktok.com/@name?…) → "name"; null when it can't be a
 * TikTok username (letters, digits, "_" and "."; 2–24 characters; not ending with ".").
 */
function normalizeUsername(input) {
  let s = String(input ?? '').trim();
  const link = s.match(/tiktok\.com\/@([^/?#\s]+)/i);
  if (link) s = link[1];
  s = s.replace(/^@+/, '').trim();
  return /^[A-Za-z0-9_.]{2,24}$/.test(s) && !s.endsWith('.') ? s.toLowerCase() : null;
}

const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 10_000) hits.clear();
  return list.length > max;
}

function createTiktokAccess(strapi) {
  const knex = (trx) => (trx ?? strapi.db.connection);
  const fact = (input) => require('../../platform/facts').fact(strapi, input);

  async function people(ids) {
    const want = [...new Set(ids.filter(Boolean).map(Number))];
    if (!want.length) return new Map();
    const rows = await knex()('up_users').whereIn('id', want).select('id', 'name', 'username', 'email');
    return new Map(rows.map((u) => [u.id, u]));
  }

  /** What the brand sees (no staff identity). */
  const view = (r, who) => (r ? {
    id: String(r.id), status: r.status, username: r.tiktok_username, note: r.note ?? null, staffNote: r.staff_note ?? null,
    requestedBy: who ? (who.name || who.username || null) : null, createdAt: iso(r.created_at), decidedAt: iso(r.decided_at), version: num(r.version),
  } : null);

  const latest = (brandId, trx) => knex(trx)(T).where({ brand_id: brandId }).whereNot('status', 'CANCELLED').orderBy('created_at', 'desc').first();

  /** The brand's current request (latest that wasn't cancelled), for Brand → Channels. */
  async function forBrand(brandDocId) {
    const r = await latest(brandDocId);
    if (!r) return null;
    return view(r, (await people([r.requested_by])).get(num(r.requested_by)));
  }

  /** May this brand start TikTok sign-in? Always, unless the app is in sandbox and nobody added their account yet. */
  async function allowed(brandDocId) {
    if (!tiktok.sandbox()) return true;
    return !!(await knex()(T).where({ brand_id: brandDocId, status: 'ADDED' }).first('id'));
  }

  async function request(brand, user, input = {}) {
    if (!tiktok.sandbox()) fail(409, 'NOT_NEEDED', 'TikTok sign-in is open to everyone: connect directly');
    const username = normalizeUsername(input.username);
    if (!username) fail(400, 'INVALID_INPUT', 'Enter your TikTok username, e.g. @yourname', { username: 'invalid' });
    if (limited(`tt-access:${user.id}`, 10, 3600_000)) fail(429, 'RATE_LIMITED', 'Too many requests. Try again later.');
    const at = new Date();
    try {
      return await strapi.db.transaction(async ({ trx }) => {
        const live = await knex(trx)(T).where({ brand_id: brand.documentId }).whereIn('status', LIVE).forUpdate().first();
        if (live) fail(409, 'ALREADY_REQUESTED', live.status === 'ADDED' ? 'This brand already has TikTok access' : 'A request is already waiting', { username: 'already' });
        const [row] = await knex(trx)(T).insert({
          document_id: crypto.randomBytes(12).toString('hex'), brand_id: brand.documentId, requested_by: num(user.id), tiktok_username: username,
          note: clean(input.note, 500), status: 'PENDING', version: 1, created_at: at, updated_at: at, published_at: at,
        }).returning('*');
        await fact({
          type: 'social.tiktok_access.requested', aggregateType: 'tiktok_access_request', aggregateId: String(row.id), aggregateVersion: 1,
          actorUserId: num(user.id), brandId: brand.documentId, data: { requestId: String(row.id) },
        });
        return view(row, user);
      });
    } catch (e) {
      // Two people of one brand pressed at once: the unique live index lets one through.
      if (e?.code === '23505') fail(409, 'ALREADY_REQUESTED', 'A request is already waiting', { username: 'already' });
      throw e;
    }
  }

  /** The brand withdraws a request that's still waiting. */
  async function cancel(brand) {
    const at = new Date();
    const n = await knex()(T).where({ brand_id: brand.documentId, status: 'PENDING' }).update({ status: 'CANCELLED', updated_at: at, version: knex().raw('version + 1') });
    if (!n) fail(409, 'STATE_CHANGED', 'There is no waiting request to cancel');
    return forBrand(brand.documentId);
  }

  // ------------------------------------------------------------------ staff
  async function list(query = {}) {
    const status = STATUSES.includes(String(query.status)) ? String(query.status) : 'PENDING';
    const rows = await knex()(T).where({ status }).orderBy('created_at', status === 'PENDING' ? 'asc' : 'desc').limit(200);
    const brandIds = [...new Set(rows.map((r) => r.brand_id))];
    const brands = brandIds.length ? await knex()('brands').whereIn('document_id', brandIds).select('document_id', 'name', 'color') : [];
    const brandOf = new Map(brands.map((b) => [b.document_id, b]));
    const who = await people(rows.flatMap((r) => [r.requested_by, r.decided_by]));
    const person = (id) => { const u = who.get(num(id)); return u ? { id: String(u.id), name: u.name || u.username || null, email: u.email } : null; };
    const counts = Object.fromEntries((await knex()(T).select('status').count('* as n').groupBy('status')).map((r) => [r.status, num(r.n)]));
    return {
      sandbox: tiktok.sandbox(),
      counts: Object.fromEntries(STATUSES.map((s) => [s, counts[s] ?? 0])),
      items: rows.map((r) => ({
        id: String(r.id), status: r.status, username: r.tiktok_username, note: r.note ?? null, staffNote: r.staff_note ?? null,
        brand: { id: r.brand_id, name: brandOf.get(r.brand_id)?.name ?? '—', color: brandOf.get(r.brand_id)?.color ?? null },
        requestedBy: person(r.requested_by), decidedBy: person(r.decided_by), createdAt: iso(r.created_at), decidedAt: iso(r.decided_at), version: num(r.version),
      })),
    };
  }

  /** add | reject | remove, with an optional note the customer sees. */
  async function decide(who, id, input = {}, meta = {}) {
    if (!/^\d{1,12}$/.test(String(id))) fail(404, 'NOT_FOUND', 'Request not found');
    const step = ACTIONS[String(input.action)];
    if (!step) fail(400, 'INVALID_INPUT', 'Unknown action', { action: 'invalid' });
    const staffNote = clean(input.note, 500);
    if (String(input.action) === 'reject' && !staffNote) fail(400, 'INVALID_INPUT', 'Tell the customer why', { note: 'required' });
    const at = new Date();
    const out = await strapi.db.transaction(async ({ trx }) => {
      const r = await knex(trx)(T).where({ id: Number(id) }).forUpdate().first();
      if (!r) fail(404, 'NOT_FOUND', 'Request not found');
      if (input.expectedVersion !== undefined && num(input.expectedVersion) !== num(r.version)) fail(409, 'STALE', 'Someone else changed this request. Reload.');
      if (!step.from.includes(r.status)) fail(409, 'INVALID_TRANSITION', 'Not possible in the current state');
      const version = num(r.version) + 1;
      await knex(trx)(T).where({ id: r.id }).update({ status: step.to, staff_note: staffNote, decided_at: at, decided_by: num(who.user.id), updated_at: at, version });
      const result = { id: String(r.id), status: step.to, version };
      await strapi.documents(AUDIT).create({ data: {
        actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, permission: PERMISSION, occurredAt: at.toISOString(),
        requestId: meta.requestId ?? null, idempotencyKey: meta.idempotencyKey ?? null,
        action: `tiktok.access.${step.to.toLowerCase()}`, targetType: 'tiktok_access_request', targetId: String(r.id),
        reasonCode: `TIKTOK_${step.to}`, reason: staffNote ?? `TikTok @${r.tiktok_username} ${step.to.toLowerCase()} for brand ${r.brand_id}`,
        sanitizedDiff: { status: [r.status, step.to] }, result,
      } });
      await fact({
        type: 'social.tiktok_access.decided', aggregateType: 'tiktok_access_request', aggregateId: String(r.id), aggregateVersion: version,
        actorUserId: num(who.user.id), brandId: r.brand_id, data: { requestId: String(r.id), status: step.to },
      });
      return result;
    });
    return out;
  }

  /** For notifications: the request row and its brand name. */
  async function noticeContext(id) {
    if (!/^\d{1,12}$/.test(String(id))) return null;
    const r = await knex()(T).where({ id: Number(id) }).first();
    if (!r) return null;
    const b = await knex()('brands').where({ document_id: r.brand_id }).first('name');
    return { request: r, brandName: b?.name ?? '' };
  }

  return { forBrand, allowed, request, cancel, list, decide, noticeContext };
}

/**
 * Emails the staff who can act on it (active staff whose role has platform.integrations.manage)
 * when a brand sends a request. Runs from the outbox (at-least-once, outside the request), and
 * staff_notified_at keeps a retry from emailing twice. Mail off → logged only.
 */
const staffMail = {
  key: 'tiktok.access.staff-mail',
  types: ['social.tiktok_access.requested'],
  async handle(event, { strapi }) {
    const knex = strapi.db.connection;
    const id = Number(event.data?.requestId);
    if (!Number.isInteger(id)) return;
    const r = await knex(T).where({ id }).first();
    if (!r || r.status !== 'PENDING' || r.staff_notified_at) return;
    const mail = require('../mail');
    if (!mail.ready()) {
      strapi.log.info(`[tiktok-access] new request #${id} (@${r.tiktok_username}); email off, staff see it in the console`);
      return;
    }
    const perms = require('../../platform/permissions');
    const staff = (await strapi.documents('api::platform.platform-staff').findMany({ filters: { status: 'ACTIVE' }, fields: ['userKey', 'roleKey'], limit: 200 }))
      .filter((s) => perms.roleHas(s.roleKey, PERMISSION)).map((s) => Number(s.userKey)).filter(Number.isInteger);
    if (!staff.length) { strapi.log.warn(`[tiktok-access] request #${id}: no active staff can handle TikTok access`); return; }
    const [users, requester, brand] = await Promise.all([
      knex('up_users').whereIn('id', staff).where({ blocked: false }).select('id', 'email', 'name', 'locale'),
      knex('up_users').where({ id: r.requested_by }).first('name', 'username', 'email'),
      knex('brands').where({ document_id: r.brand_id }).first('name'),
    ]);
    let sent = 0;
    for (const u of users.filter((x) => x.email)) {
      const ok = await mail.sendTemplate(strapi, 'tiktokAccessRequested', u.email, {
        locale: u.locale, name: u.name || null, brandName: brand?.name ?? r.brand_id, username: r.tiktok_username,
        requesterName: requester?.name || requester?.username || null, requesterEmail: requester?.email ?? null, note: r.note ?? null, requestedAt: r.created_at,
      }, { tags: ['staff-tiktok-access'] });
      if (ok) sent += 1;
    }
    // Delivered to at least one person: don't email again on a retry. None went out: let the outbox retry.
    if (!sent) throw new Error(`could not email staff about TikTok request #${id}`);
    await knex(T).where({ id }).update({ staff_notified_at: new Date() });
  },
};

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[tiktok-access] ${sql.slice(0, 70)}…: ${e.message}`));
  await run("create unique index if not exists tiktok_access_live_uq on tiktok_access_requests (brand_id) where status in ('PENDING', 'ADDED')");
  await run('create index if not exists tiktok_access_status_idx on tiktok_access_requests (status, created_at)');
}

module.exports = { createTiktokAccess, guards, staffMail, normalizeUsername, AccessError, PERMISSION, STATUSES };
