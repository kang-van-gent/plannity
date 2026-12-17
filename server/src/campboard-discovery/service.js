'use strict';

/**
 * CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md) — server side.
 *
 *  - Taxonomy (types / niches / industries / seasons) and campaign templates: staff-managed tables,
 *    seeded once (never overwriting staff edits).
 *  - Creator listing: a separate opt-in (default PRIVATE, versioned consent), self-reported metrics
 *    with provenance and freshness, optional rate cards (PRIVATE cards never reach brands).
 *  - Directory: SQL with bounded pagination; account-level filters match the SAME social account;
 *    unknown metrics are null (excluded only by an explicit numeric filter); formulas never mixed.
 *  - Shortlist (per brand) and invitations (not hiring: accepting runs the normal application).
 *
 * Authorization is server-side on every call: brand roles (utils/permissions campaign.*), the
 * creator's own profile, or platform staff (admin controller). Missing and foreign → same 404.
 */
const crypto = require('node:crypto');
const R = require('../utils/campboard-rules');
const X = require('./rules');
const { rolesFor } = require('../utils/brand-access');
const { roleCan } = require('../utils/permissions');
const { flag } = require('../platform/capabilities');
const { seedTemplates } = require('./seed-templates');
const { sharedLookup, LookupError } = require('../creator-sources/youtube-lookup');

const UID = {
  TEMPLATE: 'api::campboard.campaign-template',
  TERM: 'api::campboard.taxonomy-term',
  RATE: 'api::campboard.creator-rate-card',
  SHORT: 'api::campboard.creator-shortlist',
  INVITE: 'api::campboard.campaign-invitation',
  PROFILE: 'api::campboard.creator-profile',
  SOCIAL: 'api::campboard.creator-social-account',
  CAMPAIGN: 'api::campboard.campaign',
  APP: 'api::campboard.campaign-application',
  BRAND: 'api::brand.brand',
  AUDIT: 'api::platform.admin-audit',
};

const campboard = () => require('../services/campboard');
const fail = (status, code, message, fieldErrors = {}) => { throw new (campboard().CampboardError)(status, code, message, fieldErrors); };
const invalid = (fe, m = 'Please check the highlighted fields') => fail(400, 'INVALID_INPUT', m, fe);
const notFound = (m = 'Not found') => fail(404, 'NOT_FOUND', m);
const arr = (v) => (Array.isArray(v) ? v : []);
const nowISO = () => new Date().toISOString();
const num = (v) => (v === null || v === undefined ? null : Number(v));

const FLAG = { templates: 'campboard_templates_enabled', discovery: 'creator_discovery_enabled', invitations: 'campboard_invitations_enabled' };
const off = (name) => fail(409, 'MODULE_UNAVAILABLE', `This feature is off (App settings → ${{ templates: 'campboardTemplatesEnabled', discovery: 'creatorDiscoveryEnabled', invitations: 'campboardInvitationsEnabled' }[name]})`);
const requireFlag = (name) => { if (!flag(FLAG[name])) off(name); };

// Taxonomy cache (per process). Admin writes clear it; other instances refresh within a minute.
let termCache = { at: 0, rows: null };
const TERM_TTL = 60_000;

