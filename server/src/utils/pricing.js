'use strict';

/**
 * Commercial rules from pricing.md v0.2 — the authoritative copy.
 * app/app/utils/pricing.ts mirrors the numbers for display only; keep them in sync.
 *
 * Money is integer satang. Prices can be overridden per environment
 * (PLAN_TEAM_PRICE_SATANG, …) without touching code.
 *
 * Billing boundary: plans and brand add-ons belong to the paying account (the
 * user who created/owns the brands — brand.owner), never to a brand. Brand
 * membership stays brand-scoped.
 */

const catalog = require('../services/plan-catalog');

/**
 * The price list in the shape every caller uses:
 *   { currency, plans: { [key]: { key, monthlySatang, includedBrands, maxMembers, collaboration, status, sortOrder } },
 *     order: [keys by sortOrder], additionalBrandMonthlySatang, aiContentCreditSatang, aiBriefCreditSatang }
 * Plans come from the staff-managed catalog (src/services/plan-catalog.js). Passing `env` builds the
 * built-in list instead (tests, and the seed).
 */
function pricing(env) {
  const c = env === undefined ? catalog.snapshot() : (() => { const d = catalog.defaults(env); return { tiers: d.tiers.map(catalog.normalizeTier), settings: d.settings }; })();
  const plans = {};
  const now = Date.now();
  // monthlySatang is what a new order pays now (the sale price while a discount runs); the list price stays alongside.
  for (const t of c.tiers) plans[t.key] = { key: t.key, monthlySatang: catalog.effectivePrice(t, now), listMonthlySatang: t.monthlySatang, discountEndsAt: catalog.activeDiscount(t, now) !== null ? t.discountEndsAt : null, includedBrands: t.includedBrands, maxMembers: t.maxMembers, collaboration: t.collaboration, status: t.status, sortOrder: t.sortOrder };
  return {
    currency: 'THB', plans, order: c.tiers.map((t) => t.key),
    additionalBrandMonthlySatang: c.settings.additionalBrandMonthlySatang,
    aiContentCreditSatang: c.settings.aiContentCreditSatang,
    aiBriefCreditSatang: c.settings.aiBriefCreditSatang,
  };
}

const BASE_PLAN = catalog.BASE_PLAN;
/** Every known plan, lowest first (archived ones too: running periods still count). */
const planKeys = () => catalog.snapshot().tiers.map((t) => t.key);
/** Plans that are paid for (everything but the free base plan). */
const paidPlanKeys = () => planKeys().filter((k) => k !== BASE_PLAN);
const tierOf = (k) => catalog.snapshot().byKey.get(k) ?? null;
/** For sale to anyone (listed). */
const purchasable = (k) => k !== BASE_PLAN && tierOf(k)?.status === 'active';
/** Current subscribers may buy another month (listed or hidden, not archived). */
const renewable = (k) => k !== BASE_PLAN && ['active', 'hidden'].includes(tierOf(k)?.status);
/** The plan covers every owned brand while it runs (no included-brand cap). */
const unlimitedBrands = (k) => k !== BASE_PLAN && tierOf(k)?.includedBrands === null;
/** Owned brands that are free on this plan (the base plan's allowance once a plan lapses). */
const includedBrandsOf = (k) => { const t = tierOf(k) ?? tierOf(BASE_PLAN); return t?.includedBrands ?? null; };

const rank = (k) => catalog.snapshot().tiers.findIndex((t) => t.key === k);

/** Centralised entitlement flags (pricing.md §6), from the plan's collaboration switch. Post preview + manual briefs are on every plan. */
function featureFlags(planKey) {
  const collab = Boolean(tierOf(planKey)?.collaboration);
  return { collaboration: collab, memberPositions: collab, taskAssignment: collab, taskReview: collab, postPreview: true, creativeBrief: true, socialConnections: collab };
}

const isActiveAt = (row, now) => row && row.status === 'active' && row.periodStart <= now && now < row.periodEnd;

/** Highest plan with a period covering `now` (Solo when none). */
function activePlan(subscriptions, now = new Date().toISOString()) {
  let best = { planKey: 'solo', periodEnd: null };
  for (const s of subscriptions || []) {
    if (!isActiveAt(s, now) || s.planKey === BASE_PLAN || rank(s.planKey) < 0) continue;
    if (rank(s.planKey) > rank(best.planKey) || (s.planKey === best.planKey && s.periodEnd > best.periodEnd)) best = { planKey: s.planKey, periodEnd: s.periodEnd };
  }
  // A paid plan's coverage continues through back-to-back periods of the same plan.
  if (best.periodEnd) {
    let end = best.periodEnd;
    for (let moved = true; moved;) {
      moved = false;
      for (const s of subscriptions) {
        if (s.status === 'active' && s.planKey === best.planKey && s.periodStart <= end && s.periodEnd > end) { end = s.periodEnd; moved = true; }
      }
    }
    best.periodEnd = end;
  }
  return best;
}

