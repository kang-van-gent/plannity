'use strict';

/**
 * CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md). Pure rules:
 * taxonomy seeds, template defaults allowlist, metric formulas, rate overlap, completeness.
 * No Strapi here, so everything is unit-tested directly.
 */
const R = require('../utils/campboard-rules');

// ------------------------------------------------------------------ taxonomy seeds (§6)
// Proposals, not final wording (§16): staff can relabel, add aliases, deactivate or add terms.
// Stable ids = slugs. Existing CampBoard categories stay valid niches (no data migration).
const SEED = Object.freeze({
  CREATOR_TYPE: [
    ['professional', 'อินฟลูเอนเซอร์ / KOL มืออาชีพ', 'Professional influencer / KOL', ['kol', 'influencer', 'อินฟลู']],
    ['independent', 'ครีเอเตอร์อิสระ / เจ้าของช่องท้องถิ่น', 'Independent creator / local channel owner', ['local', 'ช่องท้องถิ่น', 'ครีเอเตอร์อิสระ']],
    ['koc', 'KOC (ผู้ใช้จริงที่รีวิว)', 'KOC (customer reviewer)', ['koc', 'รีวิวเวอร์']],
    ['ugc', 'ผู้ผลิตคอนเทนต์ UGC', 'UGC producer', ['ugc']],
    ['expert', 'ผู้เชี่ยวชาญ / ผู้ปฏิบัติงานจริง', 'Subject-matter expert / practitioner', ['expert', 'ช่าง', 'วิศวกร', 'ผู้เชี่ยวชาญ']],
    ['affiliate', 'ครีเอเตอร์แอฟฟิลิเอต', 'Affiliate creator', ['affiliate', 'นายหน้า']],
  ],
  NICHE: [
    ['industrial', null, 'อุตสาหกรรม / การผลิต', 'Industrial / manufacturing', ['factory', 'manufacturing', 'โรงงาน', 'อุตสาหกรรม']],
    ['chemical', 'industrial', 'เคมี / วิทยาศาสตร์', 'Chemical / science', ['chemical', 'chemistry', 'science', 'เคมี', 'วิทยาศาสตร์', 'สารเคมี']],
    ['construction', 'industrial', 'ก่อสร้าง / งานช่าง', 'Construction / trades', ['construction', 'contractor', 'ช่าง', 'ก่อสร้าง', 'รับเหมา']],
    ['automotive', 'industrial', 'ยานยนต์', 'Automotive', ['car', 'auto', 'รถยนต์', 'ยานยนต์', 'มอเตอร์ไซค์']],
    ['agriculture', null, 'เกษตร', 'Agriculture', ['farm', 'farming', 'เกษตร', 'ฟาร์ม', 'ปุ๋ย']],
    ['local', null, 'ท้องถิ่น / ชุมชน', 'Local / community', ['community', 'local', 'ชุมชน', 'ท้องถิ่น']],
    ['tech', null, 'เทคโนโลยี', 'Technology', ['technology', 'gadget', 'it', 'ไอที', 'แกดเจ็ต']],
    ['lifestyle', null, 'ไลฟ์สไตล์', 'Lifestyle', ['lifestyle', 'ไลฟ์สไตล์']],
    ['beauty', 'lifestyle', 'ความงาม', 'Beauty', ['beauty', 'skincare', 'makeup', 'สกินแคร์', 'เครื่องสำอาง']],
    ['fashion', 'lifestyle', 'แฟชั่น', 'Fashion', ['fashion', 'แฟชั่น']],
    ['home', 'lifestyle', 'บ้านและของใช้', 'Home', ['home', 'decor', 'บ้าน']],
    ['parenting', 'lifestyle', 'แม่และเด็ก', 'Parenting', ['parenting', 'mom', 'แม่และเด็ก']],
    ['pets', 'lifestyle', 'สัตว์เลี้ยง', 'Pets', ['pets', 'สัตว์เลี้ยง']],
    ['travel', 'lifestyle', 'ท่องเที่ยว', 'Travel', ['travel', 'เที่ยว']],
    ['fitness', 'lifestyle', 'สุขภาพ / ฟิตเนส', 'Fitness', ['fitness', 'health', 'ออกกำลังกาย', 'สุขภาพ']],
    ['food', null, 'อาหาร', 'Food', ['food', 'restaurant', 'อาหาร', 'ร้านอาหาร']],
    ['education', null, 'การศึกษา', 'Education', ['education', 'tutor', 'การศึกษา', 'สอน']],
    ['gaming', null, 'เกม', 'Gaming', ['gaming', 'เกม']],
    ['other', null, 'อื่น ๆ', 'Other', []],
  ],
  INDUSTRY: [
    // [slug, th, en, suggested niches (discovery hints only, never exclusions), claimsRequired]
    ['chemical', 'เคมีภัณฑ์ / สารเคมีอุตสาหกรรม', 'Chemicals / industrial chemicals', ['chemical', 'industrial', 'construction', 'agriculture'], true],
    ['industrial', 'อุตสาหกรรม / เครื่องจักร', 'Industrial / machinery', ['industrial', 'construction', 'automotive'], true],
    ['construction', 'วัสดุก่อสร้าง', 'Construction materials', ['construction', 'home'], true],
    ['agriculture', 'เกษตรกรรม', 'Agriculture', ['agriculture', 'local'], true],
    ['automotive', 'ยานยนต์และอะไหล่', 'Automotive & parts', ['automotive'], false],
    ['beauty', 'ความงาม / สกินแคร์', 'Beauty / skincare', ['beauty', 'lifestyle'], true],
    ['food', 'อาหารและเครื่องดื่ม', 'Food & beverage', ['food', 'local'], false],
    ['stationery', 'เครื่องเขียน / สำนักงาน', 'Stationery / office', ['education', 'lifestyle'], false],
    ['tech', 'เทคโนโลยี / อิเล็กทรอนิกส์', 'Technology / electronics', ['tech'], false],
    ['retail', 'ร้านค้า / ค้าปลีก', 'Retail / shop', ['local', 'lifestyle'], false],
    ['other', 'อื่น ๆ', 'Other', [], false],
  ],
  // Seasonal events: labels only. No date is assumed; the brand picks real dates.
  SEASON: [
    ['double_date', 'โปรวันเลขเบิ้ล (1.1–12.12)', 'Double date sale (1.1–12.12)', ['11.11', '12.12', 'เลขเบิ้ล']],
    ['payday', 'โปรวันเงินเดือนออก', 'Payday sale', ['payday', 'เงินเดือนออก']],
    ['songkran', 'สงกรานต์', 'Songkran', ['songkran', 'สงกรานต์']],
    ['new_year', 'ปีใหม่', 'New Year', ['new year', 'ปีใหม่']],
    ['back_to_school', 'เปิดเทอม', 'Back to school', ['back to school', 'เปิดเทอม']],
  ],
});
const KINDS = ['CREATOR_TYPE', 'NICHE', 'INDUSTRY', 'SEASON'];

