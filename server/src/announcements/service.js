'use strict';

/**
 * Announcement board (spec §6).
 *
 * States: DRAFT → SCHEDULED → PUBLISHED → ARCHIVED; DRAFT → PUBLISHED → EXPIRED;
 * SCHEDULED → DRAFT (cancel). Every transition is a conditional update on (status, rowVersion),
 * so two workers or two staff members can never publish twice. Expiry is also enforced on read.
 *
 * Audience: ALL (current and future users), ROLES (evaluated at read time from current roles,
 * OR within the list), USERS (explicit ids fixed at publication; needs platform.users.read).
 * Recipient lists are never returned to users.
 *
 * Content: title/summary plain text; body is Markdown with HTML stripped and only http(s) or
 * in-app links. CTA: an in-app /app/… path or an https:// URL. The app renders without v-html.
 */
const { AdminError } = require('../platform/admin');
const { flag } = require('../platform/capabilities');
const ingest = require('../analytics/ingest');

const A = 'api::announcement.announcement';
const S = 'api::announcement.announcement-user-state';
const AUDIT = 'api::platform.admin-audit';

const CATEGORIES = ['feature', 'maintenance', 'service', 'tip', 'event', 'policy', 'general'];
const PRIORITIES = ['normal', 'important', 'critical'];
const PLACEMENTS = ['board', 'banner', 'inbox'];
const ROLES = ['creator', 'brand_owner', 'team_member', 'none'];
const AUDIENCES = ['ALL', 'ROLES', 'USERS'];
const MAX_USERS = 500;

class AnnouncementError extends AdminError {}
const fail = (status, code, message, fieldErrors) => { throw new AnnouncementError(status, code, message, fieldErrors); };
const nowISO = () => new Date().toISOString();
const arr = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return []; } })() : []);

// ------------------------------------------------------------------ sanitizing
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const dropBlocks = (s) => s.replace(/<(script|style|iframe|object|embed)\b[\s\S]*?<\/\1\s*>/gi, '');
const plain = (v, max) => dropBlocks(String(v ?? '')).replace(CONTROL, '').replace(/<[^>]*>/g, '').trim().slice(0, max);
const INTERNAL = /^\/app(?:\/[A-Za-z0-9_\-./]*)?(?:\?[A-Za-z0-9_\-=&%.]*)?$/;
function safeUrl(u) {
  const s = String(u ?? '').trim();
  if (!s) return null;
  if (INTERNAL.test(s) && !s.includes('//') && !s.includes('..')) return s;
  try {
    const url = new URL(s);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.toString();
  } catch { /* not a URL */ }
  return false;
}
/** Markdown body: strips HTML; every [text](url) must be a safe link. Returns { body, error }. */
function sanitizeBody(v) {
  const body = dropBlocks(String(v ?? '')).replace(CONTROL, '').replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim().slice(0, 10000);
  for (const m of body.matchAll(/\]\(([^)\s]*)\)/g)) if (safeUrl(m[1]) === false) return { error: 'unsafe_link' };
  if (/\b(?:javascript|data|vbscript):/i.test(body)) return { error: 'unsafe_link' };
  return { body };
}

/** Validates composer input → { data, fieldErrors }. `partial` for PATCH. */
function validate(input = {}, { partial = false } = {}) {
  const fe = {};
  const data = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  if (!partial || has('title')) { data.title = plain(input.title, 140); if (data.title.length < 3) fe.title = 'required'; }
  if (!partial || has('summary')) data.summary = plain(input.summary, 300) || null;
  if (!partial || has('body')) { const b = sanitizeBody(input.body); if (b.error) fe.body = b.error; else data.body = b.body || null; }
  if (!partial || has('category')) { data.category = CATEGORIES.includes(input.category) ? input.category : partial ? (fe.category = 'invalid', undefined) : 'general'; }
  if (!partial || has('priority')) { data.priority = PRIORITIES.includes(input.priority) ? input.priority : partial ? (fe.priority = 'invalid', undefined) : 'normal'; }
  if (!partial || has('pinned')) data.pinned = Boolean(input.pinned);
  if (!partial || has('requiresAck')) data.requiresAck = Boolean(input.requiresAck);
  if (!partial || has('placements')) {
    const p = arr(input.placements).filter((x) => PLACEMENTS.includes(x));
    data.placements = [...new Set(['board', ...p])];
  }
  if (!partial || has('ctaUrl') || has('ctaLabel')) {
    const url = safeUrl(input.ctaUrl);
    const label = plain(input.ctaLabel, 40);
    if (url === false) fe.ctaUrl = 'unsafe_link';
    else if (url && !label) fe.ctaLabel = 'required';
    else if (!url && label) fe.ctaUrl = 'required';
    data.ctaUrl = url || null;
    data.ctaLabel = url ? label : null;
  }
  if (!partial || has('audienceType') || has('audienceRoles') || has('audienceUserIds')) {
    const type = AUDIENCES.includes(input.audienceType) ? input.audienceType : 'ALL';
    data.audienceType = type;
    data.audienceRoles = type === 'ROLES' ? [...new Set(arr(input.audienceRoles).filter((r) => ROLES.includes(r)))] : null;
    data.audienceUserIds = type === 'USERS' ? [...new Set(arr(input.audienceUserIds).map(Number).filter((n) => Number.isInteger(n) && n > 0))] : null;
    if (type === 'ROLES' && !data.audienceRoles.length) fe.audienceRoles = 'required';
    if (type === 'USERS' && !data.audienceUserIds.length) fe.audienceUserIds = 'required';
    if (type === 'USERS' && data.audienceUserIds.length > MAX_USERS) fe.audienceUserIds = 'too_many';
  }
  if (!partial || has('expiresAt')) {
    if (input.expiresAt) {
      const t = Date.parse(input.expiresAt);
      if (!Number.isFinite(t) || t <= Date.now()) fe.expiresAt = 'invalid';
      else data.expiresAt = new Date(t).toISOString();
    } else data.expiresAt = null;
  }
  return { data: Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)), fieldErrors: fe };
}

