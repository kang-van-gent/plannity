'use strict';

/**
 * Staff console: plan tiers and add-on/credit prices (/admin/pricing).
 *
 * Rules that keep billing safe while prices change:
 *  - Prices apply to new orders only. Orders store their amount when they are created, and paid
 *    periods keep running on what was paid.
 *  - Limits and features (brands, seats, collaboration) apply to everyone on the tier right away.
 *    Lowering seats never removes people: it only stops new invitations.
 *  - 'solo' is the free base plan: always listed, always free, lowest in the order, never deleted.
 *  - A tier someone has bought (subscription or order) or a reward refers to is never deleted:
 *    archive it instead (no sales or renewals, running periods are honoured).
 *  - Every change needs a reason, an Idempotency-Key and the current version, and commits with
 *    its audit row in one transaction. The catalog reloads right after.
 */
const { AdminError } = require('./admin');
const catalog = require('../services/plan-catalog');

const AUDIT = 'api::platform.admin-audit';
const SUB = 'api::subscription.subscription';
const ORDER = 'api::payment-order.payment-order';
const REWARD_EVENT = 'api::reward.reward-event';
const PERMISSION = 'platform.pricing.manage';

const LIMITS = Object.freeze({
  maxTiers: 12, maxListed: 6, maxFeatures: 8, featureLength: 120, nameLength: 40, taglineLength: 200, ctaLength: 40,
  maxPriceSatang: 100_000_000, minPaidSatang: 100, maxBrands: 1000, maxMembers: 1000, maxSortOrder: 10_000,
  maxCreditSatang: 10_000_000, maxStorageMb: 100_000_000,
});
const STATUSES = ['active', 'hidden', 'archived'];
const KEY_RE = /^[a-z][a-z0-9_]{1,23}$/;

const err = (status, code, message, fieldErrors) => { throw new AdminError(status, code, message, fieldErrors); };
const nowISO = () => new Date().toISOString();
const isInt = (v) => Number.isInteger(v);

function reasonOf(input) {
  const reasonCode = String(input?.reasonCode ?? '').trim().slice(0, 60);
  const reason = String(input?.reason ?? '').trim().slice(0, 500);
  if (!reasonCode || reason.length < 5) err(400, 'INVALID_INPUT', 'Give a reason code and a short reason', { reason: 'required' });
  return { reasonCode, reason };
}

const text = (v, max, e, field, { required = false } = {}) => {
  const s = typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : null;
  if (s === null || s.length > max) { e[field] = 'invalid'; return ''; }
  if (required && !s) e[field] = 'required';
  return s;
};
const list = (v, e, field) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > LIMITS.maxFeatures) { e[field] = 'invalid'; return []; }
  const out = v.map((x) => (typeof x === 'string' ? x.trim() : null));
  if (out.some((x) => x === null || x.length > LIMITS.featureLength)) { e[field] = 'invalid'; return []; }
  return out.filter(Boolean);
};