/** Seed rows for the taxonomy table (stable slugs; labels and aliases are editable later). */
function seedTerms() {
  const out = [];
  SEED.CREATOR_TYPE.forEach(([slug, th, en, aliases], i) => out.push({ kind: 'CREATOR_TYPE', slug, parentSlug: null, labelTh: th, labelEn: en, aliases, sortOrder: (i + 1) * 10, meta: {} }));
  SEED.NICHE.forEach(([slug, parent, th, en, aliases], i) => out.push({ kind: 'NICHE', slug, parentSlug: parent, labelTh: th, labelEn: en, aliases, sortOrder: (i + 1) * 10, meta: {} }));
  SEED.INDUSTRY.forEach(([slug, th, en, niches, claims], i) => out.push({ kind: 'INDUSTRY', slug, parentSlug: null, labelTh: th, labelEn: en, aliases: [], sortOrder: (i + 1) * 10, meta: { suggestedNiches: niches, claimsRequired: claims } }));
  SEED.SEASON.forEach(([slug, th, en, aliases], i) => out.push({ kind: 'SEASON', slug, parentSlug: null, labelTh: th, labelEn: en, aliases, sortOrder: (i + 1) * 10, meta: {} }));
  return out.map((t) => ({ ...t, termKey: `${t.kind}:${t.slug}`, active: true }));
}

