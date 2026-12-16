'use strict';

/**
 * CampBoard rules (plannity-campboard-spec.md). Pure functions, no Strapi.
 * Mirrors app/utils/campboard.ts — this copy is authoritative; keep the two in sync.
 * Money is integer satang everywhere, credits are integers.
 */

const CONFIG = Object.freeze({
  /** Free to start (pricing v2): publishing costs nothing unless an env override sets a fee. */
  publishCredits: Number(process.env.CAMPBOARD_PUBLISH_CREDITS || 0),
  /** Paid applications stay off until the reservation flow is approved (spec §9). */
  applyCredits: 0,
  offerTtlHours: 48,
  maxSlots: 200,
  maxDeliverables: 6,
  maxRevisionLimit: 5,
  termsVersion: '2026-12-beta',
  applicationsPerDay: Number(process.env.CAMPBOARD_APPLICATIONS_PER_DAY || 20),
  publishesPerDay: Number(process.env.CAMPBOARD_PUBLISHES_PER_DAY || 10),
  challengesPerHour: 5,
  /**
   * Bio-code ownership proof for social accounts. Off for now: a creator whose account staff have
   * confirmed (identity) can use any channel they added. Turn on to require VERIFIED channels again.
   */
  socialOwnershipCheck: false,
});

/** A social account that can be used to apply: proven when the bio check is on, else any not rejected. */
const usableSocial = (s) => (CONFIG.socialOwnershipCheck ? s?.ownership === 'VERIFIED' : !!s && s.ownership !== 'REJECTED' && s.ownership !== 'REVOKED');

const ACCOUNT_TYPES = ['brand', 'agency', 'creator'];
const PLATFORMS = ['tiktok', 'instagram', 'facebook', 'youtube', 'ugc'];
const SOCIAL_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'youtube'];
const TYPES = ['KOC_REVIEW', 'SPONSORED', 'UGC'];
const OBJECTIVES = ['AWARENESS', 'ENGAGEMENT', 'CONTENT_PRODUCTION', 'TRAFFIC', 'CONVERSION', 'PRODUCT_REVIEW'];
const FORMATS = ['SHORT_VIDEO', 'PHOTO', 'CAROUSEL', 'STORY', 'LIVE', 'RAW_FOOTAGE'];
// Creator niches. The discovery taxonomy (src/campboard-discovery) adds industrial/technical niches
// here and staff-added niches at boot (extendCategories), so existing slugs never become invalid.
const CATEGORIES = ['beauty', 'food', 'travel', 'lifestyle', 'fitness', 'tech', 'fashion', 'parenting', 'pets', 'gaming', 'education', 'home',
  'industrial', 'chemical', 'construction', 'automotive', 'agriculture', 'local', 'other'];
/** Adds staff-managed niche slugs (never removes one: deactivated niches stay valid on old data). */
function extendCategories(slugs = []) {
  for (const s of slugs) if (typeof s === 'string' && /^[a-z][a-z0-9_]{1,39}$/.test(s) && !CATEGORIES.includes(s)) CATEGORIES.push(s);
}
const TYPE_SLUG = /^[a-z][a-z0-9_]{1,39}$/;
const strList = (v, max, count) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? x.trim().slice(0, max) : '')).filter(Boolean).slice(0, count);
const REGIONS = ['bangkok', 'central', 'north', 'northeast', 'east', 'west', 'south', 'nationwide'];
const RIGHTS = ['NONE', 'ORGANIC', 'ORGANIC_AND_PAID'];
const EXTERNAL_SOURCES = ['LINE', 'AGENCY', 'FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'EMAIL', 'OTHER'];
const JOB_STATUSES = ['PLANNED', 'IN_PROGRESS', 'DELIVERED', 'PAID', 'CANCELLED'];
const EXPENSE_CATEGORIES = ['TRAVEL', 'PRODUCTION', 'EQUIPMENT', 'OTHER'];
const DISPUTE_REASONS = ['NONPAYMENT', 'NON_DELIVERY', 'UNAUTHORIZED_CHANGE', 'SAFETY', 'OTHER'];
const AMENDMENT_KINDS = ['DEADLINE', 'COMPENSATION', 'CANCELLATION'];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s) => typeof s === 'string' && ISO_DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const isMoney = (n) => Number.isInteger(n) && n >= 0 && n <= 2_000_000_000;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
/** Today in Asia/Bangkok (all calendar dates in the product are Bangkok dates). */
const todayBangkok = (now = Date.now()) => new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// ---------------------------------------------------------------- brief
/**
 * Field allowlist for a brief. Unknown keys are dropped and every value is coerced to
 * its type, so stored briefs (and the offer snapshots made from them) are always clean.
 */