/** Validates a full tier (merged over the current one when updating). */
function validateTier(input, { key }) {
  const e = {};
  const base = key === catalog.BASE_PLAN;
  const t = {
    nameTh: text(input.nameTh, LIMITS.nameLength, e, 'nameTh', { required: true }),
    nameEn: text(input.nameEn, LIMITS.nameLength, e, 'nameEn', { required: true }),
    taglineTh: text(input.taglineTh, LIMITS.taglineLength, e, 'taglineTh'),
    taglineEn: text(input.taglineEn, LIMITS.taglineLength, e, 'taglineEn'),
    ctaTh: text(input.ctaTh, LIMITS.ctaLength, e, 'ctaTh'),
    ctaEn: text(input.ctaEn, LIMITS.ctaLength, e, 'ctaEn'),
    featuresTh: list(input.featuresTh, e, 'featuresTh'),
    featuresEn: list(input.featuresEn, e, 'featuresEn'),
    monthlySatang: input.monthlySatang,
    discountSatang: input.discountSatang ?? null,
    discountEndsAt: input.discountEndsAt ?? null,
    includedBrands: input.includedBrands ?? null,
    maxMembers: input.maxMembers,
    collaboration: input.collaboration === true,
    storageMb: input.storageMb ?? null,
    sortOrder: input.sortOrder,
    status: input.status ?? 'active',
    highlight: input.highlight === true,
  };
  if (!isInt(t.monthlySatang) || t.monthlySatang < 0 || t.monthlySatang > LIMITS.maxPriceSatang) e.monthlySatang = 'invalid';
  else if (base && t.monthlySatang !== 0) e.monthlySatang = 'base_free';
  else if (!base && t.monthlySatang < LIMITS.minPaidSatang) e.monthlySatang = 'min_paid';
  if (t.discountSatang !== null) {
    if (base) e.discountSatang = 'base_free';
    else if (!isInt(t.discountSatang) || t.discountSatang < LIMITS.minPaidSatang) e.discountSatang = 'min_paid';
    else if (isInt(t.monthlySatang) && t.discountSatang >= t.monthlySatang) e.discountSatang = 'below_list';
  }
  if (t.discountEndsAt !== null) {
    const at = typeof t.discountEndsAt === 'string' ? Date.parse(t.discountEndsAt) : NaN;
    if (t.discountSatang === null) e.discountEndsAt = 'needs_discount';
    else if (!Number.isFinite(at)) e.discountEndsAt = 'invalid';
    else t.discountEndsAt = new Date(at).toISOString();
  }
  if (t.includedBrands !== null && (!isInt(t.includedBrands) || t.includedBrands < 1 || t.includedBrands > LIMITS.maxBrands)) e.includedBrands = 'invalid';
  if (base && t.includedBrands === null) e.includedBrands = 'base_capped';
  if (!isInt(t.maxMembers) || t.maxMembers < 1 || t.maxMembers > LIMITS.maxMembers) e.maxMembers = 'invalid';
  if (t.collaboration && isInt(t.maxMembers) && t.maxMembers < 2) e.maxMembers = 'collab_needs_seats';
  if (!t.collaboration && isInt(t.maxMembers)) t.maxMembers = 1; // nobody can be invited without collaboration
  if (t.storageMb !== null && (!isInt(t.storageMb) || t.storageMb < 1 || t.storageMb > LIMITS.maxStorageMb)) e.storageMb = 'invalid';
  if (!isInt(t.sortOrder) || t.sortOrder < 0 || t.sortOrder > LIMITS.maxSortOrder) e.sortOrder = 'invalid';
  else if (base && t.sortOrder !== 0) e.sortOrder = 'base_first';
  else if (!base && t.sortOrder < 1) e.sortOrder = 'after_base';
  if (!STATUSES.includes(t.status)) e.status = 'invalid';
  else if (base && t.status !== 'active') e.status = 'base_active';
  if (t.highlight && t.status !== 'active') e.highlight = 'listed_only';
  if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Check the highlighted fields', e);
  return t;
}

const EDITABLE = ['nameTh', 'nameEn', 'taglineTh', 'taglineEn', 'ctaTh', 'ctaEn', 'featuresTh', 'featuresEn', 'monthlySatang', 'discountSatang', 'discountEndsAt', 'includedBrands', 'maxMembers', 'collaboration', 'storageMb', 'sortOrder', 'status', 'highlight'];
const diffOf = (before, after, fields) => Object.fromEntries(fields.filter((f) => JSON.stringify(before?.[f] ?? null) !== JSON.stringify(after?.[f] ?? null)).map((f) => [f, [before?.[f] ?? null, after?.[f] ?? null]]));