// ------------------------------------------------------------------ media (images & videos)
const MEDIA_TAG = 'plannity:announcement';
const MAX_MEDIA = () => Number(process.env.ANNOUNCEMENT_MEDIA_MAX_COUNT || 10);
const IMAGE_MAX_MB = () => Number(process.env.ANNOUNCEMENT_IMAGE_MAX_MB || 10);
const VIDEO_MAX_MB = () => Number(process.env.ANNOUNCEMENT_VIDEO_MAX_MB || 100);
/** Real type from the first bytes (names and client-claimed types are not trusted). */
function sniffMedia(b) {
  const img = require('../utils/image-type').sniffImageType(b);
  if (img) return img;
  if (!b || b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (b.toString('latin1', 4, 8) === 'ftyp') {
    const brand = b.toString('latin1', 8, 12);
    if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif)$/.test(brand)) return null;
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  return null;
}
/** Stored snapshot of one uploaded file (no internal paths). */
const mediaItem = (f) => ({
  id: Number(f.id), kind: String(f.mime).startsWith('video/') ? 'video' : 'image', url: f.url,
  thumbnailUrl: f.formats?.small?.url || f.formats?.thumbnail?.url || null, mime: f.mime,
  width: f.width ?? null, height: f.height ?? null, name: String(f.name ?? '').slice(0, 120),
});

/** Does this role string (e.g. "brand_owner+creator") match the targeted roles? */
const roleMatches = (role, targets) => {
  const mine = String(role || 'none').split('+');
  return targets.some((t) => mine.includes(t));
};

