'use strict';

/**
 * Content plan import (CSV / Excel). The app reads the file in the browser and
 * maps its columns to the keys below; this module is the single source of
 * truth for what a row may contain. `check` validates without writing (the
 * preview table), `commit` creates the valid rows as manual drafts.
 *
 * Row keys (all values are strings as read from the sheet):
 *   title*, platforms*, format*, date, time, status, objective, pillar,
 *   concept, hook, caption, cta, hashtags, visualBrief, videoScript
 * `platforms` may list several ("facebook + instagram", "fb, ig"): the first
 * becomes the post's platform, every one a publish destination (manual only —
 * importing never posts or schedules anything automatically).
 */
const { PLATFORMS } = require('../utils/destinations');
const destinations = require('./destinations');
const { record } = require('./activity');

const CONTENT = 'api::content.content';
const MAX_ROWS = 500;
const FORMATS = ['static', 'carousel', 'short_video', 'text'];
const OBJECTIVES = ['awareness', 'engagement', 'consideration', 'conversion'];
const IMPORT_STATUSES = ['draft', 'in_review', 'approved', 'scheduled'];

const PLATFORM_ALIASES = {
  fb: 'facebook', facebook: 'facebook', ig: 'instagram', insta: 'instagram', instagram: 'instagram',
  tt: 'tiktok', tiktok: 'tiktok', 'tik tok': 'tiktok', yt: 'youtube', youtube: 'youtube',
  line: 'line', 'line oa': 'line', x: 'x', twitter: 'x', linkedin: 'linkedin', li: 'linkedin',
};
const FORMAT_ALIASES = {
  static: 'static', image: 'static', photo: 'static', single: 'static', post: 'static', 'single image': 'static', รูป: 'static', รูปเดี่ยว: 'static',
  carousel: 'carousel', album: 'carousel', อัลบั้ม: 'carousel', หลายรูป: 'carousel',
  short_video: 'short_video', 'short video': 'short_video', video: 'short_video', reel: 'short_video', reels: 'short_video', short: 'short_video', shorts: 'short_video', วิดีโอ: 'short_video', คลิป: 'short_video',
  text: 'text', status: 'text', ข้อความ: 'text',
};
const STATUS_ALIASES = {
  draft: 'draft', ร่าง: 'draft', in_review: 'in_review', 'in review': 'in_review', review: 'in_review', รอตรวจ: 'in_review',
  approved: 'approved', approve: 'approved', อนุมัติ: 'approved', อนุมัติแล้ว: 'approved', scheduled: 'scheduled', schedule: 'scheduled', ตั้งเวลา: 'scheduled',
  published: 'published', posted: 'published', โพสต์แล้ว: 'published',
};

// Longest text accepted per field (the editor's own limits where it has them).
const LIMITS = { title: 200, pillar: 80, cta: 300, caption: 5000, concept: 5000, hook: 2000, visualBrief: 5000, videoScript: 10000 };
const TEXT_FIELDS = ['concept', 'hook', 'caption', 'cta', 'pillar', 'visualBrief', 'videoScript'];

const str = (v) => (v === undefined || v === null ? '' : String(v)).replace(/\r\n?/g, '\n').trim();
const key = (v) => str(v).toLowerCase().replace(/[\s_-]+/g, ' ').trim();