function createDiscovery(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const knex = () => strapi.db.connection;
  const isPg = () => strapi.db.config.connection.client === 'postgres';
  const cb = () => campboard()({ strapi });
  const fact = (input) => require('../platform/facts').fact(strapi, input);
  const lockId = (key) => { let h = 0x811c9dc5; for (const ch of `cbd:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return h | 0; };
  /** One transaction holding the given advisory locks (sorted → no deadlocks between these keys). */
  const tx = (keys, fn) => strapi.db.transaction(async ({ trx }) => {
    if (isPg() && trx) for (const k of [...new Set(keys)].sort()) await trx.raw('select pg_advisory_xact_lock(?)', [lockId(k)]);
    return fn();
  });
  const today = () => R.todayBangkok();

  // ================================================================ taxonomy (§6)
  async function allTerms(force = false) {
    if (!force && termCache.rows && Date.now() - termCache.at < TERM_TTL) return termCache.rows;
    const rows = await docs(UID.TERM).findMany({ sort: ['kind:asc', 'sortOrder:asc', 'slug:asc'], limit: 2000 });
    termCache = { at: Date.now(), rows };
    R.extendCategories(rows.filter((t) => t.kind === 'NICHE').map((t) => t.slug));
    return rows;
  }
  const clearTerms = () => { termCache = { at: 0, rows: null }; };
  async function term(kind, slug) {
    return (await allTerms()).find((t) => t.kind === kind && t.slug === slug && t.active !== false) ?? null;
  }
  const termView = (t, { staff = false } = {}) => ({
    id: t.documentId, kind: t.kind, slug: t.slug, parentSlug: t.parentSlug ?? null, labelTh: t.labelTh, labelEn: t.labelEn,
    aliases: arr(t.aliases), sortOrder: t.sortOrder ?? 100, active: t.active !== false,
    ...(t.kind === 'INDUSTRY' ? { suggestedNiches: arr(t.meta?.suggestedNiches), claimsRequired: Boolean(t.meta?.claimsRequired) } : {}),
    ...(staff ? { origin: t.origin ?? 'STAFF', updatedAt: t.updatedAt } : {}),
  });
  /** Safe for any signed-in user (and the public campaign page): labels, aliases, hierarchy. */
  async function taxonomy() {
    const rows = (await allTerms()).filter((t) => t.active !== false);
    const of = (k) => rows.filter((t) => t.kind === k).map((t) => termView(t));
    return { creatorTypes: of('CREATOR_TYPE'), niches: of('NICHE'), industries: of('INDUSTRY'), seasons: of('SEASON') };
  }

  /** Seeds missing taxonomy terms and starter templates (insert-only: staff edits are never overwritten). */
  async function seed() {
    const have = new Set((await docs(UID.TERM).findMany({ fields: ['termKey'], limit: 5000 })).map((t) => t.termKey));
    let terms = 0;
    for (const t of X.seedTerms()) if (!have.has(t.termKey)) { await docs(UID.TERM).create({ data: { ...t, origin: 'SEED' } }); terms += 1; }
    const tHave = new Set((await docs(UID.TEMPLATE).findMany({ fields: ['templateKey'], limit: 5000 })).map((t) => t.templateKey));
    let templates = 0;
    for (const t of seedTemplates()) {
      if (tHave.has(t.templateKey)) continue;
      const defaults = X.sanitizeDefaults(t.defaults);
      await docs(UID.TEMPLATE).create({ data: { ...t, defaults, campaignType: defaults.type, version: 1, schemaVersion: X.TEMPLATE_SCHEMA_VERSION, status: 'PUBLISHED', origin: 'SEED', authorRef: 'seed' } });
      templates += 1;
    }
    clearTerms();
    await allTerms(true);
    return { terms, templates };
  }

  // ================================================================ templates (§4)
  function templateCard(t) {
    const d = X.sanitizeDefaults(t.defaults);
    return {
      id: t.documentId, slug: t.slug, locale: t.language, title: t.title, description: t.description ?? '', purpose: t.purpose ?? '',
      campaignType: t.campaignType, industryKey: t.industryKey ?? null, seasonalTag: t.seasonalTag ?? null, version: t.version,
      setupSteps: X.setupSteps(d),
      preview: {
        objective: d.objective, category: d.category, outline: d.outline, deliverables: d.deliverables, checklist: d.checklist, selectionCriteria: d.selectionCriteria,
        timeline: d.timeline, compensationKind: d.compensationKind, claimsRequired: d.claimsRequired, rights: d.rights, shippingRequired: d.shippingRequired,
        creatorTypes: d.eligibility.creatorTypes, categories: d.eligibility.categories,
      },
    };
  }
  /** Published templates in the person's language (falls back to the other language per slug). */
  async function templates(user, locale = 'th') {
    requireFlag('templates');
    const rows = await docs(UID.TEMPLATE).findMany({ filters: { status: 'PUBLISHED' }, sort: ['sortOrder:asc', 'slug:asc'], limit: 500 });
    const want = locale === 'en' ? 'en' : 'th';
    const bySlug = new Map();
    for (const t of rows) { const cur = bySlug.get(t.slug); if (!cur || (cur.language !== want && t.language === want)) bySlug.set(t.slug, t); }
    return [...bySlug.values()].sort((a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100) || a.slug.localeCompare(b.slug)).map(templateCard);
  }
  /** A template exactly at the version the wizard applied (archived after applying still counts). */
  async function templateAt(id, version) {
    const t = await docs(UID.TEMPLATE).findOne({ documentId: id });
    return t && Number.isInteger(version) && t.version === version && t.status !== 'DRAFT' ? t : null;
  }
  /** Wizard prefill: defaults → an editable draft (money empty, dates suggested, examples flagged). */
  async function prefill(user, id, q = {}) {
    requireFlag('templates');
    const t = await docs(UID.TEMPLATE).findOne({ documentId: String(id) });
    if (!t || t.status !== 'PUBLISHED') notFound('Template not found');
    const industry = q.industry ? await term('INDUSTRY', String(q.industry)) : (t.industryKey ? await term('INDUSTRY', t.industryKey) : null);
    const season = q.season ? await term('SEASON', String(q.season)) : (t.seasonalTag ? await term('SEASON', t.seasonalTag) : null);
    return { template: templateCard(t), ...X.prefill(t.defaults, today(), { industry, season }) };
  }

  // ================================================================ creator listing (§5, §7)
  const profileOf = (userId) => docs(UID.PROFILE).findFirst({ filters: { userKey: String(userId) }, populate: { socials: true } });
  async function requireMyProfile(user) {
    const p = await profileOf(user.id);
    if (!p) fail(409, 'VERIFICATION_REQUIRED', 'Create your creator profile first');
    return p;
  }
  const rateView = (r) => ({ id: r.documentId, socialId: r.socialId ?? null, serviceType: r.serviceType, minAmount: num(r.minAmount), maxAmount: num(r.maxAmount), currency: r.currency, unit: r.unit, negotiable: r.negotiable !== false, visibility: r.visibility, note: r.note ?? '' });
  const metricView = (s) => ({
    followers: num(s.followers), avgViews: num(s.avgViews), avgLikes: num(s.avgLikes), avgComments: num(s.avgComments), avgShares: num(s.avgShares), sampleCount: num(s.sampleCount),
    periodStart: s.periodStart ?? null, periodEnd: s.periodEnd ?? null,
    engagementRate: s.engagementRate === null || s.engagementRate === undefined ? null : Number(s.engagementRate), engagementFormula: s.engagementFormula ?? null,
    viewsEngagementRate: s.viewsEngagementRate === null || s.viewsEngagementRate === undefined ? null : Number(s.viewsEngagementRate), viewsEngagementFormula: s.viewsEngagementFormula ?? null,
    source: s.metricOrigin ?? 'USER_REPORTED', asOf: s.metricAsOf ?? null, fresh: X.isFresh(s.metricAsOf),
  });
  async function rateCardsOf(profileId, { brandsOnly = false } = {}) {
    const filters = { profileId: String(profileId), ...(brandsOnly ? { visibility: 'BRANDS' } : {}) };
    return docs(UID.RATE).findMany({ filters, sort: ['id:asc'], limit: 50 });
  }
  async function refreshCompleteness(p) {
    const fresh = await docs(UID.PROFILE).findOne({ documentId: p.documentId, populate: { socials: true } });
    const c = X.completeness({ ...fresh, creatorTypes: arr(fresh.creatorTypes), categories: arr(fresh.categories), portfolioLinks: arr(fresh.portfolioLinks), socials: arr(fresh.socials), rateCards: await rateCardsOf(fresh.documentId) });
    if (c !== fresh.completeness) await docs(UID.PROFILE).update({ documentId: fresh.documentId, data: { completeness: c } });
    return c;
  }
  async function myListing(user) {
    requireFlag('discovery');
    const p = await profileOf(user.id);
    if (!p) return null;
    const rates = await rateCardsOf(p.documentId);
    return {
      profileId: p.documentId, state: X.profileState(p), creatorTypes: arr(p.creatorTypes), primaryType: p.primaryType ?? null,
      directory: {
        visibility: p.directoryVisibility ?? 'PRIVATE', consentVersion: X.DIRECTORY_CONSENT_VERSION, consentedVersion: p.directoryConsentVersion ?? null,
        consentedAt: p.directoryConsentedAt ?? null, hiddenByStaff: Boolean(p.directoryHidden),
        // Listed now = opted in, ready, not hidden by staff (and on the current consent version).
        listed: p.directoryVisibility === 'DISCOVERABLE' && p.status === 'ACTIVE' && !p.directoryHidden && p.directoryConsentVersion === X.DIRECTORY_CONSENT_VERSION,
      },
      completeness: p.completeness ?? 0,
      socials: arr(p.socials).sort((a, b) => a.id - b.id).map((s) => ({ id: s.documentId, platform: s.platform, handle: s.handle, profileUrl: s.profileUrl, ownership: s.ownership, metrics: metricView(s) })),
      rateCards: rates.map(rateView), freshDays: X.freshDays(),
      invitationBlocks: arr(p.invitationBlocks).length,
    };
  }
  async function saveListing(user, input = {}) {
    requireFlag('discovery');
    const p = await requireMyProfile(user);
    const known = new Set((await allTerms()).filter((t) => t.kind === 'CREATOR_TYPE' && t.active !== false).map((t) => t.slug));
    const types = [...new Set(arr(input.creatorTypes).map(String))].filter((s) => known.has(s));
    const e = {};
    if (types.length > 5) e.creatorTypes = 'too_many';
    const primary = input.primaryType ? String(input.primaryType) : null;
    if (primary && !types.includes(primary)) e.primaryType = 'not_selected';
    if (Object.keys(e).length) invalid(e);
    await docs(UID.PROFILE).update({ documentId: p.documentId, data: { creatorTypes: types, primaryType: primary } });
    await refreshCompleteness(p);
    return myListing(user);
  }
  /**
   * Directory opt-in (explicit, versioned) or unlist. Unlisting takes effect on the next search:
   * results are never cached. Applying to a campaign never lists anyone.
   */
  async function setDirectory(user, input = {}) {
    requireFlag('discovery');
    const p = await requireMyProfile(user);
    if (input.visible === true) {
      if (input.consentVersion !== X.DIRECTORY_CONSENT_VERSION) fail(409, 'CONFLICT', 'The listing terms changed. Read them again.', { consentVersion: X.DIRECTORY_CONSENT_VERSION });
      if (p.status !== 'ACTIVE') fail(409, 'VERIFICATION_REQUIRED', 'Finish your creator profile first', { profile: 'required' });
      if (!arr(p.categories).length || !arr(p.socials).length) fail(409, 'VERIFICATION_REQUIRED', 'Add at least one niche and one social account first', { profile: 'incomplete' });
      await docs(UID.PROFILE).update({ documentId: p.documentId, data: { directoryVisibility: 'DISCOVERABLE', directoryConsentVersion: X.DIRECTORY_CONSENT_VERSION, directoryConsentedAt: nowISO() } });
    } else {
      await docs(UID.PROFILE).update({ documentId: p.documentId, data: { directoryVisibility: 'PRIVATE' } });
    }
    await refreshCompleteness(p);
    return myListing(user);
  }
  async function saveMetrics(user, socialId, input = {}) {
    requireFlag('discovery');
    const p = await requireMyProfile(user);
    const s = arr(p.socials).find((x) => x.documentId === String(socialId)) ?? notFound('Account not found');
    const { data, fieldErrors } = X.cleanMetrics(input, today());
    if (Object.keys(fieldErrors).length) invalid(fieldErrors);
    const merged = { followers: s.followers, avgViews: s.avgViews, avgLikes: s.avgLikes, avgComments: s.avgComments, avgShares: s.avgShares, ...data };
    const er = X.engagement(merged);
    // A self-reported change resets any staff review: a reviewed badge is never shown for new numbers.
    await docs(UID.SOCIAL).update({ documentId: s.documentId, data: {
      ...data, engagementRate: er.followerRate, engagementFormula: er.followerFormula, viewsEngagementRate: er.viewsRate, viewsEngagementFormula: er.viewsFormula,
      metricOrigin: 'USER_REPORTED', metricAsOf: nowISO(), metricReviewedBy: null, metricReviewNote: null,
    } });
    await refreshCompleteness(p);
    return myListing(user);
  }
  async function saveRateCard(user, id, input = {}) {
    requireFlag('discovery');
    const p = await requireMyProfile(user);
    const { data, fieldErrors } = X.cleanRateCard(input);
    if (data.socialId && !arr(p.socials).some((s) => s.documentId === data.socialId)) fieldErrors.socialId = 'invalid';
    if (Object.keys(fieldErrors).length) invalid(fieldErrors);
    if (id) {
      const r = await docs(UID.RATE).findFirst({ filters: { documentId: String(id), profileId: p.documentId } }) ?? notFound('Rate not found');
      await docs(UID.RATE).update({ documentId: r.documentId, data });
    } else {
      if ((await docs(UID.RATE).count({ filters: { profileId: p.documentId } })) >= 12) invalid({ rateCards: 'too_many' });
      await docs(UID.RATE).create({ data: { ...data, profileId: p.documentId } });
    }
    await refreshCompleteness(p);
    return myListing(user);
  }
  async function deleteRateCard(user, id) {
    requireFlag('discovery');
    const p = await requireMyProfile(user);
    const r = await docs(UID.RATE).findFirst({ filters: { documentId: String(id), profileId: p.documentId } }) ?? notFound('Rate not found');
    await docs(UID.RATE).delete({ documentId: r.documentId });
    await refreshCompleteness(p);
    return myListing(user);
  }

  // ================================================================ directory (§8)
  /** Brands the person works in that may read campaigns (the directory is a hiring-side tool). */
  async function hiringBrands(user) {
    const roles = await rolesFor(strapi, user.id);
    return [...roles.entries()].filter(([, r]) => roleCan(r.role, 'campaign.read')).map(([id, r]) => ({ id, role: r.role }));
  }
  async function requireHiring(user) {
    const brands = await hiringBrands(user);
    if (!brands.length) fail(403, 'FORBIDDEN', 'Discover Creators is for brand and agency teams');
    return brands;
  }

  const PLATFORMS = R.SOCIAL_PLATFORMS;
  const list = (v, allowed, max = 20) => [...new Set(String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean))].filter((x) => !allowed || allowed.includes(x)).slice(0, max);
  const intOrNull = (v) => { if (v === undefined || v === null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; };

  /** Parses the query (URL state) into a bounded, validated filter object. */
  async function parseQuery(q = {}) {
    const terms = await allTerms();
    const nicheSlugs = terms.filter((t) => t.kind === 'NICHE').map((t) => t.slug);
    const typeSlugs = terms.filter((t) => t.kind === 'CREATOR_TYPE').map((t) => t.slug);
    const search = String(q.search ?? '').trim().slice(0, 60);
    const niches = list(q.niches, nicheSlugs);
    const formula = ['follower_lcs', 'follower_lc'].includes(q.erFormula) ? q.erFormula : 'follower_lcs';
    const rateCurrency = X.CURRENCIES.includes(q.rateCurrency) ? q.rateCurrency : 'THB';
    const rateUnit = X.UNITS.includes(q.rateUnit) ? q.rateUnit : 'PER_DELIVERABLE';
    return {
      search, searchNiches: search ? X.nichesMatching(search, terms) : [],
      platforms: list(q.platforms, PLATFORMS), types: list(q.types, typeSlugs), niches, nichesExpanded: X.expandNiches(niches, terms),
      bands: list(q.followers, Object.keys(X.FOLLOWER_BANDS)), minEngagement: q.minEngagement === undefined || q.minEngagement === '' ? null : Math.max(0, Math.min(100, Number(q.minEngagement) || 0)),
      erFormula: formula, includeUnknown: q.includeUnknown === 'true' || q.includeUnknown === true,
      rateMin: intOrNull(q.rateMin), rateMax: intOrNull(q.rateMax), rateCurrency, rateUnit, rateService: X.SERVICE_TYPES.includes(q.rateService) ? q.rateService : null,
      verified: q.verified === 'true' || q.verified === true, regions: list(q.regions, R.REGIONS),
      sort: ['relevance', 'followers', 'engagement', 'newest'].includes(q.sort) ? q.sort : 'relevance',
      page: Math.max(1, Math.min(1000, Number(q.page) || 1)), pageSize: Math.max(1, Math.min(100, Number(q.pageSize) || 20)),
      brandId: q.brandId ? String(q.brandId).slice(0, 64) : null,
    };
  }

  /** The directory query (Postgres). Every predicate is parameterised; jsonb `?|` uses the GIN indexes. */
  function directoryQuery(f) {
    const k = knex();
    const like = `%${f.search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const accountFilter = f.platforms.length || f.bands.length || f.minEngagement !== null;
    /** Predicates on ONE social account (so "TikTok + 50k followers" means the same TikTok account). */
    const accountWhere = (qb) => {
      qb.whereRaw('sl.creator_profile_id = p.id').whereNotIn('s.ownership', ['REJECTED', 'REVOKED']);
      if (f.platforms.length) qb.whereIn('s.platform', f.platforms);
      if (f.bands.length) {
        qb.where((w) => {
          for (const b of f.bands) {
            const [lo, hi] = X.FOLLOWER_BANDS[b];
            w.orWhere((x) => { x.where('s.followers', '>=', lo); if (hi !== null) x.andWhere('s.followers', '<=', hi); });
          }
          if (f.includeUnknown) w.orWhereNull('s.followers');
        });
      }
      if (f.minEngagement !== null) {
        qb.where((w) => {
          w.where((x) => x.where('s.engagement_formula', f.erFormula).andWhere('s.engagement_rate', '>=', f.minEngagement));
          if (f.includeUnknown) w.orWhereNull('s.engagement_rate');
        });
      }
    };
    const accounts = () => k('cb_creator_social_accounts as s').join('cb_creator_social_accounts_profile_lnk as sl', 'sl.creator_social_account_id', 's.id');

    const qb = k('cb_creator_profiles as p')
      .join('cb_creator_profiles_user_lnk as ul', 'ul.creator_profile_id', 'p.id')
      .join('up_users as u', 'u.id', 'ul.user_id')
      .where('p.directory_visibility', 'DISCOVERABLE')
      .andWhere('p.directory_consent_version', X.DIRECTORY_CONSENT_VERSION)
      .andWhere('p.status', 'ACTIVE')
      .andWhere((w) => w.where('p.directory_hidden', false).orWhereNull('p.directory_hidden'))
      .andWhere((w) => w.where('u.blocked', false).orWhereNull('u.blocked'));
    if (f.search) {
      qb.andWhere((w) => {
        w.whereRaw('p.display_name ilike ?', [like])
          .orWhereExists(accounts().select(k.raw('1')).whereRaw('sl.creator_profile_id = p.id').andWhereRaw('s.handle ilike ?', [like]));
        if (f.searchNiches.length) w.orWhereRaw('p.categories \\?| ?::text[]', [f.searchNiches]);
      });
    }
    if (f.types.length) qb.andWhereRaw('p.creator_types \\?| ?::text[]', [f.types]);
    if (f.nichesExpanded.length) qb.andWhereRaw('p.categories \\?| ?::text[]', [f.nichesExpanded]);
    if (f.regions.length) qb.whereIn('p.region', f.regions);
    if (f.verified) qb.andWhere('p.identity_status', 'VERIFIED').andWhere((w) => w.whereNull('p.identity_expires_at').orWhere('p.identity_expires_at', '>', k.fn.now()));
    if (accountFilter) qb.whereExists(accounts().select(k.raw('1')).where(accountWhere));
    if (f.rateMin !== null || f.rateMax !== null || f.rateService) {
      // Interval overlap, equivalent currency and unit only; PRIVATE cards never match.
      qb.whereExists(k('cb_creator_rate_cards as r').select(k.raw('1')).whereRaw('r.profile_id = p.document_id')
        .where({ 'r.visibility': 'BRANDS', 'r.currency': f.rateCurrency, 'r.unit': f.rateUnit }).whereNotNull('r.min_amount')
        .modify((x) => {
          if (f.rateService) x.where('r.service_type', f.rateService);
          if (f.rateMax !== null) x.where('r.min_amount', '<=', f.rateMax);
          if (f.rateMin !== null) x.whereRaw('coalesce(r.max_amount, r.min_amount) >= ?', [f.rateMin]);
        }));
    }
    return { qb, accounts, accountWhere, like };
  }

  /**
   * Live YouTube channel lookup (creator discovery v2, `live_lookup_only`): brand teams only,
   * nothing stored, a separate result set that is never merged with or ranked against members.
   */
  async function youtubeSearch(user, q = {}) {
    requireFlag('discovery');
    const yt = sharedLookup();
    if (!flag('creator_youtube_lookup_enabled') || !yt.enabled()) fail(409, 'MODULE_UNAVAILABLE', 'YouTube lookup is off (App settings → creatorYoutubeLookupEnabled and youtubeApiKey)');
    await requireHiring(user);
    try {
      return await yt.search(user.id, { q: q.q, cursor: q.cursor });
    } catch (e) {
      if (e instanceof LookupError) fail(e.status, e.code, e.message, e.fieldErrors);
      throw e;
    }
  }

  async function search(user, q = {}) {
    requireFlag('discovery');
    const brands = await requireHiring(user);
    const f = await parseQuery(q);
    const k = knex();
    const { qb, accounts, accountWhere, like } = directoryQuery(f);
    // One row per profile (profile ↔ user is one-to-one), so no DISTINCT is needed.
    const total = Number((await qb.clone().clearSelect().count('p.id as n').first())?.n ?? 0);

    // Ordering: deterministic relevance (explicit matches), then completeness, then stable id. No opaque score.
    const sel = qb.clone().select('p.id', 'p.document_id');
    const parts = []; const binds = [];
    if (f.search) { parts.push('(case when p.display_name ilike ? then 3 else 0 end)'); binds.push(like); }
    if (f.searchNiches.length) { parts.push('(case when p.categories \\?| ?::text[] then 2 else 0 end)'); binds.push(f.searchNiches); }
    if (f.niches.length) { parts.push('(case when p.categories \\?| ?::text[] then 1 else 0 end)'); binds.push(f.niches); }
    if (f.types.length) { parts.push('(case when p.primary_type = any(?::text[]) then 1 else 0 end)'); binds.push(f.types); }
    sel.select(k.raw(`(${parts.length ? parts.join(' + ') : '0'}) as relevance`, binds));
    // Followers / engagement sort: only compatible account metrics (same platform filter, same formula); unknown last.
    const metricSub = (col) => accounts().max(col).where(accountWhere).modify((x) => { if (col === 's.engagement_rate') x.where('s.engagement_formula', f.erFormula); });
    if (f.sort === 'followers') sel.select(k.raw('(?) as metric', [metricSub('s.followers')]));
    if (f.sort === 'engagement') sel.select(k.raw('(?) as metric', [metricSub('s.engagement_rate')]));
    const order = [];
    if (f.sort === 'followers' || f.sort === 'engagement') order.push('metric desc nulls last');
    if (f.sort === 'newest') order.push('p.created_at desc');
    order.push('relevance desc', 'coalesce(p.completeness, 0) desc', 'p.id asc');
    const rows = await sel.orderByRaw(order.join(', ')).limit(f.pageSize).offset((f.page - 1) * f.pageSize);

    const ids = rows.map((r) => r.document_id);
    const shortBrand = f.brandId && brands.some((b) => b.id === f.brandId) ? f.brandId : null;
    const cards = await hydrate(ids, f, { brandId: shortBrand });
    return { data: cards, meta: { page: f.page, pageSize: f.pageSize, total, pageCount: Math.max(1, Math.ceil(total / f.pageSize)) }, filters: { erFormula: f.erFormula, sort: f.sort } };
  }

  /** Listed right now: opted in on the current terms, active, not hidden by staff, account not blocked. */
  const isListed = (p) => p.directoryVisibility === 'DISCOVERABLE' && p.directoryConsentVersion === X.DIRECTORY_CONSENT_VERSION && p.status === 'ACTIVE' && !p.directoryHidden && !p.user?.blocked;
  /**
   * Cards for the given profile ids, in order. Brand-visible fields only (no contact details, no PRIVATE
   * rates), and only for profiles listed right now — a creator who unlists disappears from shortlists
   * and saved views at once. `self` (the creator's own preview) skips the listing check.
   */
  async function hydrate(ids, f = {}, { brandId = null, detail = false, self = false } = {}) {
    if (!ids.length) return [];
    const profiles = (await docs(UID.PROFILE).findMany({ filters: { documentId: { $in: ids } }, populate: { socials: true, user: { fields: ['id', 'blocked'] } }, limit: ids.length }))
      .filter((p) => self || isListed(p));
    const rates = await docs(UID.RATE).findMany({ filters: { profileId: { $in: ids }, visibility: 'BRANDS' }, sort: ['minAmount:asc'], limit: 2000 });
    const shortlisted = brandId ? new Set((await docs(UID.SHORT).findMany({ filters: { brandId, profileId: { $in: ids } }, fields: ['profileId'], limit: ids.length })).map((r) => r.profileId)) : new Set();
    const byId = new Map(profiles.map((p) => [p.documentId, p]));
    return ids.map((id) => byId.get(id)).filter(Boolean).map((p) => {
      const socials = arr(p.socials).filter((s) => !['REJECTED', 'REVOKED'].includes(s.ownership)).sort((a, b) => (num(b.followers) ?? -1) - (num(a.followers) ?? -1) || a.id - b.id);
      // The account the filters matched (same platform), else the largest known one.
      const matching = socials.filter((s) => !f.platforms?.length || f.platforms.includes(s.platform));
      const sel = matching[0] ?? socials[0] ?? null;
      const myRates = rates.filter((r) => r.profileId === p.documentId);
      const shown = (s) => ({ id: s.documentId, platform: s.platform, handle: s.handle, profileUrl: s.profileUrl, ownershipVerified: s.ownership === 'VERIFIED', metrics: metricView(s) });
      const base = {
        id: p.documentId, displayName: p.displayName, avatarUrl: p.avatarUrl ?? null, creatorTypes: arr(p.creatorTypes), primaryType: p.primaryType ?? null,
        categories: arr(p.categories), region: p.region ?? null,
        identityVerified: p.identityStatus === 'VERIFIED' && (!p.identityExpiresAt || new Date(p.identityExpiresAt) > new Date()),
        completeness: p.completeness ?? 0, account: sel ? shown(sel) : null, accountCount: socials.length,
        rate: myRates[0] ? rateView(myRates[0]) : null, rateCount: myRates.length, negotiable: myRates.some((r) => r.negotiable !== false),
        shortlisted: shortlisted.has(p.documentId),
      };
      if (!detail) return base;
      return {
        ...base, bio: p.bio ?? '', portfolioLinks: arr(p.portfolioLinks), languages: arr(p.languages), availability: p.availability ?? 'AVAILABLE',
        accounts: socials.map(shown), rateCards: myRates.map(rateView),
      };
    });
  }

  /** One creator for a brand user: only while listed (else the same 404 as a missing id). */
  async function creator(user, id, q = {}) {
    requireFlag('discovery');
    const brands = await requireHiring(user);
    const p = await docs(UID.PROFILE).findOne({ documentId: String(id), populate: { user: { fields: ['id', 'blocked'] } } });
    if (!p || p.directoryVisibility !== 'DISCOVERABLE' || p.directoryConsentVersion !== X.DIRECTORY_CONSENT_VERSION || p.status !== 'ACTIVE' || p.directoryHidden || p.user?.blocked) notFound('Creator not found');
    const brandId = q.brandId && brands.some((b) => b.id === String(q.brandId)) ? String(q.brandId) : null;
    const [card] = await hydrate([p.documentId], {}, { brandId, detail: true });
    // Open invitations from this person's brands (so the page shows "invited" instead of a second invite).
    const inv = await docs(UID.INVITE).findMany({ filters: { profileId: p.documentId, brandId: { $in: brands.map((b) => b.id) }, status: 'PENDING' }, fields: ['campaignId', 'status', 'expiresAt'], limit: 50 });
    return { ...card, pendingInvitations: inv.map((i) => ({ campaignId: i.campaignId, expiresAt: i.expiresAt })), isSelf: String(p.user?.id) === String(user.id) };
  }

  /** What brands would see, for the creator's own preview (works while private too). */
  async function preview(user) {
    requireFlag('discovery');
    const p = await requireMyProfile(user);
    const [card] = await hydrate([p.documentId], {}, { detail: true, self: true });
    return card;
  }

  // ================================================================ shortlist (§9)
  async function brandRole(user, brandId, perm) {
    const roles = await rolesFor(strapi, user.id);
    const r = roles.get(String(brandId));
    if (!r || !roleCan(r.role, 'campaign.read')) notFound('Brand not found');
    if (perm && !roleCan(r.role, perm)) fail(403, 'FORBIDDEN', 'Your role in this brand does not allow this');
    return r.role;
  }
  async function shortlist(user, brandId) {
    requireFlag('invitations');
    await brandRole(user, brandId);
    const rows = await docs(UID.SHORT).findMany({ filters: { brandId: String(brandId) }, sort: ['createdAt:desc'], limit: 500 });
    const listed = await hydrate(rows.map((r) => r.profileId), {}, { brandId: String(brandId) });
    const byId = new Map(listed.map((c) => [c.id, c]));
    // A creator who unlisted stays on the brand's list as "no longer listed" (no profile data).
    return rows.map((r) => ({ profileId: r.profileId, note: r.note ?? '', savedAt: r.createdAt, creator: byId.get(r.profileId) ?? null }));
  }
  async function addToShortlist(user, brandId, profileId, input = {}) {
    requireFlag('invitations');
    await brandRole(user, brandId, 'campaign.manage');
    const p = await docs(UID.PROFILE).findOne({ documentId: String(profileId), fields: ['documentId', 'directoryVisibility', 'directoryHidden', 'status', 'directoryConsentVersion'] });
    const key = `${brandId}:${profileId}`;
    const existing = await docs(UID.SHORT).findFirst({ filters: { shortlistKey: key } });
    if (!existing && (!p || p.directoryVisibility !== 'DISCOVERABLE' || p.directoryHidden || p.status !== 'ACTIVE' || p.directoryConsentVersion !== X.DIRECTORY_CONSENT_VERSION)) notFound('Creator not found');
    const note = input.note === undefined ? undefined : R.str(input.note, 500);
    if (existing) { if (note !== undefined) await docs(UID.SHORT).update({ documentId: existing.documentId, data: { note } }); }
    else {
      try { await docs(UID.SHORT).create({ data: { shortlistKey: key, brandId: String(brandId), profileId: String(profileId), savedBy: String(user.id), note: note ?? '' } }); }
      catch (e) { if (!String(e?.message).includes('unique') && e?.code !== '23505') throw e; } // a double click: already saved
    }
    return { profileId: String(profileId), shortlisted: true };
  }
  async function removeFromShortlist(user, brandId, profileId) {
    requireFlag('invitations');
    await brandRole(user, brandId, 'campaign.manage');
    const r = await docs(UID.SHORT).findFirst({ filters: { shortlistKey: `${brandId}:${profileId}` } });
    if (r) await docs(UID.SHORT).delete({ documentId: r.documentId });
    return { profileId: String(profileId), shortlisted: false };
  }

  // ================================================================ invitations (§9)
  const endOfDayBangkok = (isoDate) => new Date(`${isoDate}T23:59:59+07:00`).toISOString();
  const isOpenCampaign = (c) => (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE') && c.recruitmentState === 'OPEN' && (c.closesOn ?? '') >= today() && !c.moderationHidden;
  const loadCampaign = (id) => docs(UID.CAMPAIGN).findOne({ documentId: String(id), populate: { brand: { fields: ['documentId', 'name', 'color', 'logoUrl', 'campboardVerification', 'archivedAt'] } } });
  function invitationView(i, c = null, extra = {}) {
    return {
      id: i.documentId, campaignId: i.campaignId, brandId: i.brandId, profileId: i.profileId, status: i.status, message: i.message ?? '',
      expiresAt: i.expiresAt ?? null, respondedAt: i.respondedAt ?? null, createdAt: i.createdAt, applicationId: i.applicationId ?? null, version: i.version,
      campaign: c ? { id: c.documentId, title: c.brief?.title ?? c.title ?? '—', brandName: c.brand?.name ?? '—', brandColor: c.brand?.color ?? '#6C4CF5', brandLogoUrl: c.brand?.logoUrl ?? null, closesOn: c.closesOn ?? null, cashPerCreatorSatang: c.brief?.cashPerCreatorSatang ?? 0, cashMaxPerCreatorSatang: c.brief?.cashMaxPerCreatorSatang ?? null, giftValueSatang: c.brief?.giftValueSatang ?? 0, deliverables: arr(c.brief?.deliverables) } : null,
      ...extra,
    };
  }
  const historyEntry = (status, actor, by) => ({ status, at: nowISO(), actor, by: by ? String(by) : null });

  async function invite(user, campaignId, input = {}) {
    requireFlag('invitations');
    const c = await loadCampaign(campaignId);
    if (!c?.brand) notFound('Campaign not found');
    await brandRole(user, c.brand.documentId, 'campaign.manage');
    if (!isOpenCampaign(c) || c.brand.archivedAt) fail(409, 'CAMPAIGN_CLOSED', 'Invite creators while the campaign is open for applications');
    const profileId = String(input.profileId ?? '');
    const p = await docs(UID.PROFILE).findOne({ documentId: profileId, populate: { user: { fields: ['id', 'blocked'] } } });
    // Only listed creators can get a NEW directory invitation; anything else looks like "not found".
    if (!p || p.directoryVisibility !== 'DISCOVERABLE' || p.directoryHidden || p.status !== 'ACTIVE' || p.directoryConsentVersion !== X.DIRECTORY_CONSENT_VERSION || p.user?.blocked) notFound('Creator not found');
    if (arr(p.invitationBlocks).includes(c.brand.documentId)) fail(409, 'NOT_INVITABLE', 'This creator isn’t taking invitations from your brand');
    const creatorRoles = await rolesFor(strapi, p.user.id);
    if (creatorRoles.has(c.brand.documentId)) fail(409, 'NOT_INVITABLE', 'This person works in your brand');
    const message = R.str(input.message, 501).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
    if (message.length > 500) invalid({ message: 'too_long' });
    const activeKey = `${c.documentId}:${p.documentId}`;
    return tx([`invite:${activeKey}`, `invite-brand:${c.brand.documentId}`], async () => {
      // Idempotent: a retry or double click returns the open invitation.
      const open = await docs(UID.INVITE).findFirst({ filters: { activeKey } });
      if (open) return invitationView(open, c, { duplicate: true });
      if (await docs(UID.APP).findFirst({ filters: { appKey: `${c.documentId}:${p.documentId}` }, fields: ['id'] })) fail(409, 'ALREADY_APPLIED', 'This creator already applied to the campaign');
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const lim = X.invitationLimits();
      if ((await docs(UID.INVITE).count({ filters: { invitedBy: String(user.id), createdAt: { $gte: since } } })) >= lim.perUserPerDay) fail(429, 'RATE_LIMITED', 'Daily invitation limit reached. Try again tomorrow.');
      if ((await docs(UID.INVITE).count({ filters: { brandId: c.brand.documentId, createdAt: { $gte: since } } })) >= lim.perBrandPerDay) fail(429, 'RATE_LIMITED', 'Your brand reached today’s invitation limit');
      const i = await docs(UID.INVITE).create({ data: {
        campaignId: c.documentId, brandId: c.brand.documentId, profileId: p.documentId, creatorUserId: String(p.user.id), invitedBy: String(user.id),
        message, status: 'PENDING', expiresAt: endOfDayBangkok(c.closesOn), activeKey, history: [historyEntry('PENDING', 'brand', user.id)], version: 1,
      } });
      await fact({ type: 'campaign.invitation.created', aggregateType: 'campaign_invitation', aggregateId: i.documentId, aggregateVersion: 1, actorUserId: user.id, brandId: c.brand.documentId, data: { invitationId: i.documentId, campaignId: c.documentId } });
      return invitationView(i, c);
    });
  }

  async function campaignInvitations(user, campaignId) {
    requireFlag('invitations');
    const c = await loadCampaign(campaignId);
    if (!c?.brand) notFound('Campaign not found');
    await brandRole(user, c.brand.documentId);
    await expireDue({ campaignId: c.documentId });
    const rows = await docs(UID.INVITE).findMany({ filters: { campaignId: c.documentId }, sort: ['createdAt:desc'], limit: 500 });
    const names = new Map((await docs(UID.PROFILE).findMany({ filters: { documentId: { $in: rows.map((r) => r.profileId) } }, fields: ['documentId', 'displayName', 'avatarUrl'], limit: 500 })).map((p) => [p.documentId, p]));
    return rows.map((i) => invitationView(i, null, { creator: names.get(i.profileId) ? { id: i.profileId, displayName: names.get(i.profileId).displayName, avatarUrl: names.get(i.profileId).avatarUrl ?? null } : null }));
  }

  async function myInvitations(user) {
    requireFlag('invitations');
    const p = await profileOf(user.id);
    if (!p) return [];
    await expireDue({ profileId: p.documentId });
    const rows = await docs(UID.INVITE).findMany({ filters: { profileId: p.documentId }, sort: ['createdAt:desc'], limit: 100 });
    const campaigns = await docs(UID.CAMPAIGN).findMany({ filters: { documentId: { $in: [...new Set(rows.map((r) => r.campaignId))] } }, populate: { brand: { fields: ['documentId', 'name', 'color', 'logoUrl'] } }, limit: 100 });
    const byId = new Map(campaigns.map((c) => [c.documentId, c]));
    return rows.map((i) => invitationView(i, byId.get(i.campaignId) ?? null));
  }

  /**
   * Creator answers. Accept = the normal application (existing eligibility, rate limits, fee
   * acknowledgement, brief revision) in the SAME transaction as the invitation update, under the
   * invitation lock: concurrent accepts serialise and at most one application exists.
   */
  async function respond(user, id, action, input = {}) {
    requireFlag('invitations');
    if (!['accept', 'decline'].includes(action)) invalid({ action: 'invalid' });
    const p = await requireMyProfile(user);
    const i0 = await docs(UID.INVITE).findFirst({ filters: { documentId: String(id), profileId: p.documentId } });
    if (!i0) notFound('Invitation not found');
    return tx([`invite:${i0.campaignId}:${i0.profileId}`], async () => {
      const i = await docs(UID.INVITE).findOne({ documentId: i0.documentId });
      const c = await loadCampaign(i.campaignId);
      // Replays: the same answer again returns the current state.
      if (action === 'accept' && i.status === 'ACCEPTED') return invitationView(i, c);
      if (action === 'decline' && i.status === 'DECLINED') return invitationView(i, c);
      if (i.status !== 'PENDING') fail(409, 'INVALID_TRANSITION', `This invitation is ${i.status.toLowerCase()}`);
      if (!c || !isOpenCampaign(c) || (i.expiresAt && new Date(i.expiresAt) <= new Date())) {
        await end(i, 'EXPIRED', 'system', null);
        fail(409, 'CAMPAIGN_CLOSED', 'This campaign is no longer taking applications');
      }
      let applicationId = null;
      if (action === 'accept') {
        const existing = await docs(UID.APP).findFirst({ filters: { appKey: `${c.documentId}:${p.documentId}` }, fields: ['documentId'] });
        applicationId = existing ? existing.documentId : (await cb().apply(user, c.documentId, input)).id;
      }
      const block = action === 'decline' && input.blockBrand === true;
      if (block) await docs(UID.PROFILE).update({ documentId: p.documentId, data: { invitationBlocks: [...new Set([...arr(p.invitationBlocks), i.brandId])].slice(-200) } });
      const done = await end(i, action === 'accept' ? 'ACCEPTED' : 'DECLINED', 'creator', user.id, { applicationId });
      await fact({ type: 'campaign.invitation.responded', aggregateType: 'campaign_invitation', aggregateId: i.documentId, aggregateVersion: done.version, actorUserId: user.id, brandId: i.brandId, data: { invitationId: i.documentId, campaignId: i.campaignId, status: done.status } });
      return invitationView(done, c);
    });
  }

  async function withdraw(user, id) {
    requireFlag('invitations');
    const i0 = await docs(UID.INVITE).findOne({ documentId: String(id) });
    if (!i0) notFound('Invitation not found');
    await brandRole(user, i0.brandId, 'campaign.manage');
    return tx([`invite:${i0.campaignId}:${i0.profileId}`], async () => {
      const i = await docs(UID.INVITE).findOne({ documentId: i0.documentId });
      if (i.status === 'WITHDRAWN') return invitationView(i);
      if (i.status !== 'PENDING') fail(409, 'INVALID_TRANSITION', `This invitation is ${i.status.toLowerCase()}`);
      return invitationView(await end(i, 'WITHDRAWN', 'brand', user.id));
    });
  }

  /** Terminal transition: frees the active key (a new invitation is possible later) and logs who/when. */
  async function end(i, status, actor, by, extra = {}) {
    return docs(UID.INVITE).update({ documentId: i.documentId, data: {
      status, respondedAt: nowISO(), activeKey: null, version: Number(i.version ?? 1) + 1, history: [...arr(i.history), historyEntry(status, actor, by)], ...extra,
    } });
  }

  /** Pending invitations past their deadline, or whose campaign stopped recruiting → EXPIRED. */
  async function expireDue(scope = {}) {
    const filters = { status: 'PENDING', ...(scope.campaignId ? { campaignId: scope.campaignId } : {}), ...(scope.profileId ? { profileId: scope.profileId } : {}) };
    const rows = await docs(UID.INVITE).findMany({ filters, fields: ['documentId', 'campaignId', 'expiresAt', 'version', 'history', 'profileId'], limit: 500 });
    let n = 0;
    const camp = new Map();
    for (const i of rows) {
      if (!camp.has(i.campaignId)) camp.set(i.campaignId, await docs(UID.CAMPAIGN).findOne({ documentId: i.campaignId, fields: ['lifecycle', 'recruitmentState', 'closesOn', 'moderationHidden'] }));
      const c = camp.get(i.campaignId);
      if ((i.expiresAt && new Date(i.expiresAt) <= new Date()) || !c || !isOpenCampaign(c)) {
        await tx([`invite:${i.campaignId}:${i.profileId}`], async () => {
          const cur = await docs(UID.INVITE).findOne({ documentId: i.documentId });
          if (cur?.status === 'PENDING') { await end(cur, 'EXPIRED', 'system', null); n += 1; }
        });
      }
    }
    return n;
  }

  /** For notifications: names for an invitation (ids only travel in events). */
  async function noticeContext(invitationId) {
    const i = await docs(UID.INVITE).findOne({ documentId: String(invitationId) });
    if (!i) return null;
    const c = await loadCampaign(i.campaignId);
    const p = await docs(UID.PROFILE).findOne({ documentId: i.profileId, fields: ['displayName'] });
    return { invitation: i, campaignTitle: c?.brief?.title ?? c?.title ?? '', brandName: c?.brand?.name ?? '', creatorName: p?.displayName ?? '' };
  }

  // ================================================================ staff (§10)
  const audit = (who, entry, meta) => docs(UID.AUDIT).create({ data: {
    actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, occurredAt: nowISO(),
    requestId: meta?.requestId ?? null, idempotencyKey: meta?.idempotencyKey ?? null, ...entry,
  } });
  const staffTemplate = (t) => ({ ...templateCard(t), status: t.status, origin: t.origin ?? 'STAFF', defaults: X.sanitizeDefaults(t.defaults), sortOrder: t.sortOrder ?? 100, updatedAt: t.updatedAt, createdBy: t.authorRef ?? null });
  const admin = {
    async templates() {
      const rows = await docs(UID.TEMPLATE).findMany({ sort: ['status:asc', 'sortOrder:asc', 'slug:asc', 'language:asc'], limit: 1000 });
      const used = await knex()('cb_campaigns').whereNotNull('template_id').select('template_id').count('* as n').groupBy('template_id').catch(() => []);
      const usage = new Map(used.map((r) => [r.template_id, Number(r.n)]));
      return rows.map((t) => ({ ...staffTemplate(t), campaignsCreated: usage.get(t.documentId) ?? 0 }));
    },
    async createTemplate(who, input, meta) {
      const { data, fieldErrors } = X.cleanTemplate(input, { creating: true });
      if (input.defaults === undefined) fieldErrors.outline = 'required';
      if (Object.keys(fieldErrors).length) invalid(fieldErrors);
      const templateKey = `${data.slug}:${data.language}`;
      if (await docs(UID.TEMPLATE).findFirst({ filters: { templateKey }, fields: ['id'] })) invalid({ slug: 'taken' }, 'A template with this slug and language exists');
      const t = await docs(UID.TEMPLATE).create({ data: { ...data, templateKey, version: 1, schemaVersion: X.TEMPLATE_SCHEMA_VERSION, status: 'DRAFT', origin: 'STAFF', authorRef: String(who.user.id), editorRef: String(who.user.id) } });
      await audit(who, { permission: 'platform.campboard.catalog', action: 'campaign_template.create', targetType: 'campaign_template', targetId: t.documentId, sanitizedDiff: { slug: data.slug, locale: data.language }, result: { version: 1 } }, meta);
      return staffTemplate(t);
    },
    /** Any change bumps the version: drafts made from the old version keep their copied values. */
    async updateTemplate(who, id, input, meta) {
      const t = await docs(UID.TEMPLATE).findOne({ documentId: String(id) }) ?? notFound('Template not found');
      if (Number(input.expectedVersion) !== t.version) fail(409, 'VERSION_CONFLICT', 'Someone else changed this template. Reload it.');
      const { data, fieldErrors } = X.cleanTemplate(input);
      if (Object.keys(fieldErrors).length) invalid(fieldErrors);
      const next = await docs(UID.TEMPLATE).update({ documentId: t.documentId, data: { ...data, version: t.version + 1, schemaVersion: X.TEMPLATE_SCHEMA_VERSION, editorRef: String(who.user.id) } });
      await audit(who, { permission: 'platform.campboard.catalog', action: 'campaign_template.update', targetType: 'campaign_template', targetId: t.documentId, sanitizedDiff: { fields: Object.keys(data) }, result: { version: next.version } }, meta);
      return staffTemplate(next);
    },
    async setTemplateStatus(who, id, status, input, meta) {
      if (!['PUBLISHED', 'ARCHIVED', 'DRAFT'].includes(status)) invalid({ status: 'invalid' });
      const t = await docs(UID.TEMPLATE).findOne({ documentId: String(id) }) ?? notFound('Template not found');
      if (Number(input.expectedVersion) !== t.version) fail(409, 'VERSION_CONFLICT', 'Someone else changed this template. Reload it.');
      if (status === 'PUBLISHED') {
        const d = X.sanitizeDefaults(t.defaults);
        if (!t.title || !d.outline || !d.deliverables.length) invalid({ defaults: 'incomplete' }, 'Add a title, outline and at least one deliverable first');
      }
      const next = await docs(UID.TEMPLATE).update({ documentId: t.documentId, data: { status, version: t.version + 1, editorRef: String(who.user.id) } });
      await audit(who, { permission: 'platform.campboard.catalog', action: `campaign_template.${status.toLowerCase()}`, targetType: 'campaign_template', targetId: t.documentId, sanitizedDiff: { from: t.status, to: status }, result: { version: next.version } }, meta);
      return staffTemplate(next);
    },
    async terms() { return (await allTerms(true)).map((t) => termView(t, { staff: true })); },
    async createTerm(who, input, meta) {
      const { data, fieldErrors } = X.cleanTerm(input, { creating: true });
      if (Object.keys(fieldErrors).length) invalid(fieldErrors);
      const termKey = `${data.kind}:${data.slug}`;
      if (await docs(UID.TERM).findFirst({ filters: { termKey }, fields: ['id'] })) invalid({ slug: 'taken' });
      if (data.parentSlug && !(await allTerms(true)).some((t) => t.kind === data.kind && t.slug === data.parentSlug)) invalid({ parentSlug: 'invalid' });
      const t = await docs(UID.TERM).create({ data: { ...data, termKey, active: data.active ?? true, aliases: data.aliases ?? [], meta: data.meta ?? {}, origin: 'STAFF' } });
      clearTerms(); await allTerms(true);
      await audit(who, { permission: 'platform.campboard.catalog', action: 'taxonomy.create', targetType: 'taxonomy_term', targetId: t.documentId, sanitizedDiff: { kind: data.kind, slug: data.slug }, result: { ok: true } }, meta);
      return termView(t, { staff: true });
    },
    async updateTerm(who, id, input, meta) {
      const t = await docs(UID.TERM).findOne({ documentId: String(id) }) ?? notFound('Term not found');
      const { data, fieldErrors } = X.cleanTerm(input);
      if (data.parentSlug && (data.parentSlug === t.slug || !(await allTerms(true)).some((x) => x.kind === t.kind && x.slug === data.parentSlug))) fieldErrors.parentSlug = 'invalid';
      if (Object.keys(fieldErrors).length) invalid(fieldErrors);
      const next = await docs(UID.TERM).update({ documentId: t.documentId, data });
      clearTerms(); await allTerms(true);
      await audit(who, { permission: 'platform.campboard.catalog', action: 'taxonomy.update', targetType: 'taxonomy_term', targetId: t.documentId, sanitizedDiff: { fields: Object.keys(data), slug: t.slug }, result: { ok: true } }, meta);
      return termView(next, { staff: true });
    },
    /** Listed profiles (and staff-hidden ones) for moderation. Brand-visible fields + listing state only. */
    async creators(q = {}) {
      const filters = { directoryVisibility: 'DISCOVERABLE', ...(q.hidden === 'true' ? { directoryHidden: true } : {}) };
      if (q.search) filters.displayName = { $containsi: String(q.search).slice(0, 60) };
      const page = Math.max(1, Number(q.page) || 1);
      const rows = await docs(UID.PROFILE).findMany({ filters, populate: { socials: true }, sort: ['updatedAt:desc'], start: (page - 1) * 50, limit: 51 });
      return {
        items: rows.slice(0, 50).map((p) => ({
          id: p.documentId, displayName: p.displayName, status: p.status, hidden: Boolean(p.directoryHidden), hiddenReason: p.directoryHiddenReason ?? null,
          consentedAt: p.directoryConsentedAt ?? null, creatorTypes: arr(p.creatorTypes), categories: arr(p.categories), completeness: p.completeness ?? 0,
          accounts: arr(p.socials).map((s) => ({ id: s.documentId, platform: s.platform, handle: s.handle, profileUrl: s.profileUrl, ...metricView(s), reviewedBy: s.metricReviewedBy ?? null, reviewNote: s.metricReviewNote ?? null })),
        })),
        nextPage: rows.length > 50 ? page + 1 : null,
      };
    },
    /** Hide from / restore to the directory. Never lists anyone: the creator's own opt-in stays theirs. */
    async moderateCreator(who, id, input, meta) {
      const p = await docs(UID.PROFILE).findOne({ documentId: String(id) }) ?? notFound('Creator not found');
      const hide = input.hidden === true;
      const reason = R.str(input.reason, 200);
      if (hide && reason.length < 5) invalid({ reason: 'required' }, 'Say why');
      await docs(UID.PROFILE).update({ documentId: p.documentId, data: { directoryHidden: hide, directoryHiddenReason: hide ? reason : null } });
      await audit(who, { permission: 'platform.campaign.moderate', action: hide ? 'creator_directory.hide' : 'creator_directory.restore', targetType: 'creator_profile', targetId: p.documentId, reason: reason || null, sanitizedDiff: { hidden: hide }, result: { ok: true } }, meta);
      return { id: p.documentId, hidden: hide };
    },
    /** Metric provenance: staff checked the public numbers (or reset a wrong review). */
    async reviewMetrics(who, socialId, input, meta) {
      const s = await docs(UID.SOCIAL).findOne({ documentId: String(socialId) }) ?? notFound('Account not found');
      const reviewed = input.decision === 'REVIEWED';
      if (!reviewed && input.decision !== 'RESET') invalid({ decision: 'invalid' });
      const note = R.str(input.note, 200);
      await docs(UID.SOCIAL).update({ documentId: s.documentId, data: { metricOrigin: reviewed ? 'MANUAL_REVIEWED' : 'USER_REPORTED', metricReviewedBy: reviewed ? `staff:${who.user.id}` : null, metricReviewNote: note || null, ...(reviewed ? { metricAsOf: nowISO() } : {}) } });
      await audit(who, { permission: 'platform.campaign.moderate', action: reviewed ? 'creator_metrics.review' : 'creator_metrics.reset', targetType: 'creator_social_account', targetId: s.documentId, reason: note || null, sanitizedDiff: { decision: input.decision }, result: { ok: true } }, meta);
      return { id: s.documentId, source: reviewed ? 'MANUAL_REVIEWED' : 'USER_REPORTED' };
    },
    /** Aggregate adoption (counts only; funnels live in Product analytics). */
    async adoption() {
      const k = knex();
      const count = async (q) => Number((await q.count('* as n').first().catch(() => null))?.n ?? 0);
      const [templatesPublished, campaignsFromTemplates, campaignsTotal, listed, hidden, profiles, shortlists] = await Promise.all([
        count(k('cb_campaign_templates').where({ status: 'PUBLISHED' })), count(k('cb_campaigns').whereNotNull('template_id')), count(k('cb_campaigns')),
        count(k('cb_creator_profiles').where({ directory_visibility: 'DISCOVERABLE' })), count(k('cb_creator_profiles').where({ directory_hidden: true })),
        count(k('cb_creator_profiles')), count(k('cb_creator_shortlists')),
      ]);
      const inv = await k('cb_campaign_invitations').select('status').count('* as n').groupBy('status').catch(() => []);
      const invitations = Object.fromEntries(X.INVITATION_STATUSES.map((s) => [s, Number(inv.find((r) => r.status === s)?.n ?? 0)]));
      const answered = invitations.ACCEPTED + invitations.DECLINED;
      return {
        templatesPublished, campaignsFromTemplates, campaignsTotal, profiles, listedProfiles: listed, hiddenProfiles: hidden, shortlists, invitations,
        // N/A when nothing was answered yet (no zero denominators).
        acceptanceRate: answered ? Math.round((invitations.ACCEPTED / answered) * 1000) / 10 : null,
        flags: { templates: flag(FLAG.templates), discovery: flag(FLAG.discovery), invitations: flag(FLAG.invitations) },
      };
    },
  };

  return {
    allTerms, term, taxonomy, seed, templates, templateAt, prefill,
    myListing, saveListing, setDirectory, saveMetrics, saveRateCard, deleteRateCard, preview,
    search, youtubeSearch, creator, parseQuery, directoryQuery,
    shortlist, addToShortlist, removeFromShortlist,
    invite, campaignInvitations, myInvitations, respond, withdraw, expireDue, noticeContext,
    admin, UID,
  };
}

module.exports = { createDiscovery, FLAG, UID, clearTermCache: () => { termCache = { at: 0, rows: null }; } };