const SLUG = /^[a-z][a-z0-9_]{1,39}$/;
const cleanAliases = (v) => [...new Set((Array.isArray(v) ? v : []).map((a) => String(a).trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 20);

/** Validates an admin taxonomy write. Returns { data, fieldErrors }. */
function cleanTerm(input = {}, { creating = false } = {}) {
  const e = {};
  const data = {};
  if (creating) {
    if (!KINDS.includes(input.kind)) e.kind = 'invalid'; else data.kind = input.kind;
    if (!SLUG.test(String(input.slug ?? ''))) e.slug = 'slug'; else data.slug = input.slug;
  }
  for (const k of ['labelTh', 'labelEn']) {
    if (input[k] === undefined && !creating) continue;
    const v = R.str(input[k], 81);
    if (!v) e[k] = 'required'; else if (v.length > 80) e[k] = 'too_long'; else data[k] = v;
  }
  if (input.parentSlug !== undefined) data.parentSlug = input.parentSlug ? (SLUG.test(String(input.parentSlug)) ? input.parentSlug : (e.parentSlug = 'slug', null)) : null;
  if (input.aliases !== undefined) data.aliases = cleanAliases(input.aliases);
  if (input.active !== undefined) data.active = input.active === true;
  if (input.sortOrder !== undefined) {
    const n = Number(input.sortOrder);
    if (!Number.isInteger(n) || n < 0 || n > 100000) e.sortOrder = 'invalid'; else data.sortOrder = n;
  }
  if (input.meta !== undefined) {
    const m = input.meta && typeof input.meta === 'object' ? input.meta : {};
    data.meta = {
      ...(Array.isArray(m.suggestedNiches) ? { suggestedNiches: m.suggestedNiches.filter((s) => SLUG.test(String(s))).slice(0, 12) } : {}),
      ...(typeof m.claimsRequired === 'boolean' ? { claimsRequired: m.claimsRequired } : {}),
    };
  }
  return { data, fieldErrors: e };
}

/** A niche and every descendant (filters: picking "industrial" also finds "chemical"). */
function expandNiches(selected, terms) {
  const byParent = new Map();
  for (const t of terms) if (t.kind === 'NICHE' && t.parentSlug) byParent.set(t.parentSlug, [...(byParent.get(t.parentSlug) ?? []), t.slug]);
  const out = new Set();
  const walk = (s, depth = 0) => { if (out.has(s) || depth > 5) return; out.add(s); for (const c of byParent.get(s) ?? []) walk(c, depth + 1); };
  for (const s of selected) walk(s);
  return [...out];
}

/** Niche slugs whose label or alias contains the search text (Thai and English). */
function nichesMatching(text, terms) {
  const q = String(text ?? '').trim().toLowerCase();
  if (q.length < 2) return [];
  return terms.filter((t) => t.kind === 'NICHE' && t.active !== false && [t.slug, t.labelTh, t.labelEn, ...(t.aliases ?? [])].some((v) => String(v ?? '').toLowerCase().includes(q))).map((t) => t.slug);
}

// ------------------------------------------------------------------ templates (§4)
const COMPENSATION_KINDS = ['PAID', 'GIFTED', 'AFFILIATE', 'HYBRID'];
const TEMPLATE_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];
const TEMPLATE_SCHEMA_VERSION = 1;
const line = (v, max) => R.str(v, max);
const lines = (v, max, count) => (Array.isArray(v) ? v : []).map((x) => line(x, max)).filter(Boolean).slice(0, count);
const offset = (v, def) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 120 ? n : def; };

/**
 * Template defaults allowlist (validated against the current campaign brief schema). There is
 * deliberately NO place for budget, cash, gift value, minimum followers, product specs, claims or
 * calendar dates: a template can only suggest; the brand states its own terms.
 */
function sanitizeDefaults(raw = {}) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const brief = R.sanitizeBrief({ type: d.type, objective: d.objective, category: d.category, deliverables: d.deliverables, rights: d.rights, eligibility: { categories: d.eligibility?.categories } });
  const tl = d.timeline && typeof d.timeline === 'object' ? d.timeline : {};
  const close = offset(tl.closeInDays, 7);
  const draft = tl.draftInDays === null ? null : offset(tl.draftInDays, close + 7);
  const publish = Math.max(offset(tl.publishInDays, close + 14), draft ?? close, close);
  return {
    type: brief.type, objective: brief.objective, category: brief.category,
    outline: line(d.outline, 3000),
    deliverables: brief.deliverables.slice(0, R.CONFIG.maxDeliverables).map((x) => ({ ...x, quantity: Number.isInteger(x.quantity) && x.quantity >= 1 && x.quantity <= 10 ? x.quantity : 1, revisionLimit: Number.isInteger(x.revisionLimit) && x.revisionLimit >= 0 && x.revisionLimit <= R.CONFIG.maxRevisionLimit ? x.revisionLimit : 1 })),
    eligibility: { categories: brief.eligibility.categories.slice(0, 5), creatorTypes: lines(d.eligibility?.creatorTypes, 40, 6).filter((s) => SLUG.test(s)) },
    selectionCriteria: lines(d.selectionCriteria, 160, 8),
    checklist: lines(d.checklist, 160, 10),
    disclosure: line(d.disclosure, 300),
    rights: { scope: brief.rights.scope, termDays: brief.rights.scope === 'NONE' ? 0 : offset(d.rights?.termDays, 90) },
    shippingRequired: d.shippingRequired === true,
    compensationKind: COMPENSATION_KINDS.includes(d.compensationKind) ? d.compensationKind : 'PAID',
    claimsRequired: d.claimsRequired === true,
    timeline: { closeInDays: close, draftInDays: draft, publishInDays: publish },
  };
}