function sanitizeBrief(raw = {}) {
  const b = raw && typeof raw === 'object' ? raw : {};
  const el = b.eligibility && typeof b.eligibility === 'object' ? b.eligibility : {};
  const rights = b.rights && typeof b.rights === 'object' ? b.rights : {};
  const dates = b.dates && typeof b.dates === 'object' ? b.dates : {};
  const deliverables = Array.isArray(b.deliverables) ? b.deliverables.slice(0, CONFIG.maxDeliverables + 1) : [];
  return {
    title: str(b.title, 200),
    type: TYPES.includes(b.type) ? b.type : 'KOC_REVIEW',
    objective: OBJECTIVES.includes(b.objective) ? b.objective : 'AWARENESS',
    category: CATEGORIES.includes(b.category) ? b.category : 'lifestyle',
    description: str(b.description, 4100),
    deliverables: deliverables.map((d, i) => ({
      key: /^[\w-]{1,40}$/.test(d?.key) ? d.key : `d${i + 1}`,
      platform: PLATFORMS.includes(d?.platform) ? d.platform : 'tiktok',
      format: FORMATS.includes(d?.format) ? d.format : 'SHORT_VIDEO',
      quantity: Number(d?.quantity),
      requiresDraft: d?.requiresDraft !== false,
      revisionLimit: Number(d?.revisionLimit ?? 0),
      guidance: str(d?.guidance, 300),
    })),
    eligibility: {
      categories: [...new Set((Array.isArray(el.categories) ? el.categories : []).filter((c) => CATEGORIES.includes(c)))],
      region: REGIONS.includes(el.region) ? el.region : null,
      minFollowers: el.minFollowers === null || el.minFollowers === undefined || el.minFollowers === '' ? null : Number(el.minFollowers),
      // Creator types the brand is looking for (discovery taxonomy slugs). A preference, not a gate.
      creatorTypes: [...new Set(strList(el.creatorTypes, 40, 6).filter((s) => TYPE_SLUG.test(s)))],
    },
    // From a campaign template (editable): what the brand will look at, and a disclosure/safety checklist.
    selectionCriteria: strList(b.selectionCriteria, 160, 8),
    checklist: strList(b.checklist, 160, 10),
    // Growth spec §5: optional screening questions (max 5) answered on the apply form.
    questions: require('../campboard-growth/rules').cleanQuestions(b.questions),
    cashPerCreatorSatang: Number(b.cashPerCreatorSatang),
    // Optional top of a pay range (null = fixed pay). cashPerCreatorSatang is then the bottom of the range.
    cashMaxPerCreatorSatang: b.cashMaxPerCreatorSatang === null || b.cashMaxPerCreatorSatang === undefined || b.cashMaxPerCreatorSatang === '' ? null : Number(b.cashMaxPerCreatorSatang),
    giftValueSatang: Number(b.giftValueSatang ?? 0),
    giftDescription: str(b.giftDescription, 200),
    paymentTermDays: Number(b.paymentTermDays),
    withholdingNote: str(b.withholdingNote, 300),
    shippingRequired: b.shippingRequired === true,
    rights: {
      scope: RIGHTS.includes(rights.scope) ? rights.scope : 'NONE',
      termDays: rights.scope === 'NONE' ? 0 : Number(rights.termDays),
      channels: str(rights.channels, 120),
    },
    disclosure: str(b.disclosure, 300),
    permittedClaims: str(b.permittedClaims, 600),
    dates: {
      applicationClosesAt: typeof dates.applicationClosesAt === 'string' ? dates.applicationClosesAt : '',
      draftDueDate: typeof dates.draftDueDate === 'string' && dates.draftDueDate ? dates.draftDueDate : null,
      publishDueDate: typeof dates.publishDueDate === 'string' ? dates.publishDueDate : '',
    },
  };
}