function createPricingAdmin(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const tx = (fn) => strapi.db.transaction(async ({ trx }) => {
    // One pricing change at a time (sort order and highlight are checked across tiers).
    if (trx && strapi.db.config.connection.client === 'postgres') await trx.raw('select pg_advisory_xact_lock(?)', [0x9a1c]);
    return fn();
  });
  const audit = (who, meta, entry) => docs(AUDIT).create({ data: {
    actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, permission: PERMISSION, occurredAt: nowISO(),
    requestId: meta?.requestId ?? null, idempotencyKey: meta?.idempotencyKey ?? null, ...entry,
  } });
  async function after() {
    await catalog.reload(strapi);
    require('../services/entitlements').invalidate();
  }
  const rows = () => docs(catalog.TIER).findMany({ limit: 200 });
  const view = (r) => ({ id: r.documentId, ...catalog.normalizeTier(r) });

  /** How many accounts a tier touches now, and whether anything ever referred to it. */
  async function usage(key) {
    const now = nowISO();
    const [running, subscriptions, orders, pendingOrders] = await Promise.all([
      docs(SUB).count({ filters: { planKey: key, status: 'active', periodStart: { $lte: now }, periodEnd: { $gt: now } } }),
      docs(SUB).count({ filters: { planKey: key } }),
      docs(ORDER).count({ filters: { planKey: key } }),
      docs(ORDER).count({ filters: { planKey: key, status: { $in: ['pending', 'verifying', 'awaiting_review'] } } }),
    ]);
    return { running, subscriptions, orders, pendingOrders };
  }
  async function referencedByRewards(key) {
    try {
      const events = await docs(REWARD_EVENT).findMany({ fields: ['draft', 'key'], limit: 1000 });
      return events.some((ev) => JSON.stringify(ev.draft ?? {}).includes(`"${key}"`) || JSON.stringify(ev.draft ?? {}).includes(`plan:${key}`));
    } catch { return true; } // when unsure, keep the tier
  }

  async function overview() {
    const all = (await rows()).map(view).sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
    const withUsage = await Promise.all(all.map(async (t) => ({ ...t, base: t.key === catalog.BASE_PLAN, usage: await usage(t.key) })));
    const s = await docs(catalog.SETTING).findFirst({});
    return {
      plans: withUsage,
      settings: s ? { additionalBrandMonthlySatang: s.additionalBrandMonthlySatang, aiContentCreditSatang: s.aiContentCreditSatang, aiBriefCreditSatang: s.aiBriefCreditSatang, version: Number(s.version ?? 1) } : null,
      limits: LIMITS, basePlan: catalog.BASE_PLAN, source: catalog.snapshot().source,
    };
  }

  async function checkAcross(t, key, others) {
    const e = {};
    if (others.some((o) => o.sortOrder === t.sortOrder)) e.sortOrder = 'taken';
    const listed = others.filter((o) => o.status === 'active').length + (t.status === 'active' ? 1 : 0);
    if (listed > LIMITS.maxListed) e.status = 'too_many_listed';
    if (Object.keys(e).length) err(409, 'INVALID_INPUT', 'Check the highlighted fields', e);
    // One highlighted tier: highlighting this one clears the others.
    if (t.highlight) for (const o of others.filter((x) => x.highlight)) await docs(catalog.TIER).update({ documentId: o.documentId, data: { highlight: false, version: Number(o.version ?? 1) + 1 } });
  }

  async function createPlan(who, input = {}, meta) {
    const r = reasonOf(input);
    const key = String(input.key ?? '').trim();
    if (!KEY_RE.test(key)) err(400, 'INVALID_INPUT', 'Use 2 to 24 lowercase letters, digits or _ (starting with a letter)', { key: 'invalid' });
    const t = validateTier(input, { key });
    const result = await tx(async () => {
      const all = await rows();
      if (all.some((x) => x.key === key)) err(409, 'CONFLICT', 'A tier with this key already exists', { key: 'taken' });
      if (all.length >= LIMITS.maxTiers) err(409, 'CONFLICT', `At most ${LIMITS.maxTiers} tiers`, { key: 'too_many' });
      await checkAcross(t, key, all);
      const row = await docs(catalog.TIER).create({ data: { key, ...t, version: 1 } });
      const out = view(row);
      await audit(who, meta, { action: 'pricing.plan.create', targetType: 'plan_tier', targetId: key, ...r, sanitizedDiff: diffOf({}, out, EDITABLE), result: { key, version: out.version } });
      return out;
    });
    await after();
    return result;
  }

  async function updatePlan(who, key, input = {}, meta) {
    const r = reasonOf(input);
    const result = await tx(async () => {
      const all = await rows();
      const row = all.find((x) => x.key === key);
      if (!row) err(404, 'NOT_FOUND', 'Tier not found');
      if (input.expectedVersion === undefined || Number(input.expectedVersion) !== Number(row.version ?? 1)) err(409, 'STALE', 'This tier was changed by someone else. Reload.');
      const before = view(row);
      const merged = Object.fromEntries(EDITABLE.map((f) => [f, input[f] === undefined ? before[f] : input[f]]));
      const t = validateTier(merged, { key });
      await checkAcross(t, key, all.filter((x) => x.key !== key));
      const diff = diffOf(before, t, EDITABLE);
      if (!Object.keys(diff).length) return before;
      const next = await docs(catalog.TIER).update({ documentId: row.documentId, data: { ...t, version: before.version + 1 } });
      const out = view(next);
      await audit(who, meta, { action: 'pricing.plan.update', targetType: 'plan_tier', targetId: key, ...r, sanitizedDiff: diff, result: { key, version: out.version } });
      return out;
    });
    await after();
    return result;
  }

  async function deletePlan(who, key, input = {}, meta) {
    const r = reasonOf(input);
    if (key === catalog.BASE_PLAN) err(409, 'CONFLICT', 'The free base plan cannot be deleted');
    const result = await tx(async () => {
      const row = await docs(catalog.TIER).findFirst({ filters: { key } });
      if (!row) err(404, 'NOT_FOUND', 'Tier not found');
      if (input.expectedVersion === undefined || Number(input.expectedVersion) !== Number(row.version ?? 1)) err(409, 'STALE', 'This tier was changed by someone else. Reload.');
      const u = await usage(key);
      if (u.subscriptions || u.orders || (await referencedByRewards(key))) {
        err(409, 'IN_USE', 'Someone has bought this tier or a reward refers to it. Archive it instead: it stops selling and running periods are honoured.', { key: 'in_use' });
      }
      await docs(catalog.TIER).delete({ documentId: row.documentId });
      await audit(who, meta, { action: 'pricing.plan.delete', targetType: 'plan_tier', targetId: key, ...r, sanitizedDiff: diffOf(view(row), {}, EDITABLE), result: { key, deleted: true } });
      return { key, deleted: true };
    });
    await after();
    return result;
  }

  async function updateSettings(who, input = {}, meta) {
    const r = reasonOf(input);
    const e = {};
    const pick = (f, min, max) => { const v = input[f]; if (!isInt(v) || v < min || v > max) e[f] = 'invalid'; return v; };
    const next = {
      additionalBrandMonthlySatang: pick('additionalBrandMonthlySatang', LIMITS.minPaidSatang, LIMITS.maxPriceSatang),
      aiContentCreditSatang: pick('aiContentCreditSatang', LIMITS.minPaidSatang, LIMITS.maxCreditSatang),
      aiBriefCreditSatang: pick('aiBriefCreditSatang', LIMITS.minPaidSatang, LIMITS.maxCreditSatang),
    };
    if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Check the highlighted fields', e);
    const result = await tx(async () => {
      const row = await docs(catalog.SETTING).findFirst({});
      if (!row) err(409, 'CONFLICT', 'Pricing settings are not set up yet. Restart the server once.');
      if (input.expectedVersion === undefined || Number(input.expectedVersion) !== Number(row.version ?? 1)) err(409, 'STALE', 'Prices were changed by someone else. Reload.');
      const fields = Object.keys(next);
      const diff = diffOf(row, next, fields);
      if (!Object.keys(diff).length) return { ...next, version: Number(row.version ?? 1) };
      const saved = await docs(catalog.SETTING).update({ documentId: row.documentId, data: { ...next, version: Number(row.version ?? 1) + 1 } });
      await audit(who, meta, { action: 'pricing.settings.update', targetType: 'pricing_settings', targetId: 'pricing', ...r, sanitizedDiff: diff, result: { version: saved.version } });
      return { ...next, version: Number(saved.version) };
    });
    await after();
    return result;
  }

  return { overview, createPlan, updatePlan, deletePlan, updateSettings };
}