/** YYYY-MM-DD from "2027-01-31", "31/01/2027", "31-1-2570" (Thai Buddhist year) …; null if not a real date. */
function parseDate(v) {
  const s = str(v);
  let y; let m; let d;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (r) [, y, m, d] = r.map(Number);
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [, d, m, y] = r.map(Number);
  else return null;
  if (y > 2400) y -= 543; // พ.ศ.
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** HH:MM from "9:30", "09.30", "0930"; null if invalid. */
function parseTime(v) {
  const r = /^(\d{1,2})[:.]?(\d{2})(?::\d{2})?$/.exec(str(v));
  if (!r) return null;
  const h = Number(r[1]); const m = Number(r[2]);
  return h < 24 && m < 60 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null;
}

function parseHashtags(v) {
  return str(v).split(/[\s,，]+/).map((x) => x.replace(/^#+/, '')).filter(Boolean).map((x) => `#${x}`);
}

/**
 * One sheet row → { data, platforms, errors } (errors: field → code:
 * required | too_long | invalid | not_allowed | needs_date | too_many).
 */
function normalizeRow(raw = {}) {
  const errors = {};
  const data = { source: 'manual' };

  const title = str(raw.title);
  if (!title) errors.title = 'required';
  else if (title.length > LIMITS.title) errors.title = 'too_long';
  data.title = title;

  const platformWords = str(raw.platforms ?? raw.platform).split(/\s*(?:\+|,|，|\/|;|&|\band\b)\s*/i).map(key).filter(Boolean);
  const platforms = [];
  for (const w of platformWords) {
    const p = PLATFORM_ALIASES[w];
    if (!p) { errors.platforms = 'invalid'; break; }
    if (!platforms.includes(p)) platforms.push(p);
  }
  if (!platformWords.length) errors.platforms = 'required';
  if (platforms.length) data.platform = platforms[0];

  const fmt = key(raw.format);
  if (!fmt) errors.format = 'required';
  else if (!FORMAT_ALIASES[fmt]) errors.format = 'invalid';
  else data.format = FORMAT_ALIASES[fmt];

  if (str(raw.date)) {
    const d = parseDate(raw.date);
    if (!d) errors.date = 'invalid';
    else data.scheduledDate = d;
  }
  if (str(raw.time)) {
    const tm = parseTime(raw.time);
    if (!tm) errors.time = 'invalid';
    else if (!str(raw.date)) errors.time = 'needs_date';
    else data.scheduledTime = tm;
  }

  const st = key(raw.status);
  if (!st) data.status = 'draft';
  else if (!STATUS_ALIASES[st]) errors.status = 'invalid';
  else if (!IMPORT_STATUSES.includes(STATUS_ALIASES[st])) errors.status = 'not_allowed'; // published is marked per platform, in the app
  else data.status = STATUS_ALIASES[st];
  if (data.status === 'scheduled' && !data.scheduledDate && !errors.date) errors.date = 'needs_date';

  const obj = key(raw.objective);
  if (obj) {
    if (!OBJECTIVES.includes(obj)) errors.objective = 'invalid';
    else data.objective = obj;
  }

  for (const f of TEXT_FIELDS) {
    const v = str(raw[f]);
    if (!v) continue;
    if (v.length > LIMITS[f]) errors[f] = 'too_long';
    else data[f] = v;
  }

  if (str(raw.hashtags)) {
    const tags = parseHashtags(raw.hashtags);
    if (tags.length > 30) errors.hashtags = 'too_many';
    else if (tags.some((tg) => tg.length > 100)) errors.hashtags = 'too_long';
    else data.hashtags = tags;
  }
  return { data, platforms, errors };
}

const dupKey = (title, date) => `${title.toLowerCase()}|${date ?? ''}`;

/**
 * Validates every row. Warnings don't block: `duplicate` = same title and date
 * as a post already in this brand or an earlier row of the file.
 * @returns {{ rows: { row, ok, data, platforms, errors, warnings }[], valid: number, invalid: number }}
 */
async function check(strapi, { brandDocumentId, rows }) {
  const out = rows.map((raw, i) => ({ row: i + 1, ...normalizeRow(raw), warnings: [] }));
  const titles = [...new Set(out.map((r) => r.data.title).filter(Boolean))];
  const existing = titles.length
    ? await strapi.documents(CONTENT).findMany({
      filters: { brand: { documentId: brandDocumentId }, archivedAt: { $null: true }, title: { $in: titles } },
      fields: ['title', 'scheduledDate'], limit: 5000,
    })
    : [];
  const seen = new Set(existing.map((c) => dupKey(c.title, c.scheduledDate)));
  for (const r of out) {
    if (!r.data.title) continue;
    const k = dupKey(r.data.title, r.data.scheduledDate);
    if (seen.has(k)) r.warnings.push('duplicate');
    seen.add(k);
  }
  for (const r of out) r.ok = Object.keys(r.errors).length === 0;
  return { rows: out, valid: out.filter((r) => r.ok).length, invalid: out.filter((r) => !r.ok).length };
}

/** Creates the valid rows (invalid ones are skipped). Returns the check result plus what was created. */
async function commit(strapi, { brandDocumentId, rows, user }) {
  const result = await check(strapi, { brandDocumentId, rows });
  const created = [];
  for (const r of result.rows) {
    if (!r.ok) continue;
    const c = await strapi.documents(CONTENT).create({
      data: { ...r.data, brand: brandDocumentId, owner: user.id, version: 1 },
      populate: { brand: { fields: ['documentId'] } },
    });
    // Same history as a post made in the editor.
    await strapi.documents('api::content-revision.content-revision').create({
      data: { content: c.documentId, version: 1, reason: 'create', snapshot: snapshotOf(c), owner: user.id },
    });
    if (r.platforms.length > 1) {
      const set = await destinations.applySet(strapi, c, r.platforms.map((platform) => ({ platform })), user);
      if (set?.error) strapi.log.warn(`[import] row ${r.row}: extra platforms not added (${JSON.stringify(set.error)})`);
    }
    await record(strapi, {
      brandId: brandDocumentId, actor: user, action: 'content.created', entityType: 'content',
      entityId: c.documentId, entityTitle: c.title,
    });
    created.push({ row: r.row, id: c.documentId });
  }
  return { ...result, created };
}

const SNAPSHOT_FIELDS = ['title', 'concept', 'pillar', 'objective', 'platform', 'format', 'hook', 'caption', 'cta', 'hashtags', 'visualBrief', 'videoScript', 'suggestedDate', 'rationale'];
const snapshotOf = (c) => Object.fromEntries(SNAPSHOT_FIELDS.map((k) => [k, c[k] ?? null]));

module.exports = { normalizeRow, check, commit, parseDate, parseTime, MAX_ROWS, FORMATS, IMPORT_STATUSES, PLATFORMS };