function cleanTemplate(input = {}, { creating = false } = {}) {
  const e = {};
  const data = {};
  if (creating) {
    if (!SLUG.test(String(input.slug ?? ''))) e.slug = 'slug'; else data.slug = input.slug;
    if (!['th', 'en'].includes(input.locale)) e.locale = 'invalid'; else data.language = input.locale; // `locale` is reserved by Strapi 5
  }
  for (const [k, max, req] of [['title', 80, true], ['description', 400, true], ['purpose', 160, false]]) {
    if (input[k] === undefined && !creating) continue;
    const v = R.str(input[k], max + 1);
    if (req && !v) e[k] = 'required'; else if (v.length > max) e[k] = 'too_long'; else data[k] = v;
  }
  if (input.industryKey !== undefined) data.industryKey = input.industryKey ? (SLUG.test(String(input.industryKey)) ? input.industryKey : (e.industryKey = 'slug', null)) : null;
  if (input.seasonalTag !== undefined) data.seasonalTag = input.seasonalTag ? (SLUG.test(String(input.seasonalTag)) ? input.seasonalTag : (e.seasonalTag = 'slug', null)) : null;
  if (input.sortOrder !== undefined) { const n = Number(input.sortOrder); if (!Number.isInteger(n) || n < 0 || n > 100000) e.sortOrder = 'invalid'; else data.sortOrder = n; }
  if (input.defaults !== undefined) {
    data.defaults = sanitizeDefaults(input.defaults);
    if (!data.defaults.outline) e.outline = 'required';
    if (!data.defaults.deliverables.length) e.deliverables = 'pick_one';
    data.campaignType = data.defaults.type;
  }
  return { data, fieldErrors: e };
}

/** Estimated setup steps shown on the picker: the wizard's five, minus what the template fills. */
const setupSteps = (d) => 5 - (d.deliverables.length ? 1 : 0) - (d.outline ? 1 : 0);

/**
 * Template → wizard prefill. Dates are suggestions from offsets (marked as examples, the brand
 * must confirm them). Money starts EMPTY (0): the existing validation forces the brand to state
 * its own compensation and budget before the draft can be saved.
 */
function prefill(defaults, today, { industry = null, season = null } = {}) {
  const d = sanitizeDefaults(defaults);
  const add = (n) => (n === null ? null : R.addDays(today, n));
  const checklist = [...d.checklist];
  if (d.claimsRequired || industry?.meta?.claimsRequired) checklist.push('claims');
  return {
    brief: {
      type: d.type, objective: d.objective, category: d.category, description: d.outline, deliverables: d.deliverables,
      eligibility: { categories: d.eligibility.categories, region: null, minFollowers: null, creatorTypes: d.eligibility.creatorTypes },
      cashPerCreatorSatang: 0, giftValueSatang: 0, giftDescription: '', paymentTermDays: 15, withholdingNote: '', shippingRequired: d.shippingRequired,
      rights: { scope: d.rights.scope, termDays: d.rights.termDays, channels: '' }, disclosure: d.disclosure, permittedClaims: '',
      dates: { applicationClosesAt: add(d.timeline.closeInDays), draftDueDate: add(d.timeline.draftInDays), publishDueDate: add(d.timeline.publishInDays) },
      checklist: d.checklist, selectionCriteria: d.selectionCriteria,
    },
    budgetSatang: 0,
    slotLimit: 3,
    compensationKind: d.compensationKind,
    claimsRequired: Boolean(d.claimsRequired || industry?.meta?.claimsRequired),
    industryKey: industry?.slug ?? null,
    seasonalTag: season?.slug ?? null,
    /** Fields that hold example values: the wizard marks them and asks the brand to confirm each. */
    exampleFields: ['description', 'deliverables', 'dates', 'disclosure', ...(d.selectionCriteria.length ? ['selectionCriteria'] : [])],
    checklist,
  };
}