/** Field errors for a draft (spec §4.1). `opts.live` = already published: the closing date may be in the past. */
function validateCampaignDraft(input, today, opts = {}) {
  const e = {};
  const b = input.brief;
  if (!b.title) e.title = 'required';
  else if (b.title.length > 120) e.title = 'too_long';
  if (b.description.length < 20) e.description = 'too_short';
  if (b.description.length > 4000) e.description = 'too_long';
  if (!b.deliverables.length) e.deliverables = 'pick_one';
  if (b.deliverables.length > CONFIG.maxDeliverables) e.deliverables = 'too_many';
  for (const d of b.deliverables) {
    if (!Number.isInteger(d.quantity) || d.quantity < 1 || d.quantity > 10) e.deliverables = 'quantity';
    if (!Number.isInteger(d.revisionLimit) || d.revisionLimit < 0 || d.revisionLimit > CONFIG.maxRevisionLimit) e.deliverables = 'revision_limit';
  }
  if (b.eligibility.minFollowers !== null && (!Number.isInteger(b.eligibility.minFollowers) || b.eligibility.minFollowers < 0)) e.minFollowers = 'invalid';
  if (!Number.isInteger(input.slotLimit) || input.slotLimit < 1 || input.slotLimit > CONFIG.maxSlots) e.slotLimit = 'slots';
  if (!isMoney(b.cashPerCreatorSatang)) e.cash = 'invalid_money';
  if (!isMoney(b.giftValueSatang)) e.gift = 'invalid_money';
  const max = b.cashMaxPerCreatorSatang ?? null;
  if (max !== null && !isMoney(max)) e.cashMax = 'invalid_money';
  else if (max !== null && !e.cash && max <= b.cashPerCreatorSatang) e.cashMax = 'range_order';
  if (!e.cash && !e.gift && b.cashPerCreatorSatang === 0 && !max && b.giftValueSatang === 0) e.cash = 'no_compensation';
  if (b.giftValueSatang > 0 && !b.giftDescription) e.giftDescription = 'required';
  if (!isMoney(input.budgetSatang)) e.budget = 'invalid_money';
  else if (!e.cash && input.budgetSatang < b.cashPerCreatorSatang) e.budget = 'budget_below_one';
  if (!b.disclosure) e.disclosure = 'required';
  if (b.rights.scope !== 'NONE' && (!Number.isInteger(b.rights.termDays) || b.rights.termDays < 1 || b.rights.termDays > 730)) e.rightsTerm = 'rights_term';
  const { applicationClosesAt: close, draftDueDate: draft, publishDueDate: pub } = b.dates;
  if (!isDate(close) || (!opts.live && close < today)) e.applicationClosesAt = 'future_date';
  if (!isDate(pub) || (isDate(close) && pub < close)) e.publishDueDate = 'after_close';
  if (draft !== null && (!isDate(draft) || draft < close || (isDate(pub) && draft > pub))) e.draftDueDate = 'between';
  if (!Number.isInteger(b.paymentTermDays) || b.paymentTermDays < 0 || b.paymentTermDays > 120) e.paymentTermDays = 'payment_term';
  return e;
}

const platformsOfBrief = (b) => [...new Set((b?.deliverables ?? []).map((d) => d.platform))];
const postingPlatforms = (b) => platformsOfBrief(b).filter((p) => p !== 'ugc');

