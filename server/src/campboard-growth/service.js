'use strict';

/**
 * Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md).
 *
 *  A. Public campaign link  — stable /campaign/<slug>; only public-safe brief fields.
 *  B. Quick register & apply — one application per campaign × creator (existing unique appKey);
 *     identity / account ownership are deferred to the offer (services/campboard sendOffer).
 *  C. Agency review portal  — a hashed, expiring link + a 6-digit email code → a short-lived
 *     session scoped to ONE campaign. The link alone never shows applicant data.
 *  D. Ownership transfer    — staff propose, the destination owner accepts the exact proposal,
 *     staff execute it atomically (same IDs, slug, applications; nothing financial moves).
 *
 * Writes that touch a campaign take the same advisory lock as services/campboard
 * (cbLockId('campaign:<id>')), so applying, reviewing and transferring are serialized.
 * Missing and foreign records answer the same 404; review links answer one generic 410.
 */
const R = require('../utils/campboard-rules');
const G = require('./rules');
const { rolesFor } = require('../utils/brand-access');
const { roleCan } = require('../utils/permissions');
const { flag } = require('../platform/capabilities');

const UID = {
  CAMPAIGN: 'api::campboard.campaign',
  APP: 'api::campboard.campaign-application',
  PROFILE: 'api::campboard.creator-profile',
  SOCIAL: 'api::campboard.creator-social-account',
  SOURCE: 'api::campboard.campaign-source',
  GRANT: 'api::campboard.campaign-review-grant',
  SESSION: 'api::campboard.campaign-review-session',
  EVENT: 'api::campboard.campaign-review-event',
  TRANSFER: 'api::campboard.campaign-transfer',
  INVITE: 'api::campboard.campaign-invitation',
  ASG: 'api::campboard.campaign-assignment',
  PAY: 'api::campboard.campaign-payment',
  DISPUTE: 'api::campboard.campaign-dispute',
  BRAND: 'api::brand.brand',
  USER: 'plugin::users-permissions.user',
  AUDIT: 'api::platform.admin-audit',
};
const FLAG = { publicApply: 'campboard_public_apply', review: 'campboard_external_review', transfer: 'campboard_transfer' };
const SETTING = { publicApply: 'campboardPublicApplyEnabled', review: 'campboardExternalReviewEnabled', transfer: 'campboardTransferEnabled' };

const campboard = () => require('../services/campboard');
const fail = (status, code, message, fieldErrors = {}) => { throw new (campboard().CampboardError)(status, code, message, fieldErrors); };
const invalid = (fe, m = 'Please check the highlighted fields') => fail(400, 'INVALID_INPUT', m, fe);
const notFound = (m = 'Not found') => fail(404, 'NOT_FOUND', m);
const forbidden = (m = 'Your role in this brand does not allow this') => fail(403, 'FORBIDDEN', m);
const linkEnded = () => fail(410, 'LINK_INVALID', 'This review link is not valid any more. Ask the brand for a new one.');
const sessionEnded = () => fail(401, 'REVIEW_SESSION_REQUIRED', 'Your review session ended. Open the link from your email again.');
const requireFlag = (name) => { if (!flag(FLAG[name])) fail(409, 'MODULE_UNAVAILABLE', `This feature is off (App settings → ${SETTING[name]})`); };
const arr = (v) => (Array.isArray(v) ? v : []);
const nowISO = () => new Date().toISOString();
const daysFromNow = (d) => new Date(Date.now() + d * 86_400_000).toISOString();
const str = (v, max) => String(v ?? '').trim().slice(0, max);

// Per-process limiter for unauthenticated review endpoints (the reverse proxy limits too).
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (a.length >= max) { hits.set(key, a); return true; }
  a.push(now); hits.set(key, a);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  return false;
}

