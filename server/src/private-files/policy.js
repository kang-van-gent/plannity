'use strict';

/**
 * File policy (staff console → Files): how long chat attachments stay available, how long an
 * approved creator-document request stays downloadable, and the per-file size limit.
 * One row (api::private-file.file-policy), created with the defaults on boot. Read with a short
 * cache; a staff save refreshes it at once. Changes apply to files sent / requests approved
 * AFTER the save (each one stores its own expiry).
 */
const UID = 'api::private-file.file-policy';
const DEFAULTS = Object.freeze({ chatAttachmentDays: 7, documentAccessDays: 7, maxFileMb: 10 });
const LIMITS = Object.freeze({ chatAttachmentDays: [1, 90], documentAccessDays: [1, 90], maxFileMb: [1, 25] });
const FIELDS = Object.keys(DEFAULTS);
const TTL_MS = 30_000;

let cached = null;
let cachedAt = 0;

const clamp = (f, v) => {
  const [min, max] = LIMITS[f];
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : DEFAULTS[f];
};
const normalize = (row) => ({ ...Object.fromEntries(FIELDS.map((f) => [f, clamp(f, row?.[f])])), version: Number(row?.version ?? 1) || 1 });

async function seed(strapi) {
  const row = await strapi.documents(UID).findFirst({});
  if (!row) await strapi.documents(UID).create({ data: { ...DEFAULTS, version: 1 } });
  cached = null;
}

/** Current policy (never throws: defaults if the row can't be read). */
async function get(strapi) {
  if (cached && Date.now() - cachedAt < TTL_MS) return cached;
  try {
    cached = normalize(await strapi.documents(UID).findFirst({}));
  } catch (e) {
    strapi.log?.warn?.(`[files] policy unreadable, using defaults: ${e.message}`);
    cached = normalize(null);
  }
  cachedAt = Date.now();
  return cached;
}
const reset = () => { cached = null; };

/** Validates staff input: { values, fieldErrors }. Whole numbers inside LIMITS only. */
function validate(input = {}) {
  const fieldErrors = {};
  const values = {};
  for (const f of FIELDS) {
    const v = input[f];
    const [min, max] = LIMITS[f];
    if (!Number.isInteger(v) || v < min || v > max) fieldErrors[f] = 'invalid';
    else values[f] = v;
  }
  return { values, fieldErrors };
}

module.exports = { UID, DEFAULTS, LIMITS, FIELDS, seed, get, reset, validate, normalize };
