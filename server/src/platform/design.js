'use strict';

/**
 * Staff console: brand colour palette (/admin/design). One row (api::design.brand-theme);
 * empty colours fall back to the built-in palette. Every change needs a reason and the current
 * version and commits with its audit row. The public palette is read by the site at
 * GET /api/design/theme (cached for a short while there).
 */
const { AdminError } = require('./admin');

const THEME = 'api::design.brand-theme';
const AUDIT = 'api::platform.admin-audit';
const PERMISSION = 'platform.design.manage';
const COLORS = ['brand', 'ink', 'pink', 'sun', 'sky', 'lime', 'success', 'warning', 'danger'];
const DEFAULTS = Object.freeze({ brand: '#6C4CF5', ink: '#211C3A', pink: '#FF6FAE', sun: '#FFB23F', sky: '#62C5F4', lime: '#A7E66B', success: '#2FA86A', warning: '#F08C00', danger: '#E5484D' });
const HEX = /^#[0-9a-fA-F]{6}$/;

const err = (status, code, message, fieldErrors) => { throw new AdminError(status, code, message, fieldErrors); };
const pick = (row) => Object.fromEntries(COLORS.map((c) => [c, row && HEX.test(row[c] ?? '') ? row[c].toUpperCase() : null]));

/** The palette as the site uses it: every colour set (built-in where staff left it empty). */
async function publicTheme(strapi) {
  const row = await strapi.documents(THEME).findFirst({}).catch(() => null);
  const custom = pick(row);
  return { colors: Object.fromEntries(COLORS.map((c) => [c, custom[c] ?? DEFAULTS[c]])), custom: COLORS.some((c) => custom[c] !== null), version: Number(row?.version ?? 0) };
}

function createDesignAdmin(strapi) {
  const docs = (uid) => strapi.documents(uid);
  async function get() {
    const row = await docs(THEME).findFirst({});
    return { colors: pick(row), defaults: DEFAULTS, version: Number(row?.version ?? 0) };
  }
  /** Sets the palette. `colors[c]` null/'' = back to the built-in colour; `reset: true` clears all. */
  async function save(who, input = {}, meta = {}) {
    const reasonCode = String(input.reasonCode ?? '').trim().slice(0, 60);
    const reason = String(input.reason ?? '').trim().slice(0, 500);
    if (!reasonCode || reason.length < 5) err(400, 'INVALID_INPUT', 'Give a reason code and a short reason', { reason: 'required' });
    const next = {};
    const e = {};
    for (const c of COLORS) {
      const v = input.reset ? null : input.colors?.[c];
      if (v === null || v === undefined || v === '') next[c] = null;
      else if (typeof v === 'string' && HEX.test(v)) next[c] = v.toUpperCase();
      else e[c] = 'invalid';
    }
    if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Use #RRGGBB colours', e);
    return strapi.db.transaction(async () => {
      const row = await docs(THEME).findFirst({});
      const version = Number(row?.version ?? 0);
      if (input.expectedVersion === undefined || Number(input.expectedVersion) !== version) err(409, 'STALE', 'The palette was changed by someone else. Reload.');
      const before = pick(row);
      const diff = Object.fromEntries(COLORS.filter((c) => before[c] !== next[c]).map((c) => [c, [before[c], next[c]]]));
      if (!Object.keys(diff).length) return { colors: before, defaults: DEFAULTS, version };
      const saved = row
        ? await docs(THEME).update({ documentId: row.documentId, data: { ...next, version: version + 1 } })
        : await docs(THEME).create({ data: { ...next, version: 1 } });
      await docs(AUDIT).create({ data: {
        actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, permission: PERMISSION, occurredAt: new Date().toISOString(),
        action: 'design.theme.update', targetType: 'brand_theme', targetId: 'theme', reasonCode, reason,
        // `result` is what an Idempotency-Key replay answers with, so it has the full response shape.
        sanitizedDiff: { ...diff, ...(input.reset ? { reset: true } : {}) }, requestId: meta.requestId ?? null, idempotencyKey: meta.idempotencyKey ?? null, result: { colors: pick(saved), defaults: DEFAULTS, version: Number(saved.version) },
      } });
      return { colors: pick(saved), defaults: DEFAULTS, version: Number(saved.version) };
    });
  }
  return { get, save };
}

module.exports = { createDesignAdmin, publicTheme, COLORS, DEFAULTS, PERMISSION };
