'use strict';

/**
 * Notification categories and defaults (03-notifications.md §2–3). Pure: no database.
 *
 *  - Category = what the person can mute. ESSENTIAL notices (security, money, contractual
 *    CampBoard steps) are always created, whatever the preference says.
 *  - Only in-app is a P0 channel. Email (P1) and push (P2) are stored as preferences so the
 *    settings page is stable; the one email sender today is STAFF (src/platform/staff-alerts.js).
 */

const CATEGORIES = ['ACCOUNT', 'TEAM', 'CONTENT', 'CAMPBOARD', 'MESSAGES', 'BILLING', 'REWARDS', 'FEEDBACK', 'REMINDERS', 'NEWS', 'STAFF'];
/** Categories the person cannot switch off in-app (they still choose email later). */
const LOCKED = new Set(['ACCOUNT', 'BILLING']);
const CHANNELS = ['in_app', 'email'];
const DIGEST_MODES = ['OFF', 'DAILY', 'WEEKLY'];

// STAFF (work waiting in the staff console) is the one category that emails by default: staff asked to hear about it.
const DEFAULTS = Object.freeze(Object.fromEntries(CATEGORIES.map((c) => [c, { in_app: true, email: c === 'STAFF' }])));

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Merges stored preferences over defaults; unknown keys are dropped. */
function effective(row) {
  const stored = row?.categories && typeof row.categories === 'object' ? row.categories : {};
  const categories = {};
  for (const c of CATEGORIES) {
    const s = stored[c] ?? {};
    categories[c] = {
      in_app: LOCKED.has(c) ? true : typeof s.in_app === 'boolean' ? s.in_app : DEFAULTS[c].in_app,
      email: typeof s.email === 'boolean' ? s.email : DEFAULTS[c].email,
      locked: LOCKED.has(c),
    };
  }
  return {
    categories,
    digestMode: DIGEST_MODES.includes(row?.digestMode) ? row.digestMode : 'OFF',
    quietStart: row?.quietStart ?? null,
    quietEnd: row?.quietEnd ?? null,
    timezone: row?.timezone || 'Asia/Bangkok',
    version: Number(row?.version ?? 0),
  };
}

/** Validates a PATCH body. Returns { data, fieldErrors }. */
function normalizePatch(input = {}, current) {
  const fieldErrors = {};
  const cur = effective(current);
  const categories = {};
  for (const c of CATEGORIES) categories[c] = { in_app: cur.categories[c].in_app, email: cur.categories[c].email };
  if (input.categories !== undefined) {
    if (!input.categories || typeof input.categories !== 'object') fieldErrors.categories = 'invalid';
    else for (const [c, v] of Object.entries(input.categories)) {
      if (!CATEGORIES.includes(c) || !v || typeof v !== 'object') { fieldErrors[`categories.${c}`] = 'invalid'; continue; }
      for (const ch of CHANNELS) {
        if (v[ch] === undefined) continue;
        if (typeof v[ch] !== 'boolean') { fieldErrors[`categories.${c}.${ch}`] = 'invalid'; continue; }
        if (ch === 'in_app' && LOCKED.has(c) && v[ch] === false) { fieldErrors[`categories.${c}.in_app`] = 'essential'; continue; }
        categories[c][ch] = v[ch];
      }
    }
  }
  const data = { categories };
  if (input.digestMode !== undefined) {
    if (!DIGEST_MODES.includes(input.digestMode)) fieldErrors.digestMode = 'invalid';
    else data.digestMode = input.digestMode;
  }
  for (const k of ['quietStart', 'quietEnd']) {
    if (input[k] === undefined) continue;
    if (input[k] === null || input[k] === '') data[k] = null;
    else if (typeof input[k] !== 'string' || !HHMM.test(input[k])) fieldErrors[k] = 'invalid';
    else data[k] = input[k];
  }
  const qs = data.quietStart !== undefined ? data.quietStart : cur.quietStart;
  const qe = data.quietEnd !== undefined ? data.quietEnd : cur.quietEnd;
  if (Boolean(qs) !== Boolean(qe)) fieldErrors.quietEnd = 'pair';
  if (input.timezone !== undefined) {
    if (typeof input.timezone !== 'string' || !validTimezone(input.timezone)) fieldErrors.timezone = 'invalid';
    else data.timezone = input.timezone;
  }
  return { data, fieldErrors };
}

function validTimezone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz.length <= 60; } catch { return false; }
}

/** Should an in-app notice of this category be created for this person? */
function wantsInApp(prefs, category, essential) {
  if (essential || LOCKED.has(category)) return true;
  return prefs.categories[category]?.in_app !== false;
}

/**
 * Safe params: short plain strings/numbers only. Anything else is dropped, and strings are
 * trimmed to 120 characters. The app renders them as text (never HTML).
 */
const PARAM_KEYS = new Set(['brand', 'campaign', 'creator', 'member', 'content', 'role', 'n', 'kind', 'outcome', 'status', 'credits', 'plan', 'days', 'hours', 'decision', 'reward', 'state', 'title', 'username']);
function safeParams(params = {}) {
  const out = {};
  for (const [k, v] of Object.entries(params ?? {})) {
    if (!PARAM_KEYS.has(k) || v === null || v === undefined) continue;
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string') out[k] = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
  }
  return out;
}

/** Bounded unread count for display ("99+" is the app's job; the API caps at 1000). */
const UNREAD_CAP = 1000;

module.exports = { CATEGORIES, LOCKED, CHANNELS, DIGEST_MODES, DEFAULTS, effective, normalizePatch, wantsInApp, safeParams, UNREAD_CAP };