// ---------------------------------------------------------------- eligibility (spec §2.3)
function eligibilityChecks({ emailVerified, profile, socials = [], brief, open, ownBrand, alreadyApplied, today }) {
  const needed = postingPlatforms(brief);
  const usable = socials.filter(usableSocial);
  const missing = needed.filter((pl) => !usable.some((s) => s.platform === pl));
  const checks = [
    { key: 'open', ok: !!open && brief.dates.applicationClosesAt >= today },
    { key: 'email', ok: !!emailVerified },
    { key: 'profile', ok: profile?.status === 'ACTIVE' },
    { key: 'age', ok: !!profile?.ageConfirmed },
    { key: 'identity', ok: profile?.identityStatus === 'VERIFIED' && (!profile.identityExpiresAt || new Date(profile.identityExpiresAt) > new Date()) },
    { key: 'terms', ok: !!profile?.termsAcceptedAt },
    { key: 'socials', ok: !missing.length, detail: missing.join(',') },
    { key: 'suspended', ok: profile?.status !== 'SUSPENDED' },
    { key: 'ownBrand', ok: !ownBrand },
    { key: 'applied', ok: !alreadyApplied },
  ];
  return { checks, usableSocialIds: usable.filter((s) => needed.includes(s.platform)).map((s) => s.id) };
}

// ---------------------------------------------------------------- work & payment state (spec §6, §8)
/** A computed label from the parts — never stored, so it can't drive an invalid transition. */
function deriveWorkState(a) {
  if (a.cancelledAt) return 'CANCELLED';
  if (a.completedAt) return 'COMPLETED';
  const ds = a.deliverables;
  if (ds.length && ds.every((d) => d.state === 'ACCEPTED')) return 'DELIVERED';
  if (a.shippingState !== 'NOT_REQUIRED' && a.shippingState !== 'RECEIVED') return 'AWAITING_PRODUCT';
  if (ds.some((d) => d.state === 'DRAFT_SUBMITTED' || d.state === 'POSTED')) return 'IN_REVIEW';
  if (ds.some((d) => d.state === 'REVISION_REQUESTED')) return 'REVISION_REQUESTED';
  if (ds.length && ds.every((d) => d.state === 'APPROVED' || d.state === 'ACCEPTED')) return 'APPROVED';
  return 'IN_PROGRESS';
}
const isDeliverableOverdue = (d, today) => d.state !== 'ACCEPTED' && d.dueDate < today;

function paymentTotals(payments) {
  const of = (s) => sum(payments.filter((p) => p.status === s).map((p) => Number(p.amountSatang)));
  return { confirmed: of('CONFIRMED'), pending: of('SUBMITTED'), disputed: of('DISPUTED') };
}
function derivePaymentState({ netDueSatang, payments, deliveryAccepted, openPaymentDispute }) {
  if (netDueSatang <= 0) return 'NOT_REQUIRED';
  const { confirmed, pending } = paymentTotals(payments);
  if (openPaymentDispute || payments.some((p) => p.status === 'DISPUTED')) return 'DISPUTED';
  if (confirmed >= netDueSatang) return 'CONFIRMED';
  if (pending > 0) return 'PAYMENT_SUBMITTED';
  if (confirmed > 0) return 'PARTIAL';
  return deliveryAccepted ? 'AWAITING_PAYMENT' : 'NOT_DUE';
}
/** What may still be reported without exceeding the agreed net obligation (pending counts as reported). */
function paymentHeadroom(netDueSatang, payments) {
  const { confirmed, pending } = paymentTotals(payments);
  return Math.max(0, netDueSatang - confirmed - pending);
}

/** Masked transfer reference: only the tail of a reference, never a full account number. */
const MASKED_REF = /^[A-Za-z0-9*\-x ]{2,24}$/;

module.exports = {
  CONFIG, ACCOUNT_TYPES, PLATFORMS, SOCIAL_PLATFORMS, TYPES, OBJECTIVES, FORMATS, CATEGORIES, REGIONS, RIGHTS,
  EXTERNAL_SOURCES, JOB_STATUSES, EXPENSE_CATEGORIES, DISPUTE_REASONS, AMENDMENT_KINDS, MASKED_REF,
  extendCategories, isDate, isMoney, sum, todayBangkok, addDays, str, sanitizeBrief, validateCampaignDraft, platformsOfBrief, postingPlatforms,
  eligibilityChecks, usableSocial, deriveWorkState, isDeliverableOverdue, paymentTotals, derivePaymentState, paymentHeadroom,
};