// ------------------------------------------------------------------ metrics (§7)
/** Formula keys: follower-based (with/without shares) and views-based are never mixed. */
const FORMULAS = Object.freeze({
  follower_lcs: { base: 'followers', interactions: ['likes', 'comments', 'shares'] },
  follower_lc: { base: 'followers', interactions: ['likes', 'comments'] },
  views_lcs: { base: 'views', interactions: ['likes', 'comments', 'shares'] },
  views_lc: { base: 'views', interactions: ['likes', 'comments'] },
});
const nn = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const okCount = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 2_000_000_000);

/**
 * Engagement from permitted, self-reported averages over a sample of posts. Returns
 * { followerRate, followerFormula, viewsRate, viewsFormula } — null when a denominator is missing
 * or zero (unknown is never 0). Rates are percentages rounded to 2 decimals.
 */
function engagement({ followers, avgViews, avgLikes, avgComments, avgShares }) {
  const f = nn(followers); const v = nn(avgViews);
  const l = nn(avgLikes); const c = nn(avgComments); const s = nn(avgShares);
  if (l === null || c === null) return { followerRate: null, followerFormula: null, viewsRate: null, viewsFormula: null };
  const interactions = l + c + (s ?? 0);
  const withShares = s !== null;
  const rate = (den) => (den && den > 0 ? Math.round((interactions / den) * 10000) / 100 : null);
  const fr = rate(f); const vr = rate(v);
  return {
    followerRate: fr, followerFormula: fr === null ? null : withShares ? 'follower_lcs' : 'follower_lc',
    viewsRate: vr, viewsFormula: vr === null ? null : withShares ? 'views_lcs' : 'views_lc',
  };
}

/** Validates self-reported metric inputs for one social account. */
function cleanMetrics(input = {}, today) {
  const e = {};
  const data = {};
  for (const k of ['followers', 'avgViews', 'avgLikes', 'avgComments', 'avgShares', 'sampleCount']) {
    if (input[k] === undefined) continue;
    const v = nn(input[k]);
    if (!okCount(v)) e[k] = 'invalid'; else data[k] = v;
  }
  if (data.sampleCount !== undefined && data.sampleCount !== null && (data.sampleCount < 1 || data.sampleCount > 100)) e.sampleCount = 'invalid';
  for (const k of ['periodStart', 'periodEnd']) {
    if (input[k] === undefined) continue;
    if (input[k] === null || input[k] === '') { data[k] = null; continue; }
    if (!R.isDate(input[k]) || (today && input[k] > today)) e[k] = 'invalid'; else data[k] = input[k];
  }
  if (data.periodStart && data.periodEnd && data.periodStart > data.periodEnd) e.periodEnd = 'after_start';
  return { data, fieldErrors: e };
}

/** Fresh = observed within N days (configurable; stale metrics stay visible, marked stale). */
const freshDays = (env = process.env) => { const n = Number(env.CREATOR_METRICS_FRESH_DAYS); return Number.isInteger(n) && n >= 1 && n <= 365 ? n : 30; };
const isFresh = (asOf, now = Date.now(), days = freshDays()) => Boolean(asOf) && now - new Date(asOf).getTime() <= days * 86400_000;

/** Follower bands for the filter (account-level, per platform). */
const FOLLOWER_BANDS = Object.freeze({
  nano: [0, 9_999], micro: [10_000, 49_999], mid: [50_000, 499_999], macro: [500_000, 999_999], mega: [1_000_000, null],
});

// ------------------------------------------------------------------ rate cards (§7)
const SERVICE_TYPES = ['SHORT_VIDEO', 'PHOTO_POST', 'CAROUSEL', 'STORY', 'LIVE', 'UGC_VIDEO', 'REVIEW', 'STORE_VISIT', 'OTHER'];
const CURRENCIES = ['THB', 'USD'];
const UNITS = ['PER_DELIVERABLE', 'PER_CAMPAIGN', 'PER_DAY'];
const RATE_VISIBILITY = ['BRANDS', 'PRIVATE'];

