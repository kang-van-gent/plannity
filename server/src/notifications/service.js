'use strict';

/**
 * Notification inbox (03-notifications.md §2, §5, §7). The inbox is user-scoped: every read
 * and write filters on the caller's own id; an id that is not theirs is simply "not found".
 *
 *  - create(): one notice per (userId, semanticKey). Replays and duplicate facts are no-ops.
 *  - list(): stable id cursor, newest first. Links come from the shared resolver at READ time:
 *    if the person lost access, the row shows a generic text and no link (no stale names).
 *  - read-all uses a cutoff id, so notices that arrive meanwhile stay unread.
 */
const C = require('./catalog');
const { resolveResourceLink } = require('../platform/links');

const N = 'api::notification.notification';
const PREF = 'api::notification.notification-preference';
const PAGE = 20;

class NotificationError extends Error {
  constructor(status, code, message, fieldErrors) { super(message); Object.assign(this, { status, code, fieldErrors }); }
}
const fail = (status, code, message, fieldErrors) => { throw new NotificationError(status, code, message, fieldErrors); };

function createNotifications(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const knex = () => strapi.db.connection;
  const gateway = () => require('./gateway');

  // ------------------------------------------------------------------ preferences
  const prefRow = (userId) => docs(PREF).findFirst({ filters: { userId: String(userId) } });
  async function preferences(user) {
    return C.effective(await prefRow(user.id));
  }
  async function updatePreferences(user, input = {}) {
    const row = await prefRow(user.id);
    if (input.version !== undefined && Number(input.version) !== Number(row?.version ?? 0)) fail(409, 'VERSION_CONFLICT', 'Your settings changed in another tab. Reload and try again.');
    const { data, fieldErrors } = C.normalizePatch(input, row);
    if (Object.keys(fieldErrors).length) fail(400, 'INVALID_INPUT', 'Check the highlighted settings', fieldErrors);
    if (row) await docs(PREF).update({ documentId: row.documentId, data: { ...data, version: Number(row.version ?? 1) + 1 } });
    else await docs(PREF).create({ data: { userId: String(user.id), ...data, version: 1 } });
    return preferences(user);
  }

  // ------------------------------------------------------------------ create (consumers and reminders only; no client endpoint)
  /**
   * Persists notices in the CURRENT transaction. Returns the user ids that got a new notice
   * (the caller sends realtime hints after commit).
   */
  async function create(notices, { sourceEventId = null } = {}) {
    const prefs = new Map();
    const touched = new Set();
    for (const n of notices) {
      const userId = String(n.userId);
      if (!C.CATEGORIES.includes(n.category)) continue;
      if (!prefs.has(userId)) prefs.set(userId, C.effective(await prefRow(userId)));
      if (!C.wantsInApp(prefs.get(userId), n.category, n.essential)) continue;
      const userSemanticKey = `${userId}:${n.semanticKey}`.slice(0, 250);
      if (await docs(N).findFirst({ filters: { userSemanticKey }, fields: ['id'] })) continue; // replay / duplicate fact
      const user = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { id: Number(userId) }, select: ['id', 'blocked'] });
      if (!user || user.blocked) continue;
      await docs(N).create({ data: {
        userId, category: n.category, templateKey: String(n.templateKey).slice(0, 80), templateVersion: 1, sourceEventId,
        semanticKey: String(n.semanticKey).slice(0, 200), userSemanticKey,
        resourceType: n.resource?.type ?? null, resourceId: n.resource?.id ? String(n.resource.id) : null,
        brandId: n.brandId ?? null, safeParams: C.safeParams(n.params), priority: n.priority ?? 'NORMAL', essential: Boolean(n.essential), groupKey: n.groupKey ?? null,
      } });
      touched.add(userId);
    }
    return [...touched];
  }

  /** After commit: tell open tabs to refetch. Payload is a hint only, never content. */
  function hint(userIds) {
    for (const id of userIds) {
      gateway().publish(id, { type: 'notification.changed' });
      gateway().publish(id, { type: 'notification.unread.changed' });
    }
  }

  // ------------------------------------------------------------------ read side
  const brandCache = new Map();
  async function brandName(id) {
    if (!id) return null;
    if (!brandCache.has(id)) brandCache.set(id, (await docs('api::brand.brand').findOne({ documentId: id, fields: ['name'] }))?.name ?? null);
    return brandCache.get(id);
  }

  async function view(row, user) {
    const resource = row.resourceType && row.resourceId ? { type: row.resourceType, id: row.resourceId } : null;
    const link = resource ? await resolveResourceLink(strapi, user, resource) : null;
    const accessible = !resource || Boolean(link);
    return {
      id: row.documentId, seq: row.id, category: row.category, templateKey: row.templateKey,
      // Lost access: generic text, no names from that resource.
      params: accessible ? (row.safeParams ?? {}) : {},
      accessible, link, priority: row.priority, essential: Boolean(row.essential), groupKey: row.groupKey ?? null,
      brand: accessible && row.brandId ? { id: row.brandId, name: await brandName(row.brandId) } : null,
      createdAt: row.createdAt, readAt: row.readAt ?? null,
    };
  }

  async function list(user, q = {}) {
    const filters = { userId: String(user.id), hiddenAt: { $null: true } };
    if (q.category) {
      if (!C.CATEGORIES.includes(q.category)) fail(400, 'INVALID_INPUT', 'Unknown category', { category: 'invalid' });
      filters.category = q.category;
    }
    if (q.brandId) filters.brandId = String(q.brandId).slice(0, 80);
    if (q.unread === 'true' || q.unread === true) filters.readAt = { $null: true };
    if (q.cursor) {
      const c = Number(q.cursor);
      if (!Number.isInteger(c) || c < 1) fail(400, 'INVALID_INPUT', 'Bad cursor', { cursor: 'invalid' });
      filters.id = { $lt: c };
    }
    const limit = Math.min(50, Math.max(1, Number(q.limit) || PAGE));
    const rows = await docs(N).findMany({ filters, sort: [{ id: 'desc' }], limit: limit + 1 });
    const page = rows.slice(0, limit);
    const items = [];
    for (const r of page) items.push(await view(r, user));
    return { items, nextCursor: rows.length > limit ? String(page[page.length - 1].id) : null, cutoff: await cutoff(user) };
  }

  /** Highest notice id the person has right now: read-all up to here never touches later arrivals. */
  async function cutoff(user) {
    const r = await docs(N).findFirst({ filters: { userId: String(user.id) }, sort: [{ id: 'desc' }], fields: ['id'] });
    return r?.id ?? 0;
  }

  /** Indexed, bounded count (partial unread index). */
  async function unreadCount(user) {
    const rows = await knex().raw(
      'select count(*)::int as n from (select 1 from ntf_notifications where user_id = ? and read_at is null and hidden_at is null limit ?) x',
      [String(user.id), C.UNREAD_CAP + 1],
    );
    const n = Number((rows.rows ?? rows)[0]?.n ?? 0);
    return { count: Math.min(n, C.UNREAD_CAP), capped: n > C.UNREAD_CAP, cutoff: await cutoff(user) };
  }

  async function markRead(user, id) {
    const row = await docs(N).findFirst({ filters: { documentId: String(id), userId: String(user.id) } });
    if (!row) fail(404, 'NOT_FOUND', 'Notification not found');
    if (!row.readAt) {
      await docs(N).update({ documentId: row.documentId, data: { readAt: new Date().toISOString() } });
      hint([String(user.id)]);
    }
    return view({ ...row, readAt: row.readAt ?? new Date().toISOString() }, user);
  }

  /** Marks everything (or one group) read up to `cutoff`. Later notices stay unread. */
  async function readAll(user, input = {}) {
    const max = input.cutoff !== undefined ? Number(input.cutoff) : await cutoff(user);
    if (!Number.isInteger(max) || max < 0) fail(400, 'INVALID_INPUT', 'Bad cutoff', { cutoff: 'invalid' });
    const q = knex()('ntf_notifications').where({ user_id: String(user.id) }).whereNull('read_at').andWhere('id', '<=', max);
    if (input.groupKey) q.andWhere('group_key', String(input.groupKey).slice(0, 160));
    if (input.category && C.CATEGORIES.includes(input.category)) q.andWhere('category', input.category);
    const updated = await q.update({ read_at: new Date() });
    if (updated) hint([String(user.id)]);
    return { updated, cutoff: max };
  }

  // ------------------------------------------------------------------ retention
  /** Read routine notices go after N days; essential unread ones are kept up to a year. */
  async function retention() {
    const days = Math.max(7, Number(process.env.NOTIFICATION_RETENTION_DAYS) || 90);
    const routine = new Date(Date.now() - days * 864e5);
    const hardCap = new Date(Date.now() - 365 * 864e5);
    const del = async (where, args) => (await knex().raw(`delete from ntf_notifications where id in (select id from ntf_notifications where ${where} limit 5000)`, args)).rowCount ?? 0;
    return (await del('read_at is not null and created_at < ?', [routine])) + (await del('created_at < ?', [hardCap]));
  }

  /** Account deletion: the person's notices and preferences go with them. */
  async function forgetUser(userId) {
    await knex()('ntf_notifications').where({ user_id: String(userId) }).del();
    await knex()('ntf_preferences').where({ user_id: String(userId) }).del();
  }

  return { create, hint, list, unreadCount, markRead, readAll, preferences, updatePreferences, retention, forgetUser, cutoff };
}

module.exports = { createNotifications, NotificationError, N, PREF };
