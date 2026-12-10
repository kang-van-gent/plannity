'use strict';

/**
 * Pure reward rules (02-rewards-events.md): config validation, Asia/Bangkok periods,
 * allowlisted eligibility predicates, coupon maths and referral codes. No database here,
 * so every rule is unit-tested (test/rewards.test.js).
 *
 * Money is integer satang, credits are integers. Nothing in this file trusts a client value:
 * the service passes facts it loaded itself.
 */
const crypto = require('node:crypto');

const KINDS = ['CREDIT', 'SUBSCRIPTION_TRIAL', 'COUPON', 'CAMPAIGN_CAPACITY', 'BADGE'];
/** Kinds staff may publish today. CAMPAIGN_CAPACITY waits for the capacity entitlement (BLOCKED), BADGE has no display yet. */
const PUBLISHABLE_KINDS = ['CREDIT', 'SUBSCRIPTION_TRIAL', 'COUPON'];
/** What promotional credits may pay for (the only credit spend today is publishing a CampBoard campaign). */
const CREDIT_SKUS = ['campaign_publish', 'ai_generation'];
/** What a coupon may discount: the checkout's order kinds (plans per plan key). */
// Plans come from the staff-managed catalog: any paid plan that isn't archived.
const offeredPlans = () => { const P = require('../utils/pricing'); return P.paidPlanKeys().filter((k) => P.tierOf(k)?.status !== 'archived'); };
const couponSkus = () => [...offeredPlans().map((k) => `plan:${k}`), 'renewal', 'credits', 'brand_addon', 'storage_addon'];
const RECURRENCE = ['once', 'weekly', 'monthly'];
const ACCOUNT_MODES = ['any', 'hiring', 'creator'];
const PREDICATES = {
  open: {},
  email_verified: {},
  account_created_after_start: {},
  account_age_max_days: { days: [1, 365] },
  plan_is_solo: {},
  has_fulfilled_purchase: { minSatang: [0, 100_000_000] },
  creator_identity_verified: {},
  brand_verified: {},
};
const LIMITS = Object.freeze({ maxCredits: 500, maxQuota: 1_000_000, maxCreditLimit: 10_000_000, maxDays: 365, maxRuleItems: 6, maxText: 400, maxTitle: 80 });

const DAY = 864e5;
const BKK_OFFSET = 7 * 3600_000; // Asia/Bangkok has no DST

// ------------------------------------------------------------------ time & periods