function createGrowth(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const knex = () => strapi.db.connection;
  const isPg = () => strapi.db.config.connection.client === 'postgres';
  const cb = () => campboard()({ strapi });
  const fact = (input) => require('../platform/facts').fact(strapi, input);
  const today = () => R.todayBangkok();
  const LOCK_ORDER = ['campaign', 'transfer', 'grant', 'application', 'profile', 'user'];
  /** One transaction holding the advisory locks (same ids as services/campboard → same queue per campaign). */
  function tx(keys, fn) {
    const sorted = [...new Set(keys.filter(Boolean))].sort((a, b) => LOCK_ORDER.indexOf(a.split(':')[0]) - LOCK_ORDER.indexOf(b.split(':')[0]) || a.localeCompare(b));
    return strapi.db.transaction(async ({ trx }) => {
      if (isPg() && trx) for (const k of sorted) await trx.raw('select pg_advisory_xact_lock(?)', [campboard().cbLockId(k)]);
      return fn({ trx });
    });
  }

  // ------------------------------------------------------------ shared lookups
  const BRAND_FIELDS = ['documentId', 'name', 'color', 'logoUrl', 'archivedAt', 'campboardVerification'];
  const CAMPAIGN_POP = { brand: { fields: BRAND_FIELDS, populate: { owner: { fields: ['id'] } } } };
  const loadCampaign = (id) => docs(UID.CAMPAIGN).findOne({ documentId: String(id), populate: CAMPAIGN_POP });
  const bySlug = (slug) => (G.isSlug(slug) ? docs(UID.CAMPAIGN).findFirst({ filters: { publicSlug: slug }, populate: CAMPAIGN_POP }) : null);
  const sourceOf = (campaignId) => docs(UID.SOURCE).findFirst({ filters: { campaignId: String(campaignId) } });
  const roleCache = new WeakMap();
  const rolesOf = (user) => { if (!roleCache.has(user)) roleCache.set(user, rolesFor(strapi, user.id)); return roleCache.get(user); };
  const roleIn = async (user, brandId) => (brandId ? (await rolesOf(user)).get(brandId)?.role ?? null : null);
  const can = async (user, brandId, perm) => roleCan(await roleIn(user, brandId), perm);
  async function campaignAccess(user, id, perm) {
    const c = await loadCampaign(id);
    if (!c?.brand || !(await roleIn(user, c.brand.documentId))) notFound('Campaign not found');
    if (!(await can(user, c.brand.documentId, perm))) forbidden();
    return c;
  }
  const isOpen = (c) => ['RECRUITING', 'ACTIVE'].includes(c.lifecycle) && c.recruitmentState === 'OPEN' && (c.closesOn ?? '') >= today()
    && c.brand?.campboardVerification === 'VERIFIED' && !c.brand?.archivedAt && !c.moderationHidden;
  const neededPlatforms = (brief) => [...new Set(arr(brief?.deliverables).map((d) => d.platform).filter((p) => p && p !== 'ugc'))];
  const userBrief = (id) => strapi.db.query(UID.USER).findOne({ where: { id }, select: ['id', 'email', 'name', 'username', 'confirmed', 'blocked', 'provider', 'locale', 'campboardPrefs'] });
  const profileOf = (userId) => docs(UID.PROFILE).findFirst({ filters: { userKey: String(userId) }, populate: { socials: true, user: { fields: ['id'] } } });

  /** What the public (and the apply form) may show about the source: hiring party and payer only, if disclosed. */
  function publicSource(src, c) {
    const sourced = !!src && G.isSourcingBrand(src.brandId);
    const d = src?.disclosures && typeof src.disclosures === 'object' ? src.disclosures : {};
    const hiringParty = src?.hiringPartyName && d.showHiringParty !== false ? src.hiringPartyName : null;
    return {
      sourced, hiringParty, publisher: c.brand?.name ?? '—',
      payer: src ? src.payer : 'PUBLISHER', payerNote: src && d.showPayerNote !== false ? src.payerNote ?? null : null,
    };
  }
  /** Who receives the applicant's data (named on the form; stored as noticeVersion on the application). */
  const noticeFor = (ps) => ({ version: G.NOTICE_VERSION, recipient: ps.hiringParty ?? ps.publisher, publisher: ps.publisher, sourced: ps.sourced });

  // ============================================================ A. public campaign link
  async function ensureSlug(c) {
    if (c.publicSlug) return c.publicSlug;
    for (let i = 0; i < 5; i += 1) {
      const slug = G.makeSlug(c.brief?.title);
      if (await docs(UID.CAMPAIGN).findFirst({ filters: { publicSlug: slug }, fields: ['id'] })) continue;
      try {
        await docs(UID.CAMPAIGN).update({ documentId: c.documentId, data: { publicSlug: slug } });
        return slug;
      } catch (e) { if (e?.code !== '23505') throw e; }
    }
    fail(503, 'TRY_AGAIN', 'Could not create a link. Try again.');
  }

  const growth = {
    FLAG,
    status() {
      const on = process.env.CAMPBOARD_ENABLED === 'true';
      return { publicApply: on && flag(FLAG.publicApply), externalReview: on && flag(FLAG.review), transfer: on && flag(FLAG.transfer) };
    },

    /**
     * Public read by slug. Open → the public brief (services/campboard publicListing). Published but
     * closed/paused/completed → a closed notice without the brief. Draft, cancelled, hidden,
     * not shared or unknown → the same 404.
     */
    async publicCampaign(slug) {
      requireFlag('publicApply');
      const c = await bySlug(String(slug ?? ''));
      if (!c?.brand || !c.publicLink || c.lifecycle === 'DRAFT' || c.lifecycle === 'CANCELLED' || c.moderationHidden || c.brand.archivedAt) notFound('This campaign is not available');
      const src = await sourceOf(c.documentId);
      const ps = publicSource(src, c);
      const base = { slug: c.publicSlug, ...ps, resultDueOn: c.resultDueOn ?? null, notice: noticeFor(ps) };
      if (!isOpen(c)) return { ...base, state: 'CLOSED', id: c.documentId, title: c.brief?.title ?? '—', brandName: c.brand.name, brandColor: c.brand.color ?? '#6C4CF5', brandLogoUrl: c.brand.logoUrl ?? null };
      const listing = await cb().publicListing(c.documentId);
      return { ...listing, ...base, state: 'OPEN', questions: arr(c.brief?.questions), requiredPlatforms: neededPlatforms(c.brief), minFollowers: c.brief?.eligibility?.minFollowers ?? null };
    },

    // ============================================================ B. quick register & apply
    /** Signed-in prefill for the apply form: own profile summary and any existing application. Never another person's data. */
    async applyContext(user, slug) {
      requireFlag('publicApply');
      const c = await bySlug(String(slug ?? ''));
      if (!c?.brand || !c.publicLink || c.lifecycle === 'DRAFT' || c.moderationHidden) notFound('This campaign is not available');
      const [u, p, role] = await Promise.all([userBrief(user.id), profileOf(user.id), roleIn(user, c.brand.documentId)]);
      const app = p ? await docs(UID.APP).findFirst({ filters: { appKey: `${c.documentId}:${p.documentId}` }, fields: ['documentId', 'status', 'outcome', 'submittedAt'] }) : null;
      return {
        campaignId: c.documentId, slug: c.publicSlug, open: isOpen(c), briefRevision: c.briefRevision,
        account: { emailConfirmed: !!u?.confirmed, method: u?.provider && u.provider !== 'local' ? u.provider : 'email' },
        ownBrand: !!role,
        profile: p ? {
          exists: true, displayName: p.displayName, status: p.status, termsAccepted: !!p.termsAcceptedAt, ageConfirmed: !!p.ageConfirmed,
          socials: arr(p.socials).filter((s) => !['REJECTED', 'REVOKED'].includes(s.ownership)).map((s) => ({ id: s.documentId, platform: s.platform, handle: s.handle, profileUrl: s.profileUrl, followers: s.followers ?? null, verified: s.ownership === 'VERIFIED' })),
        } : { exists: false, displayName: u?.name || '', socials: [] },
        myApplication: app ? { id: app.documentId, status: app.status, state: G.logicalState(app, c, today()), submittedAt: app.submittedAt } : null,
      };
    },

    /**
     * One-step apply from the public link. Creates the minimal creator profile (only if missing),
     * any new self-reported channel, and the application — in one transaction. A repeat (double
     * click, retry, second device) returns the original receipt.
     */
    async quickApply(user, slug, input = {}) {
      requireFlag('publicApply');
      const c0 = await bySlug(String(slug ?? ''));
      if (!c0?.brand || !c0.publicLink || c0.lifecycle === 'DRAFT' || c0.moderationHidden) notFound('This campaign is not available');
      if (limited(`apply:${user.id}`, 10, 60_000)) fail(429, 'RATE_LIMITED', 'Too many attempts. Wait a minute.');
      const campaignId = c0.documentId;
      const u = await userBrief(user.id);
      if (!u?.confirmed) fail(409, 'EMAIL_NOT_CONFIRMED', 'Confirm your email address first');
      if (await roleIn(user, c0.brand.documentId)) forbidden('You can’t apply to a campaign of a brand you work in');

      return tx([`campaign:${campaignId}`, `user:${user.id}`], async () => {
        const c = await loadCampaign(campaignId);
        let p = await profileOf(user.id);
        // Already applied: the same receipt, whatever the form says now.
        const prior = p ? await docs(UID.APP).findFirst({ filters: { appKey: `${campaignId}:${p.documentId}` } }) : null;
        if (prior) return receipt(c, prior, { existing: true });
        if (!isOpen(c)) fail(409, 'CAMPAIGN_CLOSED', 'Applications are closed');
        if (String(input.noticeVersion ?? '') !== G.NOTICE_VERSION) fail(409, 'NOTICE_CHANGED', 'The privacy notice changed. Read it again before applying.');
        if (Number(input.briefRevision) !== c.briefRevision) fail(409, 'VERSION_CONFLICT', 'The campaign details changed. Read them again before applying.');
        if (p?.status === 'SUSPENDED') forbidden('Your creator account is suspended');

        const fe = {};
        const displayName = str(input.displayName, 61);
        const needsProfile = !p;
        if (needsProfile && !displayName) fe.displayName = 'required';
        if (displayName.length > 60) fe.displayName = 'too_long';
        if (!p?.ageConfirmed && input.ageConfirmed !== true) fe.ageConfirmed = 'required';
        if (!p?.termsAcceptedAt && input.acceptTerms !== true) fe.acceptTerms = 'required';
        const brief = c.brief ?? {};
        const minFollowers = brief.eligibility?.minFollowers ?? null;
        const own = new Map(arr(p?.socials).map((s) => [s.documentId, s]));
        const picked = [];
        const given = arr(input.socials).slice(0, 6);
        for (const platform of neededPlatforms(brief)) {
          const s = given.find((x) => x?.platform === platform);
          const k = `social_${platform}`;
          if (!s) { fe[k] = 'required'; continue; }
          const followers = s.followers === null || s.followers === undefined || s.followers === '' ? null : Number(s.followers);
          if (followers !== null && (!Number.isInteger(followers) || followers < 0 || followers > 1e9)) { fe[`followers_${platform}`] = 'invalid'; continue; }
          if (followers === null && minFollowers !== null) { fe[`followers_${platform}`] = 'required'; continue; }
          if (s.socialId) {
            const mine = own.get(String(s.socialId));
            if (!mine || mine.platform !== platform || ['REJECTED', 'REVOKED'].includes(mine.ownership)) { fe[k] = 'invalid'; continue; }
            picked.push({ existing: mine, platform, followers });
          } else {
            const parsed = G.parseSocial(platform, s.handle ?? s.url);
            if (!parsed) { fe[k] = 'handle'; continue; }
            const same = arr(p?.socials).find((x) => x.platform === platform && x.handle === parsed.handle);
            picked.push(same ? { existing: same, platform, followers } : { ...parsed, platform, followers });
          }
        }
        const { answers, errors } = G.cleanAnswers(arr(brief.questions), input.answers);
        Object.assign(fe, errors);
        if (Object.keys(fe).length) invalid(fe);

        const since = new Date(`${today()}T00:00:00+07:00`).toISOString();
        if (p && (await docs(UID.APP).count({ filters: { profile: { documentId: p.documentId }, submittedAt: { $gte: since } } })) >= R.CONFIG.applicationsPerDay) fail(429, 'RATE_LIMITED', 'Daily application limit reached. Try again tomorrow.');

        // Minimal profile — never overwrites what the creator already has, never lists them anywhere.
        const at = nowISO();
        let newCreator = false;
        if (!p) {
          newCreator = true;
          await docs(UID.PROFILE).create({ data: {
            displayName, user: user.id, userKey: String(user.id), status: 'ACTIVE', identityStatus: 'NOT_STARTED', termsAcceptedAt: at, ageConfirmed: true,
            categories: [], languages: [], portfolioLinks: [], visibility: 'HIDDEN', availability: 'AVAILABLE', directoryVisibility: 'PRIVATE', creatorTypes: [],
          } });
        } else {
          const patch = {};
          if (!p.termsAcceptedAt) patch.termsAcceptedAt = at;
          if (!p.ageConfirmed) patch.ageConfirmed = true;
          if (p.status === 'DRAFT') patch.status = 'ACTIVE';
          if (Object.keys(patch).length) await docs(UID.PROFILE).update({ documentId: p.documentId, data: patch });
        }
        const prefs = u.campboardPrefs && typeof u.campboardPrefs === 'object' ? u.campboardPrefs : {};
        if (prefs.marketplaceTermsVersion !== R.CONFIG.termsVersion) await strapi.db.query(UID.USER).update({ where: { id: user.id }, data: { campboardPrefs: { ...prefs, marketplaceTermsVersion: R.CONFIG.termsVersion } } });
        p = await profileOf(user.id);

        // Channels: new ones are self-reported and unverified. Same account on another profile → flag for a human, never merge.
        const flags = new Set();
        const snapshot = [];
        for (const s of picked) {
          let row = s.existing;
          if (!row) {
            row = await docs(UID.SOCIAL).create({ data: { profile: p.documentId, platform: s.platform, handle: s.handle, profileUrl: s.profileUrl, ownership: 'UNVERIFIED', followers: s.followers, metricOrigin: 'USER_REPORTED', metricAsOf: s.followers === null ? null : at } });
          } else if (row.followers === null && s.followers !== null) {
            row = await docs(UID.SOCIAL).update({ documentId: row.documentId, data: { followers: s.followers, metricOrigin: 'USER_REPORTED', metricAsOf: at } });
          }
          const elsewhere = await docs(UID.SOCIAL).count({ filters: { platform: row.platform, handle: row.handle, profile: { documentId: { $ne: p.documentId } } } });
          if (elsewhere) flags.add('DUPLICATE_SOCIAL');
          snapshot.push({ socialId: row.documentId, platform: row.platform, handle: row.handle, profileUrl: row.profileUrl, followers: s.followers ?? row.followers ?? null, verified: row.ownership === 'VERIFIED' });
        }

        let a;
        try {
          a = await docs(UID.APP).create({ data: {
            campaign: campaignId, profile: p.documentId, appKey: `${campaignId}:${p.documentId}`, briefRevision: c.briefRevision, status: 'APPLIED', pitch: '',
            selectedSocialIds: snapshot.map((s) => s.socialId), submittedAt: at, feeSnapshotCredits: R.CONFIG.applyCredits, offerHistory: [], version: 1,
            quickApply: true, answers, socialSnapshot: { socials: snapshot }, noticeVersion: G.NOTICE_VERSION, noticeAckAt: at, newCreator, flags: [...flags], externalOverlap: false,
          } });
        } catch (e) {
          if (e?.code === '23505' || /unique/i.test(e?.message ?? '')) fail(409, 'ALREADY_APPLIED', 'You already applied to this campaign');
          throw e;
        }
        await fact({ type: 'campaign.application.created', aggregateType: 'campaign_application', aggregateId: a.documentId, aggregateVersion: 1, actorUserId: user.id, brandId: c.brand.documentId, data: { campaignId, applicationId: a.documentId, quickApply: true, newCreator } });
        return receipt(c, a, { existing: false });
      });
    },
  };

  async function receipt(c, a, { existing }) {
    const related = await docs(UID.CAMPAIGN).findMany({
      filters: { publicLink: true, publicSlug: { $notNull: true }, documentId: { $ne: c.documentId }, lifecycle: { $in: ['RECRUITING', 'ACTIVE'] }, recruitmentState: 'OPEN', closesOn: { $gte: today() }, brand: { campboardVerification: 'VERIFIED', archivedAt: { $null: true } }, $or: [{ moderationHidden: false }, { moderationHidden: { $null: true } }] },
      fields: ['publicSlug', 'brief', 'closesOn'], populate: { brand: { fields: ['name'] } }, sort: 'listedAt:desc', limit: 3,
    });
    return {
      existing, applicationId: a.documentId, campaignId: c.documentId, slug: c.publicSlug, campaignTitle: c.brief?.title ?? '—', status: a.status,
      state: G.logicalState(a, c, today()), submittedAt: a.submittedAt, resultDueOn: c.resultDueOn ?? null, closesOn: c.closesOn ?? null,
      related: related.map((r) => ({ slug: r.publicSlug, title: r.brief?.title ?? '—', brandName: r.brand?.name ?? '—', closesOn: r.closesOn })),
    };
  }

  // ============================================================ A (brand side). sourcing & share settings
  function sourceView(src, { manage }) {
    if (!src) return null;
    return {
      id: src.documentId, sourceUrl: manage ? src.sourceUrl ?? null : null, hiringPartyName: src.hiringPartyName ?? null, hiringPartyRef: src.hiringPartyRef ?? null,
      payer: src.payer, payerNote: src.payerNote ?? null, permissionStatus: src.permissionStatus, permissionEvidenceRef: manage ? src.permissionEvidenceRef ?? null : null,
      confirmedAt: src.confirmedAt ?? null, reviewCommitmentAt: src.reviewCommitmentAt ?? null, agencyContactName: src.agencyContactName ?? null,
      disclosures: { showHiringParty: src.disclosures?.showHiringParty !== false, showPayerNote: src.disclosures?.showPayerNote !== false }, version: src.version,
    };
  }
  Object.assign(growth, {
    /** Share panel: public link state, result date, and (for sourcing brands) the sourcing record. */
    async shareSettings(user, campaignId) {
      const c = await campaignAccess(user, campaignId, 'campaign.read');
      const manage = await can(user, c.brand.documentId, 'campaign.manage');
      const src = await sourceOf(c.documentId);
      // Only the sourcing brand's own team sees the private permission record.
      const manageSource = manage && !!src && src.brandId === c.brand.documentId;
      return {
        campaignId: c.documentId, publicLink: Boolean(c.publicLink), slug: c.publicSlug ?? null, resultDueOn: c.resultDueOn ?? null,
        sourcingBrand: G.isSourcingBrand(c.brand.documentId), source: sourceView(src, { manage: manageSource }), canManage: manage,
        originalBrandId: c.originalBrandId ?? null, transferred: !!c.ownerChangedAt,
      };
    },
    async saveShare(user, campaignId, input = {}) {
      const c = await campaignAccess(user, campaignId, 'campaign.manage');
      const data = {};
      if (input.resultDueOn !== undefined) {
        const d = input.resultDueOn === null || input.resultDueOn === '' ? null : String(input.resultDueOn);
        if (d !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || (c.closesOn && d < c.closesOn))) invalid({ resultDueOn: 'after_close' });
        data.resultDueOn = d;
      }
      if (input.publicLink !== undefined) {
        if (input.publicLink === true) requireFlag('publicApply');
        data.publicLink = input.publicLink === true;
      }
      if (Object.keys(data).length) await docs(UID.CAMPAIGN).update({ documentId: c.documentId, data });
      const next = await loadCampaign(c.documentId);
      if (next.publicLink && flag(FLAG.publicApply)) await ensureSlug(next);
      return growth.shareSettings(user, campaignId);
    },
    /** Sourcing record (sourcing brands only). Confirming permission needs the evidence reference and hiring party. */
    async saveSource(user, campaignId, input = {}) {
      requireFlag('publicApply');
      const c = await campaignAccess(user, campaignId, 'campaign.manage');
      if (!G.isSourcingBrand(c.brand.documentId)) forbidden('Only an authorized sourcing brand records external campaigns');
      return tx([`campaign:${c.documentId}`], async () => {
        const src = await sourceOf(c.documentId);
        if (src && Number(input.expectedVersion) !== src.version) fail(409, 'VERSION_CONFLICT', 'Someone else changed this. Reload it.');
        const fe = {};
        const sourceUrl = str(input.sourceUrl, 501);
        if (sourceUrl && (!/^https:\/\/\S+$/i.test(sourceUrl) || sourceUrl.length > 500)) fe.sourceUrl = 'https_only';
        const hiringPartyName = str(input.hiringPartyName, 121);
        if (hiringPartyName.length > 120) fe.hiringPartyName = 'too_long';
        const payer = ['HIRING_PARTY', 'PUBLISHER', 'OTHER'].includes(input.payer) ? input.payer : 'HIRING_PARTY';
        const evidence = str(input.permissionEvidenceRef, 501);
        if (evidence.length > 500) fe.permissionEvidenceRef = 'too_long';
        const commit = input.reviewCommitmentAt ? String(input.reviewCommitmentAt) : null;
        if (commit && !/^\d{4}-\d{2}-\d{2}$/.test(commit)) fe.reviewCommitmentAt = 'invalid';
        const confirm = input.confirmPermission === true;
        if (confirm && !hiringPartyName) fe.hiringPartyName = 'required';
        if (confirm && !evidence) fe.permissionEvidenceRef = 'required';
        if (Object.keys(fe).length) invalid(fe);
        const data = {
          sourceUrl: sourceUrl || null, hiringPartyName: hiringPartyName || null, hiringPartyRef: str(input.hiringPartyRef, 120) || null, payer, payerNote: str(input.payerNote, 200) || null,
          permissionEvidenceRef: evidence || null, reviewCommitmentAt: commit, agencyContactName: str(input.agencyContactName, 120) || null,
          disclosures: { showHiringParty: input.disclosures?.showHiringParty !== false, showPayerNote: input.disclosures?.showPayerNote !== false },
        };
        // A material change (who hires / the evidence) needs a fresh confirmation.
        const material = src && (src.hiringPartyName !== data.hiringPartyName || src.permissionEvidenceRef !== data.permissionEvidenceRef);
        if (confirm) Object.assign(data, { permissionStatus: 'CONFIRMED', confirmedBy: String(user.id), confirmedAt: nowISO() });
        else if (input.revokePermission === true) Object.assign(data, { permissionStatus: 'REVOKED' });
        else if (!src || material) Object.assign(data, { permissionStatus: 'PENDING', confirmedBy: null, confirmedAt: null });
        const out = src
          ? await docs(UID.SOURCE).update({ documentId: src.documentId, data: { ...data, version: src.version + 1 } })
          : await docs(UID.SOURCE).create({ data: { ...data, campaignId: c.documentId, brandId: c.brand.documentId, version: 1 } });
        if (!c.originalBrandId) await docs(UID.CAMPAIGN).update({ documentId: c.documentId, data: { originalBrandId: c.brand.documentId } });
        return sourceView(out, { manage: true });
      });
    },
  });

  // ============================================================ C. agency review — brand side
  const SITE = () => String(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
  function grantView(g, { full }) {
    return {
      id: g.documentId, email: full ? g.recipientEmail : G.maskEmail(g.recipientEmail), name: g.recipientName ?? null, scopes: G.cleanScopes(g.scopes),
      state: G.grantState(g), expiresAt: g.expiresAt, redeemedAt: g.redeemedAt ?? null, revokedAt: g.revokedAt ?? null, revokedReason: g.revokedReason ?? null,
      lastAccessAt: g.lastAccessAt ?? null, accessCount: g.accessCount ?? 0, createdAt: g.createdAt,
      claim: g.claimRequestedAt ? { requestedAt: g.claimRequestedAt } : null,
    };
  }
  async function mailReview(kind, g, c, extra = {}) {
    const mail = require('../services/mail');
    const { layout, text, esc } = require('../services/mail/layout');
    const acct = await mail.account(strapi, g.recipientEmail).catch(() => null);
    const th = (acct?.locale ?? 'th') !== 'en';
    const title = c.brief?.title ?? '';
    const brand = c.brand?.name ?? 'Plannity';
    const copy = {
      invite: th
        ? { subject: `เชิญตรวจผู้สมัครแคมเปญ “${title}”`, title: 'คุณได้รับเชิญให้ตรวจผู้สมัคร', intro: `${brand} เชิญคุณตรวจผู้สมัครของแคมเปญ “${title}” บน Plannity ไม่ต้องสมัครสมาชิก เปิดลิงก์แล้วยืนยันด้วยรหัสที่ส่งไปยังอีเมลนี้`, button: 'เปิดหน้าตรวจผู้สมัคร', note: `ลิงก์ใช้ได้ถึง ${String(g.expiresAt).slice(0, 10)} และใช้ได้กับอีเมลนี้เท่านั้น อย่าส่งต่อ` }
        : { subject: `Review applicants for “${title}”`, title: 'You’re invited to review applicants', intro: `${brand} invited you to review applicants for “${title}” on Plannity. No account needed: open the link and confirm with a code sent to this email.`, button: 'Open the review page', note: `The link works until ${String(g.expiresAt).slice(0, 10)} and only for this email. Don’t forward it.` },
      code: th
        ? { subject: `รหัสยืนยัน ${extra.code} สำหรับตรวจผู้สมัคร`, title: `รหัสของคุณ: ${extra.code}`, intro: `ใช้รหัสนี้เพื่อเปิดหน้าตรวจผู้สมัครแคมเปญ “${title}” รหัสหมดอายุใน 10 นาที ถ้าคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร`, button: 'Plannity', note: 'ทีมงาน Plannity จะไม่ขอรหัสนี้จากคุณ' }
        : { subject: `Your review code: ${extra.code}`, title: `Your code: ${extra.code}`, intro: `Use this code to open the applicant review for “${title}”. It expires in 10 minutes. If you didn’t ask for it, ignore this email.`, button: 'Plannity', note: 'Plannity staff will never ask you for this code.' },
      reminder: th
        ? { subject: `เตือน: แจ้งผลผู้สมัคร “${title}”`, title: extra.after ? 'เลยวันแจ้งผลแล้ว' : 'ใกล้ถึงวันแจ้งผล', intro: `ผู้สมัครแคมเปญ “${title}” ยังรอผลอยู่ (กำหนดแจ้งผล ${c.resultDueOn}) กรุณาอัปเดตผลในหน้าตรวจผู้สมัคร`, button: 'เปิดหน้าตรวจผู้สมัคร', note: 'ใช้ลิงก์จากอีเมลเชิญเดิมของคุณ' }
        : { subject: `Reminder: results for “${title}”`, title: extra.after ? 'The result date has passed' : 'Result date is coming up', intro: `Applicants to “${title}” are still waiting (results due ${c.resultDueOn}). Please update them on the review page.`, button: 'Open the review page', note: 'Use the link from your original invitation email.' },
    }[kind];
    const url = kind === 'invite' ? extra.link : `${SITE()}/review`;
    const o = { locale: th ? 'th' : 'en', siteUrl: SITE(), preheader: copy.intro.slice(0, 90), eyebrow: 'CampBoard', title: copy.title, introHtml: esc(copy.intro), introText: copy.intro, button: { label: copy.button, url }, note: copy.note, fallbackLabel: th ? 'ปุ่มไม่ทำงาน? คัดลอกลิงก์นี้' : 'Button not working? Paste this link', footer: th ? 'คุณได้รับอีเมลนี้เพราะแบรนด์เชิญคุณตรวจผู้สมัครบน Plannity' : 'You got this email because a brand invited you to review applicants on Plannity.' };
    return mail.deliver(strapi, { to: g.recipientEmail, subject: copy.subject, html: layout(o), text: text(o), tags: [`campboard_review_${kind}`] });
  }
  Object.assign(growth, {
    async grants(user, campaignId) {
      const c = await campaignAccess(user, campaignId, 'campaign.read');
      const full = await can(user, c.brand.documentId, 'campaign.manage');
      const rows = await docs(UID.GRANT).findMany({ filters: { campaignId: c.documentId, brandId: c.brand.documentId }, sort: 'createdAt:desc', limit: 50 });
      return rows.map((g) => grantView(g, { full }));
    },
    /** Issues a link for one named reviewer. The link is returned ONCE (to copy) and emailed; only its hash is stored. */
    async issueGrant(user, campaignId, input = {}) {
      requireFlag('review');
      const c = await campaignAccess(user, campaignId, 'campaign.manage');
      if (['DRAFT', 'CANCELLED'].includes(c.lifecycle)) fail(409, 'INVALID_TRANSITION', 'Publish the campaign first');
      const email = G.normalizeEmail(input.email);
      const fe = {};
      if (!G.isEmail(email)) fe.email = 'invalid';
      const name = str(input.name, 121);
      if (name.length > 120) fe.name = 'too_long';
      const days = Number(input.days ?? G.CONFIG().grantDays);
      if (!Number.isInteger(days) || days < 1 || days > 30) fe.days = 'range';
      if (Object.keys(fe).length) invalid(fe);
      const live = (await docs(UID.GRANT).findMany({ filters: { campaignId: c.documentId, revokedAt: { $null: true }, expiresAt: { $gt: nowISO() } }, fields: ['id'], limit: 100 })).length;
      if (live >= G.CONFIG().grantsPerCampaign) fail(429, 'LIMIT_REACHED', 'Too many active review links. Revoke one first.');
      const secret = G.newSecret();
      const g = await docs(UID.GRANT).create({ data: {
        campaignId: c.documentId, brandId: c.brand.documentId, recipientEmail: email, recipientName: name || null, tokenHash: G.hashSecret(secret),
        scopes: G.cleanScopes(input.scopes ?? ['read', 'note', 'overlap', 'decide']), expiresAt: daysFromNow(days), issuedBy: String(user.id), otpAttempts: 0, otpSendCount: 0, accessCount: 0, remindersSent: [],
      } });
      const link = `${SITE()}/review/${secret}`;
      let emailed = false;
      try { emailed = (await mailReview('invite', g, c, { link }))?.sent === true; } catch (e) { strapi.log.warn(`[growth] review invite mail: ${e.message}`); }
      return { grant: grantView(g, { full: true }), link, emailed };
    },
    async revokeGrant(user, campaignId, grantId) {
      const c = await campaignAccess(user, campaignId, 'campaign.manage');
      const g = await docs(UID.GRANT).findOne({ documentId: String(grantId) });
      if (!g || g.campaignId !== c.documentId) notFound('Review link not found');
      if (!g.revokedAt) await revokeGrantRows([g], 'brand');
      return grantView(await docs(UID.GRANT).findOne({ documentId: g.documentId }), { full: true });
    },
  });
  async function revokeGrantRows(grants, reason) {
    const at = nowISO();
    for (const g of grants) {
      await docs(UID.GRANT).update({ documentId: g.documentId, data: { revokedAt: at, revokedReason: reason, otpHash: null, otpExpiresAt: null } });
      const sessions = await docs(UID.SESSION).findMany({ filters: { grantId: g.documentId, revokedAt: { $null: true } }, fields: ['documentId'], limit: 500 });
      for (const s of sessions) await docs(UID.SESSION).update({ documentId: s.documentId, data: { revokedAt: at } });
    }
  }

  // ============================================================ C. agency review — reviewer side
  const findGrantByToken = async (token) => (G.isSecretShape(token) ? docs(UID.GRANT).findFirst({ filters: { tokenHash: G.hashSecret(token) } }) : null);
  /** Session secret → { session, grant, campaign }. Rechecks revocation, expiry and that the campaign is still the granting brand's. */
  async function reviewer(secret, { touch = true } = {}) {
    if (!G.isSecretShape(secret)) sessionEnded();
    const s = await docs(UID.SESSION).findFirst({ filters: { sessionHash: G.hashSecret(secret) } });
    if (!s || s.revokedAt || new Date(s.expiresAt) <= new Date()) sessionEnded();
    const g = await docs(UID.GRANT).findOne({ documentId: s.grantId });
    if (G.grantState(g) !== 'ACTIVE') sessionEnded();
    const c = await loadCampaign(g.campaignId);
    if (!c?.brand || c.brand.documentId !== g.brandId) sessionEnded();
    if (touch && (!s.lastSeenAt || Date.now() - new Date(s.lastSeenAt).getTime() > 60_000)) {
      const at = nowISO();
      await docs(UID.SESSION).update({ documentId: s.documentId, data: { lastSeenAt: at } });
      await docs(UID.GRANT).update({ documentId: g.documentId, data: { lastAccessAt: at, accessCount: (g.accessCount ?? 0) + 1 } });
    }
    return { s, g, c, scopes: new Set(G.cleanScopes(g.scopes)) };
  }
  const APP_POP = { profile: { fields: ['documentId', 'displayName', 'avatarUrl', 'region'], populate: { socials: { fields: ['documentId', 'ownership'] } } } };
  function applicantView(a, c, { forReviewer = true } = {}) {
    const brief = c.brief ?? {};
    const socials = arr(a.socialSnapshot?.socials);
    const live = new Map(arr(a.profile?.socials).map((x) => [x.documentId, x.ownership]));
    const snap = socials.length ? socials : arr(a.selectedSocialIds).map((id) => ({ socialId: id }));
    const qs = arr(brief.questions);
    const ans = a.answers && typeof a.answers === 'object' ? a.answers : {};
    return {
      id: a.documentId, displayName: a.profile?.displayName ?? '—', avatarUrl: a.profile?.avatarUrl ?? null, region: a.profile?.region ?? null,
      socials: snap.map((s) => ({ platform: s.platform ?? null, handle: s.handle ?? null, profileUrl: s.profileUrl ?? null, followers: Number.isInteger(s.followers) ? s.followers : null, verified: live.get(s.socialId) === 'VERIFIED' })),
      answers: qs.map((q) => ({ id: q.id, label: q.label, answer: ans[q.id] ?? '' })),
      pitch: a.pitch ?? '', criteria: G.criteriaChecks(brief, { socials: snap }, a.profile ?? {}),
      status: a.status, outcome: a.outcome ?? null, state: G.logicalState(a, c, today()), externalOverlap: Boolean(a.externalOverlap),
      note: forReviewer ? a.reviewNote ?? '' : undefined, flags: arr(a.flags), quickApply: Boolean(a.quickApply), submittedAt: a.submittedAt, version: a.version,
    };
  }
  async function recordReview(a, c, actor, { action, fromState, toState, overlap, noteChanged, version }) {
    await docs(UID.EVENT).create({ data: { applicationId: a.documentId, campaignId: c.documentId, actorType: actor.type, actorRef: actor.ref, action, fromState, toState, overlap: overlap ?? null, noteChanged: !!noteChanged, applicationVersion: version } });
  }
  /**
   * One review change under the campaign + application locks. `actor` = { type: 'REVIEWER'|'BRAND', ref, scopes, userId }.
   * Status changes publish campaign.application.decided (one creator notice); notes and overlap never reach the creator.
   */
  async function applyReview(campaignId, appId, input, actor, recheck) {
    return tx([`campaign:${campaignId}`, `application:${appId}`], async () => {
      const ctx = recheck ? await recheck() : null;
      const c = ctx?.c ?? await loadCampaign(campaignId);
      const a = await docs(UID.APP).findOne({ documentId: String(appId), populate: { campaign: { fields: ['documentId'] }, ...APP_POP } });
      if (!a || a.campaign?.documentId !== c.documentId) notFound('Applicant not found');
      if (Number(input.expectedVersion) !== a.version) fail(409, 'VERSION_CONFLICT', 'Someone else changed this applicant. Reload to see the latest.');
      const data = {};
      const at = nowISO();
      const fromState = G.logicalState(a, c, today());
      let toState = fromState;
      let action = null;
      if (input.action) {
        if (actor.type === 'REVIEWER' && !actor.scopes.has('decide')) forbidden('This review link can’t change statuses');
        const r = G.reviewAction(a, String(input.action), { actorType: actor.type });
        if (r.error === 'FORBIDDEN') forbidden('Only the brand can reopen a decision');
        if (r.error === 'INVALID_ACTION') invalid({ action: 'invalid' });
        if (r.error) fail(409, 'INVALID_TRANSITION', 'This applicant can’t move to that status now');
        Object.assign(data, r.data);
        if ('outcome' in r.data) Object.assign(data, { outcomeAt: r.data.outcome ? at : null, outcomeBy: r.data.outcome ? `${actor.type.toLowerCase()}:${actor.ref}` : null });
        toState = r.toState;
        action = String(input.action);
      }
      let overlapChanged = false;
      if (typeof input.overlap === 'boolean' && input.overlap !== Boolean(a.externalOverlap)) {
        if (actor.type === 'REVIEWER' && !actor.scopes.has('overlap')) forbidden('This review link can’t mark overlap');
        Object.assign(data, { externalOverlap: input.overlap, overlapMarkedAt: at, overlapMarkedBy: `${actor.type.toLowerCase()}:${actor.ref}` });
        overlapChanged = true;
      }
      let noteChanged = false;
      if (typeof input.note === 'string' && input.note.trim() !== (a.reviewNote ?? '')) {
        if (actor.type === 'REVIEWER' && !actor.scopes.has('note')) forbidden('This review link can’t add notes');
        const note = input.note.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
        if (note.length > 1000) invalid({ note: 'too_long' });
        Object.assign(data, { reviewNote: note || null, reviewNoteAt: at });
        noteChanged = true;
      }
      if (!action && !overlapChanged && !noteChanged) return applicantView(a, c);
      const version = a.version + 1;
      await docs(UID.APP).update({ documentId: a.documentId, data: { ...data, version } });
      await recordReview(a, c, actor, { action: action ?? (overlapChanged ? 'overlap' : 'note'), fromState, toState, overlap: overlapChanged ? input.overlap : null, noteChanged, version });
      const meta = { aggregateType: 'campaign_application', aggregateId: a.documentId, aggregateVersion: version, actorUserId: actor.userId ?? null, brandId: c.brand.documentId };
      if (action) {
        const status = action === 'select' ? 'SELECTED' : action === 'reopen' ? 'APPLIED' : data.status;
        if (status !== 'APPLIED') await fact({ ...meta, type: 'campaign.application.decided', data: { campaignId: c.documentId, applicationId: a.documentId, status } });
        await fact({ ...meta, type: 'campaign.application.reviewed', data: { campaignId: c.documentId, applicationId: a.documentId, action, actorType: actor.type.toLowerCase() } });
      }
      if (overlapChanged && input.overlap) await fact({ ...meta, type: 'campaign.application.reviewed', data: { campaignId: c.documentId, applicationId: a.documentId, action: 'overlap', actorType: actor.type.toLowerCase() } });
      const fresh = await docs(UID.APP).findOne({ documentId: a.documentId, populate: APP_POP });
      return applicantView(fresh, c);
    });
  }

  Object.assign(growth, {
    /** Step 1: a valid link sends a code to the invited email. Same 410 for unknown / expired / revoked links. */
    async reviewStart(token, { ip, resend = false } = {}) {
      requireFlag('review');
      if (limited(`rs:${ip}`, 20, 10 * 60_000)) fail(429, 'RATE_LIMITED', 'Too many attempts. Try again in a few minutes.');
      const g = await findGrantByToken(token);
      if (!g || !['PENDING', 'ACTIVE'].includes(G.grantState(g))) linkEnded();
      const c = await loadCampaign(g.campaignId);
      if (!c?.brand || c.brand.documentId !== g.brandId) linkEnded();
      const now = Date.now();
      const recent = g.otpSentAt && now - new Date(g.otpSentAt).getTime() < 60_000 && g.otpExpiresAt && new Date(g.otpExpiresAt).getTime() > now;
      if (!recent || resend) {
        const windowStart = g.otpSentAt && now - new Date(g.otpSentAt).getTime() < 3600_000;
        const sends = windowStart ? (g.otpSendCount ?? 0) : 0;
        if (sends >= G.CONFIG().otpSendsPerHour) fail(429, 'RATE_LIMITED', 'Too many codes sent. Try again later.');
        if (recent && resend && now - new Date(g.otpSentAt).getTime() < 30_000) fail(429, 'RATE_LIMITED', 'Wait a few seconds before asking for another code.');
        const code = G.newOtp();
        await docs(UID.GRANT).update({ documentId: g.documentId, data: { otpHash: G.hashOtp(g.documentId, code), otpExpiresAt: new Date(now + G.CONFIG().otpMinutes * 60_000).toISOString(), otpAttempts: 0, otpSentAt: new Date(now).toISOString(), otpSendCount: sends + 1 } });
        try { await mailReview('code', g, c, { code }); } catch (e) { strapi.log.warn(`[growth] review code mail: ${e.message}`); }
      }
      return { emailMasked: G.maskEmail(g.recipientEmail), expiresInMinutes: G.CONFIG().otpMinutes };
    },
    /** Step 2: link + code → session secret (returned once; the BFF keeps it in an HttpOnly cookie). */
    async reviewVerify(token, code, { ip } = {}) {
      requireFlag('review');
      if (limited(`rv:${ip}`, 30, 10 * 60_000)) fail(429, 'RATE_LIMITED', 'Too many attempts. Try again in a few minutes.');
      const g0 = await findGrantByToken(token);
      if (!g0 || !['PENDING', 'ACTIVE'].includes(G.grantState(g0))) linkEnded();
      return tx([`grant:${g0.documentId}`], async () => {
        const g = await docs(UID.GRANT).findOne({ documentId: g0.documentId });
        if (!['PENDING', 'ACTIVE'].includes(G.grantState(g))) linkEnded();
        if (!g.otpHash || !g.otpExpiresAt || new Date(g.otpExpiresAt) <= new Date()) fail(409, 'CODE_EXPIRED', 'The code expired. Ask for a new one.');
        if ((g.otpAttempts ?? 0) >= G.CONFIG().otpMaxAttempts) fail(429, 'TOO_MANY_ATTEMPTS', 'Too many wrong codes. Ask for a new one.');
        if (!/^\d{6}$/.test(String(code ?? '').trim()) || !G.sameHash(G.hashOtp(g.documentId, code), g.otpHash)) {
          await docs(UID.GRANT).update({ documentId: g.documentId, data: { otpAttempts: (g.otpAttempts ?? 0) + 1 } });
          invalid({ code: 'wrong_code' }, 'That code is not right');
        }
        const c = await loadCampaign(g.campaignId);
        if (!c?.brand || c.brand.documentId !== g.brandId) linkEnded();
        const secret = G.newSecret();
        const at = nowISO();
        const expiresAt = new Date(Math.min(Date.now() + G.CONFIG().sessionHours * 3600_000, new Date(g.expiresAt).getTime())).toISOString();
        await docs(UID.SESSION).create({ data: { grantId: g.documentId, campaignId: g.campaignId, sessionHash: G.hashSecret(secret), expiresAt, lastSeenAt: at } });
        await docs(UID.GRANT).update({ documentId: g.documentId, data: { otpHash: null, otpExpiresAt: null, otpAttempts: 0, redeemedAt: g.redeemedAt ?? at, lastAccessAt: at, accessCount: (g.accessCount ?? 0) + 1 } });
        await fact({ type: 'campaign.review.opened', aggregateType: 'campaign', aggregateId: g.campaignId, actorUserId: null, brandId: g.brandId, data: { campaignId: g.campaignId, grantId: g.documentId } });
        return { session: secret, expiresAt };
      });
    },
    async reviewLogout(secret) {
      if (!G.isSecretShape(secret)) return { ok: true };
      const s = await docs(UID.SESSION).findFirst({ filters: { sessionHash: G.hashSecret(secret) } });
      if (s && !s.revokedAt) await docs(UID.SESSION).update({ documentId: s.documentId, data: { revokedAt: nowISO() } });
      return { ok: true };
    },
    async reviewSummary(secret) {
      requireFlag('review');
      const { g, c, scopes } = await reviewer(secret);
      const src = await sourceOf(c.documentId);
      const ps = publicSource(src, c);
      const apps = await docs(UID.APP).findMany({ filters: { campaign: { documentId: c.documentId } }, populate: APP_POP, limit: 5000 });
      const views = apps.map((a) => applicantView(a, c));
      const count = (fn) => views.filter(fn).length;
      return {
        campaign: {
          id: c.documentId, title: c.brief?.title ?? '—', publisher: ps.publisher, hiringParty: ps.hiringParty, closesOn: c.closesOn ?? null, resultDueOn: c.resultDueOn ?? null,
          lifecycle: c.lifecycle, recruitmentState: c.recruitmentState, open: isOpen(c), description: c.brief?.description ?? '', deliverables: arr(c.brief?.deliverables), eligibility: c.brief?.eligibility ?? {},
          selectionCriteria: arr(c.brief?.selectionCriteria), questions: arr(c.brief?.questions), slotLimit: c.slotLimit,
        },
        counts: {
          total: views.length, submitted: count((v) => v.state === 'submitted'), shortlisted: count((v) => v.state === 'shortlisted'), selected: count((v) => v.state === 'selected'),
          rejected: count((v) => v.state === 'rejected'), withdrawn: count((v) => v.state === 'withdrawn'), unconfirmed: count((v) => v.state === 'result_unconfirmed'),
          overlap: count((v) => v.externalOverlap), qualified: count((v) => v.criteria.length > 0 && v.criteria.every((x) => x.state === 'pass')),
        },
        reviewer: { name: g.recipientName ?? null, emailMasked: G.maskEmail(g.recipientEmail), scopes: [...scopes], expiresAt: g.expiresAt },
        claim: g.claimRequestedAt ? { requestedAt: g.claimRequestedAt } : null,
      };
    },
    async reviewApplicants(secret, q = {}) {
      requireFlag('review');
      const { c } = await reviewer(secret);
      const apps = await docs(UID.APP).findMany({ filters: { campaign: { documentId: c.documentId } }, populate: APP_POP, sort: 'submittedAt:asc', limit: 5000 });
      let rows = apps.map((a) => applicantView(a, c));
      const state = String(q.state ?? '');
      if (state && state !== 'all') rows = rows.filter((v) => v.state === state);
      if (q.platform && q.platform !== 'all') rows = rows.filter((v) => v.socials.some((s) => s.platform === q.platform));
      if (q.overlap === 'yes') rows = rows.filter((v) => v.externalOverlap);
      if (q.overlap === 'no') rows = rows.filter((v) => !v.externalOverlap);
      if (q.criteria === 'pass') rows = rows.filter((v) => v.criteria.length && v.criteria.every((x) => x.state === 'pass'));
      if (q.criteria === 'fail') rows = rows.filter((v) => v.criteria.some((x) => x.state === 'fail'));
      if (q.criteria === 'unknown') rows = rows.filter((v) => v.criteria.some((x) => x.state === 'unknown'));
      const pageSize = G.CONFIG().reviewPageSize;
      const page = Math.max(1, Math.min(500, Number(q.page) || 1));
      return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total: rows.length, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)) } };
    },
    async reviewUpdate(secret, appId, input = {}) {
      requireFlag('review');
      const first = await reviewer(secret, { touch: false });
      const actor = { type: 'REVIEWER', ref: first.g.documentId, scopes: first.scopes, userId: null };
      // Revalidated under the campaign lock: a transfer or revoke that just committed wins.
      return applyReview(first.c.documentId, appId, input, actor, () => reviewer(secret, { touch: false }));
    },
    /** Batch with per-item versions; each item succeeds or fails on its own (the UI previews first). */
    async reviewBatch(secret, input = {}) {
      requireFlag('review');
      const items = arr(input.items).slice(0, 50);
      if (!items.length) invalid({ items: 'required' });
      const action = String(input.action ?? '');
      if (!['shortlist', 'select', 'reject'].includes(action)) invalid({ action: 'invalid' });
      const out = [];
      for (const it of items) {
        try { out.push({ id: it.id, ok: true, applicant: await growth.reviewUpdate(secret, String(it.id), { action, expectedVersion: it.expectedVersion }) }); }
        catch (e) { if (!(e instanceof campboard().CampboardError) || e.status === 401) throw e; out.push({ id: it.id, ok: false, code: e.code }); }
      }
      return { results: out };
    },
    /** The reviewer (signed in to Plannity as a brand owner) asks to take the campaign over. Staff decide; nothing moves here. */
    async reviewClaim(secret, user, input = {}) {
      requireFlag('review');
      const { g, c } = await reviewer(secret, { touch: false });
      const brandId = String(input.brandId ?? '');
      const b = brandId ? await docs(UID.BRAND).findOne({ documentId: brandId, fields: ['documentId', 'archivedAt'], populate: { owner: { fields: ['id'] } } }) : null;
      if (!b || b.archivedAt || b.owner?.id !== user.id || (await roleIn(user, brandId)) !== 'owner') invalid({ brandId: 'own_brand' }, 'Pick a brand you own');
      if (brandId === c.brand.documentId) invalid({ brandId: 'same_brand' });
      const u = await userBrief(user.id);
      if (G.normalizeEmail(u?.email) !== G.normalizeEmail(g.recipientEmail)) forbidden('Sign in with the same email that received the review invitation');
      await docs(UID.GRANT).update({ documentId: g.documentId, data: { claimBrandId: brandId, claimUserId: String(user.id), claimRequestedAt: nowISO() } });
      return { requestedAt: nowISO() };
    },

    /** Brand team: the same screening actions on its own campaign (and the only way to reopen a decision). */
    async brandReview(user, appId, input = {}) {
      const a = await docs(UID.APP).findOne({ documentId: String(appId), populate: { campaign: { fields: ['documentId'], populate: { brand: { fields: ['documentId'] } } } } });
      if (!a?.campaign?.brand || !(await roleIn(user, a.campaign.brand.documentId))) notFound('Application not found');
      if (!(await can(user, a.campaign.brand.documentId, 'campaign.review'))) forbidden();
      return applyReview(a.campaign.documentId, a.documentId, input, { type: 'BRAND', ref: String(user.id), scopes: new Set(G.SCOPES), userId: user.id }, async () => {
        const c = await loadCampaign(a.campaign.documentId);
        if (!c?.brand || !(await can(user, c.brand.documentId, 'campaign.review'))) notFound('Application not found');
        return { c };
      });
    },
    async reviewHistory(user, appId) {
      const a = await docs(UID.APP).findOne({ documentId: String(appId), populate: { campaign: { fields: ['documentId'], populate: { brand: { fields: ['documentId'] } } } } });
      if (!a?.campaign?.brand || !(await can(user, a.campaign.brand.documentId, 'campaign.read'))) notFound('Application not found');
      const rows = await docs(UID.EVENT).findMany({ filters: { applicationId: a.documentId }, sort: 'createdAt:desc', limit: 100 });
      return rows.map((e) => ({ action: e.action, actorType: e.actorType, fromState: e.fromState, toState: e.toState, overlap: e.overlap, noteChanged: e.noteChanged, at: e.createdAt }));
    },
  });

  // ============================================================ D. ownership transfer
  async function inventory(c) {
    const id = c.documentId;
    const apps = await docs(UID.APP).findMany({ filters: { campaign: { documentId: id } }, fields: ['status', 'offerStatus'], limit: 5000 });
    const by = (s) => apps.filter((a) => a.status === s).length;
    const asgIds = (await docs(UID.ASG).findMany({ filters: { campaign: { documentId: id } }, fields: ['documentId'], limit: 5000 })).map((x) => x.documentId);
    const payments = asgIds.length ? await docs(UID.PAY).count({ filters: { assignment: { documentId: { $in: asgIds } } } }) : 0;
    const disputes = asgIds.length ? await docs(UID.DISPUTE).count({ filters: { assignment: { documentId: { $in: asgIds } } } }) : 0;
    const k = knex();
    const conv = isPg() ? Number((await k('chat_conversations').where({ campaign_id: id, type: 'INQUIRY' }).count('* as n').first())?.n ?? 0) : 0;
    const docReq = isPg() ? Number((await k('creator_document_requests').where({ campaign_id: id }).whereIn('status', ['PENDING', 'APPROVED']).count('* as n').first())?.n ?? 0) : 0;
    const grants = await docs(UID.GRANT).count({ filters: { campaignId: id, revokedAt: { $null: true }, expiresAt: { $gt: nowISO() } } });
    const invites = await docs(UID.INVITE).count({ filters: { campaignId: id, status: 'PENDING' } });
    return {
      applications: { total: apps.length, applied: by('APPLIED'), shortlisted: by('SHORTLISTED'), rejected: by('REJECTED'), withdrawn: by('WITHDRAWN'), offered: by('OFFERED'), accepted: by('ACCEPTED') },
      offers: apps.filter((a) => a.offerStatus === 'PENDING').length + by('OFFERED'), hired: by('ACCEPTED'), assignments: asgIds.length, payments, disputes,
      inquiryConversations: conv, liveDocumentRequests: docReq, activeReviewLinks: grants, pendingInvitations: invites,
    };
  }
  async function brandCard(id) {
    const b = id ? await docs(UID.BRAND).findOne({ documentId: String(id), fields: BRAND_FIELDS, populate: { owner: { fields: ['id', 'name', 'username'] } } }) : null;
    return b ? { documentId: b.documentId, name: b.name, archivedAt: b.archivedAt ?? null, campboardVerification: b.campboardVerification ?? 'NOT_STARTED', ownerId: b.owner?.id ?? null, ownerName: b.owner?.name || b.owner?.username || null } : null;
  }
  async function liveTransferFor(campaignId, exceptId = null) {
    const rows = await docs(UID.TRANSFER).findMany({ filters: { campaignId, status: { $in: ['PROPOSED', 'ACCEPTED'] } }, limit: 20 });
    return rows.filter((t) => t.documentId !== exceptId && G.transferState(t) !== 'EXPIRED');
  }
  async function eligibility(c, destId, { exceptId } = {}) {
    const src = await sourceOf(c.documentId);
    const counts = await inventory(c);
    const dest = destId === undefined ? undefined : await brandCard(destId);
    const blockers = G.transferBlockers({
      campaign: { brandId: c.brand?.documentId, lifecycle: c.lifecycle, moderationHidden: !!c.moderationHidden }, source: src, dest, counts, sourcing: G.sourcingBrandIds(),
      pendingTransfer: (await liveTransferFor(c.documentId, exceptId)).length > 0,
    });
    return { src, counts, dest, blockers };
  }
  /** How each dependency is handled on execution (shown in the preview; also the snapshot on completion). */
  const PLAN = [
    ['campaign', 'unchanged_ids_and_slug'], ['owner', 'destination'], ['original_publisher', 'preserved'], ['applications', 'unchanged'],
    ['review_links', 'revoked'], ['pending_invitations', 'move_to_destination'], ['inquiry_chats', 'move_to_destination'],
    ['document_requests', 'source_access_revoked'], ['source_content_link', 'removed'], ['credits_and_fees', 'not_moved'], ['shortlists', 'not_moved'],
  ];
  function transferView(t, extra = {}) {
    return {
      id: t.documentId, campaignId: t.campaignId, sourceBrandId: t.sourceBrandId, destinationBrandId: t.destinationBrandId, status: G.transferState(t),
      campaignVersion: t.campaignVersion, expiresAt: t.expiresAt, acceptedAt: t.acceptedAt ?? null, declinedAt: t.declinedAt ?? null, executedAt: t.executedAt ?? null,
      cancelledAt: t.cancelledAt ?? null, failureCode: t.failureCode ?? null, createdAt: t.createdAt, history: arr(t.history), ...extra,
    };
  }
  const historyEntry = (status, actor, extra = {}) => ({ status, actor, at: nowISO(), ...extra });

  const transferAdmin = {
    async campaigns(q = {}) {
      requireFlag('transfer');
      const sourcing = G.sourcingBrandIds();
      if (!sourcing.length) return { sourcingConfigured: false, data: [] };
      const search = str(q.q, 80).toLowerCase();
      const filters = { brand: { documentId: { $in: sourcing } }, lifecycle: { $ne: 'DRAFT' } };
      const rows = await docs(UID.CAMPAIGN).findMany({ filters, populate: CAMPAIGN_POP, sort: 'updatedAt:desc', limit: 200 });
      const hit = rows.filter((c) => !search || c.documentId.toLowerCase() === search || String(c.brief?.title ?? '').toLowerCase().includes(search) || String(c.brand?.name ?? '').toLowerCase().includes(search)).slice(0, 50);
      const out = [];
      for (const c of hit) {
        const { src, counts, blockers } = await eligibility(c, undefined);
        out.push({ id: c.documentId, title: c.brief?.title ?? '—', brandId: c.brand.documentId, brandName: c.brand.name, lifecycle: c.lifecycle, recruitmentState: c.recruitmentState, slug: c.publicSlug ?? null, version: c.version, hiringParty: src?.hiringPartyName ?? null, permissionStatus: src?.permissionStatus ?? null, applications: counts.applications.total, blockers });
      }
      return { sourcingConfigured: true, data: out };
    },
    async brands(q = {}) {
      requireFlag('transfer');
      const s = str(q.q, 80);
      if (s.length < 2) return [];
      const rows = await docs(UID.BRAND).findMany({ filters: { $or: [{ documentId: s }, { name: { $containsi: s } }] }, fields: BRAND_FIELDS, populate: { owner: { fields: ['id', 'name', 'username'] } }, limit: 20 });
      return rows.map((b) => ({ id: b.documentId, name: b.name, verification: b.campboardVerification ?? 'NOT_STARTED', archived: !!b.archivedAt, ownerName: b.owner?.name || b.owner?.username || null, sourcing: G.isSourcingBrand(b.documentId) }));
    },
    async preview(input = {}) {
      requireFlag('transfer');
      const c = await loadCampaign(String(input.campaignId ?? ''));
      if (!c?.brand) notFound('Campaign not found');
      const destId = String(input.destinationBrandId ?? '');
      const { src, counts, dest, blockers } = await eligibility(c, destId || undefined);
      const claims = await docs(UID.GRANT).findMany({ filters: { campaignId: c.documentId, claimRequestedAt: { $notNull: true } }, fields: ['documentId', 'claimBrandId', 'claimRequestedAt'], limit: 20 });
      return {
        campaign: { id: c.documentId, title: c.brief?.title ?? '—', brandId: c.brand.documentId, brandName: c.brand.name, lifecycle: c.lifecycle, version: c.version, slug: c.publicSlug ?? null, originalBrandId: c.originalBrandId ?? c.brand.documentId },
        source: src ? { hiringPartyName: src.hiringPartyName ?? null, payer: src.payer, permissionStatus: src.permissionStatus, evidenceRecorded: !!src.permissionEvidenceRef, confirmedAt: src.confirmedAt ?? null } : null,
        destination: dest, counts, blockers, plan: PLAN.map(([object, rule]) => ({ object, rule })),
        claims: claims.map((g) => ({ grantId: g.documentId, brandId: g.claimBrandId, requestedAt: g.claimRequestedAt })),
      };
    },
    async propose(who, input = {}, meta = {}) {
      requireFlag('transfer');
      const c0 = await loadCampaign(String(input.campaignId ?? ''));
      if (!c0?.brand) notFound('Campaign not found');
      const fe = {};
      const authorizationRef = str(input.authorizationRef, 501);
      if (!authorizationRef) fe.authorizationRef = 'required';
      if (authorizationRef.length > 500) fe.authorizationRef = 'too_long';
      if (input.destinationIsHiringParty !== true) fe.destinationIsHiringParty = 'required';
      const days = Number(input.expiresInDays ?? G.CONFIG().transferDays);
      if (!Number.isInteger(days) || days < 1 || days > 30) fe.expiresInDays = 'range';
      if (Object.keys(fe).length) invalid(fe);
      return tx([`campaign:${c0.documentId}`], async () => {
        const c = await loadCampaign(c0.documentId);
        const { blockers, dest, counts } = await eligibility(c, String(input.destinationBrandId ?? ''));
        if (blockers.length) fail(409, 'TRANSFER_BLOCKED', 'This campaign can’t be transferred to that brand now', Object.fromEntries(blockers.map((b) => [b, 'blocked'])));
        const t = await docs(UID.TRANSFER).create({ data: {
          campaignId: c.documentId, sourceBrandId: c.brand.documentId, destinationBrandId: dest.documentId, status: 'PROPOSED', campaignVersion: c.version, requestedBy: String(who.user.id),
          authorizationRef, destinationIsHiringParty: true, expiresAt: daysFromNow(days), dependencySnapshot: { proposedCounts: counts }, history: [historyEntry('PROPOSED', `staff:${who.user.id}`)],
          claimGrantId: str(input.claimGrantId, 60) || null, version: 1,
        } });
        await audit(who, { action: 'campaign_transfer.propose', targetType: 'campaign', targetId: c.documentId, sanitizedDiff: { transferId: t.documentId, from: c.brand.documentId, to: dest.documentId }, result: { transferId: t.documentId } }, meta);
        await fact({ type: 'campaign.transfer.proposed', aggregateType: 'campaign_transfer', aggregateId: t.documentId, aggregateVersion: 1, actorUserId: who.user.id, brandId: dest.documentId, data: { transferId: t.documentId, campaignId: c.documentId, fromBrandId: c.brand.documentId, toBrandId: dest.documentId } });
        return transferView(t);
      });
    },
    async cancel(who, id, input = {}, meta = {}) {
      requireFlag('transfer');
      const t0 = await docs(UID.TRANSFER).findOne({ documentId: String(id) }) ?? notFound('Transfer not found');
      return tx([`campaign:${t0.campaignId}`, `transfer:${t0.documentId}`], async () => {
        const t = await docs(UID.TRANSFER).findOne({ documentId: t0.documentId });
        if (!['PROPOSED', 'ACCEPTED'].includes(t.status)) fail(409, 'INVALID_TRANSITION', 'Only an open proposal can be cancelled');
        const next = await docs(UID.TRANSFER).update({ documentId: t.documentId, data: { status: 'CANCELLED', cancelledAt: nowISO(), history: [...arr(t.history), historyEntry('CANCELLED', `staff:${who.user.id}`, { reason: str(input.reason, 200) || null })], version: t.version + 1 } });
        await audit(who, { action: 'campaign_transfer.cancel', targetType: 'campaign', targetId: t.campaignId, sanitizedDiff: { transferId: t.documentId }, result: { status: 'CANCELLED' } }, meta);
        return transferView(next);
      });
    },
    /**
     * Atomic execution (spec §7). Everything below commits together or not at all; a refusal is
     * recorded afterwards as FAILED with a safe reason (no ownership change). Replays answer the
     * completed result without a second audit or outbox set.
     */
    async execute(who, id, input = {}, meta = {}) {
      requireFlag('transfer');
      const t0 = await docs(UID.TRANSFER).findOne({ documentId: String(id) }) ?? notFound('Transfer not found');
      if (t0.status === 'COMPLETED') return transferView(t0, { replay: true });
      try {
        return await tx([`campaign:${t0.campaignId}`, `transfer:${t0.documentId}`], async ({ trx }) => {
          const t = await docs(UID.TRANSFER).findOne({ documentId: t0.documentId });
          if (t.status === 'COMPLETED') return transferView(t, { replay: true });
          const st = G.transferState(t);
          if (st === 'EXPIRED') fail(409, 'REAPPROVAL_REQUIRED', 'The proposal expired. Create a new one.');
          if (st !== 'ACCEPTED') fail(409, 'NOT_ACCEPTED', 'The destination owner has not accepted this proposal');
          if (Number(input.expectedVersion) !== t.campaignVersion) fail(409, 'VERSION_CONFLICT', 'This is not the campaign version that was accepted');
          const c = await loadCampaign(t.campaignId);
          if (!c?.brand || c.brand.documentId !== t.sourceBrandId) fail(409, 'STATE_CHANGED', 'The campaign’s owner changed');
          if (c.version !== t.campaignVersion) fail(409, 'REAPPROVAL_REQUIRED', 'The campaign changed after acceptance. The destination owner must accept again.');
          const { blockers, counts, dest } = await eligibility(c, t.destinationBrandId, { exceptId: t.documentId });
          if (blockers.length) fail(409, 'TRANSFER_BLOCKED', 'This campaign can’t be transferred now', Object.fromEntries(blockers.map((b) => [b, 'blocked'])));
          const at = nowISO();
          // Raw writes go through THIS transaction (an error aborts the whole transfer).
          const k = (table) => (trx ? trx(table) : knex()(table));
          // 1. Owner relation in place; same documentId, slug, applications, history.
          await docs(UID.CAMPAIGN).update({ documentId: c.documentId, data: { brand: dest.documentId, originalBrandId: c.originalBrandId ?? c.brand.documentId, ownerChangedAt: at, sourceContent: null, sourceContentTitle: null, version: c.version + 1 } });
          // 2. Old access ends now: review links + sessions; the source team's document access.
          const grants = await docs(UID.GRANT).findMany({ filters: { campaignId: c.documentId, revokedAt: { $null: true } }, limit: 500 });
          await revokeGrantRows(grants, 'transfer');
          if (isPg()) {
            await k('creator_document_requests').where({ campaign_id: c.documentId, status: 'PENDING' }).update({ status: 'CANCELLED', decided_at: new Date() });
            await k('creator_document_requests').where({ campaign_id: c.documentId, status: 'APPROVED' }).update({ status: 'REVOKED', access_expires_at: new Date() });
            // 3. Campaign-scoped pre-hire chats follow the campaign (the brand's RBAC decides access).
            await k('chat_conversations').where({ campaign_id: c.documentId, type: 'INQUIRY' }).update({ brand_id: dest.documentId });
          }
          // 4. Pending invitations: answered by the new owner from now on.
          const invites = await docs(UID.INVITE).findMany({ filters: { campaignId: c.documentId, status: 'PENDING' }, limit: 500 });
          for (const i of invites) await docs(UID.INVITE).update({ documentId: i.documentId, data: { brandId: dest.documentId, invitedBy: String(dest.ownerId), history: [...arr(i.history), { status: 'PENDING', by: 'system', at, note: 'owner_changed' }] } });
          // 5. Completion record (unique completionKey → a double execution can't commit twice) + audit + outbox.
          const snapshot = { counts, revokedReviewLinks: grants.length, movedInvitations: invites.length, plan: PLAN.map(([o, r]) => `${o}:${r}`) };
          const done = await docs(UID.TRANSFER).update({ documentId: t.documentId, data: { status: 'COMPLETED', executedBy: String(who.user.id), executedAt: at, completionKey: `${c.documentId}:${t.documentId}`, idempotencyKey: meta.idempotencyKey ?? null, dependencySnapshot: { ...(t.dependencySnapshot ?? {}), executed: snapshot }, history: [...arr(t.history), historyEntry('COMPLETED', `staff:${who.user.id}`)], version: t.version + 1 } });
          await audit(who, { action: 'campaign_transfer.execute', targetType: 'campaign', targetId: c.documentId, sanitizedDiff: { transferId: t.documentId, from: c.brand.documentId, to: dest.documentId, counts: snapshot.counts.applications }, result: { status: 'COMPLETED' } }, meta);
          await fact({ type: 'campaign.transfer.completed', aggregateType: 'campaign_transfer', aggregateId: t.documentId, aggregateVersion: t.version + 1, actorUserId: who.user.id, brandId: dest.documentId, data: { transferId: t.documentId, campaignId: c.documentId, fromBrandId: c.brand.documentId, toBrandId: dest.documentId } });
          return transferView(done, { newOwner: { id: dest.documentId, name: dest.name } });
        });
      } catch (e) {
        const known = e instanceof campboard().CampboardError;
        if (!known || !['TRANSFER_BLOCKED', 'REAPPROVAL_REQUIRED', 'STATE_CHANGED'].includes(e.code)) throw e;
        // Failure audit without any ownership change (the transaction above rolled back).
        const t = await docs(UID.TRANSFER).findOne({ documentId: t0.documentId });
        if (t && ['PROPOSED', 'ACCEPTED'].includes(t.status)) {
          await docs(UID.TRANSFER).update({ documentId: t.documentId, data: { status: 'FAILED', failureCode: e.code, history: [...arr(t.history), historyEntry('FAILED', `staff:${who.user.id}`, { code: e.code, blockers: Object.keys(e.fieldErrors ?? {}) })], version: t.version + 1 } });
          await audit(who, { action: 'campaign_transfer.failed', targetType: 'campaign', targetId: t.campaignId, sanitizedDiff: { transferId: t.documentId, code: e.code }, result: { status: 'FAILED' } }, meta);
          await fact({ type: 'campaign.transfer.failed', aggregateType: 'campaign_transfer', aggregateId: t.documentId, aggregateVersion: t.version + 1, actorUserId: who.user.id, data: { transferId: t.documentId, campaignId: t.campaignId, reasonCode: e.code } });
        }
        throw e;
      }
    },
    async list(q = {}) {
      requireFlag('transfer');
      const filters = q.status && q.status !== 'all' ? { status: String(q.status) } : {};
      const rows = await docs(UID.TRANSFER).findMany({ filters, sort: 'createdAt:desc', limit: 100 });
      const ids = [...new Set(rows.flatMap((t) => [t.sourceBrandId, t.destinationBrandId]))];
      const brands = ids.length ? await docs(UID.BRAND).findMany({ filters: { documentId: { $in: ids } }, fields: ['documentId', 'name'], limit: ids.length }) : [];
      const name = (id) => brands.find((b) => b.documentId === id)?.name ?? '—';
      const cids = [...new Set(rows.map((t) => t.campaignId))];
      const camps = cids.length ? await docs(UID.CAMPAIGN).findMany({ filters: { documentId: { $in: cids } }, fields: ['documentId', 'brief'], limit: cids.length }) : [];
      const claims = await docs(UID.GRANT).findMany({ filters: { claimRequestedAt: { $notNull: true } }, fields: ['documentId', 'campaignId', 'claimBrandId', 'claimRequestedAt'], sort: 'claimRequestedAt:desc', limit: 50 });
      return {
        transfers: rows.map((t) => transferView(t, { campaignTitle: camps.find((c) => c.documentId === t.campaignId)?.brief?.title ?? '—', sourceBrandName: name(t.sourceBrandId), destinationBrandName: name(t.destinationBrandId), authorizationRef: t.authorizationRef ?? null, dependencySnapshot: t.dependencySnapshot ?? null })),
        claims: claims.map((g) => ({ grantId: g.documentId, campaignId: g.campaignId, brandId: g.claimBrandId, requestedAt: g.claimRequestedAt })),
      };
    },
  };
  const audit = (who, entry, meta) => docs(UID.AUDIT).create({ data: {
    actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, occurredAt: nowISO(), permission: 'platform.campaign.transfer',
    requestId: meta?.requestId ?? null, idempotencyKey: meta?.idempotencyKey ?? null, ...entry,
  } });

  // Destination owner (signed in, the brand's billing owner). No applicant PII before the transfer.
  async function ownTransfer(user, id) {
    const t = await docs(UID.TRANSFER).findOne({ documentId: String(id) });
    if (!t) notFound('Transfer not found');
    const b = await brandCard(t.destinationBrandId);
    if (!b || b.ownerId !== user.id || (await roleIn(user, b.documentId)) !== 'owner') notFound('Transfer not found');
    return { t, b };
  }
  Object.assign(growth, {
    admin: transferAdmin,
    async myTransfers(user) {
      if (!flag(FLAG.transfer)) return [];
      const roles = await rolesOf(user);
      const owned = [...roles.entries()].filter(([, r]) => r.role === 'owner').map(([id]) => id);
      if (!owned.length) return [];
      const rows = await docs(UID.TRANSFER).findMany({ filters: { destinationBrandId: { $in: owned }, status: 'PROPOSED' }, sort: 'createdAt:desc', limit: 20 });
      const out = [];
      for (const t of rows.filter((x) => G.transferState(x) === 'PROPOSED')) out.push(await growth.transfer(user, t.documentId).catch(() => null));
      return out.filter(Boolean);
    },
    async transfer(user, id) {
      requireFlag('transfer');
      const { t, b } = await ownTransfer(user, id);
      const c = await loadCampaign(t.campaignId);
      const src = await sourceOf(t.campaignId);
      const counts = c ? await inventory(c) : null;
      const source = await brandCard(t.sourceBrandId);
      return transferView(t, {
        campaign: c ? { id: c.documentId, title: c.brief?.title ?? '—', lifecycle: c.lifecycle, closesOn: c.closesOn ?? null, resultDueOn: c.resultDueOn ?? null, slug: c.publicSlug ?? null, currentVersion: c.version } : null,
        sourceBrandName: source?.name ?? '—', destinationBrandName: b.name, hiringParty: src?.hiringPartyName ?? null, payer: src?.payer ?? null,
        applicantCounts: counts ? counts.applications : null, stale: !!c && c.version !== t.campaignVersion,
      });
    },
    /** Accepting binds the exact campaign, source, destination, version and expiry; any change needs a new proposal. */
    async answerTransfer(user, id, input = {}) {
      requireFlag('transfer');
      const { t: t0 } = await ownTransfer(user, id);
      const action = String(input.action ?? '');
      if (!['accept', 'decline'].includes(action)) invalid({ action: 'invalid' });
      return tx([`campaign:${t0.campaignId}`, `transfer:${t0.documentId}`], async () => {
        const { t } = await ownTransfer(user, id);
        const st = G.transferState(t);
        if (st === 'EXPIRED') fail(409, 'REAPPROVAL_REQUIRED', 'This proposal expired. Ask Plannity for a new one.');
        if (st !== 'PROPOSED') fail(409, 'INVALID_TRANSITION', 'This proposal was already answered');
        if (action === 'accept') {
          if (input.acceptTerms !== true) invalid({ acceptTerms: 'required' });
          const c = await loadCampaign(t.campaignId);
          if (!c?.brand || c.brand.documentId !== t.sourceBrandId || c.version !== t.campaignVersion || Number(input.campaignVersion) !== t.campaignVersion) fail(409, 'REAPPROVAL_REQUIRED', 'The campaign changed since this proposal. Ask Plannity for a new one.');
        }
        const status = action === 'accept' ? 'ACCEPTED' : 'DECLINED';
        const data = action === 'accept' ? { status, acceptedBy: String(user.id), acceptedAt: nowISO() } : { status, declinedAt: nowISO() };
        const next = await docs(UID.TRANSFER).update({ documentId: t.documentId, data: { ...data, history: [...arr(t.history), historyEntry(status, `user:${user.id}`)], version: t.version + 1 } });
        await fact({ type: 'campaign.transfer.answered', aggregateType: 'campaign_transfer', aggregateId: t.documentId, aggregateVersion: t.version + 1, actorUserId: user.id, brandId: t.destinationBrandId, data: { transferId: t.documentId, campaignId: t.campaignId, status, requestedBy: t.requestedBy } });
        return transferView(next);
      });
    },
  });

  // ============================================================ sweeps (every 10 minutes)
  growth.sweep = async function sweep() {
    const out = { expired: 0, overdue: 0, reminders: 0 };
    // Proposals past their expiry.
    if (flag(FLAG.transfer)) {
      const stale = await docs(UID.TRANSFER).findMany({ filters: { status: { $in: ['PROPOSED', 'ACCEPTED'] }, expiresAt: { $lte: nowISO() } }, limit: 200 });
      for (const t of stale) {
        await docs(UID.TRANSFER).update({ documentId: t.documentId, data: { status: 'EXPIRED', history: [...arr(t.history), historyEntry('EXPIRED', 'system')], version: t.version + 1 } });
        out.expired += 1;
      }
    }
    const due = await docs(UID.CAMPAIGN).findMany({ filters: { resultDueOn: { $notNull: true, $lt: today() }, lifecycle: { $in: ['RECRUITING', 'ACTIVE', 'PAUSED', 'COMPLETED'] } }, fields: ['documentId', 'resultDueOn', 'brief'], populate: { brand: { fields: ['documentId', 'name'] } }, limit: 500 });
    // Creators waiting past the promised date: one notice each ("no result from the hiring party yet"), never a rejection.
    for (const c of due) {
      const waiting = await docs(UID.APP).findMany({ filters: { campaign: { documentId: c.documentId }, status: { $in: ['APPLIED', 'SHORTLISTED'] }, outcome: { $null: true }, overdueNotifiedAt: { $null: true } }, fields: ['documentId', 'version'], limit: 1000 });
      for (const a of waiting) {
        await strapi.db.transaction(async () => {
          await docs(UID.APP).update({ documentId: a.documentId, data: { overdueNotifiedAt: nowISO() } });
          await fact({ type: 'campaign.result.overdue', aggregateType: 'campaign_application', aggregateId: a.documentId, aggregateVersion: a.version, actorUserId: null, brandId: c.brand?.documentId, data: { campaignId: c.documentId, applicationId: a.documentId } });
        });
        out.overdue += 1;
      }
    }
    // Agency reminders: at most one before (the day before) and one after (the day after) the result date.
    if (flag(FLAG.review)) {
      const t = today();
      const tomorrow = R.addDays(t, 1);
      const yesterday = R.addDays(t, -1);
      const camps = await docs(UID.CAMPAIGN).findMany({ filters: { resultDueOn: { $in: [tomorrow, yesterday] } }, populate: CAMPAIGN_POP, limit: 500 });
      for (const c of camps) {
        const kind = c.resultDueOn === tomorrow ? 'before' : 'after';
        const unresolved = await docs(UID.APP).count({ filters: { campaign: { documentId: c.documentId }, status: { $in: ['APPLIED', 'SHORTLISTED'] }, outcome: { $null: true } } });
        if (!unresolved) continue;
        const grants = await docs(UID.GRANT).findMany({ filters: { campaignId: c.documentId, brandId: c.brand?.documentId, revokedAt: { $null: true }, expiresAt: { $gt: nowISO() } }, limit: 20 });
        for (const g of grants) {
          if (arr(g.remindersSent).includes(kind)) continue;
          await docs(UID.GRANT).update({ documentId: g.documentId, data: { remindersSent: [...arr(g.remindersSent), kind] } });
          try { await mailReview('reminder', g, c, { after: kind === 'after' }); out.reminders += 1; } catch (e) { strapi.log.warn(`[growth] reminder mail: ${e.message}`); }
        }
      }
    }
    return out;
  };

  return growth;
}

module.exports = { createGrowth, FLAG };