/** Brand add-on units active at `now`. */
function activeAddonUnits(addons, now = new Date().toISOString()) {
  return (addons || []).filter((a) => a.status === 'active' && a.periodStart <= now && now < a.periodEnd).reduce((n, a) => n + Number(a.quantity || 0), 0);
}

/** Owned-brand capacity: null = unlimited (Studio). Solo/Team = 2 + active add-on units. */
function brandCapacity(planKey, addonUnits, cfg = pricing()) {
  const plan = cfg.plans[planKey] || cfg.plans[BASE_PLAN];
  return plan.includedBrands === null ? null : plan.includedBrands + Number(addonUnits || 0);
}

/** Why the owner may not create another brand (null = allowed). Archived brands still count. */
function brandLimitError(planKey, addonUnits, ownedCount, cfg = pricing()) {
  const cap = brandCapacity(planKey, addonUnits, cfg);
  return cap !== null && ownedCount >= cap ? 'brand_limit' : null;
}

/**
 * Seats = unique people across every brand the account owns, owner included.
 * A collaborator in several of the owner's brands counts once; a pending
 * invitation reserves a seat unless that person is already counted.
 */
function seatCount({ members = [], pendingEmails = [] }) {
  const ids = new Set();
  const emails = new Set();
  for (const m of members) {
    ids.add(String(m.userId));
    if (m.email) emails.add(String(m.email).toLowerCase());
  }
  let n = ids.size;
  const seen = new Set();
  for (const e of pendingEmails) {
    const k = String(e).toLowerCase();
    if (!emails.has(k) && !seen.has(k)) { seen.add(k); n++; }
  }
  return n;
}

/**
 * Why the owner may not add `email` (null = allowed). Someone already counted
 * (a member of another owned brand, or already invited elsewhere) uses no new seat.
 */
function seatError(planKey, usage, email, cfg = pricing()) {
  const plan = cfg.plans[planKey] || cfg.plans[BASE_PLAN];
  if (!plan.collaboration) return 'plan_required';
  const k = String(email || '').toLowerCase();
  const alreadyCounted = usage.members.some((m) => String(m.email || '').toLowerCase() === k) || usage.pendingEmails.some((e) => String(e).toLowerCase() === k);
  if (alreadyCounted) return null;
  return seatCount(usage) + 1 > plan.maxMembers ? 'seat_limit' : null;
}

function addMonths(iso, n) {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + n);
  if (d.getUTCDate() < day) d.setUTCDate(0); // 31 Jan + 1 month → 28/29 Feb
  return d.toISOString();
}

/**
 * When a newly paid month of `planKey` runs. MVP policy (no proration):
 *  - same plan as the current one → extends from its end (renewal)
 *  - higher plan → starts now (upgrade takes effect immediately)
 *  - lower plan while a higher one runs → starts when that ends (downgrade at period end)
 */
function nextPeriod(planKey, subscriptions, now = new Date().toISOString()) {
  const current = activePlan(subscriptions, now);
  let start = now;
  if (current.planKey === planKey && current.periodEnd) start = current.periodEnd;
  else if (current.periodEnd && rank(current.planKey) > rank(planKey)) start = current.periodEnd;
  // Queued months of the same plan (paid in advance) push the start further.
  for (const s of subscriptions || []) if (s.status === 'active' && s.planKey === planKey && s.periodEnd > start && s.periodStart <= start) start = s.periodEnd;
  return { periodStart: start, periodEnd: addMonths(start, 1) };
}

// ---- Per-brand coverage --------------------------------------------------------
// Every account's oldest brands up to the base plan's allowance (2) are free forever. A running
// paid plan covers more: up to its includedBrands, or every brand when it has no cap (Studio).
// Any other brand needs its own monthly brand slot, which has an expiry date and is renewed from
// that date. Uncovered brands are locked (read-only), never deleted, until renewed.

/** Brands free forever on every account (the base plan's allowance). */
const freeBrands = () => includedBrandsOf(BASE_PLAN) ?? 2;
/** Brands the running plan covers without slots (null = all of them). */
const planBrands = (planKey) => (unlimitedBrands(planKey) ? null : Math.max(freeBrands(), includedBrandsOf(planKey) ?? 0));
const covering = (r, now) => r && r.status === 'active' && r.periodStart <= now && now < r.periodEnd;

/** End of continuous cover from `now` (back-to-back renewals chained), or null when nothing covers now. */
function coveredUntil(rows, now) {
  let end = null;
  for (const r of rows || []) if (covering(r, now) && (!end || r.periodEnd > end)) end = r.periodEnd;
  if (!end) return null;
  for (let moved = true; moved;) {
    moved = false;
    for (const r of rows) if (r.status === 'active' && r.periodStart <= end && r.periodEnd > end) { end = r.periodEnd; moved = true; }
  }
  return end;
}

const byAge = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || String(a.id).localeCompare(String(b.id));