function cleanRateCard(input = {}) {
  const e = {};
  const data = {
    serviceType: SERVICE_TYPES.includes(input.serviceType) ? input.serviceType : (e.serviceType = 'invalid', null),
    currency: CURRENCIES.includes(input.currency ?? 'THB') ? (input.currency ?? 'THB') : (e.currency = 'invalid', null),
    unit: UNITS.includes(input.unit ?? 'PER_DELIVERABLE') ? (input.unit ?? 'PER_DELIVERABLE') : (e.unit = 'invalid', null),
    negotiable: input.negotiable !== false,
    visibility: RATE_VISIBILITY.includes(input.visibility ?? 'BRANDS') ? (input.visibility ?? 'BRANDS') : (e.visibility = 'invalid', null),
    minAmount: nn(input.minAmount), maxAmount: nn(input.maxAmount),
    socialId: input.socialId ? String(input.socialId).slice(0, 64) : null,
    note: R.str(input.note, 200),
  };
  for (const k of ['minAmount', 'maxAmount']) if (data[k] !== null && !R.isMoney(data[k])) e[k] = 'invalid_money';
  if (data.minAmount === null && data.maxAmount !== null) e.minAmount = 'required';
  if (data.minAmount !== null && data.maxAmount !== null && data.maxAmount < data.minAmount) e.maxAmount = 'below_min';
  if (data.minAmount === null && !data.negotiable) e.minAmount = 'required';
  return { data, fieldErrors: e };
}

/** Interval overlap for equivalent currency/unit only. A card without amounts never matches a rate filter. */
function rateOverlaps(card, { currency, unit, min = null, max = null }) {
  if (card.visibility !== 'BRANDS' || card.currency !== currency || card.unit !== unit || card.minAmount === null) return false;
  const lo = card.minAmount; const hi = card.maxAmount ?? card.minAmount;
  return (max === null || lo <= max) && (min === null || hi >= min);
}

// ------------------------------------------------------------------ profile (§5)
const DIRECTORY_CONSENT_VERSION = '2026-12-directory-v1';
const PROFILE_PARTS = ['displayName', 'categories', 'socials', 'creatorTypes', 'bio', 'region', 'portfolio', 'metrics', 'rates', 'avatar'];

/** Completeness 0–100: a deterministic tie-breaker for directory sorting (never a quality score). */
function completeness(p) {
  const has = {
    displayName: Boolean(p.displayName), categories: (p.categories ?? []).length > 0, socials: (p.socials ?? []).length > 0,
    creatorTypes: (p.creatorTypes ?? []).length > 0, bio: Boolean(p.bio && p.bio.length >= 20), region: Boolean(p.region),
    portfolio: (p.portfolioLinks ?? []).length > 0, metrics: (p.socials ?? []).some((s) => s.followers !== null && s.followers !== undefined),
    rates: (p.rateCards ?? []).length > 0, avatar: Boolean(p.avatarUrl),
  };
  return Math.round((PROFILE_PARTS.filter((k) => has[k]).length / PROFILE_PARTS.length) * 100);
}

/** "Ready" = may apply under current rules (status ACTIVE); verification and visibility are separate. */
const profileState = (p) => (p?.status === 'ACTIVE' ? 'ready' : 'incomplete');

// ------------------------------------------------------------------ invitations (§9)
const INVITATION_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'];
const INVITE_TRANSITIONS = Object.freeze({
  accept: { from: ['PENDING'], to: 'ACCEPTED', by: 'creator' },
  decline: { from: ['PENDING'], to: 'DECLINED', by: 'creator' },
  withdraw: { from: ['PENDING'], to: 'WITHDRAWN', by: 'brand' },
  expire: { from: ['PENDING'], to: 'EXPIRED', by: 'system' },
});
const invitationLimits = (env = process.env) => {
  const pos = (v, d) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : d; };
  return { perUserPerDay: pos(env.CAMPBOARD_INVITES_PER_USER_PER_DAY, 20), perBrandPerDay: pos(env.CAMPBOARD_INVITES_PER_BRAND_PER_DAY, 50) };
};

module.exports = {
  SEED, KINDS, SLUG, seedTerms, cleanTerm, cleanAliases, expandNiches, nichesMatching,
  COMPENSATION_KINDS, TEMPLATE_STATUSES, TEMPLATE_SCHEMA_VERSION, sanitizeDefaults, cleanTemplate, setupSteps, prefill,
  FORMULAS, engagement, cleanMetrics, freshDays, isFresh, FOLLOWER_BANDS,
  SERVICE_TYPES, CURRENCIES, UNITS, RATE_VISIBILITY, cleanRateCard, rateOverlaps,
  DIRECTORY_CONSENT_VERSION, completeness, profileState,
  INVITATION_STATUSES, INVITE_TRANSITIONS, invitationLimits,
};