function createAnnouncements(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const knex = () => strapi.db.connection;

  const audit = (who, entry, meta) => docs(AUDIT).create({ data: {
    actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, occurredAt: nowISO(),
    requestId: meta?.requestId ?? null, idempotencyKey: meta?.idempotencyKey ?? null, targetType: 'announcement', ...entry,
  } });

  // ---------------------------------------------------------------- audience
  /** Current eligible-user estimate (blocked accounts excluded). */
  async function estimate(a) {
    const k = knex();
    const base = () => k('up_users').where((w) => w.where('blocked', false).orWhereNull('blocked'));
    const type = a.audienceType ?? 'ALL';
    if (type === 'ALL') return Number((await base().count('* as n').first()).n);
    if (type === 'USERS') return Number((await base().whereIn('id', arr(a.audienceUserIds).map(Number)).count('* as n').first()).n);
    const roles = arr(a.audienceRoles);
    const sets = {
      creator: () => k('cb_creator_profiles_user_lnk').select('user_id'),
      brand_owner: () => k('brands_owner_lnk').select('user_id'),
      team_member: () => k('brand_memberships_user_lnk as u').join('brand_memberships as m', 'm.id', 'u.brand_membership_id').where('m.status', 'active').whereNot('m.role', 'owner')
        .whereNotIn('u.user_id', k('brands_owner_lnk').select('user_id')).select('u.user_id'),
    };
    const q = base().where((w) => {
      for (const r of roles) {
        if (sets[r]) w.orWhereIn('id', sets[r]());
        if (r === 'none') w.orWhere((x) => x.whereNotIn('id', sets.creator()).whereNotIn('id', sets.brand_owner()).whereNotIn('id', k('brand_memberships_user_lnk as u').join('brand_memberships as m', 'm.id', 'u.brand_membership_id').where('m.status', 'active').select('u.user_id')));
      }
    });
    return Number((await q.count('* as n').first()).n);
  }

  /** Eligible user ids right now (fan-out snapshot). Bounded by the user table size. */
  async function eligibleIds(a) {
    const rows = await knex()('up_users').where((w) => w.where('blocked', false).orWhereNull('blocked')).modify((w) => {
      if (a.audienceType === 'USERS') w.whereIn('id', arr(a.audienceUserIds).map(Number));
    }).pluck('id');
    if (a.audienceType !== 'ROLES') return rows;
    const out = [];
    for (const id of rows) if (roleMatches(await ingest.roleOf(strapi, id), arr(a.audienceRoles))) out.push(id);
    return out;
  }

  async function eligible(user, a) {
    if (!a || a.status !== 'PUBLISHED') return false;
    if (a.expiresAt && Date.parse(a.expiresAt) <= Date.now()) return false;
    if (a.releasedAt && Date.parse(a.releasedAt) > Date.now()) return false;
    if (a.audienceType === 'ALL') return true;
    if (a.audienceType === 'USERS') return arr(a.audienceUserIds).map(Number).includes(Number(user.id));
    return roleMatches(await ingest.roleOf(strapi, user.id), arr(a.audienceRoles));
  }

  // ---------------------------------------------------------------- admin
  const adminView = (a, counts = {}) => ({
    id: a.documentId, title: a.title, summary: a.summary, body: a.body, media: arr(a.media), category: a.category, priority: a.priority, status: a.status,
    pinned: Boolean(a.pinned), placements: arr(a.placements), ctaLabel: a.ctaLabel, ctaUrl: a.ctaUrl,
    audienceType: a.audienceType, audienceRoles: arr(a.audienceRoles), audienceUserCount: arr(a.audienceUserIds).length,
    audienceUserIds: arr(a.audienceUserIds), requiresAck: Boolean(a.requiresAck), version: Number(a.version ?? 1), rowVersion: Number(a.rowVersion ?? 1),
    scheduledAt: a.scheduledAt, releasedAt: a.releasedAt, expiresAt: a.expiresAt, archivedAt: a.archivedAt, audienceAtRelease: a.audienceAtRelease ?? null,
    authorId: a.authorId, createdAt: a.createdAt, updatedAt: a.updatedAt, ...counts,
  });

  async function readCounts(ids) {
    if (!ids.length) return new Map();
    const rows = await knex()('announcement_user_states').whereIn('announcement_id', ids).groupBy('announcement_id').select('announcement_id')
      .select(knex().raw('count(read_at) as readers')).select(knex().raw('count(acknowledged_at) as acks'));
    return new Map(rows.map((r) => [r.announcement_id, { readers: Number(r.readers), acknowledgements: Number(r.acks) }]));
  }

  async function list(q = {}) {
    const filters = {};
    if (['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'EXPIRED'].includes(q.status)) filters.status = q.status;
    if (CATEGORIES.includes(q.category)) filters.category = q.category;
    if (PRIORITIES.includes(q.priority)) filters.priority = q.priority;
    const s = String(q.q ?? '').trim().slice(0, 80);
    if (s) filters.$or = [{ title: { $containsi: s } }, { summary: { $containsi: s } }];
    const page = Math.max(1, Number(q.page) || 1);
    const rows = await docs(A).findMany({ filters, sort: [{ updatedAt: 'desc' }], limit: 26, start: (page - 1) * 25 });
    const counts = await readCounts(rows.map((r) => r.id));
    const statusCounts = Object.fromEntries(await Promise.all(['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'EXPIRED'].map(async (st) => [st, await docs(A).count({ filters: { status: st } })])));
    return { items: rows.slice(0, 25).map((r) => adminView(r, counts.get(r.id) ?? { readers: 0, acknowledgements: 0 })), page, hasMore: rows.length > 25, counts: statusCounts };
  }

  async function get(id) {
    const a = await docs(A).findOne({ documentId: String(id) });
    if (!a) fail(404, 'NOT_FOUND', 'Announcement not found');
    return a;
  }

  async function detail(id) {
    const a = await get(id);
    return adminView(a, (await readCounts([a.id])).get(a.id) ?? { readers: 0, acknowledgements: 0 });
  }

  const needsUserTargeting = (data, who) => data.audienceType === 'USERS' && !require('../platform/permissions').staffCan(who.staff, 'platform.users.read');

  /** Only files uploaded through the announcement uploader can be attached, in the order given. */
  async function resolveMedia(input) {
    const ids = [...new Set(arr(input).map((m) => Number(m?.id ?? m)).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length > MAX_MEDIA()) fail(400, 'INVALID_INPUT', `Up to ${MAX_MEDIA()} images or videos`, { media: 'too_many' });
    if (!ids.length) return [];
    const rows = await strapi.db.query('plugin::upload.file').findMany({ where: { id: { $in: ids }, caption: MEDIA_TAG } });
    const byId = new Map(rows.map((f) => [Number(f.id), f]));
    if (byId.size !== ids.length) fail(400, 'INVALID_INPUT', 'An attachment is missing. Upload it again.', { media: 'missing' });
    return ids.map((id) => mediaItem(byId.get(id)));
  }

  /** Staff upload (multipart field "files"): returns stored items to attach via `media`. */
  async function uploadMedia(files) {
    const list = (Array.isArray(files) ? files : files ? [files] : []).slice(0, MAX_MEDIA() + 1);
    if (!list.length) fail(400, 'INVALID_INPUT', 'No file received', { files: 'required' });
    if (list.length > MAX_MEDIA()) fail(400, 'INVALID_INPUT', `Up to ${MAX_MEDIA()} files at a time`, { files: 'too_many' });
    const fs = require('node:fs');
    for (const f of list) {
      const fd = fs.openSync(f.filepath, 'r');
      const head = Buffer.alloc(16);
      try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
      const type = sniffMedia(head);
      const name = f.originalFilename || 'file';
      if (!type) fail(400, 'FILE_TYPE', `"${name}" isn’t a JPG, PNG, WEBP, GIF, MP4, MOV or WEBM file.`);
      const max = (type.startsWith('video/') ? VIDEO_MAX_MB() : IMAGE_MAX_MB()) * 1048576;
      if (f.size > max) fail(400, 'FILE_TOO_LARGE', `"${name}" is larger than ${Math.round(max / 1048576)} MB.`);
      f.mimetype = type;
    }
    const up = strapi.plugin('upload').service('upload');
    const out = [];
    for (const f of list) {
      const [stored] = await up.upload({ data: { fileInfo: { name: f.originalFilename || 'file', caption: MEDIA_TAG } }, files: f });
      out.push(mediaItem(stored));
    }
    return { items: out };
  }

  async function create(who, input, meta) {
    const { data, fieldErrors } = validate(input);
    data.media = await resolveMedia(input.media);
    if (Object.keys(fieldErrors).length) fail(400, 'INVALID_INPUT', 'Check the highlighted fields', fieldErrors);
    if (needsUserTargeting(data, who)) fail(403, 'FORBIDDEN', 'Targeting individual users needs the users permission');
    return strapi.db.transaction(async () => {
      const a = await docs(A).create({ data: { ...data, status: 'DRAFT', version: 1, rowVersion: 1, authorId: who.user.id, editorId: who.user.id } });
      await audit(who, { permission: 'platform.announcements.write', action: 'announcement.create', targetId: a.documentId, sanitizedDiff: { fields: Object.keys(data), audienceType: data.audienceType }, result: { id: a.documentId, rowVersion: 1 } }, meta);
      return adminView(a, { readers: 0, acknowledgements: 0 });
    });
  }

  async function update(who, id, input, meta) {
    const { data, fieldErrors } = validate(input, { partial: true });
    if (Object.prototype.hasOwnProperty.call(input, 'media')) data.media = await resolveMedia(input.media);
    if (Object.keys(fieldErrors).length) fail(400, 'INVALID_INPUT', 'Check the highlighted fields', fieldErrors);
    if (needsUserTargeting(data, who)) fail(403, 'FORBIDDEN', 'Targeting individual users needs the users permission');
    return strapi.db.transaction(async () => {
      const a = await get(id);
      if (Number(input.expectedVersion) !== Number(a.rowVersion ?? 1)) fail(409, 'STALE', 'Someone else changed this announcement. Reload to see their changes.');
      if (['ARCHIVED', 'EXPIRED'].includes(a.status)) fail(409, 'INVALID_TRANSITION', 'Archived or expired announcements cannot be edited');
      // Audience of a live notice is fixed (fan-out already happened); only content edits.
      if (a.status === 'PUBLISHED' && (data.audienceType || data.audienceRoles || data.audienceUserIds)) {
        delete data.audienceType; delete data.audienceRoles; delete data.audienceUserIds;
      }
      // Material revision: explicitly asks everyone to acknowledge again (version bump). Never re-notifies.
      const bump = a.status === 'PUBLISHED' && input.materialRevision === true && (data.requiresAck ?? a.requiresAck);
      const changed = Object.keys(data).filter((k) => JSON.stringify(data[k]) !== JSON.stringify(a[k]));
      const rowVersion = Number(a.rowVersion ?? 1) + 1;
      const updated = await strapi.db.query(A).updateMany({ where: { id: a.id, rowVersion: a.rowVersion }, data: { ...data, rowVersion, editorId: who.user.id, ...(bump ? { version: Number(a.version ?? 1) + 1 } : {}) } });
      if (!updated?.count) fail(409, 'STALE', 'Someone else changed this announcement. Reload to see their changes.');
      await audit(who, { permission: 'platform.announcements.write', action: a.status === 'PUBLISHED' ? 'announcement.edit_published' : 'announcement.update', targetId: a.documentId, sanitizedDiff: { fields: changed, versionBump: Boolean(bump) }, result: { rowVersion } }, meta);
      return detail(a.documentId);
    });
  }

  async function preview(input) {
    const { data } = validate({ title: 'preview', ...input });
    return { estimate: await estimate(data), note: 'estimate' };
  }

  /** Publish now, or schedule when `at` is in the future. */
  async function publish(who, id, input = {}, meta) {
    const at = input.at ? Date.parse(input.at) : null;
    if (input.at && (!Number.isFinite(at) || at > Date.now() + 366 * 86_400_000)) fail(400, 'INVALID_INPUT', 'Pick a valid publish time', { at: 'invalid' });
    const schedule = at && at > Date.now() + 60_000;
    return strapi.db.transaction(async () => {
      const a = await get(id);
      if (Number(input.expectedVersion) !== Number(a.rowVersion ?? 1)) fail(409, 'STALE', 'Someone else changed this announcement. Reload first.');
      if (!['DRAFT', 'SCHEDULED'].includes(a.status)) fail(409, 'INVALID_TRANSITION', 'Only drafts and scheduled announcements can be published');
      const { fieldErrors } = validate(a);
      if (Object.keys(fieldErrors).length) fail(400, 'INVALID_INPUT', 'Fix the announcement before publishing', fieldErrors);
      if (a.expiresAt && Date.parse(a.expiresAt) <= (schedule ? at : Date.now())) fail(400, 'INVALID_INPUT', 'The expiry must be after the publish time', { expiresAt: 'invalid' });
      if (a.audienceType === 'USERS' && !require('../platform/permissions').staffCan(who.staff, 'platform.users.read')) fail(403, 'FORBIDDEN', 'Targeting individual users needs the users permission');
      const rowVersion = Number(a.rowVersion ?? 1) + 1;
      const data = schedule
        ? { status: 'SCHEDULED', scheduledAt: new Date(at).toISOString(), rowVersion, editorId: who.user.id }
        : { status: 'PUBLISHED', releasedAt: nowISO(), scheduledAt: null, rowVersion, editorId: who.user.id, audienceAtRelease: await estimate(a) };
      const updated = await strapi.db.query(A).updateMany({ where: { id: a.id, rowVersion: a.rowVersion, status: a.status }, data });
      if (!updated?.count) fail(409, 'STALE', 'Someone else changed this announcement. Reload first.');
      if (!schedule) await released(a.documentId, Number(a.version ?? 1));
      await audit(who, { permission: 'platform.announcements.publish', action: schedule ? 'announcement.schedule' : 'announcement.publish', targetId: a.documentId,
        sanitizedDiff: { audienceType: a.audienceType, placements: arr(a.placements), scheduledAt: data.scheduledAt ?? null }, result: { status: data.status, rowVersion } }, meta);
      return detail(a.documentId);
    });
  }

  /** Domain fact for the inbox fan-out (runs after commit, idempotent). */
  async function released(documentId, version) {
    await require('../platform/facts').fact(strapi, { type: 'announcement.published', aggregateType: 'announcement', aggregateId: documentId, data: { announcementId: documentId, version } });
  }

  async function transition(who, id, input, meta, { from, to, action, extra = {} }) {
    return strapi.db.transaction(async () => {
      const a = await get(id);
      if (Number(input?.expectedVersion) !== Number(a.rowVersion ?? 1)) fail(409, 'STALE', 'Someone else changed this announcement. Reload first.');
      if (!from.includes(a.status)) fail(409, 'INVALID_TRANSITION', `Cannot ${action.split('.')[1]} a ${a.status.toLowerCase()} announcement`);
      const rowVersion = Number(a.rowVersion ?? 1) + 1;
      const updated = await strapi.db.query(A).updateMany({ where: { id: a.id, rowVersion: a.rowVersion, status: a.status }, data: { status: to, rowVersion, editorId: who.user.id, ...extra } });
      if (!updated?.count) fail(409, 'STALE', 'Someone else changed this announcement. Reload first.');
      await audit(who, { permission: 'platform.announcements.publish', action, targetId: a.documentId, sanitizedDiff: { from: a.status, to }, result: { status: to, rowVersion } }, meta);
      return detail(a.documentId);
    });
  }
  const cancel = (who, id, input, meta) => transition(who, id, input, meta, { from: ['SCHEDULED'], to: 'DRAFT', action: 'announcement.cancel', extra: { scheduledAt: null } });
  const archive = (who, id, input, meta) => transition(who, id, input, meta, { from: ['PUBLISHED', 'EXPIRED'], to: 'ARCHIVED', action: 'announcement.archive', extra: { archivedAt: nowISO() } });

  async function removeDraft(who, id, input, meta) {
    return strapi.db.transaction(async () => {
      const a = await get(id);
      if (a.status !== 'DRAFT') fail(409, 'INVALID_TRANSITION', 'Only drafts can be deleted; archive published notices instead');
      if (Number(input?.expectedVersion) !== Number(a.rowVersion ?? 1)) fail(409, 'STALE', 'Someone else changed this announcement. Reload first.');
      await docs(A).delete({ documentId: a.documentId });
      await audit(who, { permission: 'platform.announcements.write', action: 'announcement.delete_draft', targetId: a.documentId, sanitizedDiff: { title: a.title.slice(0, 60) }, result: { deleted: true } }, meta);
      return { deleted: true };
    });
  }

  async function metrics(id) {
    const a = await get(id);
    const k = knex();
    const states = await k('announcement_user_states').where({ announcement_id: a.id })
      .select(k.raw('count(read_at) as readers'), k.raw('count(dismissed_at) as dismissed'), k.raw('count(acknowledged_at) as acks'),
        k.raw('count(case when acknowledged_version = ? then 1 end) as acks_current', [Number(a.version ?? 1)]), k.raw('count(first_viewed_at) as viewed_state')).first();
    const ev = (name) => k('analytics_events').where({ event_name: name, entity_id: a.documentId }).countDistinct('actor_id as n').first().then((r) => Number(r?.n ?? 0)).catch(() => 0);
    const deliveries = await k('announcement_deliveries').where({ announcement_id: a.id }).groupBy('status').select('status').count('* as n').catch(() => []);
    const readers = Number(states?.readers ?? 0);
    const fixedCohort = a.audienceType === 'USERS' ? arr(a.audienceUserIds).length : null;
    let cohortReaders = null;
    if (fixedCohort) cohortReaders = Number((await k('announcement_user_states').where({ announcement_id: a.id }).whereNotNull('read_at').whereIn('user_id', arr(a.audienceUserIds).map(Number)).count('* as n').first()).n);
    return {
      id: a.documentId, status: a.status, version: Number(a.version ?? 1), as_of: nowISO(),
      eligibleNow: await estimate(a), eligibleAtRelease: a.audienceAtRelease ?? null,
      viewers: await ev('announcement_viewed'), viewersNote: 'client impressions; incomplete when analytics is off or a visitor opted out',
      readers, ctaClicks: await ev('announcement_cta_clicked'), dismissed: Number(states?.dismissed ?? 0),
      acknowledgements: Number(states?.acks ?? 0), acknowledgementsCurrentVersion: Number(states?.acks_current ?? 0),
      // A rate only for a fixed cohort (explicit users); otherwise counts + estimate, no misleading %.
      readRate: fixedCohort ? { cohort: fixedCohort, readers: cohortReaders, rate: Math.round((cohortReaders / fixedCohort) * 1000) / 10 } : null,
      deliveries: Object.fromEntries(deliveries.map((d) => [String(d.status).toLowerCase(), Number(d.n)])),
    };
  }

  // ---------------------------------------------------------------- user side
  const userView = (a, st) => ({
    id: a.documentId, title: a.title, summary: a.summary, media: arr(a.media), category: a.category, priority: a.priority, pinned: Boolean(a.pinned),
    placements: arr(a.placements), ctaLabel: a.ctaLabel, ctaUrl: a.ctaUrl, releasedAt: a.releasedAt, expiresAt: a.expiresAt,
    requiresAck: Boolean(a.requiresAck), version: Number(a.version ?? 1),
    readAt: st?.readAt ?? null, dismissedAt: st?.dismissedAt ?? null,
    acknowledged: Boolean(st?.acknowledgedAt && Number(st.acknowledgedVersion) === Number(a.version ?? 1)),
  });

  /** Live, eligible notices for this user (newest 200 live notices considered). */
  async function visible(user) {
    const now = nowISO();
    const rows = await docs(A).findMany({
      filters: { status: 'PUBLISHED', releasedAt: { $lte: now }, $or: [{ expiresAt: { $null: true } }, { expiresAt: { $gt: now } }] },
      sort: [{ releasedAt: 'desc' }], limit: 200,
    });
    const out = [];
    for (const a of rows) if (await eligible(user, a)) out.push(a);
    return out;
  }

  async function statesFor(user, ids) {
    if (!ids.length) return new Map();
    const rows = await docs(S).findMany({ filters: { userId: Number(user.id), announcementId: { $in: ids } }, limit: ids.length });
    return new Map(rows.map((r) => [r.announcementId, r]));
  }

  async function board(user, q = {}) {
    const live = await visible(user);
    const st = await statesFor(user, live.map((a) => a.id));
    let items = live.map((a) => userView(a, st.get(a.id)));
    const unread = items.filter((i) => !i.readAt).length;
    if (q.filter === 'unread') items = items.filter((i) => !i.readAt);
    items.sort((x, y) => Number(y.pinned) - Number(x.pinned) || String(y.releasedAt).localeCompare(String(x.releasedAt)));
    const banners = items.filter((i) => i.placements.includes('banner') && !i.dismissedAt && !(i.requiresAck && i.acknowledged)).slice(0, 3);
    const needsAck = items.filter((i) => i.requiresAck && !i.acknowledged).length;
    return { items, unread, banners, needsAck };
  }

  async function unreadCount(user) {
    const live = await visible(user);
    const st = await statesFor(user, live.map((a) => a.id));
    return { unread: live.filter((a) => !st.get(a.id)?.readAt).length, needsAck: live.filter((a) => a.requiresAck && !(st.get(a.id)?.acknowledgedAt && Number(st.get(a.id).acknowledgedVersion) === Number(a.version ?? 1))).length };
  }

  /** Non-enumerating: anything not visible to this user is "not found". */
  async function forUser(user, id) {
    const a = /^[a-z0-9]{10,40}$/i.test(String(id)) ? await docs(A).findOne({ documentId: String(id) }) : null;
    if (!a || !(await eligible(user, a))) fail(404, 'NOT_FOUND', 'Not found');
    return a;
  }

  async function show(user, id) {
    const a = await forUser(user, id);
    const st = (await statesFor(user, [a.id])).get(a.id);
    return { ...userView(a, st), body: a.body };
  }

  /** Idempotent state upsert: only sets a field that is still empty (ack: per version). */
  async function setState(user, a, patch) {
    const k = knex();
    const now = new Date();
    await k('announcement_user_states').insert({
      document_id: require('node:crypto').randomBytes(12).toString('hex'), announcement_id: a.id, user_id: Number(user.id),
      created_at: now, updated_at: now, published_at: now,
    }).onConflict(['announcement_id', 'user_id']).ignore();
    const q = k('announcement_user_states').where({ announcement_id: a.id, user_id: Number(user.id) });
    if (patch === 'read') return (await q.whereNull('read_at').update({ read_at: now, updated_at: now })) > 0;
    if (patch === 'view') return (await q.whereNull('first_viewed_at').update({ first_viewed_at: now, updated_at: now })) > 0;
    if (patch === 'dismiss') return (await q.whereNull('dismissed_at').update({ dismissed_at: now, updated_at: now })) > 0;
    if (patch === 'ack') {
      const v = Number(a.version ?? 1);
      return (await q.where((w) => w.whereNull('acknowledged_version').orWhere('acknowledged_version', '<', v)).update({ acknowledged_at: now, acknowledged_version: v, read_at: k.raw('coalesce(read_at, ?)', [now]), updated_at: now })) > 0;
    }
    return false;
  }

  const track = (user, a, name, props = {}) => ingest.recordServer(strapi, name, {
    eventId: require('../analytics/producers').stableId(name, a.documentId, user.id, name === 'announcement_acknowledged' ? a.version : ''),
    actorId: user.id, entityType: 'announcement', entityId: a.documentId, props,
  });

  async function read(user, id) {
    const a = await forUser(user, id);
    if (await setState(user, a, 'read')) await track(user, a, 'announcement_read');
    return { read: true };
  }
  async function dismiss(user, id) {
    const a = await forUser(user, id);
    if (await setState(user, a, 'dismiss')) await track(user, a, 'announcement_dismissed');
    return { dismissed: true };
  }
  async function acknowledge(user, id, input = {}) {
    const a = await forUser(user, id);
    if (!a.requiresAck) fail(409, 'INVALID_TRANSITION', 'This notice does not need an acknowledgement');
    if (Number(input.version) !== Number(a.version ?? 1)) fail(409, 'STALE', 'This notice was updated. Read the new version first.');
    if (await setState(user, a, 'ack')) await track(user, a, 'announcement_acknowledged', { version: Number(a.version ?? 1) });
    return { acknowledged: true, version: Number(a.version ?? 1) };
  }
  async function readAll(user) {
    const live = await visible(user);
    let n = 0;
    for (const a of live) if (await setState(user, a, 'read')) { n += 1; await track(user, a, 'announcement_read'); }
    return { marked: n };
  }

  // ---------------------------------------------------------------- scheduler
  /** Publishes due SCHEDULED notices and expires old ones. Safe with several workers. */
  async function tick() {
    const due = await docs(A).findMany({ filters: { status: 'SCHEDULED', scheduledAt: { $lte: nowISO() } }, limit: 50 });
    let published = 0;
    for (const a of due) {
      await strapi.db.transaction(async () => {
        const updated = await strapi.db.query(A).updateMany({ where: { id: a.id, status: 'SCHEDULED', rowVersion: a.rowVersion }, data: { status: 'PUBLISHED', releasedAt: nowISO(), rowVersion: Number(a.rowVersion ?? 1) + 1, audienceAtRelease: await estimate(a) } });
        if (updated?.count) { published += 1; await released(a.documentId, Number(a.version ?? 1)); }
      }).catch((e) => strapi.log.warn(`[announcements] publish ${a.documentId}: ${e.message}`));
    }
    const expired = await strapi.db.query(A).updateMany({ where: { status: 'PUBLISHED', expiresAt: { $lte: nowISO() } }, data: { status: 'EXPIRED' } });
    return { published, expired: expired?.count ?? 0 };
  }

  return { list, detail, create, update, uploadMedia, preview, publish, cancel, archive, removeDraft, metrics, board, unreadCount, show, read, readAll, dismiss, acknowledge, tick, estimate, eligibleIds, eligible };
}

/** Inbox fan-out for placements including "inbox" (snapshot at publish; retries never duplicate). */
function fanoutConsumer() {
  return {
    key: 'announcements.inbox',
    types: ['announcement.published'],
    enabled: () => flag('announcements_enabled') && flag('notifications_enabled'),
    async handle(env, { strapi }) {
      const a = await strapi.documents(A).findOne({ documentId: env.data.announcementId });
      if (!a || a.status !== 'PUBLISHED' || !arr(a.placements).includes('inbox')) {
        // Archived/expired before the fan-out finished: close the open deliveries instead of sending.
        if (a) await strapi.db.connection('announcement_deliveries').where({ announcement_id: a.id }).whereIn('status', ['PENDING', 'FAILED']).update({ status: 'SKIPPED', updated_at: new Date() });
        return;
      }
      const svc = createAnnouncements(strapi);
      const ids = await svc.eligibleIds(a);
      const k = strapi.db.connection;
      const version = Number(env.data.version ?? 1);
      const notices = require('../notifications/service').createNotifications(strapi);
      const touched = [];
      for (const userId of ids) {
        const now = new Date();
        const inserted = await k('announcement_deliveries').insert({
          document_id: require('node:crypto').randomBytes(12).toString('hex'), announcement_id: a.id, user_id: userId, channel: 'inbox', status: 'PENDING', attempts: 1, version,
          created_at: now, updated_at: now, published_at: now,
        }).onConflict(['announcement_id', 'user_id', 'channel', 'version']).ignore().returning('id');
        // Retry after a failure: re-attempt anything not finished (the inbox's own semantic key still prevents a duplicate notice).
        const row = inserted.length ? { id: inserted[0].id ?? inserted[0] } : await k('announcement_deliveries').where({ announcement_id: a.id, user_id: userId, channel: 'inbox', version }).whereIn('status', ['PENDING', 'FAILED']).first('id');
        if (!row) continue;
        const got = await notices.create([{ userId, category: 'NEWS', templateKey: 'announcement.published', semanticKey: `announcement:${a.documentId}:v${version}`,
          resource: { type: 'announcement', id: a.documentId }, params: { title: a.title }, priority: a.priority === 'normal' ? 'NORMAL' : 'HIGH', essential: a.priority === 'critical' }]);
        await k('announcement_deliveries').where({ id: row.id }).update({ status: got.length ? 'SENT' : 'SKIPPED', sent_at: got.length ? now : null, updated_at: now });
        touched.push(...got);
      }
      if (touched.length) setImmediate(() => notices.hint(touched));
    },
  };
}

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[announcements] ${sql.slice(0, 70)}…: ${e.message}`));
  await run('create unique index if not exists announcement_states_uq on announcement_user_states (announcement_id, user_id)');
  await run('create index if not exists announcement_states_user_idx on announcement_user_states (user_id, read_at)');
  await run('create unique index if not exists announcement_deliveries_uq on announcement_deliveries (announcement_id, user_id, channel, version)');
  await run('create index if not exists announcements_live_idx on announcements (status, released_at, expires_at)');
  await run('create index if not exists announcements_due_idx on announcements (scheduled_at) where status = \'SCHEDULED\'');
}

let timer;
function start(strapi) {
  clearInterval(timer);
  timer = setInterval(() => {
    if (!flag('announcements_enabled')) return;
    createAnnouncements(strapi).tick().catch((e) => strapi.log.warn(`[announcements] tick: ${e.message}`));
  }, 60_000);
  timer.unref?.();
}

module.exports = { createAnnouncements, fanoutConsumer, guards, start, validate, sanitizeBody, safeUrl, roleMatches, AnnouncementError, CATEGORIES, PRIORITIES, PLACEMENTS, ROLES };