/**
 * Cover of each owned brand.
 * kind: included (free forever) · plan (covered by the running plan) · slot (own paid month) · none (locked)
 * `paidUntil` is the brand's own slot cover, which keeps counting after the plan ends.
 */
function brandCoverage({ brands, planKey, planEnd, slots, now = new Date().toISOString() }) {
  const free = freeBrands();
  const cap = planEnd ? planBrands(planKey) : free; // null = the plan covers every brand
  const list = [...(brands || [])].sort(byAge).map((b, i) => {
    if (i < free) return { id: b.id, kind: 'included', until: null, paidUntil: null, locked: false };
    const paidUntil = coveredUntil((slots || []).filter((s) => s.brandId === b.id), now);
    if (cap === null || i < cap) return { id: b.id, kind: 'plan', until: paidUntil && paidUntil > planEnd ? paidUntil : planEnd, paidUntil, locked: false };
    if (paidUntil) return { id: b.id, kind: 'slot', until: paidUntil, paidUntil, locked: false };
    return { id: b.id, kind: 'none', until: null, paidUntil: null, locked: true };
  });
  const freeSlots = (slots || []).filter((s) => !s.brandId && covering(s, now)).reduce((n, s) => n + Number(s.quantity || 1), 0);
  return { brands: list, freeSlots };
}

/** Unused paid slots go to locked brands, oldest brand first, longest-lasting slot first. */
function slotAssignments(coverage, slots, now = new Date().toISOString()) {
  const free = (slots || []).filter((s) => !s.brandId && covering(s, now)).sort((a, b) => String(b.periodEnd).localeCompare(String(a.periodEnd)))
    .flatMap((s) => Array(Number(s.quantity || 1)).fill(s.id));
  return coverage.brands.filter((b) => b.locked).slice(0, free.length).map((b, i) => ({ slotId: free[i], brandId: b.id }));
}

/** Why another brand can't be created now (null = allowed): an uncapped plan, room in the allowance, or a free slot. */
function brandCreateErrorFor(coverage, planKey) {
  // `planKey` is the running plan (activePlan); the base plan when nothing paid runs.
  const cap = planKey === BASE_PLAN ? freeBrands() : planBrands(planKey);
  if (cap === null || coverage.brands.length < cap) return null;
  return coverage.freeSlots > 0 ? null : 'brand_limit';
}

/** A renewed month starts where the current cover ends (or now, if it already lapsed). */
const renewalStart = (until, now) => (until && until > now ? until : now);

/** Order amount from server config — never from the client. */
function orderAmount(input, cfg = pricing()) {
  if (input.kind === 'plan') return purchasable(input.planKey) && cfg.plans[input.planKey] ? cfg.plans[input.planKey].monthlySatang : null;
  if (input.kind === 'brand_addon') return Number.isInteger(input.quantity) && input.quantity >= 1 && input.quantity <= 20 ? cfg.additionalBrandMonthlySatang * input.quantity : null;
  if (input.kind === 'renewal') {
    // One payment for everything: an optional plan month + one month for each listed brand.
    const ids = Array.isArray(input.brandIds) ? input.brandIds : [];
    if (input.planKey && (!renewable(input.planKey) || !cfg.plans[input.planKey])) return null;
    if (input.planKey && unlimitedBrands(input.planKey) && ids.length) return null; // an uncapped plan already covers every brand
    if (!input.planKey && !ids.length) return null;
    if (ids.length > 200 || new Set(ids).size !== ids.length) return null;
    return (input.planKey ? cfg.plans[input.planKey].monthlySatang : 0) + ids.length * cfg.additionalBrandMonthlySatang;
  }
  if (input.kind === 'storage_addon') {
    // Monthly storage packs (plannity-context-backblaze-b2.md Appendix A §2): server config only, off until launched.
    const media = require('../services/media/config').mediaConfig();
    const pack = media.addonsEnabled ? media.addonPacks.find((p) => p && p.key === input.storagePack) : null;
    return pack ? pack.priceSatang : null;
  }
  if (input.kind === 'credits') return Number.isInteger(input.credits) && input.credits >= 1 && input.credits <= 500 ? cfg.aiContentCreditSatang * input.credits : null;
  return null;
}

module.exports = {
  pricing, BASE_PLAN, planKeys, paidPlanKeys, tierOf, purchasable, renewable, unlimitedBrands, includedBrandsOf, rank, freeBrands, planBrands,
  // Compatibility: the plan lists as of now (they follow the catalog, so read them at call time).
  get PLAN_KEYS() { return planKeys(); }, get PAID_PLANS() { return paidPlanKeys(); }, get FREE_BRANDS() { return freeBrands(); },
  featureFlags, activePlan, activeAddonUnits, brandCapacity, brandLimitError,
  seatCount, seatError, addMonths, nextPeriod, orderAmount,
  coveredUntil, brandCoverage, slotAssignments, brandCreateErrorFor, renewalStart,
};