/** Public price list for the website and checkout: listed tiers only (hidden/archived ones are not advertised). */
function publicCatalog() {
  const c = catalog.snapshot();
  const tier = (t) => ({
    key: t.key, name: { th: t.nameTh, en: t.nameEn }, tagline: { th: t.taglineTh, en: t.taglineEn }, cta: { th: t.ctaTh, en: t.ctaEn },
    features: { th: t.featuresTh, en: t.featuresEn }, monthlySatang: catalog.effectivePrice(t), listMonthlySatang: t.monthlySatang,
    discountEndsAt: catalog.activeDiscount(t) !== null ? t.discountEndsAt : null, includedBrands: t.includedBrands, maxMembers: t.maxMembers,
    collaboration: t.collaboration, highlight: t.highlight, status: t.status, sortOrder: t.sortOrder,
  });
  return {
    currency: 'THB', basePlan: catalog.BASE_PLAN,
    plans: c.tiers.filter((t) => t.status === 'active').map(tier),
    // Names of every tier (also hidden/archived), so past orders and running periods still show a label.
    names: Object.fromEntries(c.tiers.map((t) => [t.key, { th: t.nameTh, en: t.nameEn }])),
    additionalBrandMonthlySatang: c.settings.additionalBrandMonthlySatang,
    aiContentCreditSatang: c.settings.aiContentCreditSatang,
    aiBriefCreditSatang: c.settings.aiBriefCreditSatang,
  };
}

module.exports = { createPricingAdmin, publicCatalog, validateTier, LIMITS, PERMISSION };