const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));
/** 'YYYY-MM-DD' in Asia/Bangkok. */
const bangkokDate = (at = Date.now()) => new Date(toMs(at) + BKK_OFFSET).toISOString().slice(0, 10);
/** ISO week key of a Bangkok date, Monday–Sunday: '2026-W50'. */
function isoWeekKey(localDate) {
  const d = new Date(`${localDate}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thursday = new Date(d.getTime() + (3 - dow) * DAY);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = 1 + Math.floor((thursday.getTime() - yearStart) / (7 * DAY));
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
/** Claim period for a recurrence, decided by trusted server time in Asia/Bangkok. */
function periodKey(recurrence, at = Date.now()) {
  if (recurrence === 'weekly') return isoWeekKey(bangkokDate(at));
  if (recurrence === 'monthly') return bangkokDate(at).slice(0, 7);
  return 'lifetime';
}
const addDays = (at, days) => new Date(toMs(at) + days * DAY).toISOString();

/**
 * Lifecycle phase shown to staff and users. Stored status is DRAFT / PUBLISHED / PAUSED / ARCHIVED;
 * SCHEDULED / ACTIVE / ENDED follow from the published window and the current UTC time
 * (never from a scheduler having run).
 */
function phase(event, at = Date.now()) {
  if (!event || event.status === 'DRAFT') return 'DRAFT';
  if (event.status === 'ARCHIVED') return 'ARCHIVED';
  const now = toMs(at);
  if (event.endAt && now >= toMs(event.endAt)) return 'ENDED';
  if (event.status === 'PAUSED') return 'PAUSED';
  if (event.startAt && now < toMs(event.startAt)) return 'SCHEDULED';
  return 'ACTIVE';
}

// ------------------------------------------------------------------ config

const isInt = (v) => Number.isSafeInteger(v);
const between = (v, lo, hi) => isInt(v) && v >= lo && v <= hi;
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const optText = (v, max) => v === undefined || v === null || v === '' || (typeof v === 'string' && v.length <= max);
const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** Fills defaults so older drafts and partial saves keep working. Never adds money a draft did not state. */
function normalizeConfig(input = {}, kind = 'CLAIMABLE') {
  const c = JSON.parse(JSON.stringify(input ?? {}));
  c.title ??= { th: '', en: '' };
  c.description ??= { th: '', en: '' };
  c.terms ??= { th: '', en: '' };
  c.audience = { accountMode: 'any', scope: 'USER', ...(c.audience ?? {}) };
  c.recurrence ??= 'once';
  c.maxPerPeriod ??= 1;
  c.maxPerLifetime ??= c.recurrence === 'once' ? 1 : null;
  c.claimMode ??= 'manual';
  c.claimGraceDays ??= 0;
  c.rule ??= { op: 'AND', items: [{ type: 'open' }] };
  c.budget = { quotaTotal: null, creditLimit: null, ...(c.budget ?? {}) };
  c.termsVersion ??= '1';
  if (kind === 'REFERRAL') {
    c.referral = { referrerCredits: 2, inviteeCredits: 1, monthlyInviterCap: 20, windowDays: 30, creditExpiresInDays: 60, ...(c.referral ?? {}) };
    c.reward = { kind: 'CREDIT', amount: 0, expiresInDays: c.referral.creditExpiresInDays, skus: CREDIT_SKUS };
  } else {
    c.reward = { kind: 'CREDIT', ...(c.reward ?? {}) };
    if (c.reward.kind === 'CREDIT') { c.reward.expiresInDays ??= 60; c.reward.skus ??= [...CREDIT_SKUS]; }
    if (c.reward.kind === 'SUBSCRIPTION_TRIAL') { c.reward.planKey ??= 'team'; c.reward.trialDays ??= 30; c.reward.activateWithinDays ??= 30; }
    if (c.reward.kind === 'COUPON') c.reward.coupon = { type: 'percent', firstPurchaseOnly: false, redeemWithinDays: 30, minPurchaseSatang: 0, ...(c.reward.coupon ?? {}) };
  }
  return c;
}

/**
 * Server-side bounds (§4). Returns { field: code } — empty when the config can be published.
 * `draftOnly` skips the checks that only matter at publish (dates in the future etc.).
 */
function validateConfig(config, { kind = 'CLAIMABLE', at = Date.now(), draftOnly = false } = {}) {
  const e = {};
  const c = config ?? {};
  if (!text(c.title?.th, LIMITS.maxTitle) && !text(c.title?.en, LIMITS.maxTitle)) e.title = 'required';
  for (const lang of ['th', 'en']) {
    if (!optText(c.title?.[lang], LIMITS.maxTitle)) e.title = 'too_long';
    if (!optText(c.description?.[lang], LIMITS.maxText)) e.description = 'too_long';
    if (!optText(c.terms?.[lang], 2000)) e.terms = 'too_long';
  }
  if (c.artwork !== undefined && c.artwork !== null && !(typeof c.artwork === 'string' && /^[\w./-]{1,200}$/.test(c.artwork))) e.artwork = 'invalid';
  if (!ACCOUNT_MODES.includes(c.audience?.accountMode)) e['audience.accountMode'] = 'invalid';
  if (!['USER', 'BILLING_OWNER'].includes(c.audience?.scope)) e['audience.scope'] = 'invalid';
  if (!isIso(c.startAt)) e.startAt = 'required';
  if (!isIso(c.endAt)) e.endAt = 'required';
  if (isIso(c.startAt) && isIso(c.endAt) && Date.parse(c.startAt) >= Date.parse(c.endAt)) e.endAt = 'before_start';
  if (!e.endAt && !draftOnly && isIso(c.endAt) && Date.parse(c.endAt) <= toMs(at)) e.endAt = 'in_past';
  if (!RECURRENCE.includes(c.recurrence)) e.recurrence = 'invalid';
  if (!between(c.maxPerPeriod, 1, 50)) e.maxPerPeriod = 'invalid';
  if (c.maxPerLifetime !== null && c.maxPerLifetime !== undefined && !between(c.maxPerLifetime, 1, 1000)) e.maxPerLifetime = 'invalid';
  if (c.recurrence === 'once' && c.maxPerLifetime !== 1) e.maxPerLifetime = 'once_means_one';
  if (!['manual', 'automatic'].includes(c.claimMode)) e.claimMode = 'invalid';
  if (!between(c.claimGraceDays, 0, 30)) e.claimGraceDays = 'invalid';
  if (c.budget?.quotaTotal !== null && c.budget?.quotaTotal !== undefined && !between(c.budget.quotaTotal, 1, LIMITS.maxQuota)) e['budget.quotaTotal'] = 'invalid';
  if (c.budget?.creditLimit !== null && c.budget?.creditLimit !== undefined && !between(c.budget.creditLimit, 1, LIMITS.maxCreditLimit)) e['budget.creditLimit'] = 'invalid';
  if (!(typeof c.termsVersion === 'string' && /^[\w.-]{1,40}$/.test(c.termsVersion))) e.termsVersion = 'invalid';
  Object.assign(e, validateRule(c.rule));

  if (kind === 'REFERRAL') {
    const r = c.referral ?? {};
    if (!between(r.referrerCredits, 0, LIMITS.maxCredits)) e['referral.referrerCredits'] = 'invalid';
    if (!between(r.inviteeCredits, 0, LIMITS.maxCredits)) e['referral.inviteeCredits'] = 'invalid';
    if (r.referrerCredits === 0 && r.inviteeCredits === 0) e['referral.referrerCredits'] = 'nothing_to_give';
    if (!between(r.monthlyInviterCap, 0, 1000)) e['referral.monthlyInviterCap'] = 'invalid';
    if (!between(r.windowDays, 1, 180)) e['referral.windowDays'] = 'invalid';
    if (!between(r.creditExpiresInDays, 1, LIMITS.maxDays)) e['referral.creditExpiresInDays'] = 'invalid';
    if (c.budget?.quotaTotal === null || c.budget?.quotaTotal === undefined) e['budget.quotaTotal'] = 'required';
    return e;
  }

  const r = c.reward ?? {};
  if (!KINDS.includes(r.kind)) e['reward.kind'] = 'invalid';
  else if (!PUBLISHABLE_KINDS.includes(r.kind)) e['reward.kind'] = 'unsupported';
  if (r.kind === 'CREDIT') {
    if (!between(r.amount, 1, LIMITS.maxCredits)) e['reward.amount'] = 'invalid';
    if (!between(r.expiresInDays, 1, LIMITS.maxDays)) e['reward.expiresInDays'] = 'invalid';
    if (!Array.isArray(r.skus) || !r.skus.length || r.skus.some((s) => !CREDIT_SKUS.includes(s))) e['reward.skus'] = 'invalid';
  }
  if (r.kind === 'SUBSCRIPTION_TRIAL') {
    if (!offeredPlans().includes(r.planKey)) e['reward.planKey'] = 'invalid';
    if (!between(r.trialDays, 1, 90)) e['reward.trialDays'] = 'invalid';
    if (!between(r.activateWithinDays, 1, 180)) e['reward.activateWithinDays'] = 'invalid';
    if (c.recurrence !== 'once') e.recurrence = 'trial_once_only';
  }
  if (r.kind === 'COUPON') Object.assign(e, validateCoupon(r.coupon));
  return e;
}

function validateCoupon(cp = {}) {
  const e = {};
  if (cp.type === 'percent') { if (!between(cp.percent, 1, 100)) e['reward.coupon.percent'] = 'invalid'; }
  else if (cp.type === 'fixed') { if (!between(cp.amountSatang, 100, 100_000_000)) e['reward.coupon.amountSatang'] = 'invalid'; }
  else e['reward.coupon.type'] = 'invalid';
  if (!Array.isArray(cp.skus) || !cp.skus.length || cp.skus.some((s) => !couponSkus().includes(s))) e['reward.coupon.skus'] = 'invalid';
  if (!between(cp.minPurchaseSatang ?? 0, 0, 100_000_000)) e['reward.coupon.minPurchaseSatang'] = 'invalid';
  if (cp.maxDiscountSatang !== null && cp.maxDiscountSatang !== undefined && !between(cp.maxDiscountSatang, 100, 100_000_000)) e['reward.coupon.maxDiscountSatang'] = 'invalid';
  if (cp.type === 'percent' && (cp.maxDiscountSatang === null || cp.maxDiscountSatang === undefined)) e['reward.coupon.maxDiscountSatang'] = 'required';
  if (!between(cp.redeemWithinDays, 1, 180)) e['reward.coupon.redeemWithinDays'] = 'invalid';
  if (typeof cp.firstPurchaseOnly !== 'boolean') e['reward.coupon.firstPurchaseOnly'] = 'invalid';
  return e;
}

/** Bounded AND/OR of allowlisted typed predicates — never code or SQL. */
function validateRule(rule) {
  if (!rule || !['AND', 'OR'].includes(rule.op) || !Array.isArray(rule.items) || !rule.items.length || rule.items.length > LIMITS.maxRuleItems) return { rule: 'invalid' };
  for (const item of rule.items) {
    const spec = PREDICATES[item?.type];
    if (!spec) return { rule: 'unknown_predicate' };
    for (const [k, [lo, hi]] of Object.entries(spec)) if (!between(item.params?.[k], lo, hi)) return { rule: `invalid_param:${item.type}.${k}` };
    for (const k of Object.keys(item.params ?? {})) if (!(k in spec)) return { rule: `unknown_param:${item.type}.${k}` };
  }
  return {};
}

/**
 * Facts (loaded by the service from source records): { emailVerified, createdAt, planKey,
 * fulfilledPurchaseSatang (largest single fulfilled order), creatorIdentityVerified, brandVerified, accountTypes }.
 * Returns { ok, failed: [predicate types that are not met] }.
 */
function evaluateRule(rule, facts, { eventStartAt, at = Date.now() } = {}) {
  const check = (item) => {
    const p = item.params ?? {};
    switch (item.type) {
      case 'open': return true;
      case 'email_verified': return facts.emailVerified === true;
      case 'account_created_after_start': return Boolean(eventStartAt && facts.createdAt && toMs(facts.createdAt) >= toMs(eventStartAt));
      case 'account_age_max_days': return Boolean(facts.createdAt && toMs(at) - toMs(facts.createdAt) <= p.days * DAY);
      case 'plan_is_solo': return facts.planKey === 'solo';
      case 'has_fulfilled_purchase': return Number(facts.fulfilledPurchaseSatang ?? 0) >= Math.max(1, p.minSatang ?? 0);
      case 'creator_identity_verified': return facts.creatorIdentityVerified === true;
      case 'brand_verified': return facts.brandVerified === true;
      default: return false; // unknown predicates never pass
    }
  };
  const results = (rule?.items ?? []).map((i) => [i.type, check(i)]);
  const ok = rule?.op === 'OR' ? results.some(([, v]) => v) : results.length > 0 && results.every(([, v]) => v);
  return { ok, failed: results.filter(([, v]) => !v).map(([t]) => t) };
}

/** Audience gate: accountTypes are onboarding intents (never privileges), used only for targeting. */
function audienceMatches(audience, facts) {
  if (!audience || audience.accountMode === 'any') return true;
  const types = facts.accountTypes ?? [];
  if (audience.accountMode === 'creator') return types.includes('creator');
  return !types.length || types.some((t) => t !== 'creator');
}

/** Largest face value staff could be giving away (shown before publish; not a cash cost). */
function maxExposure(config, kind, { creditPriceSatang = 1000, planPrices = {} } = {}) {
  const c = config ?? {};
  const quota = c.budget?.quotaTotal ?? null;
  if (kind === 'REFERRAL') {
    const per = (c.referral?.referrerCredits ?? 0) + (c.referral?.inviteeCredits ?? 0);
    return { unit: 'credits', perClaim: per, total: quota === null ? null : Math.min(per * quota, c.budget?.creditLimit ?? Infinity), faceValueSatang: quota === null ? null : per * quota * creditPriceSatang };
  }
  const r = c.reward ?? {};
  let perSatang = 0;
  let perUnits = 0;
  if (r.kind === 'CREDIT') { perUnits = r.amount ?? 0; perSatang = perUnits * creditPriceSatang; }
  if (r.kind === 'SUBSCRIPTION_TRIAL') perSatang = Math.round((planPrices[r.planKey] ?? 0) * (r.trialDays ?? 0) / 30);
  if (r.kind === 'COUPON') perSatang = r.coupon?.type === 'fixed' ? r.coupon.amountSatang ?? 0 : r.coupon?.maxDiscountSatang ?? 0;
  const creditCap = r.kind === 'CREDIT' && c.budget?.creditLimit ? c.budget.creditLimit : Infinity;
  const totalUnits = quota === null ? null : Math.min(perUnits * quota, creditCap);
  return { unit: r.kind === 'CREDIT' ? 'credits' : 'satang', perClaim: r.kind === 'CREDIT' ? perUnits : perSatang, total: r.kind === 'CREDIT' ? totalUnits : quota === null ? null : perSatang * quota, faceValueSatang: quota === null ? null : perSatang * quota };
}

// ------------------------------------------------------------------ coupons

/** Order kind → coupon SKU. */
const skuOfOrder = (order) => (order.kind === 'plan' ? `plan:${order.planKey}` : order.kind);

/**
 * Discount for one order (integer satang, rounded down so the payer never owes a fraction).
 * Returns { discountSatang, netSatang } or { error: 'COUPON_NOT_APPLICABLE', reason }.
 */
function couponDiscount(rules, { sku, listSatang, isFirstPurchase }) {
  const list = Number(listSatang);
  if (!Number.isSafeInteger(list) || list <= 0) return { error: 'COUPON_NOT_APPLICABLE', reason: 'amount' };
  if (!rules?.skus?.includes(sku)) return { error: 'COUPON_NOT_APPLICABLE', reason: 'sku' };
  if (list < Number(rules.minPurchaseSatang ?? 0)) return { error: 'COUPON_NOT_APPLICABLE', reason: 'min_purchase' };
  if (rules.firstPurchaseOnly && !isFirstPurchase) return { error: 'COUPON_NOT_APPLICABLE', reason: 'first_purchase' };
  let d = rules.type === 'fixed' ? Number(rules.amountSatang) : Math.floor((list * Number(rules.percent)) / 100);
  if (rules.maxDiscountSatang !== null && rules.maxDiscountSatang !== undefined) d = Math.min(d, Number(rules.maxDiscountSatang));
  d = Math.max(0, Math.min(d, list));
  return { discountSatang: d, netSatang: list - d };
}

// ------------------------------------------------------------------ referral codes

// Crockford-style alphabet without look-alikes (0/O, 1/I/L) and without vowels that spell words.
const CODE_ALPHABET = '23456789BCDFGHJKMNPQRSTVWXYZ';
/** Random, collision-resistant, human-friendly: PLAN-8X2K7P (28^6 ≈ 482M). Never derived from id/email. */
function newReferralCode(random = crypto.randomBytes) {
  const bytes = random(12);
  let out = '';
  for (let i = 0; out.length < 6 && i < bytes.length; i++) if (bytes[i] < 252) out += CODE_ALPHABET[bytes[i] % 28]; // 252 = 9×28: no modulo bias
  while (out.length < 6) out += CODE_ALPHABET[crypto.randomInt(28)];
  return `PLAN-${out}`;
}
/** Case/space/dash-insensitive form, or null when it cannot be a code. */
function normalizeCode(input) {
  if (typeof input !== 'string' || input.length > 24) return null;
  const s = input.toUpperCase().replace(/[\s-]/g, '');
  const body = s.startsWith('PLAN') ? s.slice(4) : s;
  if (!/^[2-9B-Z]{6}$/.test(body) || [...body].some((ch) => !CODE_ALPHABET.includes(ch))) return null;
  return `PLAN-${body}`;
}

module.exports = {
  KINDS, PUBLISHABLE_KINDS, CREDIT_SKUS, get COUPON_SKUS() { return couponSkus(); }, get TRIAL_PLANS() { return offeredPlans(); }, RECURRENCE, PREDICATES, LIMITS,
  bangkokDate, isoWeekKey, periodKey, addDays, phase, toMs,
  normalizeConfig, validateConfig, validateRule, evaluateRule, audienceMatches, maxExposure,
  skuOfOrder, couponDiscount, newReferralCode, normalizeCode, CODE_ALPHABET,
};
