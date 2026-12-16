'use strict';

/**
 * CampBoard & Creator Workspace (plannity-campboard-spec.md) — the server side.
 *
 * Shapes returned here are exactly the frontend types in app/types/campboard.ts; the
 * in-browser demo (app/services/api/mock/campboard.ts) follows the same rules.
 *
 * Data (8 collections, see src/api/campboard/content-types):
 *   Creator Profile · Creator Social Account · Creator External Job
 *   Campaign (+ brief history) · Campaign Application (+ its offer) ·
 *   Campaign Assignment (+ deliverables, change requests, timeline) · Campaign Payment · Campaign Dispute
 * plus `campboardPrefs` on the user and `campboardVerification*` on Brand.
 *
 *  - Authorization comes from brand membership (utils/permissions.js campaign.*) or from
 *    being the assigned creator. Missing and foreign records answer the same 404.
 *  - Money is integer satang; credits are integers. Creator pay is recorded, never processed.
 *  - Capacity, budget, payment and credit changes run in one transaction under pg advisory
 *    locks taken in a fixed order (campaign → application → assignment → wallet). Every change
 *    to an assignment (and its JSON lists) is read and written once under its lock.
 *  - Offer expiry is evaluated on every request (and when accepting), not only by a worker.
 */
const crypto = require('node:crypto');
const R = require('../../utils/campboard-rules');
const { rolesFor } = require('../../utils/brand-access');
const { roleCan } = require('../../utils/permissions');
const { brandFeatures } = require('../entitlements');
const { walletFor, LEDGER, spend: spendCredits, CreditError } = require('../credits');
const { checkExternalUrl } = require('../../utils/external-media');

const U = (n) => `api::campboard.${n}`;
const PROFILE = U('creator-profile');
const SOCIAL = U('creator-social-account');
const JOB = U('creator-external-job');
const CAMPAIGN = U('campaign');
const APP = U('campaign-application');
const ASG = U('campaign-assignment');
const PAY = U('campaign-payment');
const DISPUTE = U('campaign-dispute');
const BRAND = 'api::brand.brand';
const CONTENT = 'api::content.content';
const USER = 'plugin::users-permissions.user';

class CampboardError extends Error {
  constructor(status, code, message, fieldErrors = {}) { super(message); Object.assign(this, { status, code, fieldErrors }); }
}
const err = (status, code, message, fieldErrors) => { throw new CampboardError(status, code, message, fieldErrors); };
const invalid = (fieldErrors, message = 'Please check the highlighted fields') => err(400, 'INVALID_INPUT', message, fieldErrors);
const notFound = (what = 'Not found') => err(404, 'NOT_FOUND', what);
const forbidden = (m = 'Your role in this brand does not allow this') => err(403, 'FORBIDDEN', m);
const transition = (m) => err(409, 'INVALID_TRANSITION', m);

const nowISO = () => new Date().toISOString();
const hoursFromNow = (h) => new Date(Date.now() + h * 3600_000).toISOString();
const displayName = (u) => (u ? u.name || u.username || (u.email ? u.email.split('@')[0] : '—') : '—');
const n = (v) => Number(v ?? 0);
const arr = (v) => (Array.isArray(v) ? v : []);
/** pg advisory-lock id for a CampBoard key ('campaign:<id>' …). Shared with campboard-growth so both serialize on the same campaign. */
const cbLockId = (key) => { let h = 0x811c9dc5; for (const ch of `cb:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return h | 0; };

module.exports = ({ strapi }) => {
  const docs = (uid) => strapi.documents(uid);
  const many = (uid, filters, extra = {}) => docs(uid).findMany({ filters, limit: 5000, ...extra });
  const today = () => R.todayBangkok();
  // Domain facts (00-shared-integration-contract.md §3): written in the same transaction as the change.
  const fact = (input) => require('../../platform/facts').fact(strapi, input);
  const offerIdOf = (appId, number) => `${appId}#${n(number) || 1}`;

  // ------------------------------------------------------------ locking & transactions
  const isPg = () => strapi.db.config.connection.client === 'postgres';
  const lockId = cbLockId;
  const LOCK_ORDER = ['campaign', 'application', 'assignment', 'profile', 'wallet', 'user', 'brand'];
  /** fn runs in one transaction holding the advisory locks (fixed kind order → no deadlocks). */
  function tx(keys, fn) {
    const sorted = [...new Set(keys.filter(Boolean))].sort((a, b) => LOCK_ORDER.indexOf(a.split(':')[0]) - LOCK_ORDER.indexOf(b.split(':')[0]) || a.localeCompare(b));
    return strapi.db.transaction(async ({ trx }) => {
      if (isPg() && trx) for (const k of sorted) await trx.raw('select pg_advisory_xact_lock(?)', [lockId(k)]);
      return fn();
    });
  }

  // ------------------------------------------------------------ users, brands, roles
  const userBrief = (id) => strapi.db.query(USER).findOne({ where: { id }, select: ['id', 'email', 'username', 'name', 'confirmed'] });
  const BRAND_POP = { fields: ['documentId', 'name', 'color', 'logoUrl', 'archivedAt', 'campboardVerification', 'campboardVerificationRequestedAt'], populate: { owner: { fields: ['id'] } } };
  const brandInfo = (b) => ({ name: b?.name ?? '—', color: b?.color ?? '#6C4CF5', logoUrl: b?.logoUrl ?? null });
  const verifOfBrand = (b) => ({ status: b?.campboardVerification ?? 'NOT_STARTED', requestedAt: b?.campboardVerificationRequestedAt ?? null });
  const roleCache = new WeakMap();
  async function rolesOf(user) {
    if (!roleCache.has(user)) roleCache.set(user, rolesFor(strapi, user.id));
    return roleCache.get(user);
  }
  async function roleIn(user, brandDocId) {
    if (!brandDocId) return null;
    return (await rolesOf(user)).get(brandDocId)?.role ?? null;
  }
  const can = async (user, brandDocId, perm) => roleCan(await roleIn(user, brandDocId), perm);

  // ------------------------------------------------------------ creator profile
  const PROFILE_POP = { socials: true, user: { fields: ['id'] } };
  const profileOf = (userId) => docs(PROFILE).findFirst({ filters: { userKey: String(userId) }, populate: PROFILE_POP });
  const identityStatus = (p) => (p.identityStatus === 'VERIFIED' && p.identityExpiresAt && new Date(p.identityExpiresAt) <= new Date() ? 'EXPIRED' : p.identityStatus);
  function socialView(s, owner) {
    return {
      id: s.documentId, platform: s.platform, handle: s.handle, profileUrl: s.profileUrl, ownership: s.ownership,
      challengeCode: owner && s.ownership === 'CHALLENGE_PENDING' ? s.challengeCode ?? null : null,
      challengeExpiresAt: owner ? s.challengeExpiresAt ?? null : null, verifiedAt: s.verifiedAt ?? null, method: s.method ?? null,
      followers: s.followers ?? null, metricOrigin: s.metricOrigin, metricAsOf: s.metricAsOf ?? null,
    };
  }
  function profileView(p) {
    return {
      id: p.documentId, displayName: p.displayName, avatarUrl: p.avatarUrl ?? null, bio: p.bio ?? '', categories: arr(p.categories), languages: arr(p.languages),
      region: p.region ?? null, portfolioLinks: arr(p.portfolioLinks), rateFromSatang: p.rateFromSatang ?? null, visibility: p.visibility, availability: p.availability,
      ageConfirmed: !!p.ageConfirmed, status: p.status, termsAcceptedAt: p.termsAcceptedAt ?? null,
      identity: { status: identityStatus(p), method: p.identityMethod ?? null, verifiedAt: p.identityVerifiedAt ?? null, expiresAt: p.identityExpiresAt ?? null, reasonCode: p.identityReasonCode ?? null },
      socials: arr(p.socials).sort((a, b) => a.id - b.id).map((s) => socialView(s, true)), updatedAt: p.updatedAt,
    };
  }
  /** What the hiring side sees: never legal name, contact details, ID or address. */
  function card(p) {
    if (!p) return { profileId: '', displayName: '—', avatarUrl: null, bio: '', categories: [], region: null, identityVerified: false, portfolioLinks: [], socials: [] };
    return {
      profileId: p.documentId, displayName: p.displayName, avatarUrl: p.avatarUrl ?? null, bio: p.bio ?? '', categories: arr(p.categories), region: p.region ?? null,
      identityVerified: identityStatus(p) === 'VERIFIED', portfolioLinks: arr(p.portfolioLinks),
      socials: arr(p.socials).map((s) => { const { challengeCode: _c, challengeExpiresAt: _e, verifiedAt: _v, method: _m, ...rest } = socialView(s, false); return rest; }),
    };
  }
  async function requireProfile(user) {
    const p = await profileOf(user.id);
    if (!p) err(409, 'VERIFICATION_REQUIRED', 'Create your creator profile first');
    return p;
  }

  // ------------------------------------------------------------ campaigns & capacity
  const CAMPAIGN_POP = { brand: BRAND_POP, sourceContent: { fields: ['documentId'] } };
  const loadCampaign = (docId) => docs(CAMPAIGN).findOne({ documentId: docId, populate: CAMPAIGN_POP });
  async function campaignAccess(user, docId, perm) {
    const c = await loadCampaign(docId);
    if (!c?.brand || !(await roleIn(user, c.brand.documentId))) notFound('Campaign not found');
    if (!(await can(user, c.brand.documentId, perm))) forbidden();
    return c;
  }
  const briefOf = (c) => ({ ...c.brief, revisionNumber: c.briefRevision, createdAt: c.brief?.createdAt ?? c.updatedAt });
  const isOpenDispute = (d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW';
  const settledState = (s) => s === 'CONFIRMED' || s === 'NOT_REQUIRED';
  function paymentStateOf(a) {
    return R.derivePaymentState({
      netDueSatang: n(a.netDueSatang), payments: a.payments, deliveryAccepted: !!a.deliveryAcceptedAt || !!a.cancelledAt,
      openPaymentDispute: a.disputes.some((d) => d.reason === 'NONPAYMENT' && isOpenDispute(d)),
    });
  }
  /** Adds each assignment's payments and disputes (and normalises its JSON lists). */
  async function withMoney(rows) {
    if (!rows.length) return [];
    const ids = rows.map((a) => a.documentId);
    const pay = await many(PAY, { assignment: { documentId: { $in: ids } } }, { populate: { assignment: { fields: ['documentId'] } }, sort: 'createdAt:asc' });
    const dsp = await many(DISPUTE, { assignment: { documentId: { $in: ids } } }, { populate: { assignment: { fields: ['documentId'] } }, sort: 'createdAt:asc' });
    return rows.map((a) => ({
      ...a, deliverables: arr(a.deliverables), amendments: arr(a.amendments), events: arr(a.events),
      payments: pay.filter((p) => p.assignment?.documentId === a.documentId), disputes: dsp.filter((d) => d.assignment?.documentId === a.documentId),
    }));
  }

  /** Slots and budget in use: pending offers (reserved) + live assignments (committed). Derived, never a counter. */
  async function capacity(campaignDocId) {
    const pending = await many(APP, { campaign: { documentId: campaignDocId }, offerStatus: 'PENDING' }, { fields: ['offerGrossSatang'] });
    const asg = await withMoney(await many(ASG, { campaign: { documentId: campaignDocId } }, { fields: ['documentId', 'grossSatang', 'netDueSatang', 'withholdingSatang', 'cancelledAt', 'deliveryAcceptedAt'] }));
    // A cancelled assignment releases its slot only once its settlement is paid (spec §5).
    const live = asg.filter((a) => !(a.cancelledAt && settledState(paymentStateOf(a))));
    return {
      reserved: pending.length, committed: live.length,
      reservedSatang: R.sum(pending.map((o) => n(o.offerGrossSatang))),
      committedSatang: R.sum(live.map((a) => (a.cancelledAt ? n(a.netDueSatang) + n(a.withholdingSatang) : n(a.grossSatang)))),
      asg,
    };
  }
  const isListedRow = (c) => (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE') && c.recruitmentState === 'OPEN' && (c.closesOn ?? '') >= today() && !c.brand?.archivedAt && !c.moderationHidden;

  async function campaignView(c, user) {
    const brandDoc = c.brand?.documentId;
    const [apps, cap, role] = await Promise.all([many(APP, { campaign: { documentId: c.documentId } }, { fields: ['status'] }), capacity(c.documentId), roleIn(user, brandDoc)]);
    const finance = roleCan(role, 'campaign.finance.read');
    const paid = R.sum(cap.asg.map((a) => R.paymentTotals(a.payments).confirmed));
    const wh = R.sum(cap.asg.map((a) => n(a.withholdingSatang)));
    const count = (s) => apps.filter((a) => a.status === s).length;
    return {
      id: c.documentId, brandId: brandDoc, brandName: brandInfo(c.brand).name, brandColor: brandInfo(c.brand).color, brandLogoUrl: brandInfo(c.brand).logoUrl,
      brandVerification: verifOfBrand(c.brand).status, sourceContentId: c.sourceContent?.documentId ?? null, sourceContentTitle: c.sourceContentTitle ?? null,
      lifecycle: c.lifecycle, recruitmentState: c.recruitmentState, slotLimit: c.slotLimit, brief: briefOf(c), publishedAt: c.listedAt ?? null, feeCredits: c.feeCredits ?? null,
      counts: { applied: count('APPLIED'), shortlisted: count('SHORTLISTED'), offered: count('OFFERED'), accepted: count('ACCEPTED'), rejected: count('REJECTED'), withdrawn: count('WITHDRAWN'), total: apps.length },
      slots: { reserved: cap.reserved, committed: cap.committed },
      money: finance
        ? { budgetSatang: c.budgetSatang, reservedSatang: cap.reservedSatang, committedSatang: cap.committedSatang, paidNetSatang: paid, withholdingSatang: wh, remainingSatang: c.budgetSatang - cap.reservedSatang - cap.committedSatang }
        : { budgetSatang: 0, reservedSatang: 0, committedSatang: 0, paidNetSatang: 0, withholdingSatang: 0, remainingSatang: 0 },
      caps: {
        manage: roleCan(role, 'campaign.manage'), review: roleCan(role, 'campaign.review'), finance, payment: roleCan(role, 'campaign.payment_report'),
        publish: R.CONFIG.publishCredits > 0 ? role === 'owner' && c.brand?.owner?.id === user.id : roleCan(role, 'campaign.manage'),
      },
      version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt,
      // Discovery spec §4.3: where the draft came from (the template itself never changes it later).
      templateId: c.templateId ?? null, templateVersion: c.templateVersion ?? null, industryKey: c.industryKey ?? null, seasonalTag: c.seasonalTag ?? null,
      claimsRequired: Boolean(c.claimsRequired), publicLink: Boolean(c.publicLink),
    };
  }
  /**
   * What a creator may read about the brand before applying: its public profile fields only
   * (industry, description, products, platforms) and its track record on CampBoard.
   * Never the strategy fields (audience, competitors, pain points, guidelines, forbidden words…).
   */
  async function brandPublic(brandDocId) {
    if (!brandDocId) return null;
    const b = await docs(BRAND).findOne({ documentId: brandDocId, fields: ['profile', 'createdAt'] });
    if (!b) return null;
    const p = b.profile && typeof b.profile === 'object' ? b.profile : {};
    const txt = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
    const [posted, completed] = await Promise.all([
      docs(CAMPAIGN).count({ filters: { brand: { documentId: brandDocId }, lifecycle: { $ne: 'DRAFT' } } }),
      docs(ASG).count({ filters: { brand: { documentId: brandDocId }, completedAt: { $notNull: true } } }),
    ]);
    return {
      industry: txt(p.industry, 80), description: txt(p.description, 1200), products: txt(p.products, 600),
      platforms: arr(p.platforms).filter((x) => typeof x === 'string').slice(0, 6), memberSince: b.createdAt ?? null,
      campaignsPosted: posted, collaborationsCompleted: completed,
    };
  }
  async function marketView(c, user, profile, { withBrand = false } = {}) {
    const br = briefOf(c);
    const [cap, role, brand] = await Promise.all([capacity(c.documentId), roleIn(user, c.brand?.documentId), withBrand ? brandPublic(c.brand?.documentId) : null]);
    const app = profile ? await docs(APP).findFirst({ filters: { appKey: `${c.documentId}:${profile.documentId}` }, fields: ['documentId', 'status'] }) : null;
    return {
      id: c.documentId, brandName: brandInfo(c.brand).name, brandColor: brandInfo(c.brand).color, brandLogoUrl: brandInfo(c.brand).logoUrl, brandVerified: c.brand?.campboardVerification === 'VERIFIED',
      title: br.title, type: br.type, objective: br.objective, category: br.category, description: br.description, platforms: R.platformsOfBrief(br),
      deliverables: br.deliverables, eligibility: br.eligibility, cashPerCreatorSatang: br.cashPerCreatorSatang, cashMaxPerCreatorSatang: br.cashMaxPerCreatorSatang ?? null, giftValueSatang: br.giftValueSatang,
      giftDescription: br.giftDescription, shippingRequired: br.shippingRequired, paymentTermDays: br.paymentTermDays, rights: br.rights, disclosure: br.disclosure,
      permittedClaims: br.permittedClaims, withholdingNote: br.withholdingNote, dates: br.dates, slotLimit: c.slotLimit,
      slotsOpen: Math.max(0, c.slotLimit - cap.reserved - cap.committed), briefRevision: c.briefRevision, publishedAt: c.listedAt ?? c.createdAt,
      isOwnBrand: !!role, myApplication: app ? { id: app.documentId, status: app.status } : null, brand,
    };
  }

  // ------------------------------------------------------------ applications & their offer
  const APP_POP = { campaign: { populate: CAMPAIGN_POP }, profile: { populate: PROFILE_POP } };
  const loadApp = (docId) => docs(APP).findOne({ documentId: docId, populate: APP_POP });
  function offerView(a) {
    if (!a.offerStatus) return null;
    return {
      id: `${a.documentId}.o${a.offerNumber}`, status: a.offerStatus, grossSatang: a.offerGrossSatang, withholdingSatang: a.offerWithholdingSatang, netSatang: a.offerNetSatang,
      giftValueSatang: a.offerGiftValueSatang ?? 0, message: a.offerMessage ?? '', expiresAt: a.offerExpiresAt, createdAt: a.offerCreatedAt, respondedAt: a.offerRespondedAt ?? null, terms: a.offerTerms,
    };
  }
  function applicationView(a, user) {
    const c = a.campaign;
    return {
      id: a.documentId, campaignId: c.documentId, campaignTitle: c.brief?.title ?? '—', brandName: brandInfo(c.brand).name, brandColor: brandInfo(c.brand).color, brandLogoUrl: brandInfo(c.brand).logoUrl,
      creator: card(a.profile), briefRevision: a.briefRevision, status: a.status, pitch: a.pitch ?? '', selectedSocialIds: arr(a.selectedSocialIds),
      submittedAt: a.submittedAt, offer: offerView(a), assignmentId: a.assignmentId ?? null, mine: a.profile?.user?.id === user.id, version: a.version,
      // Growth spec §5–6: quick-apply answers and the screening outcome. Overlap and internal notes are hiring-side only.
      quickApply: Boolean(a.quickApply), answers: a.answers && typeof a.answers === 'object' ? a.answers : {}, outcome: a.outcome ?? null,
      socialSnapshot: arr(a.socialSnapshot?.socials), resultDueOn: c.resultDueOn ?? null,
      // "No result from the hiring party yet" — never shown as a rejection (growth spec §6).
      state: require('../../campboard-growth/rules').logicalState(a, c, today()),
      ...(a.profile?.user?.id === user.id ? {} : { externalOverlap: Boolean(a.externalOverlap), reviewNote: a.reviewNote ?? '', flags: arr(a.flags) }),
    };
  }
  async function applicationAccess(user, docId) {
    const a = await loadApp(docId);
    const mine = !!a && a.profile?.user?.id === user.id;
    if (!a?.campaign || (!mine && !(await can(user, a.campaign.brand?.documentId, 'campaign.read')))) notFound('Application not found');
    return { a, c: a.campaign, mine };
  }
  const closeOffer = (status) => ({ offerStatus: status, offerRespondedAt: nowISO() });

  async function eligibilityFor(c, user, profile) {
    const applied = profile ? !!(await docs(APP).findFirst({ filters: { appKey: `${c.documentId}:${profile.documentId}` }, fields: ['id'] })) : false;
    const u = await userBrief(user.id);
    const p = profile ? { ...profile, identityStatus: identityStatus(profile) } : null;
    const { checks, usableSocialIds } = R.eligibilityChecks({
      emailVerified: !!u?.confirmed, profile: p, socials: arr(profile?.socials).map((s) => ({ id: s.documentId, platform: s.platform, ownership: s.ownership })),
      brief: briefOf(c), open: isListedRow(c), ownBrand: !!(await roleIn(user, c.brand?.documentId)), alreadyApplied: applied, today: today(),
    });
    return { eligible: checks.every((x) => x.ok), checks, usableSocialIds, feeCredits: R.CONFIG.applyCredits };
  }

  // ------------------------------------------------------------ sweep (expiry & natural close)
  async function expireOffers() {
    const expired = await many(APP, { offerStatus: 'PENDING', offerExpiresAt: { $lte: nowISO() } }, { fields: ['documentId'], populate: { campaign: { fields: ['documentId'] } } });
    for (const row of expired) {
      await tx([`campaign:${row.campaign?.documentId}`, `application:${row.documentId}`], async () => {
        const a = await docs(APP).findOne({ documentId: row.documentId, fields: ['status', 'version', 'offerStatus', 'offerExpiresAt', 'offerNumber'] });
        if (a?.offerStatus !== 'PENDING' || new Date(a.offerExpiresAt) > new Date()) return;
        await docs(APP).update({ documentId: row.documentId, data: { offerStatus: 'EXPIRED', offerRespondedAt: a.offerExpiresAt, ...(a.status === 'OFFERED' ? { status: 'OFFER_EXPIRED' } : {}), version: n(a.version) + 1 } });
        await fact({ type: 'campaign.offer.expired', aggregateType: 'campaign_application', aggregateId: row.documentId, aggregateVersion: n(a.version) + 1, data: { offerId: offerIdOf(row.documentId, a.offerNumber), applicationId: row.documentId, campaignId: row.campaign?.documentId } });
      });
    }
  }
  let lastSweep = 0;
  /** Expiring offers runs on every call (cheap, indexed); closing/completing campaigns is throttled. */
  async function sweep(force = false) {
    await expireOffers();
    if (!force && Date.now() - lastSweep < 30_000) return;
    lastSweep = Date.now();
    const closing = await many(CAMPAIGN, { recruitmentState: { $ne: 'CLOSED' }, lifecycle: { $in: ['RECRUITING', 'ACTIVE'] }, closesOn: { $lt: today() } }, { fields: ['documentId', 'version'] });
    for (const c of closing) await docs(CAMPAIGN).update({ documentId: c.documentId, data: { recruitmentState: 'CLOSED', version: n(c.version) + 1 } });
    for (const c of await many(CAMPAIGN, { lifecycle: 'ACTIVE', recruitmentState: 'CLOSED' }, { fields: ['documentId'] })) await maybeCompleteCampaign(c.documentId);
  }
  async function maybeCompleteCampaign(campaignDocId) {
    const c = await docs(CAMPAIGN).findOne({ documentId: campaignDocId, fields: ['lifecycle', 'recruitmentState', 'version'] });
    if (c?.lifecycle !== 'ACTIVE' || c.recruitmentState !== 'CLOSED') return;
    if (await docs(APP).findFirst({ filters: { campaign: { documentId: campaignDocId }, offerStatus: 'PENDING' }, fields: ['id'] })) return;
    const asg = await withMoney(await many(ASG, { campaign: { documentId: campaignDocId } }, { fields: ['documentId', 'completedAt', 'cancelledAt', 'netDueSatang', 'deliveryAcceptedAt'] }));
    if (asg.length && asg.every((a) => a.completedAt || (a.cancelledAt && settledState(paymentStateOf(a))))) {
      await docs(CAMPAIGN).update({ documentId: campaignDocId, data: { lifecycle: 'COMPLETED', version: n(c.version) + 1 } });
    }
  }

  // ------------------------------------------------------------ assignments
  const ASG_POP = { campaign: { fields: ['documentId'] }, brand: BRAND_POP, profile: { populate: PROFILE_POP } };
  async function loadAssignment(docId) {
    const a = await docs(ASG).findOne({ documentId: docId, populate: ASG_POP });
    return a ? (await withMoney([a]))[0] : null;
  }
  async function roleOn(user, a) {
    if (a.profile?.user?.id === user.id) return 'creator';
    if (await can(user, a.brand?.documentId, 'campaign.read')) return 'hiring';
    return null;
  }
  async function assignmentAccess(user, docId, need, perm) {
    const a = await loadAssignment(docId);
    const role = a ? await roleOn(user, a) : null;
    if (!a || !role) notFound('Assignment not found');
    if (need && role !== need) forbidden(need === 'creator' ? 'Only the assigned creator can do this' : 'Only the hiring team can do this');
    if (perm && role === 'hiring' && !(await can(user, a.brand.documentId, perm))) forbidden();
    return { a, role };
  }
  /** Locks the assignment, loads it fresh, lets `fn` change it in memory, then saves it once. */
  async function withAssignment(user, docId, { need, perm, lockCampaign } = {}, fn) {
    const first = await assignmentAccess(user, docId, need, perm);
    return tx([lockCampaign ? `campaign:${first.a.campaign.documentId}` : null, `assignment:${docId}`], async () => {
      const { a, role } = await assignmentAccess(user, docId, need, perm);
      const seen = a.events.length;
      const data = (await fn(a, role)) ?? {};
      await docs(ASG).update({ documentId: docId, data: { deliverables: a.deliverables, amendments: a.amendments, events: a.events, ...data, version: n(a.version) + 1 } });
      for (const ev of a.events.slice(seen)) await timelineFact(a, ev, user);
      return role;
    });
  }
  const closedAsg = (a) => !!(a.completedAt || a.cancelledAt);
  /**
   * Assignment timeline entry → canonical domain fact (ids only; never comments, amounts or
   * addresses). Disputes are emitted by the dispute row itself (platform producers), so not here.
   */
  async function timelineFact(a, ev, user) {
    const p = ev.params ?? {};
    const base = { aggregateType: 'campaign_assignment', aggregateId: a.documentId, aggregateVersion: n(a.version) + 1, actorUserId: user?.id, brandId: a.brand?.documentId };
    const asg = { assignmentId: a.documentId };
    const deliverable = (type) => {
      const d = a.deliverables.find((x) => x.ordinal === p.n);
      if (!d) return null;
      const rev = d.revisions?.length ? d.revisions[d.revisions.length - 1] : null;
      return { ...base, type, data: { ...asg, deliverableId: d.id, revisionId: `${d.id}.r${rev?.revisionNumber ?? p.rev ?? 0}`, ordinal: d.ordinal } };
    };
    const lastAmendment = () => a.amendments?.[a.amendments.length - 1];
    let input = null;
    switch (ev.type) {
      case 'address_shared': input = { ...base, type: 'campaign.shipping.changed', data: { ...asg, state: 'ADDRESS_SHARED' } }; break;
      case 'shipped': input = { ...base, type: 'campaign.shipping.changed', data: { ...asg, state: 'SHIPPED' } }; break;
      case 'received': input = { ...base, type: 'campaign.shipping.changed', data: { ...asg, state: 'RECEIVED' } }; break;
      case 'draft_submitted': input = deliverable('campaign.deliverable.submitted'); break;
      case 'posted': input = deliverable('campaign.deliverable.submitted'); if (input) input.data.revisionId = `${input.data.deliverableId}.post`; break;
      case 'revision_requested': input = deliverable('campaign.deliverable.revision_requested'); break;
      case 'draft_approved': input = deliverable('campaign.deliverable.approved'); break;
      case 'delivery_accepted': input = deliverable('campaign.deliverable.accepted'); break;
      case 'payment_reported': case 'payment_confirmed': case 'payment_disputed': {
        const paymentId = a.factRef?.paymentId;
        const type = { payment_reported: 'campaign.payment.submitted', payment_confirmed: 'campaign.payment.confirmed', payment_disputed: 'campaign.payment.disputed' }[ev.type];
        if (paymentId) input = { ...base, type, data: { ...asg, paymentId } };
        break;
      }
      case 'amendment_proposed': { const m = lastAmendment(); if (m) input = { ...base, type: 'campaign.amendment.requested', data: { ...asg, amendmentId: m.id } }; break; }
      default:
        if (ev.type.startsWith('amendment_') && a.factRef?.amendmentId) {
          const m = a.amendments.find((x) => x.id === a.factRef.amendmentId);
          if (m) input = { ...base, type: 'campaign.amendment.decided', data: { ...asg, amendmentId: m.id, decision: m.status } };
        }
    }
    if (input) await fact(input);
  }
  /** Adds a timeline entry to `a.events` (saved with the assignment). */
  function pushEvent(a, actor, type, user, params, comment) {
    const actorName = actor === 'system' ? 'Plannity' : actor === 'creator' ? a.profile?.displayName ?? '—' : brandInfo(a.brand).name;
    a.events.push({ id: `${a.documentId}.e${a.events.length + 1}`, at: nowISO(), actor, actorUserId: user?.id ?? null, actorName, type, ...(params ? { params } : {}), ...(comment ? { comment } : {}) });
  }
  function summaryOf(a, role) {
    const t = today();
    const open = a.deliverables.filter((d) => d.state !== 'ACCEPTED').map((d) => d.dueDate).sort();
    return {
      id: a.documentId, campaignId: a.campaign?.documentId, campaignTitle: a.terms?.title ?? '—', brandName: brandInfo(a.brand).name, brandColor: brandInfo(a.brand).color, brandLogoUrl: brandInfo(a.brand).logoUrl,
      creatorName: a.profile?.displayName ?? '—', creatorAvatarUrl: a.profile?.avatarUrl ?? null, role,
      workState: R.deriveWorkState(a), paymentState: paymentStateOf(a),
      grossSatang: a.grossSatang, netDueSatang: a.netDueSatang, paidNetSatang: R.paymentTotals(a.payments).confirmed, giftValueSatang: a.giftValueSatang ?? 0,
      nextDueDate: closedAsg(a) ? null : (open[0] ?? a.paymentDueDate ?? null),
      overdue: !closedAsg(a) && a.deliverables.some((d) => R.isDeliverableOverdue(d, t)), openDispute: a.disputes.some(isOpenDispute),
      deliverablesDone: a.deliverables.filter((d) => d.state === 'ACCEPTED').length, deliverablesTotal: a.deliverables.length,
    };
  }
  /** id → { name, avatarUrl } for the people in a timeline (one query). */
  async function peopleOf(ids) {
    const uniq = [...new Set(ids.filter(Boolean))];
    if (!uniq.length) return new Map();
    const rows = await strapi.db.query(USER).findMany({ where: { id: { $in: uniq } }, select: ['id', 'name', 'username', 'avatarUrl'] });
    return new Map(rows.map((u) => [u.id, { name: u.name || u.username || null, avatarUrl: u.avatarUrl ?? null }]));
  }
  async function assignmentView(a, role, user) {
    const t = today();
    const people = await peopleOf(a.events.map((e) => e.actorUserId));
    // Delivery address: the creator, and the hiring side only while the parcel is on its way.
    const showAddress = role === 'creator' || ['ADDRESS_SHARED', 'SHIPPED'].includes(a.shippingState);
    return {
      ...summaryOf(a, role), brandId: a.brand?.documentId, terms: a.terms, withholdingSatang: a.withholdingSatang,
      shipping: { state: a.shippingState, carrier: a.shippingCarrier ?? '', tracking: a.shippingTracking ?? '', address: showAddress ? a.shippingAddress ?? null : null, shippedAt: a.shippedAt ?? null, receivedAt: a.receivedAt ?? null },
      deliverables: a.deliverables.map((d) => ({ ...d, revisions: arr(d.revisions), evidence: d.evidence ?? null, acceptedAt: d.acceptedAt ?? null, overdue: !closedAsg(a) && R.isDeliverableOverdue(d, t) })),
      payments: a.payments.map((p) => ({ id: p.documentId, amountSatang: p.amountSatang, transferDate: p.transferDate, maskedReference: p.maskedReference ?? '', note: p.note ?? '', status: p.status, submittedByName: p.submittedByName ?? '', createdAt: p.createdAt, respondedAt: p.respondedAt ?? null, responseNote: p.responseNote ?? '' })),
      paymentDueDate: a.paymentDueDate ?? null, deliveryAcceptedAt: a.deliveryAcceptedAt ?? null, completedAt: a.completedAt ?? null, cancelledAt: a.cancelledAt ?? null,
      amendments: a.amendments.map(({ proposerId: _p, ...m }) => m),
      // Dispute details are private to the two parties (and staff).
      disputes: a.disputes.map((d) => ({ id: d.documentId, openedBy: d.openedBy, reason: d.reason, details: d.details ?? '', status: d.status, outcome: d.outcome ?? null, createdAt: d.createdAt })),
      // The photo is the person's current one; creators fall back to their profile photo.
      events: [...a.events].reverse().map(({ actorUserId, ...e }) => {
        const p = people.get(actorUserId);
        return { ...e, actorPersonName: e.actor === 'hiring' ? p?.name ?? null : null, actorAvatarUrl: p?.avatarUrl ?? (e.actor === 'creator' ? a.profile?.avatarUrl ?? null : null) };
      }),
      creator: card(a.profile),
      caps: { review: role === 'hiring' && (await can(user, a.brand?.documentId, 'campaign.review')), payment: role === 'hiring' && (await can(user, a.brand?.documentId, 'campaign.payment_report')) },
      version: a.version,
    };
  }
  async function reload(docId, role, user) { return assignmentView(await loadAssignment(docId), role, user); }
  /** Completed only when delivery is accepted, cash is settled (or none) and no case is open. */
  async function maybeComplete(docId) {
    const done = await tx([`assignment:${docId}`], async () => {
      const a = await loadAssignment(docId);
      if (!a || closedAsg(a) || a.disputes.some(isOpenDispute) || !a.deliveryAcceptedAt || !settledState(paymentStateOf(a))) return null;
      pushEvent(a, 'system', 'completed');
      await docs(ASG).update({ documentId: docId, data: { completedAt: nowISO(), events: a.events, version: n(a.version) + 1 } });
      await fact({ type: 'campaign.assignment.completed', aggregateType: 'campaign_assignment', aggregateId: docId, aggregateVersion: n(a.version) + 1, brandId: a.brand?.documentId, data: { assignmentId: docId, campaignId: a.campaign?.documentId } });
      return a.campaign.documentId;
    });
    if (done) await maybeCompleteCampaign(done);
  }
  /** Child ids are `<assignmentId><sep><n>` (deliverables `.1`, change requests `.a1`). */
  function parentOf(id, sep) {
    const i = String(id).lastIndexOf(sep);
    if (i < 1) notFound();
    return String(id).slice(0, i);
  }
  function deliverableIn(a, deliverableId) {
    const d = a.deliverables.find((x) => x.id === deliverableId);
    if (!d) notFound('Deliverable not found');
    if (closedAsg(a)) transition('This assignment is closed');
    return d;
  }
  function checkLink(url, field = 'url') {
    const r = checkExternalUrl(url);
    if (!r.ok) err(400, r.code, 'Use an https link from Google Drive, Dropbox, TikTok, Instagram, Facebook or YouTube', { [field]: r.reason });
    return r.url;
  }

  async function createAssignment(app, c, user) {
    const terms = app.offerTerms;
    const asg = await docs(ASG).create({ data: {
      campaign: c.documentId, application: app.documentId, applicationKey: app.documentId, profile: app.profile.documentId, brand: c.brand.documentId,
      terms, grossSatang: app.offerGrossSatang, withholdingSatang: app.offerWithholdingSatang, netDueSatang: app.offerNetSatang, giftValueSatang: app.offerGiftValueSatang ?? 0,
      shippingState: terms.shippingRequired ? 'AWAITING_ADDRESS' : 'NOT_REQUIRED', deliverables: [], amendments: [], events: [], version: 1,
    } });
    const id = asg.documentId;
    let ordinal = 0;
    const deliverables = [];
    for (const s of terms.deliverables) for (let i = 0; i < s.quantity; i++) {
      ordinal++;
      deliverables.push({
        id: `${id}.${ordinal}`, specKey: s.key, platform: s.platform, format: s.format, ordinal, requiresPost: s.platform !== 'ugc', requiresDraft: s.requiresDraft,
        revisionLimit: s.revisionLimit, revisionsRequested: 0, state: 'NOT_STARTED', revisions: [], evidence: null, acceptedAt: null,
        dueDate: s.requiresDraft && terms.dates.draftDueDate && s.platform === 'ugc' ? terms.dates.draftDueDate : terms.dates.publishDueDate,
      });
    }
    const events = [{ id: `${id}.e1`, at: nowISO(), actor: 'creator', actorUserId: user.id, actorName: app.profile.displayName, type: 'offer_accepted' }];
    await docs(ASG).update({ documentId: id, data: { deliverables, events } });
    return asg;
  }

  // ------------------------------------------------------------ external jobs
  function jobView(j) {
    const payments = arr(j.payments);
    const net = j.grossSatang === null || j.grossSatang === undefined ? null : n(j.grossSatang) - n(j.withholdingSatang);
    return {
      id: j.documentId, clientName: j.clientName, title: j.title, platform: j.platform ?? null, source: j.source ?? 'OTHER', grossSatang: j.grossSatang ?? null,
      withholdingSatang: j.withholdingSatang ?? null, giftValueSatang: j.giftValueSatang ?? null, startDate: j.startDate ?? null, dueDate: j.dueDate ?? null,
      deliverables: j.deliverables ?? '', postUrl: j.postUrl ?? '', status: j.status ?? 'PLANNED', notes: j.notes ?? '', origin: 'EXTERNAL_SELF_REPORTED',
      netDueSatang: net, receivedSatang: R.sum(payments.map((p) => n(p.amountSatang))), payments, expenses: arr(j.expenses),
      deliveredAt: j.deliveredAt ?? null, archivedAt: j.archivedAt ?? null, createdAt: j.createdAt, updatedAt: j.updatedAt, version: j.version,
    };
  }
  async function jobAccess(user, docId) {
    const j = await docs(JOB).findFirst({ filters: { documentId: docId, user: { id: user.id } } });
    if (!j) notFound('Job not found');
    return j;
  }
  function cleanJob(i = {}) {
    const money = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
    const out = {
      clientName: R.str(i.clientName, 80), title: R.str(i.title, 120), platform: R.PLATFORMS.includes(i.platform) ? i.platform : null,
      source: R.EXTERNAL_SOURCES.includes(i.source) ? i.source : 'OTHER', grossSatang: money(i.grossSatang), withholdingSatang: money(i.withholdingSatang),
      giftValueSatang: money(i.giftValueSatang), startDate: R.isDate(i.startDate) ? i.startDate : null, dueDate: R.isDate(i.dueDate) ? i.dueDate : null,
      deliverables: R.str(i.deliverables, 300), postUrl: R.str(i.postUrl, 2048), status: R.JOB_STATUSES.includes(i.status) ? i.status : 'PLANNED', notes: R.str(i.notes, 2001),
    };
    const e = {};
    if (!out.clientName) e.clientName = 'required';
    if (!out.title) e.title = 'required';
    for (const k of ['grossSatang', 'withholdingSatang', 'giftValueSatang']) if (out[k] !== null && !R.isMoney(out[k])) e[k] = 'invalid_money';
    if ((out.withholdingSatang ?? 0) > (out.grossSatang ?? 0)) e.withholdingSatang = 'withholding_over';
    if (out.postUrl && !/^https:\/\//i.test(out.postUrl)) e.postUrl = 'https_only';
    if (out.notes.length > 2000) e.notes = 'too_long';
    if (Object.keys(e).length) invalid(e);
    return out;
  }

  /** Applies an accepted change request to `a` (in memory) and returns the field changes. */
  async function applyAmendment(a, m) {
    const to = m.to ?? {};
    if (m.kind === 'DEADLINE' && to.publishDueDate) {
      const old = a.terms.dates.publishDueDate;
      for (const d of a.deliverables) if (d.state !== 'ACCEPTED' && d.dueDate === old) d.dueDate = to.publishDueDate;
      return { terms: { ...a.terms, dates: { ...a.terms.dates, publishDueDate: to.publishDueDate } } };
    }
    if (m.kind === 'COMPENSATION' && to.grossSatang !== undefined) {
      if (to.grossSatang > a.grossSatang) {
        const c = await docs(CAMPAIGN).findOne({ documentId: a.campaign.documentId, fields: ['budgetSatang'] });
        const cap = await capacity(a.campaign.documentId);
        if (cap.reservedSatang + cap.committedSatang + to.grossSatang - a.grossSatang > c.budgetSatang) err(409, 'BUDGET_EXCEEDED', 'The new pay goes over the campaign budget');
      }
      return { grossSatang: to.grossSatang, netDueSatang: to.grossSatang - n(a.withholdingSatang) };
    }
    if (m.kind === 'CANCELLATION') {
      // The agreed settlement replaces the net obligation; payments recorded so far stay.
      return { cancelledAt: nowISO(), netDueSatang: n(to.settlementSatang), withholdingSatang: 0, paymentDueDate: R.addDays(today(), n(a.terms?.paymentTermDays)) };
    }
    return {};
  }

  const EMPTY_OVERVIEW = () => ({
    campaigns: { DRAFT: 0, RECRUITING: 0, ACTIVE: 0, COMPLETED: 0, PAUSED: 0, CANCELLED: 0 },
    money: { plannedSatang: 0, budgetSatang: 0, reservedSatang: 0, committedSatang: 0, paidNetSatang: 0, withholdingSatang: 0, remainingSatang: 0 },
    recruiting: { applicants: 0, offered: 0, accepted: 0, slotLimit: 0, fillRate: null },
    delivery: { assignments: 0, deliverablesApproved: 0, deliverablesTotal: 0, overdue: 0, delivered: 0, completed: 0, disputes: 0, outstandingSatang: 0 },
    creditsConsumed: 0, costPerAssetSatang: null,
  });

  // ============================================================ the API
  const api = {
    CampboardError,

    // ---------------------------------------------------------- account
    async prefs(user) {
      const row = await strapi.db.query(USER).findOne({ where: { id: user.id }, select: ['campboardPrefs'] });
      const p = row?.campboardPrefs ?? {};
      return { accountTypes: arr(p.accountTypes), primaryIntent: p.primaryIntent ?? null, activeView: p.activeView ?? 'hiring', onboardingSeenAt: p.onboardingSeenAt ?? null, marketplaceTermsVersion: p.marketplaceTermsVersion ?? null };
    },
    async updatePrefs(user, patch = {}) {
      return tx([`user:${user.id}`], async () => {
        const next = await api.prefs(user);
        if (Array.isArray(patch.accountTypes)) next.accountTypes = [...new Set(patch.accountTypes)].filter((x) => R.ACCOUNT_TYPES.includes(x));
        if (patch.primaryIntent !== undefined) next.primaryIntent = R.ACCOUNT_TYPES.includes(patch.primaryIntent) ? patch.primaryIntent : null;
        if (patch.activeView !== undefined) next.activeView = patch.activeView === 'creator' ? 'creator' : 'hiring';
        if (patch.onboardingSeenAt !== undefined) next.onboardingSeenAt = patch.onboardingSeenAt ? nowISO() : null;
        if (next.primaryIntent && !next.accountTypes.includes(next.primaryIntent)) next.primaryIntent = next.accountTypes[0] ?? null;
        // Creator view needs creator mode; turning it off is only a view change (records are kept).
        if (next.activeView === 'creator' && !next.accountTypes.includes('creator')) next.activeView = 'hiring';
        await strapi.db.query(USER).update({ where: { id: user.id }, data: { campboardPrefs: next } });
        return next;
      });
    },

    // ---------------------------------------------------------- creator profile & verification
    async creatorMe(user) {
      const p = await profileOf(user.id);
      return p ? profileView(p) : null;
    },
    async creatorSave(user, input = {}) {
      const data = {
        displayName: R.str(input.displayName, 61), bio: R.str(input.bio, 601),
        categories: [...new Set(arr(input.categories))].filter((c) => R.CATEGORIES.includes(c)),
        languages: [...new Set(arr(input.languages))].filter((l) => /^[a-z]{2}$/.test(l)).slice(0, 6),
        region: R.REGIONS.includes(input.region) ? input.region : null,
        portfolioLinks: arr(input.portfolioLinks).map((l) => String(l).trim()).filter(Boolean),
        rateFromSatang: input.rateFromSatang === null || input.rateFromSatang === undefined ? null : Number(input.rateFromSatang),
        visibility: input.visibility === 'HIDDEN' ? 'HIDDEN' : 'MARKETPLACE', availability: ['AVAILABLE', 'LIMITED', 'UNAVAILABLE'].includes(input.availability) ? input.availability : 'AVAILABLE',
        ageConfirmed: input.ageConfirmed === true,
      };
      const e = {};
      if (!data.displayName) e.displayName = 'required';
      if (data.displayName.length > 60) e.displayName = 'too_long';
      if (data.bio.length > 600) e.bio = 'too_long';
      if (!data.categories.length) e.categories = 'pick_one';
      if (data.categories.length > 5) e.categories = 'too_many';
      if (data.portfolioLinks.length > 6) e.portfolioLinks = 'too_many';
      if (data.portfolioLinks.some((l) => !/^https:\/\/\S+$/i.test(l) || l.length > 500)) e.portfolioLinks = 'https_only';
      if (data.rateFromSatang !== null && !R.isMoney(data.rateFromSatang)) e.rateFrom = 'invalid_money';
      if (Object.keys(e).length) invalid(e);
      return tx([`user:${user.id}`], async () => {
        let p = await profileOf(user.id);
        if (!p) p = await docs(PROFILE).create({ data: { ...data, user: user.id, userKey: String(user.id), status: 'DRAFT', identityStatus: 'NOT_STARTED' }, populate: PROFILE_POP });
        else p = await docs(PROFILE).update({ documentId: p.documentId, data, populate: PROFILE_POP });
        if (p.status === 'DRAFT' && p.termsAcceptedAt && p.ageConfirmed) p = await docs(PROFILE).update({ documentId: p.documentId, data: { status: 'ACTIVE' }, populate: PROFILE_POP });
        return profileView(p);
      });
    },
    async creatorAcceptTerms(user) {
      const p = await requireProfile(user);
      const out = await docs(PROFILE).update({ documentId: p.documentId, data: { termsAcceptedAt: nowISO(), ...(p.status === 'DRAFT' && p.ageConfirmed ? { status: 'ACTIVE' } : {}) }, populate: PROFILE_POP });
      const prefs = await api.prefs(user);
      await strapi.db.query(USER).update({ where: { id: user.id }, data: { campboardPrefs: { ...prefs, marketplaceTermsVersion: R.CONFIG.termsVersion } } });
      return profileView(out);
    },
    async creatorAddSocial(user, input = {}) {
      const p = await requireProfile(user);
      const platform = R.SOCIAL_PLATFORMS.includes(input.platform) ? input.platform : null;
      const handle = String(input.handle ?? '').trim().replace(/^@/, '').toLowerCase();
      if (!platform) invalid({ platform: 'invalid' });
      if (!/^[a-z0-9._]{2,30}$/.test(handle)) invalid({ handle: 'handle' }, 'Check the handle');
      const followers = input.followers === null || input.followers === undefined || input.followers === '' ? null : Number(input.followers);
      if (followers !== null && (!Number.isInteger(followers) || followers < 0)) invalid({ followers: 'invalid' });
      if (arr(p.socials).some((s) => s.platform === platform && s.handle === handle)) err(409, 'CONFLICT', 'This account is already on your profile');
      // One verified owner per account: a second claim goes to support, it never silently wins.
      if (await docs(SOCIAL).findFirst({ filters: { verifiedKey: `${platform}:${handle}` }, fields: ['id'] })) err(409, 'CONFLICT', 'Another creator has verified this account. Contact support if it is yours.');
      const base = { tiktok: 'https://www.tiktok.com/@', instagram: 'https://www.instagram.com/', facebook: 'https://www.facebook.com/', youtube: 'https://www.youtube.com/@' };
      await docs(SOCIAL).create({ data: { profile: p.documentId, platform, handle, profileUrl: `${base[platform]}${handle}`, ownership: 'UNVERIFIED', followers, metricOrigin: 'USER_REPORTED', metricAsOf: followers === null ? null : nowISO() } });
      return profileView(await profileOf(user.id));
    },
    async creatorRemoveSocial(user, socialId) {
      const p = await requireProfile(user);
      const s = arr(p.socials).find((x) => x.documentId === socialId) ?? notFound('Account not found');
      await docs(SOCIAL).delete({ documentId: s.documentId });
      return profileView(await profileOf(user.id));
    },
    async creatorStartChallenge(user, socialId) {
      const p = await requireProfile(user);
      const s = arr(p.socials).find((x) => x.documentId === socialId) ?? notFound('Account not found');
      if (s.ownership === 'VERIFIED') transition('Already verified');
      // Rate limit: a handful of codes per hour (spec §15).
      const withinHour = s.challengeExpiresAt && new Date(s.challengeExpiresAt).getTime() - 23 * 3600_000 > Date.now();
      if (withinHour && n(s.challengeCount) >= R.CONFIG.challengesPerHour) err(429, 'RATE_LIMITED', 'Too many codes. Try again in an hour.');
      await docs(SOCIAL).update({ documentId: s.documentId, data: { challengeCode: `PLN-${crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase()}`, challengeExpiresAt: hoursFromNow(24), challengeCount: withinHour ? n(s.challengeCount) + 1 : 1, ownership: 'CHALLENGE_PENDING' } });
      return profileView(await profileOf(user.id));
    },
    async creatorSubmitChallenge(user, socialId) {
      const p = await requireProfile(user);
      const s = arr(p.socials).find((x) => x.documentId === socialId) ?? notFound('Account not found');
      if (s.ownership !== 'CHALLENGE_PENDING' || !s.challengeExpiresAt) transition('Start the check first');
      if (new Date(s.challengeExpiresAt) < new Date()) {
        await docs(SOCIAL).update({ documentId: s.documentId, data: { ownership: 'UNVERIFIED', challengeCode: null } });
        transition('The code expired. Start again.');
      }
      // Staff open the public profile, see the code, then set ownership = VERIFIED in the admin.
      await docs(SOCIAL).update({ documentId: s.documentId, data: { ownership: 'PENDING_REVIEW' } });
      return profileView(await profileOf(user.id));
    },
    async creatorRequestIdentity(user) {
      const p = await requireProfile(user);
      const st = identityStatus(p);
      if (st === 'VERIFIED' || st === 'PENDING') transition('Already in progress');
      return profileView(await docs(PROFILE).update({ documentId: p.documentId, data: { identityStatus: 'PENDING', identityMethod: 'MANUAL_REVIEW', identityReasonCode: null }, populate: PROFILE_POP }));
    },

    async brandVerification(user, brandId) {
      if (!(await roleIn(user, brandId))) notFound('Brand not found');
      return verifOfBrand(await docs(BRAND).findOne({ documentId: brandId, ...BRAND_POP }));
    },
    async requestBrandVerification(user, brandId) {
      if (!(await roleIn(user, brandId))) notFound('Brand not found');
      if (!(await can(user, brandId, 'campaign.payment_report'))) forbidden('Owners and admins request verification');
      return tx([`brand:${brandId}`], async () => {
        const v = verifOfBrand(await docs(BRAND).findOne({ documentId: brandId, ...BRAND_POP }));
        if (v.status === 'VERIFIED' || v.status === 'PENDING') return v;
        const requestedAt = nowISO();
        await docs(BRAND).update({ documentId: brandId, data: { campboardVerification: 'PENDING', campboardVerificationRequestedAt: requestedAt } });
        strapi.log.info(`[campboard] brand ${brandId} asked for verification`);
        return { status: 'PENDING', requestedAt };
      });
    },

    // ---------------------------------------------------------- marketplace
    async board(user, q = {}) {
      await sweep();
      const all = await many(CAMPAIGN, { lifecycle: { $in: ['RECRUITING', 'ACTIVE'] }, recruitmentState: 'OPEN', closesOn: { $gte: today() }, brand: { archivedAt: { $null: true } }, $or: [{ moderationHidden: false }, { moderationHidden: { $null: true } }] }, { populate: CAMPAIGN_POP });
      const profile = await profileOf(user.id);
      let rows = await Promise.all(all.map((c) => marketView(c, user, profile)));
      const search = String(q.search ?? '').trim().toLowerCase().slice(0, 100);
      const minCash = Number(q.minCashSatang) || 0;
      rows = rows.filter((c) => (!search || `${c.title} ${c.brandName} ${c.description}`.toLowerCase().includes(search))
        && (!q.platform || q.platform === 'all' || c.platforms.includes(q.platform))
        && (!q.type || q.type === 'all' || c.type === q.type)
        && (!q.objective || q.objective === 'all' || c.objective === q.objective)
        && (!q.category || q.category === 'all' || c.category === q.category)
        && (!q.region || q.region === 'all' || !c.eligibility.region || c.eligibility.region === q.region || c.eligibility.region === 'nationwide')
        && (!minCash || (c.cashMaxPerCreatorSatang ?? c.cashPerCreatorSatang) >= minCash));
      const sort = ['closing', 'cash'].includes(q.sort) ? q.sort : 'newest';
      rows.sort((a, b) => (sort === 'closing' ? a.dates.applicationClosesAt.localeCompare(b.dates.applicationClosesAt) : sort === 'cash' ? (b.cashMaxPerCreatorSatang ?? b.cashPerCreatorSatang) - (a.cashMaxPerCreatorSatang ?? a.cashPerCreatorSatang) : String(b.publishedAt).localeCompare(String(a.publishedAt))) || a.id.localeCompare(b.id));
      const pageSize = Math.min(48, Math.max(1, Number(q.pageSize) || 12));
      const page = Math.max(1, Number(q.page) || 1);
      return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total: rows.length, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)) } };
    },
    async listing(user, id) {
      await sweep();
      const c = await loadCampaign(id);
      if (!c?.brand || c.lifecycle === 'DRAFT') notFound('This campaign is not open');
      const profile = await profileOf(user.id);
      const involved = profile && (await docs(APP).findFirst({ filters: { appKey: `${c.documentId}:${profile.documentId}` }, fields: ['id'] }));
      if (!isListedRow(c) && !involved && !(await roleIn(user, c.brand.documentId))) notFound('This campaign is not open');
      return marketView(c, user, profile, { withBrand: true });
    },
    /**
     * Public read (discovery spec §5): only a campaign the brand marked "anyone with the link",
     * while it is open. Everything else is the same 404 (private, invite-only, closed, draft).
     * The brief subset a signed-in creator sees on the board; no applicant, money or team data.
     */
    async publicListing(id) {
      await sweep();
      const c = await loadCampaign(String(id));
      if (!c?.brand || !c.publicLink || !isListedRow(c)) notFound('This campaign is not open');
      const br = briefOf(c);
      const cap = await capacity(c.documentId);
      return {
        id: c.documentId, brandName: brandInfo(c.brand).name, brandColor: brandInfo(c.brand).color, brandLogoUrl: brandInfo(c.brand).logoUrl, brandVerified: true,
        title: br.title, type: br.type, objective: br.objective, category: br.category, description: br.description, platforms: R.platformsOfBrief(br),
        deliverables: br.deliverables, eligibility: br.eligibility, cashPerCreatorSatang: br.cashPerCreatorSatang, cashMaxPerCreatorSatang: br.cashMaxPerCreatorSatang ?? null, giftValueSatang: br.giftValueSatang,
        giftDescription: br.giftDescription, shippingRequired: br.shippingRequired, paymentTermDays: br.paymentTermDays, rights: br.rights, disclosure: br.disclosure,
        permittedClaims: br.permittedClaims, withholdingNote: br.withholdingNote, dates: br.dates, slotLimit: c.slotLimit, selectionCriteria: br.selectionCriteria ?? [], checklist: br.checklist ?? [],
        slotsOpen: Math.max(0, c.slotLimit - cap.reserved - cap.committed), briefRevision: c.briefRevision, publishedAt: c.listedAt ?? c.createdAt,
        brand: await brandPublic(c.brand.documentId),
        // Growth spec §4: the stable /campaign/<slug> page supersedes /c/<id> (which redirects there).
        slug: c.publicSlug ?? null,
      };
    },
    async eligibility(user, id) {
      await sweep();
      const c = await loadCampaign(id);
      if (!c?.brand || c.lifecycle === 'DRAFT') notFound('This campaign is not open');
      return eligibilityFor(c, user, await profileOf(user.id));
    },

    // ---------------------------------------------------------- hiring: campaigns
    async campaigns(user, brandId) {
      await sweep();
      const roles = await rolesOf(user);
      const ids = [...roles.keys()].filter((b) => (!brandId || b === brandId) && roleCan(roles.get(b).role, 'campaign.read'));
      if (!ids.length) return [];
      const rows = await many(CAMPAIGN, { brand: { documentId: { $in: ids } } }, { populate: CAMPAIGN_POP, sort: 'updatedAt:desc' });
      return Promise.all(rows.filter((c) => !c.brand?.archivedAt).map((c) => campaignView(c, user)));
    },
    async campaign(user, id) {
      await sweep();
      return campaignView(await campaignAccess(user, id, 'campaign.read'), user);
    },
    /**
     * Template / industry / season / public-link fields of a draft (discovery spec §4.3, §5).
     * Verified server-side: the template must exist at that version, taxonomy slugs must be real,
     * and a template draft must confirm its example values (they never become terms silently).
     */
    async draftMeta(input = {}, { creating }) {
      const D = () => require('../../campboard-discovery/service').createDiscovery(strapi);
      const out = {};
      if (input.publicLink !== undefined) out.publicLink = input.publicLink === true;
      if (input.industryKey !== undefined) out.industryKey = input.industryKey ? ((await D().term('INDUSTRY', String(input.industryKey))) ? String(input.industryKey) : invalid({ industryKey: 'invalid' })) : null;
      if (input.seasonalTag !== undefined) out.seasonalTag = input.seasonalTag ? ((await D().term('SEASON', String(input.seasonalTag))) ? String(input.seasonalTag) : invalid({ seasonalTag: 'invalid' })) : null;
      if (creating && input.templateId) {
        const t = await D().templateAt(String(input.templateId), Number(input.templateVersion));
        if (!t) invalid({ templateId: 'stale' }, 'This template changed. Pick it again.');
        if (input.examplesConfirmed !== true) invalid({ examples: 'confirm' }, 'Confirm the example values from the template first');
        Object.assign(out, { templateId: t.documentId, templateVersion: t.version, claimsRequired: Boolean(t.defaults?.claimsRequired) });
      }
      if (out.industryKey) out.claimsRequired = Boolean(out.claimsRequired || (await D().term('INDUSTRY', out.industryKey))?.meta?.claimsRequired);
      return out;
    },
    async createDraft(user, input = {}) {
      const brandId = String(input.brandId ?? '');
      if (!(await roleIn(user, brandId))) notFound('Brand not found');
      if (!(await can(user, brandId, 'campaign.manage'))) forbidden();
      const brand = await docs(BRAND).findOne({ documentId: brandId, fields: ['archivedAt'] });
      if (!brand || brand.archivedAt) notFound('Brand not found');
      const draft = { brandId, slotLimit: Number(input.slotLimit), budgetSatang: Number(input.budgetSatang), brief: R.sanitizeBrief(input.brief) };
      const e = R.validateCampaignDraft(draft, today());
      if (Object.keys(e).length) invalid(e);
      let srcTitle = null;
      if (input.sourceContentId) {
        const src = await docs(CONTENT).findOne({ documentId: String(input.sourceContentId), fields: ['title'], populate: { brand: { fields: ['documentId'] } } });
        if (!src || src.brand?.documentId !== brandId || !(await can(user, brandId, 'content.read'))) invalid({ sourceContentId: 'same_brand' }, 'The post must belong to the same brand');
        srcTitle = src.title;
      }
      const brief = { ...draft.brief, createdAt: nowISO() };
      const meta = await api.draftMeta(input, { creating: true });
      const c = await docs(CAMPAIGN).create({ data: {
        title: brief.title, brand: brandId, author: user.id, sourceContent: input.sourceContentId || null, sourceContentTitle: srcTitle, lifecycle: 'DRAFT', recruitmentState: 'CLOSED',
        slotLimit: draft.slotLimit, budgetSatang: draft.budgetSatang, brief, briefRevision: 1, briefHistory: [], closesOn: brief.dates.applicationClosesAt, version: 1, ...meta,
      } });
      return campaignView(await loadCampaign(c.documentId), user);
    },
    async updateDraft(user, id, input = {}) {
      await campaignAccess(user, id, 'campaign.manage');
      return tx([`campaign:${id}`], async () => {
        const c = await loadCampaign(id);
        if (Number(input.version) !== c.version) err(409, 'VERSION_CONFLICT', 'Someone else changed this campaign');
        if (c.lifecycle === 'COMPLETED' || c.lifecycle === 'CANCELLED') transition('This campaign is closed');
        const live = c.lifecycle !== 'DRAFT';
        const draft = { brandId: c.brand.documentId, slotLimit: Number(input.slotLimit), budgetSatang: Number(input.budgetSatang), brief: R.sanitizeBrief(input.brief) };
        const e = R.validateCampaignDraft(draft, today(), { live });
        if (Object.keys(e).length) invalid(e);
        const cap = await capacity(id);
        if (draft.slotLimit < cap.reserved + cap.committed) err(409, 'CAPACITY_REACHED', 'Slots can’t go below offers and accepted creators', { slotLimit: 'below_used' });
        if (draft.budgetSatang < cap.reservedSatang + cap.committedSatang) err(409, 'BUDGET_EXCEEDED', 'Budget can’t go below offers and accepted pay', { budget: 'below_used' });
        const brief = { ...draft.brief, createdAt: nowISO() };
        // Live campaigns get a new revision (the old one moves to briefHistory, never edited).
        // Open applications keep the revision they applied to; accepted terms never change.
        const data = { title: brief.title, slotLimit: draft.slotLimit, budgetSatang: draft.budgetSatang, brief, closesOn: brief.dates.applicationClosesAt, version: c.version + 1, ...(await api.draftMeta(input, { creating: false })) };
        // A technical / chemical product keeps needing brand-approved claims once it is live.
        if (live && (data.claimsRequired ?? c.claimsRequired) && !brief.permittedClaims) invalid({ permittedClaims: 'required_technical' }, 'Add the claims your brand has approved');
        if (live) Object.assign(data, { briefRevision: c.briefRevision + 1, briefHistory: [...arr(c.briefHistory), { revisionNumber: c.briefRevision, brief: c.brief }] });
        await docs(CAMPAIGN).update({ documentId: id, data });
        return campaignView(await loadCampaign(id), user);
      });
    },
    async publishQuote(user, id) {
      const c = await campaignAccess(user, id, 'campaign.read');
      const payerIsMe = c.brand.owner?.id === user.id;
      const fee = R.CONFIG.publishCredits;
      return { feeCredits: fee, available: payerIsMe && fee > 0 ? n((await walletFor(strapi, user.id)).available) : 0, payerIsMe };
    },
    async publish(user, id, input = {}) {
      await sweep();
      const c0 = await campaignAccess(user, id, 'campaign.read');
      const ownerId = c0.brand.owner?.id;
      const fee = R.CONFIG.publishCredits;
      const key = String(input.idempotencyKey ?? '').slice(0, 100);
      if (!key) invalid({ idempotencyKey: 'required' });
      return tx([`campaign:${id}`, `wallet:${ownerId}`], async () => {
        const c = await loadCampaign(id);
        // Replays of the same request return the original result (no second charge).
        if (c.publishKey && c.publishKey === key) return campaignView(c, user);
        if (c.lifecycle !== 'DRAFT') transition('Already published');
        // Free publishing: anyone who can manage the brand's campaigns may post. A paid fee stays owner-only (it spends their credits).
        if (fee > 0) { if (ownerId !== user.id || (await roleIn(user, c.brand.documentId)) !== 'owner') forbidden('Only the brand’s billing owner can publish (it uses their credits)'); }
        else if (!(await can(user, c.brand.documentId, 'campaign.manage'))) forbidden('You can’t publish this brand’s campaigns');
        if ((await brandFeatures(strapi, c.brand.documentId)).locked) forbidden('This brand is locked until its plan is renewed');
        // Brand business verification is an optional trust badge, not a gate on posting (2026-12-16).
        // Externally sourced campaigns (growth spec §4): the real Agency's permission must be on record first.
        if (require('../../campboard-growth/rules').isSourcingBrand(c.brand.documentId)) {
          const src = await docs('api::campboard.campaign-source').findFirst({ filters: { campaignId: id }, fields: ['permissionStatus'] });
          if (src?.permissionStatus !== 'CONFIRMED') err(409, 'SOURCE_PERMISSION_REQUIRED', 'Record and confirm the Agency’s permission (Sourcing panel) before publishing', { source: 'confirm' });
        }
        if (Number(input.expectedVersion) !== c.version) err(409, 'VERSION_CONFLICT', 'The campaign changed. Review it again.');
        // The client acknowledges the fee it saw; if the price changed, never charge silently.
        if (Number(input.acknowledgedFeeCredits ?? 0) !== fee) err(409, 'CONFLICT', `The publish fee is now ${fee} credits`, { fee: String(fee) });
        const e = R.validateCampaignDraft({ slotLimit: c.slotLimit, budgetSatang: c.budgetSatang, brief: R.sanitizeBrief(c.brief) }, today());
        // Technical / chemical products: only brand-approved claims (discovery spec §4.2).
        if (c.claimsRequired && !R.str(c.brief?.permittedClaims, 600)) e.permittedClaims = 'required_technical';
        if (Object.keys(e).length) invalid(e);
        const since = new Date(Date.now() - 24 * 3600_000).toISOString();
        // Abuse guard per brand (no longer tied to credit debits, since publishing is free).
        if ((await docs(CAMPAIGN).count({ filters: { brand: { documentId: c.brand.documentId }, listedAt: { $gte: since } } })) >= R.CONFIG.publishesPerDay) err(429, 'RATE_LIMITED', 'Daily publishing limit reached. Try again tomorrow.');
        if (fee > 0) {
          // Charge exactly once per campaign (unique ledger operationKey), in the same transaction as the listing.
          // Eligible promotional credits (rewards) are used first, earliest expiry first, then purchased ones.
          try {
            await spendCredits(strapi, { userId: ownerId, amount: fee, operationKey: `campaign_publish:${id}`, refType: 'campaign', refId: id, sku: 'campaign_publish' });
          } catch (e) {
            if (e instanceof CreditError && e.code === 'INSUFFICIENT_CREDITS') err(409, 'INSUFFICIENT_CREDITS', 'Not enough credits');
            throw e;
          }
        }
        await docs(CAMPAIGN).update({ documentId: id, data: { lifecycle: 'RECRUITING', recruitmentState: 'OPEN', listedAt: nowISO(), feeCredits: fee, publishKey: key, version: c.version + 1 } });
        await fact({ type: 'campaign.published', aggregateType: 'campaign', aggregateId: id, aggregateVersion: c.version + 1, actorUserId: user.id, brandId: c.brand.documentId, data: { campaignId: id } });
        strapi.log.info(`[campboard] campaign ${id} published by user ${user.id} (${fee} credits)`);
        return campaignView(await loadCampaign(id), user);
      });
    },
    async recruitment(user, id, action) {
      await sweep();
      await campaignAccess(user, id, 'campaign.manage');
      return tx([`campaign:${id}`], async () => {
        const c = await loadCampaign(id);
        if (['DRAFT', 'COMPLETED', 'CANCELLED'].includes(c.lifecycle)) transition('Recruitment can’t change now');
        let state = c.recruitmentState;
        if (action === 'pause') { if (state !== 'OPEN') transition('Recruitment is not open'); state = 'PAUSED'; }
        else if (action === 'resume') {
          if (state === 'OPEN') transition('Already open');
          if ((c.closesOn ?? '') < today()) err(409, 'CAMPAIGN_CLOSED', 'Move the closing date first (edit the campaign)');
          const cap = await capacity(id);
          if (cap.reserved + cap.committed >= c.slotLimit) err(409, 'CAPACITY_REACHED', 'Every slot is taken');
          state = 'OPEN'; // reopening within the original scope is free
        } else if (action === 'close') {
          state = 'CLOSED';
          // Open applications are resolved explicitly; pending offers stay valid until they expire.
          for (const a of await many(APP, { campaign: { documentId: id }, status: { $in: ['APPLIED', 'SHORTLISTED'] } }, { fields: ['documentId', 'version'] })) {
            await docs(APP).update({ documentId: a.documentId, data: { status: 'REJECTED', version: n(a.version) + 1 } });
          }
        } else invalid({ action: 'invalid' });
        await docs(CAMPAIGN).update({ documentId: id, data: { recruitmentState: state, version: c.version + 1 } });
        if (state === 'CLOSED') await maybeCompleteCampaign(id);
        return campaignView(await loadCampaign(id), user);
      });
    },
    async cancel(user, id, reason) {
      await campaignAccess(user, id, 'campaign.manage');
      const why = R.str(reason, 500);
      if (!why) invalid({ reason: 'required' });
      return tx([`campaign:${id}`], async () => {
        const c = await loadCampaign(id);
        if (c.lifecycle === 'COMPLETED' || c.lifecycle === 'CANCELLED') transition('Already closed');
        // Accepted work is never silently abandoned: those need an agreed cancellation.
        if (await docs(ASG).findFirst({ filters: { campaign: { documentId: id }, completedAt: { $null: true }, cancelledAt: { $null: true } }, fields: ['id'] })) transition('Creators are already working. Agree a cancellation in each assignment first.');
        const affected = [];
        for (const a of await many(APP, { campaign: { documentId: id }, status: { $in: ['APPLIED', 'SHORTLISTED', 'OFFERED'] } }, { fields: ['documentId', 'version', 'offerStatus'], populate: { profile: { populate: { user: { fields: ['id'] } } } } })) {
          await docs(APP).update({ documentId: a.documentId, data: { status: 'REJECTED', ...(a.offerStatus === 'PENDING' ? closeOffer('REVOKED') : {}), version: n(a.version) + 1 } });
          if (a.profile?.user?.id) affected.push(String(a.profile.user.id));
        }
        await fact({ type: 'campaign.cancelled', aggregateType: 'campaign', aggregateId: id, aggregateVersion: c.version + 1, actorUserId: user.id, brandId: c.brand?.documentId, data: { campaignId: id, affectedUserIds: affected.slice(0, 500) } });
        // No automatic credit refund: reversals are a staff action (spec §9).
        await docs(CAMPAIGN).update({ documentId: id, data: { lifecycle: 'CANCELLED', recruitmentState: 'CLOSED', cancelReason: why, version: c.version + 1 } });
        return campaignView(await loadCampaign(id), user);
      });
    },
    async duplicate(user, id) {
      const src = await campaignAccess(user, id, 'campaign.manage');
      const b = R.sanitizeBrief(src.brief);
      const close = R.addDays(today(), 7);
      b.title = `${b.title} (2)`.slice(0, 120);
      b.dates = { applicationClosesAt: close, draftDueDate: b.dates.draftDueDate ? R.addDays(close, 5) : null, publishDueDate: R.addDays(close, 12) };
      return api.createDraft(user, { brandId: src.brand.documentId, sourceContentId: src.sourceContent?.documentId ?? null, slotLimit: src.slotLimit, budgetSatang: src.budgetSatang, brief: b, industryKey: src.industryKey ?? null, seasonalTag: src.seasonalTag ?? null });
    },

    // ---------------------------------------------------------- applications & offers
    async applications(user, campaignId) {
      await sweep();
      await campaignAccess(user, campaignId, 'campaign.read');
      return (await many(APP, { campaign: { documentId: campaignId } }, { populate: APP_POP, sort: 'submittedAt:desc' })).map((a) => applicationView(a, user));
    },
    async myApplications(user) {
      await sweep();
      const p = await profileOf(user.id);
      if (!p) return [];
      return (await many(APP, { profile: { documentId: p.documentId } }, { populate: APP_POP, sort: 'submittedAt:desc' })).map((a) => applicationView(a, user));
    },
    async apply(user, campaignId, input = {}) {
      await sweep();
      const c = await loadCampaign(campaignId);
      if (!c?.brand || c.lifecycle === 'DRAFT') notFound('This campaign is not open');
      const profile = await profileOf(user.id);
      const el = await eligibilityFor(c, user, profile);
      const failed = el.checks.filter((x) => !x.ok).map((x) => x.key);
      if (failed.includes('applied')) err(409, 'ALREADY_APPLIED', 'You already applied to this campaign');
      if (failed.includes('ownBrand')) forbidden('You can’t apply to a campaign of a brand you work in');
      if (failed.includes('open')) err(409, 'CAMPAIGN_CLOSED', 'Applications are closed');
      if (failed.length) err(409, 'VERIFICATION_REQUIRED', 'Finish the steps on your creator profile first', Object.fromEntries(failed.map((k) => [k, 'required'])));
      if (Number(input.briefRevision) !== c.briefRevision) err(409, 'VERSION_CONFLICT', 'The brief changed. Read it again before applying.');
      if (Number(input.acknowledgedFeeCredits) !== el.feeCredits) err(409, 'CONFLICT', 'The application fee changed');
      const picked = arr(input.selectedSocialIds).map(String).filter((sid) => el.usableSocialIds.includes(sid));
      if (R.postingPlatforms(briefOf(c)).some((pl) => !arr(profile.socials).some((s) => picked.includes(s.documentId) && s.platform === pl))) invalid({ socials: 'pick_each' }, 'Pick a verified account for each platform');
      const pitch = String(input.pitch ?? '').trim();
      if (pitch.length > 1500) invalid({ pitch: 'too_long' });
      return tx([`campaign:${campaignId}`, `profile:${profile.documentId}`], async () => {
        const since = new Date(`${today()}T00:00:00+07:00`).toISOString();
        if ((await docs(APP).count({ filters: { profile: { documentId: profile.documentId }, submittedAt: { $gte: since } } })) >= R.CONFIG.applicationsPerDay) err(429, 'RATE_LIMITED', 'Daily application limit reached. Try again tomorrow.');
        if (await docs(APP).findFirst({ filters: { appKey: `${campaignId}:${profile.documentId}` }, fields: ['id'] })) err(409, 'ALREADY_APPLIED', 'You already applied to this campaign');
        const a = await docs(APP).create({ data: {
          campaign: campaignId, profile: profile.documentId, appKey: `${campaignId}:${profile.documentId}`, briefRevision: c.briefRevision, status: 'APPLIED',
          pitch, selectedSocialIds: picked, submittedAt: nowISO(), feeSnapshotCredits: el.feeCredits, offerHistory: [], version: 1,
        } });
        await fact({ type: 'campaign.application.created', aggregateType: 'campaign_application', aggregateId: a.documentId, aggregateVersion: 1, actorUserId: user.id, brandId: c.brand.documentId, data: { campaignId, applicationId: a.documentId } });
        return applicationView(await loadApp(a.documentId), user);
      });
    },
    async applicationAction(user, id, action, version) {
      await sweep();
      const { c, mine } = await applicationAccess(user, id);
      return tx([`campaign:${c.documentId}`, `application:${id}`], async () => {
        const { a } = await applicationAccess(user, id);
        if (Number(version) !== a.version) err(409, 'VERSION_CONFLICT', 'This application changed');
        const data = {};
        if (action === 'withdraw') {
          if (!mine) forbidden('Only the creator can withdraw');
          if (!['APPLIED', 'SHORTLISTED', 'OFFERED', 'OFFER_EXPIRED'].includes(a.status)) transition('Too late to withdraw. Use the assignment instead.');
          if (a.offerStatus === 'PENDING') Object.assign(data, closeOffer('DECLINED'));
          data.status = 'WITHDRAWN';
        } else {
          if (!(await can(user, c.brand.documentId, 'campaign.review'))) forbidden();
          if (action === 'shortlist') { if (a.status !== 'APPLIED') transition('Only new applications can be shortlisted'); data.status = 'SHORTLISTED'; }
          else if (action === 'reject') { if (!['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(a.status)) transition('Revoke the offer first'); data.status = 'REJECTED'; }
          else invalid({ action: 'invalid' });
        }
        await docs(APP).update({ documentId: id, data: { ...data, version: a.version + 1 } });
        const appData = { campaignId: c.documentId, applicationId: id };
        const meta = { aggregateType: 'campaign_application', aggregateId: id, aggregateVersion: a.version + 1, actorUserId: user.id, brandId: c.brand.documentId };
        if (data.status === 'WITHDRAWN') {
          await fact({ ...meta, type: 'campaign.application.withdrawn', data: appData });
          if (a.offerStatus === 'PENDING') await fact({ ...meta, type: 'campaign.offer.declined', data: { ...appData, offerId: offerIdOf(id, a.offerNumber) } });
        } else await fact({ ...meta, type: 'campaign.application.decided', data: { ...appData, status: data.status } });
        return applicationView(await loadApp(id), user);
      });
    },
    async sendOffer(user, applicationId, input = {}) {
      await sweep(true);
      const { c: c0 } = await applicationAccess(user, applicationId);
      if (!(await can(user, c0.brand.documentId, 'campaign.review'))) forbidden();
      const gross = Number(input.grossSatang);
      const wh = Number(input.withholdingSatang ?? 0);
      const hours = Number(input.expiresInHours ?? R.CONFIG.offerTtlHours);
      const message = String(input.message ?? '').trim();
      return tx([`campaign:${c0.documentId}`, `application:${applicationId}`], async () => {
        const { a, c } = await applicationAccess(user, applicationId);
        if (Number(input.version) !== a.version) err(409, 'VERSION_CONFLICT', 'This application changed');
        if (!['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(a.status)) transition('An offer can’t be sent now');
        if (['CANCELLED', 'COMPLETED', 'DRAFT'].includes(c.lifecycle)) err(409, 'CAMPAIGN_CLOSED', 'This campaign is closed');
        const brief = briefOf(c);
        const e = {};
        if (!R.isMoney(gross)) e.gross = 'invalid_money';
        if (!R.isMoney(wh) || wh > gross) e.withholding = 'withholding_over';
        if (!e.gross && gross === 0 && n(brief.giftValueSatang) === 0) e.gross = 'no_compensation';
        if (!Number.isInteger(hours) || hours < 1 || hours > 168) e.expires = 'expiry_range';
        if (message.length > 1000) e.message = 'too_long';
        if (Object.keys(e).length) invalid(e);
        // Re-check the creator is still eligible before selecting them.
        if (!a.profile || identityStatus(a.profile) !== 'VERIFIED' || a.profile.status !== 'ACTIVE') err(409, 'VERIFICATION_REQUIRED', 'This creator can’t be selected right now (verification changed)');
        // Quick apply (growth spec §5) deferred account checks to this point: every account they applied with must now be verified.
        if (a.quickApply) {
          const own = new Map(arr(a.profile.socials).map((x) => [x.documentId, x]));
          const picked = arr(a.selectedSocialIds);
          if (!picked.length || picked.some((sid) => own.get(sid)?.ownership !== 'VERIFIED')) err(409, 'VERIFICATION_REQUIRED', 'This creator applied with the quick form. They must verify their identity and the accounts they applied with before you can send an offer.', { socials: 'verify_first' });
        }
        const cap = await capacity(c.documentId);
        if (cap.reserved + cap.committed >= c.slotLimit) err(409, 'CAPACITY_REACHED', 'Every slot is reserved or filled');
        if (cap.reservedSatang + cap.committedSatang + gross > c.budgetSatang) err(409, 'BUDGET_EXCEEDED', 'This offer would go over the campaign budget');
        // A previous (expired/revoked) offer moves to offerHistory; the new one is an immutable snapshot.
        const history = a.offerStatus ? [...arr(a.offerHistory), offerView(a)] : arr(a.offerHistory);
        await docs(APP).update({ documentId: applicationId, data: {
          status: 'OFFERED', offerStatus: 'PENDING', offerGrossSatang: gross, offerWithholdingSatang: wh, offerNetSatang: gross - wh, offerGiftValueSatang: n(brief.giftValueSatang),
          offerMessage: message, offerExpiresAt: hoursFromNow(hours), offerCreatedAt: nowISO(), offerRespondedAt: null, offerNumber: n(a.offerNumber) + 1, offerTerms: brief,
          offerHistory: history, version: a.version + 1,
        } });
        await fact({ type: 'campaign.offer.created', aggregateType: 'campaign_application', aggregateId: applicationId, aggregateVersion: a.version + 1, actorUserId: user.id, brandId: c.brand.documentId, data: { offerId: offerIdOf(applicationId, n(a.offerNumber) + 1), applicationId, campaignId: c.documentId } });
        return applicationView(await loadApp(applicationId), user);
      });
    },
    async offerAction(user, applicationId, action) {
      await sweep();
      const { c: c0 } = await applicationAccess(user, applicationId);
      const out = await tx([`campaign:${c0.documentId}`, `application:${applicationId}`], async () => {
        const { a, c, mine } = await applicationAccess(user, applicationId);
        if (!a.offerStatus) notFound('No offer');
        if (action === 'revoke') {
          if (!(await can(user, c.brand.documentId, 'campaign.review'))) forbidden();
          if (a.offerStatus !== 'PENDING') transition('This offer is no longer pending');
          await docs(APP).update({ documentId: applicationId, data: { ...closeOffer('REVOKED'), status: 'SHORTLISTED', version: a.version + 1 } });
          await fact({ type: 'campaign.offer.revoked', aggregateType: 'campaign_application', aggregateId: applicationId, aggregateVersion: a.version + 1, actorUserId: user.id, brandId: c.brand.documentId, data: { offerId: offerIdOf(applicationId, a.offerNumber), applicationId, campaignId: c.documentId } });
        } else {
          if (!mine) forbidden('Only the applicant can answer an offer');
          // Evaluated now, not by a worker: an expired offer can never be accepted.
          if (a.offerStatus === 'EXPIRED' || (a.offerStatus === 'PENDING' && new Date(a.offerExpiresAt) <= new Date())) return { expired: true };
          if (a.offerStatus !== 'PENDING') transition('This offer is no longer pending');
          if (action === 'decline') {
            await docs(APP).update({ documentId: applicationId, data: { ...closeOffer('DECLINED'), status: 'WITHDRAWN', version: a.version + 1 } });
            await fact({ type: 'campaign.offer.declined', aggregateType: 'campaign_application', aggregateId: applicationId, aggregateVersion: a.version + 1, actorUserId: user.id, brandId: c.brand.documentId, data: { offerId: offerIdOf(applicationId, a.offerNumber), applicationId, campaignId: c.documentId } });
          } else if (action === 'accept') {
            if (c.lifecycle === 'CANCELLED') err(409, 'CAMPAIGN_CLOSED', 'This campaign was cancelled');
            const u = await userBrief(user.id);
            if (!u?.confirmed || identityStatus(a.profile) !== 'VERIFIED' || a.profile.status !== 'ACTIVE' || (await roleIn(user, c.brand.documentId))) err(409, 'VERIFICATION_REQUIRED', 'Your verification changed. Check your creator profile.');
            // The slot was reserved by this offer; acceptance converts it to committed in this transaction.
            const asg = await createAssignment(a, c, user);
            await docs(APP).update({ documentId: applicationId, data: { ...closeOffer('ACCEPTED'), status: 'ACCEPTED', assignmentId: asg.documentId, version: a.version + 1 } });
            // offer.accepted is the canonical notice; assignment.created is for chat (workroom) and stats.
            const meta = { aggregateType: 'campaign_application', aggregateId: applicationId, aggregateVersion: a.version + 1, actorUserId: user.id, brandId: c.brand.documentId };
            await fact({ ...meta, type: 'campaign.offer.accepted', data: { offerId: offerIdOf(applicationId, a.offerNumber), applicationId, campaignId: c.documentId, assignmentId: asg.documentId } });
            await fact({ ...meta, type: 'campaign.assignment.created', aggregateType: 'campaign_assignment', aggregateId: asg.documentId, aggregateVersion: 1, data: { assignmentId: asg.documentId, campaignId: c.documentId } });
            const data = { version: c.version + 1 };
            if (c.lifecycle === 'RECRUITING') data.lifecycle = 'ACTIVE';
            if ((await capacity(c.documentId)).committed >= c.slotLimit && c.recruitmentState === 'OPEN') data.recruitmentState = 'CLOSED';
            await docs(CAMPAIGN).update({ documentId: c.documentId, data });
          } else invalid({ action: 'invalid' });
        }
        return applicationView(await loadApp(applicationId), user);
      });
      // Expired: record it (slot released) and answer OFFER_EXPIRED — never accept it.
      if (out?.expired) { await expireOffers(); err(409, 'OFFER_EXPIRED', 'This offer has expired'); }
      return out;
    },

    // ---------------------------------------------------------- assignments
    async assignments(user, scope, brandId) {
      await sweep();
      let filters = null;
      if (scope === 'creator') {
        const p = await profileOf(user.id);
        if (p) filters = { profile: { documentId: p.documentId } };
      } else {
        const roles = await rolesOf(user);
        const ids = [...roles.keys()].filter((b) => (!brandId || b === brandId) && roleCan(roles.get(b).role, 'campaign.read'));
        if (ids.length) filters = { brand: { documentId: { $in: ids } } };
      }
      if (!filters) return [];
      const rows = await withMoney(await many(ASG, filters, { populate: ASG_POP, sort: 'createdAt:desc' }));
      return rows.map((a) => summaryOf(a, scope === 'creator' ? 'creator' : 'hiring'));
    },
    async assignment(user, id) {
      await sweep();
      const { a, role } = await assignmentAccess(user, id);
      return assignmentView(a, role, user);
    },
    async shipping(user, id, action, input = {}) {
      const role = await withAssignment(user, id, { need: action === 'ship' ? 'hiring' : 'creator', perm: 'campaign.review' }, (a, r) => {
        if (closedAsg(a)) transition('This assignment is closed');
        const s = a.shippingState;
        if (action === 'share_address') {
          if (s !== 'AWAITING_ADDRESS' && s !== 'ADDRESS_SHARED') transition('The product is already on its way');
          const address = String(input.address ?? '').trim();
          if (address.length < 10 || address.length > 500) invalid({ address: 'address' }, 'Add the full delivery address');
          pushEvent(a, r, 'address_shared', user);
          return { shippingAddress: address, shippingState: 'ADDRESS_SHARED' };
        }
        if (action === 'ship') {
          if (s !== 'ADDRESS_SHARED') transition('Waiting for the creator’s address');
          const carrier = R.str(input.carrier, 60);
          pushEvent(a, r, 'shipped', user, { carrier: carrier || '—' });
          return { shippingCarrier: carrier, shippingTracking: R.str(input.tracking, 80), shippingState: 'SHIPPED', shippedAt: nowISO() };
        }
        if (action === 'receive') {
          if (s !== 'SHIPPED') transition('Nothing has been shipped yet');
          pushEvent(a, r, 'received', user);
          return { shippingState: 'RECEIVED', receivedAt: nowISO() };
        }
        return invalid({ action: 'invalid' });
      });
      return reload(id, role, user);
    },
    async submitRevision(user, deliverableId, input = {}) {
      const asgId = parentOf(deliverableId, '.');
      const role = await withAssignment(user, asgId, { need: 'creator' }, (a, r) => {
        const d = deliverableIn(a, deliverableId);
        if (a.shippingState !== 'NOT_REQUIRED' && a.shippingState !== 'RECEIVED') transition('Confirm you received the product first');
        if (d.state !== 'NOT_STARTED' && d.state !== 'REVISION_REQUESTED') transition('This deliverable is waiting for review or already approved');
        const url = checkLink(input.url);
        const notes = String(input.notes ?? '').trim();
        if (notes.length > 1000) invalid({ notes: 'too_long' });
        d.revisions = [...arr(d.revisions), { revisionNumber: arr(d.revisions).length + 1, url, notes, submittedAt: nowISO(), review: null }];
        d.state = 'DRAFT_SUBMITTED';
        pushEvent(a, r, 'draft_submitted', user, { n: d.ordinal, rev: d.revisions.length });
      });
      return reload(asgId, role, user);
    },
    async review(user, deliverableId, action, notes) {
      const asgId = parentOf(deliverableId, '.');
      const role = await withAssignment(user, asgId, { need: 'hiring', perm: 'campaign.review' }, (a, r) => {
        const d = deliverableIn(a, deliverableId);
        if (d.state !== 'DRAFT_SUBMITTED') transition('Nothing to review');
        const text = String(notes ?? '').trim().slice(0, 1000);
        if (action === 'request_revision') {
          if (text.length < 5) invalid({ notes: 'required' }, 'Say what to change');
          if (d.revisionsRequested >= d.revisionLimit) transition(`The agreed ${d.revisionLimit} revision(s) are used. Approve, or agree more in an amendment.`);
          d.revisionsRequested++; d.state = 'REVISION_REQUESTED';
        } else if (action === 'approve') d.state = 'APPROVED';
        else invalid({ action: 'invalid' });
        d.revisions = arr(d.revisions).map((x) => ({ ...x }));
        d.revisions[d.revisions.length - 1].review = { action: action === 'approve' ? 'APPROVE' : 'REQUEST_REVISION', notes: text, reviewerName: displayName(user), at: nowISO() };
        pushEvent(a, r, action === 'approve' ? 'draft_approved' : 'revision_requested', user, { n: d.ordinal });
      });
      return reload(asgId, role, user);
    },
    async submitEvidence(user, deliverableId, input = {}) {
      const asgId = parentOf(deliverableId, '.');
      const role = await withAssignment(user, asgId, { need: 'creator' }, (a, r) => {
        const d = deliverableIn(a, deliverableId);
        if (!d.requiresPost) transition('This deliverable is not posted publicly');
        if (!(d.state === 'APPROVED' || (!d.requiresDraft && d.state === 'NOT_STARTED'))) transition('Post after the draft is approved');
        if (a.shippingState !== 'NOT_REQUIRED' && a.shippingState !== 'RECEIVED') transition('Confirm you received the product first');
        if (input.disclosureAcknowledged !== true) invalid({ disclosure: 'required' }, 'Confirm the sponsorship disclosure');
        if (!R.isDate(input.publishedAt) || input.publishedAt > today()) invalid({ publishedAt: 'invalid_date' });
        // Evidence is creator-reported; API confirmation needs an approved integration (spec §6).
        d.evidence = { url: checkLink(input.url), publishedAt: input.publishedAt, disclosureAcknowledged: true, verificationState: 'USER_REPORTED', submittedAt: nowISO() };
        d.state = 'POSTED';
        pushEvent(a, r, 'posted', user, { n: d.ordinal });
      });
      return reload(asgId, role, user);
    },
    async acceptDelivery(user, deliverableId) {
      const asgId = parentOf(deliverableId, '.');
      const role = await withAssignment(user, asgId, { need: 'hiring', perm: 'campaign.review' }, (a, r) => {
        const d = deliverableIn(a, deliverableId);
        if (!(d.requiresPost ? d.state === 'POSTED' : d.state === 'APPROVED')) transition(d.requiresPost ? 'Waiting for the post link' : 'Approve the delivery first');
        d.state = 'ACCEPTED'; d.acceptedAt = nowISO();
        pushEvent(a, r, 'delivery_accepted', user, { n: d.ordinal });
        if (!a.deliverables.every((x) => x.state === 'ACCEPTED')) return {};
        pushEvent(a, 'system', n(a.netDueSatang) > 0 ? 'all_delivered' : 'all_delivered_no_cash');
        return { deliveryAcceptedAt: nowISO(), paymentDueDate: R.addDays(today(), n(a.terms?.paymentTermDays)) };
      });
      await maybeComplete(asgId);
      return reload(asgId, role, user);
    },
    async reportPayment(user, assignmentId, input = {}) {
      const key = String(input.idempotencyKey ?? '').slice(0, 100);
      if (!key) invalid({ idempotencyKey: 'required' });
      const role = await withAssignment(user, assignmentId, { need: 'hiring', perm: 'campaign.payment_report' }, async (a, r) => {
        // Same key → same record (double-click, retry after a timeout).
        if (await docs(PAY).findFirst({ filters: { idempotencyKey: key }, fields: ['id'] })) return {};
        if (a.completedAt) transition('This assignment is complete');
        if (n(a.netDueSatang) <= 0) transition('No cash is due for this assignment');
        const amount = Number(input.amountSatang);
        if (!Number.isInteger(amount) || amount <= 0) invalid({ amount: 'invalid_money' }, 'Enter the amount transferred');
        if (amount > R.paymentHeadroom(n(a.netDueSatang), a.payments)) err(409, 'PAYMENT_AMOUNT_EXCEEDED', 'That is more than the remaining agreed amount', { amount: 'over' });
        if (!R.isDate(input.transferDate) || input.transferDate > today()) invalid({ transferDate: 'invalid_date' });
        const ref = String(input.maskedReference ?? '').trim();
        if (ref && !R.MASKED_REF.test(ref)) invalid({ reference: 'masked' }, 'Use only the last digits of the reference');
        const pay = await docs(PAY).create({ data: {
          assignment: assignmentId, amountSatang: amount, transferDate: input.transferDate, maskedReference: ref, note: R.str(input.note, 300), status: 'SUBMITTED',
          submittedBy: user.id, submittedByName: displayName(user).slice(0, 120), idempotencyKey: key,
        } });
        a.factRef = { paymentId: pay.documentId }; // in-memory only: names the payment in the domain fact
        pushEvent(a, r, 'payment_reported', user, { amount });
        return {};
      });
      return reload(assignmentId, role, user);
    },
    async paymentAction(user, paymentId, action, note) {
      const p0 = await docs(PAY).findOne({ documentId: paymentId, populate: { assignment: { fields: ['documentId'] } } });
      if (!p0?.assignment) notFound('Payment not found');
      const asgId = p0.assignment.documentId;
      const role = await withAssignment(user, asgId, { need: 'creator' }, async (a, r) => {
        const p = a.payments.find((x) => x.documentId === paymentId);
        if (p.status !== 'SUBMITTED') transition('Already answered');
        if (action !== 'confirm' && action !== 'dispute') invalid({ action: 'invalid' });
        const text = String(note ?? '').trim().slice(0, 300);
        if (action === 'dispute' && text.length < 5) invalid({ note: 'required' }, 'Say what is wrong');
        await docs(PAY).update({ documentId: paymentId, data: { status: action === 'confirm' ? 'CONFIRMED' : 'DISPUTED', respondedAt: nowISO(), responseNote: text } });
        a.factRef = { paymentId };
        pushEvent(a, r, action === 'confirm' ? 'payment_confirmed' : 'payment_disputed', user, { amount: p.amountSatang });
        return {};
      });
      await maybeComplete(asgId);
      return reload(asgId, role, user);
    },
    async proposeAmendment(user, assignmentId, input = {}) {
      const role = await withAssignment(user, assignmentId, { perm: 'campaign.review' }, (a, r) => {
        if (closedAsg(a)) transition('This assignment is closed');
        if (a.amendments.some((x) => x.status === 'PROPOSED')) transition('Answer the open change request first');
        const reason = String(input.reason ?? '').trim();
        if (reason.length < 5) invalid({ reason: 'required' }, 'Add a reason');
        if (!R.AMENDMENT_KINDS.includes(input.kind)) invalid({ kind: 'invalid' });
        const from = {}; const to = {};
        if (input.kind === 'DEADLINE') {
          if (!R.isDate(input.publishDueDate) || input.publishDueDate < today()) invalid({ publishDueDate: 'future_date' });
          from.publishDueDate = a.terms.dates.publishDueDate; to.publishDueDate = input.publishDueDate;
        }
        if (input.kind === 'COMPENSATION') {
          const g = Number(input.grossSatang);
          if (!R.isMoney(g) || g < n(a.withholdingSatang)) invalid({ grossSatang: 'invalid_money' });
          from.grossSatang = a.grossSatang; to.grossSatang = g;
        }
        if (input.kind === 'CANCELLATION') {
          const s = Number(input.settlementSatang);
          if (!R.isMoney(s) || s > n(a.netDueSatang)) invalid({ settlementSatang: 'range' }, 'Settlement must be between 0 and the net agreed pay');
          if (s < R.paymentTotals(a.payments).confirmed) invalid({ settlementSatang: 'below_paid' });
          from.grossSatang = a.grossSatang; to.settlementSatang = s;
        }
        a.amendments.push({ id: `${a.documentId}.a${a.amendments.length + 1}`, kind: input.kind, proposedBy: r, proposerId: user.id, reason: reason.slice(0, 500), from, to, status: 'PROPOSED', createdAt: nowISO(), respondedAt: null });
        pushEvent(a, r, 'amendment_proposed', user, { kind: input.kind });
      });
      return reload(assignmentId, role, user);
    },
    async amendmentAction(user, amendmentId, action) {
      const asgId = parentOf(amendmentId, '.a');
      let campaignDoc = null; let kind = null;
      const role = await withAssignment(user, asgId, { perm: 'campaign.review', lockCampaign: true }, async (a, r) => {
        const m = a.amendments.find((x) => x.id === amendmentId);
        if (!m) notFound('Change request not found');
        if (m.status !== 'PROPOSED') transition('Already answered');
        let changes = {};
        if (action === 'withdraw') { if (m.proposedBy !== r) forbidden('Only the proposer can withdraw'); m.status = 'WITHDRAWN'; }
        else if (action === 'accept' || action === 'decline') {
          if (m.proposedBy === r) forbidden('The other side answers this request');
          m.status = action === 'accept' ? 'ACCEPTED' : 'DECLINED';
          if (action === 'accept') changes = await applyAmendment(a, m);
        } else invalid({ action: 'invalid' });
        m.respondedAt = nowISO();
        a.factRef = { amendmentId: m.id };
        pushEvent(a, r, `amendment_${m.status.toLowerCase()}`, user, { kind: m.kind });
        campaignDoc = a.campaign.documentId; kind = m.kind;
        return changes;
      });
      if (kind === 'CANCELLATION') await maybeCompleteCampaign(campaignDoc);
      return reload(asgId, role, user);
    },
    async openDispute(user, assignmentId, input = {}) {
      const role = await withAssignment(user, assignmentId, { perm: 'campaign.review' }, async (a, r) => {
        if (a.disputes.some(isOpenDispute)) transition('A case is already open');
        if (!R.DISPUTE_REASONS.includes(input.reason)) invalid({ reason: 'invalid' });
        const details = String(input.details ?? '').trim();
        if (details.length < 10) invalid({ details: 'too_short' }, 'Describe what happened');
        await docs(DISPUTE).create({ data: { assignment: assignmentId, openedBy: r, opener: user.id, reason: input.reason, details: details.slice(0, 2000), status: 'OPEN' } });
        pushEvent(a, r, 'dispute_opened', user, { reason: input.reason });
        strapi.log.warn(`[campboard] dispute opened on assignment ${assignmentId} (${input.reason})`);
        return {};
      });
      return reload(assignmentId, role, user);
    },
    async comment(user, assignmentId, text) {
      const body = String(text ?? '').replace(/[<>]/g, '').trim();
      if (!body) invalid({ text: 'required' });
      if (body.length > 1000) invalid({ text: 'too_long' });
      const role = await withAssignment(user, assignmentId, {}, (a, r) => {
        const since = new Date(Date.now() - 60_000).toISOString();
        if (a.events.filter((e) => e.type === 'comment' && e.actorUserId === user.id && e.at > since).length >= 5) err(429, 'RATE_LIMITED', 'Slow down a little');
        pushEvent(a, r, 'comment', user, undefined, body);
      });
      return reload(assignmentId, role, user);
    },

    // ---------------------------------------------------------- creator workspace
    async externalJobs(user, includeArchived) {
      return (await many(JOB, { user: { id: user.id }, ...(includeArchived ? {} : { archivedAt: { $null: true } }) }, { sort: 'updatedAt:desc' })).map(jobView);
    },
    async externalJob(user, id) { return jobView(await jobAccess(user, id)); },
    async createExternalJob(user, input) {
      const data = cleanJob(input);
      const delivered = data.status === 'DELIVERED' || data.status === 'PAID';
      return jobView(await docs(JOB).create({ data: { ...data, user: user.id, payments: [], expenses: [], deliveredAt: delivered ? nowISO() : null, version: 1 } }));
    },
    async updateExternalJob(user, id, input = {}) {
      const j = await jobAccess(user, id);
      if (Number(input.version) !== j.version) err(409, 'VERSION_CONFLICT', 'This job changed');
      const data = cleanJob(input);
      if ((data.status === 'DELIVERED' || data.status === 'PAID') && !j.deliveredAt) data.deliveredAt = nowISO();
      return jobView(await docs(JOB).update({ documentId: id, data: { ...data, version: j.version + 1 } }));
    },
    async archiveExternalJob(user, id, archived) {
      const j = await jobAccess(user, id);
      return jobView(await docs(JOB).update({ documentId: id, data: { archivedAt: archived ? nowISO() : null, version: j.version + 1 } }));
    },
    async addExternalPayment(user, id, input = {}) {
      const j = await jobAccess(user, id);
      const amount = Number(input.amountSatang);
      if (!Number.isInteger(amount) || amount <= 0 || !R.isMoney(amount)) invalid({ amount: 'invalid_money' }, 'Enter the amount received');
      if (!R.isDate(input.receivedAt) || input.receivedAt > today()) invalid({ receivedAt: 'invalid_date' });
      const payments = [...arr(j.payments), { id: crypto.randomUUID(), amountSatang: amount, receivedAt: input.receivedAt, note: R.str(input.note, 300), createdAt: nowISO() }];
      const net = j.grossSatang === null || j.grossSatang === undefined ? null : n(j.grossSatang) - n(j.withholdingSatang);
      const status = net !== null && R.sum(payments.map((p) => p.amountSatang)) >= net && j.status === 'DELIVERED' ? 'PAID' : j.status;
      return jobView(await docs(JOB).update({ documentId: id, data: { payments, status, version: j.version + 1 } }));
    },
    async addExpense(user, id, input = {}) {
      const j = await jobAccess(user, id);
      const amount = Number(input.amountSatang);
      if (!Number.isInteger(amount) || amount <= 0 || !R.isMoney(amount)) invalid({ amount: 'invalid_money' }, 'Enter the amount');
      if (!R.isDate(input.incurredAt)) invalid({ incurredAt: 'invalid_date' });
      const expense = { id: crypto.randomUUID(), amountSatang: amount, category: R.EXPENSE_CATEGORIES.includes(input.category) ? input.category : 'OTHER', incurredAt: input.incurredAt, note: R.str(input.note, 300) };
      return jobView(await docs(JOB).update({ documentId: id, data: { expenses: [...arr(j.expenses), expense], version: j.version + 1 } }));
    },

    // ---------------------------------------------------------- dashboards
    async earnings(user, q = {}) {
      await sweep();
      if (!R.isDate(q.from) || !R.isDate(q.to) || q.to < q.from) invalid({ range: 'date_order' }, 'Check the dates');
      const source = ['marketplace', 'external'].includes(q.source) ? q.source : 'all';
      const inRange = (x) => x >= q.from && x <= q.to;
      const t = today();
      const p = await profileOf(user.id);
      const asg = p && source !== 'external' ? await withMoney(await many(ASG, { profile: { documentId: p.documentId } }, { populate: ASG_POP })) : [];
      const jobs = source !== 'marketplace' ? (await many(JOB, { user: { id: user.id }, archivedAt: { $null: true } })).map(jobView) : [];
      const history = [];
      for (const a of asg) for (const x of a.payments) if (x.status === 'CONFIRMED' && inRange(x.transferDate)) history.push({ date: x.transferDate, amountSatang: x.amountSatang, origin: 'MARKETPLACE_CONFIRMED', title: a.terms?.title ?? '—', counterparty: brandInfo(a.brand).name, link: `/app/assignments/${a.documentId}` });
      for (const j of jobs) for (const x of j.payments) if (inRange(x.receivedAt)) history.push({ date: x.receivedAt, amountSatang: x.amountSatang, origin: 'EXTERNAL_SELF_REPORTED', title: j.title, counterparty: j.clientName, link: `/app/creator/external-jobs/${j.id}` });
      history.sort((a, b) => b.date.localeCompare(a.date));
      const sumOrigin = (o) => R.sum(history.filter((h) => h.origin === o).map((h) => h.amountSatang));
      const mReceived = sumOrigin('MARKETPLACE_CONFIRMED');
      const eReceived = sumOrigin('EXTERNAL_SELF_REPORTED');
      let awaitingM = 0; let overdue = 0; let disputed = 0; let wip = 0;
      for (const a of asg) {
        const tot = R.paymentTotals(a.payments);
        const remaining = Math.max(0, n(a.netDueSatang) - tot.confirmed);
        if (a.deliveryAcceptedAt || a.cancelledAt) {
          if (a.disputes.some(isOpenDispute) || tot.disputed) { disputed += remaining; continue; }
          awaitingM += remaining;
          if (a.paymentDueDate && a.paymentDueDate < t) overdue += remaining;
        } else if (!a.completedAt) wip += remaining;
      }
      let awaitingE = 0;
      for (const j of jobs) {
        if (j.netDueSatang === null || j.status === 'CANCELLED' || j.status === 'PAID') continue;
        const remaining = Math.max(0, j.netDueSatang - j.receivedSatang);
        if (j.status === 'DELIVERED') { awaitingE += remaining; if (j.dueDate && j.dueDate < t) overdue += remaining; } else wip += remaining;
      }
      const agreedA = asg.filter((a) => inRange(String(a.createdAt).slice(0, 10)));
      const agreedJ = jobs.filter((j) => inRange((j.startDate ?? String(j.createdAt)).slice(0, 10)));
      const expenses = R.sum(jobs.flatMap((j) => j.expenses.filter((e) => inRange(e.incurredAt)).map((e) => e.amountSatang)));
      const apps = p ? await many(APP, { profile: { documentId: p.documentId } }, { fields: ['status', 'offerStatus', 'offerNetSatang'] }) : [];
      const pendingOffers = apps.filter((a) => a.offerStatus === 'PENDING');
      const months = [];
      for (let m = q.from.slice(0, 7); m <= q.to.slice(0, 7) && months.length < 36; m = R.addDays(`${m}-28`, 7).slice(0, 7)) months.push(m);
      const upcoming = [];
      for (const a of asg) {
        if (closedAsg(a)) continue;
        for (const d of a.deliverables) if (d.state !== 'ACCEPTED') upcoming.push({ date: d.dueDate, title: `${a.terms?.title ?? ''} · #${d.ordinal}`, kind: 'deliverable', link: `/app/assignments/${a.documentId}`, overdue: d.dueDate < t });
        if (a.deliveryAcceptedAt && a.paymentDueDate && !settledState(paymentStateOf(a))) upcoming.push({ date: a.paymentDueDate, title: a.terms?.title ?? '', kind: 'payment', link: `/app/assignments/${a.documentId}`, overdue: a.paymentDueDate < t });
      }
      for (const j of jobs) if (j.dueDate && (j.status === 'PLANNED' || j.status === 'IN_PROGRESS')) upcoming.push({ date: j.dueDate, title: j.title, kind: 'external', link: `/app/creator/external-jobs/${j.id}`, overdue: j.dueDate < t });
      upcoming.sort((a, b) => a.date.localeCompare(b.date));
      const received = mReceived + eReceived;
      const sumMonth = (m, origin) => R.sum(history.filter((h) => h.origin === origin && h.date.slice(0, 7) === m).map((h) => h.amountSatang));
      return {
        range: { from: q.from, to: q.to },
        received: { totalSatang: received, marketplaceSatang: mReceived, externalSatang: eReceived },
        awaiting: { totalSatang: awaitingM + awaitingE, overdueSatang: overdue, disputedSatang: disputed, marketplaceSatang: awaitingM, externalSatang: awaitingE },
        wipSatang: wip,
        grossAgreedSatang: R.sum(agreedA.map((a) => n(a.grossSatang))) + R.sum(agreedJ.map((j) => n(j.grossSatang))),
        withholdingSatang: R.sum(agreedA.map((a) => n(a.withholdingSatang))) + R.sum(agreedJ.map((j) => n(j.withholdingSatang))),
        expensesSatang: expenses, cashNetSatang: received - expenses,
        pipeline: { applications: apps.filter((a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED').length, offers: pendingOffers.length, offerValueSatang: R.sum(pendingOffers.map((o) => n(o.offerNetSatang))) },
        byMonth: months.map((m) => ({ month: m, marketplaceSatang: sumMonth(m, 'MARKETPLACE_CONFIRMED'), externalSatang: sumMonth(m, 'EXTERNAL_SELF_REPORTED') })),
        stages: [
          { key: 'applied', count: apps.filter((a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED').length },
          { key: 'offers', count: pendingOffers.length },
          { key: 'active', count: asg.filter((a) => !closedAsg(a) && !a.deliveryAcceptedAt).length },
          { key: 'awaitingPayment', count: asg.filter((a) => !a.completedAt && (a.deliveryAcceptedAt || a.cancelledAt) && !settledState(paymentStateOf(a))).length },
          { key: 'completed', count: asg.filter((a) => a.completedAt).length },
          { key: 'external', count: jobs.length },
        ],
        upcoming: upcoming.slice(0, 8), history: history.slice(0, 200),
      };
    },
    async overview(user, brandId) {
      await sweep();
      const roles = await rolesOf(user);
      const ids = [...roles.keys()].filter((b) => (!brandId || b === brandId) && roleCan(roles.get(b).role, 'campaign.read'));
      if (!ids.length) return EMPTY_OVERVIEW();
      const cs = await many(CAMPAIGN, { brand: { documentId: { $in: ids } } }, { populate: { brand: { fields: ['documentId'] } } });
      const live = cs.filter((c) => c.lifecycle !== 'DRAFT');
      const fin = live.filter((c) => roleCan(roles.get(c.brand.documentId)?.role, 'campaign.finance.read'));
      const caps = await Promise.all(fin.map((c) => capacity(c.documentId)));
      const asg = await withMoney(await many(ASG, { brand: { documentId: { $in: ids } } }, { populate: { campaign: { fields: ['documentId'] } } }));
      const finIds = new Set(fin.map((c) => c.documentId));
      const finAsg = asg.filter((a) => finIds.has(a.campaign?.documentId));
      const t = today();
      const counts = EMPTY_OVERVIEW().campaigns;
      for (const c of cs) counts[c.lifecycle]++;
      const apps = live.length ? await many(APP, { campaign: { documentId: { $in: live.map((c) => c.documentId) } } }, { fields: ['offerNumber'] }) : [];
      const accepted = R.sum(asg.map((a) => a.deliverables.filter((d) => d.state === 'ACCEPTED').length));
      const paid = R.sum(finAsg.map((a) => R.paymentTotals(a.payments).confirmed));
      const slotLimit = R.sum(live.filter((c) => c.lifecycle !== 'CANCELLED').map((c) => c.slotLimit));
      const planned = R.sum(fin.map((c) => c.budgetSatang));
      const reserved = R.sum(caps.map((x) => x.reservedSatang));
      const committed = R.sum(caps.map((x) => x.committedSatang));
      return {
        campaigns: counts,
        money: { plannedSatang: planned, budgetSatang: planned, reservedSatang: reserved, committedSatang: committed, paidNetSatang: paid, withholdingSatang: R.sum(finAsg.map((a) => n(a.withholdingSatang))), remainingSatang: planned - reserved - committed },
        recruiting: { applicants: apps.length, offered: apps.filter((a) => n(a.offerNumber) > 0).length, accepted: asg.length, slotLimit, fillRate: slotLimit ? asg.length / slotLimit : null },
        delivery: {
          assignments: asg.length, deliverablesApproved: accepted, deliverablesTotal: R.sum(asg.map((a) => a.deliverables.length)),
          overdue: asg.filter((a) => !closedAsg(a) && a.deliverables.some((d) => R.isDeliverableOverdue(d, t))).length,
          delivered: asg.filter((a) => a.deliveryAcceptedAt).length, completed: asg.filter((a) => a.completedAt).length, disputes: asg.filter((a) => a.disputes.some(isOpenDispute)).length,
          outstandingSatang: R.sum(finAsg.filter((a) => a.deliveryAcceptedAt || a.cancelledAt).map((a) => Math.max(0, n(a.netDueSatang) - R.paymentTotals(a.payments).confirmed))),
        },
        creditsConsumed: R.sum(live.map((c) => n(c.feeCredits))),
        // Settled cost basis only (confirmed payments) over accepted items; null = N/A.
        costPerAssetSatang: accepted && paid ? Math.round(paid / accepted) : null,
      };
    },
    async summary(user) {
      await sweep();
      const pref = await api.prefs(user);
      const roles = await rolesOf(user);
      const ids = [...roles.keys()].filter((b) => roleCan(roles.get(b).role, 'campaign.read'));
      const cs = ids.length ? await many(CAMPAIGN, { brand: { documentId: { $in: ids } } }, { fields: ['documentId', 'lifecycle', 'recruitmentState'] }) : [];
      const hiringAsg = ids.length ? await withMoney(await many(ASG, { brand: { documentId: { $in: ids } } })) : [];
      const p = await profileOf(user.id);
      const apps = p ? await many(APP, { profile: { documentId: p.documentId } }, { fields: ['status'] }) : [];
      const myAsg = p ? await withMoney(await many(ASG, { profile: { documentId: p.documentId } })) : [];
      const newApplicants = cs.length ? await docs(APP).count({ filters: { status: 'APPLIED', campaign: { documentId: { $in: cs.map((c) => c.documentId) } } } }) : 0;
      return {
        view: pref.accountTypes.includes('creator') ? pref.activeView : 'hiring',
        hiring: cs.length ? {
          recruiting: cs.filter((c) => c.recruitmentState === 'OPEN' && (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE')).length,
          toReview: hiringAsg.filter((a) => !a.completedAt && a.deliverables.some((d) => d.state === 'DRAFT_SUBMITTED' || d.state === 'POSTED')).length,
          awaitingPayment: hiringAsg.filter((a) => !a.completedAt && (a.deliveryAcceptedAt || a.cancelledAt) && !settledState(paymentStateOf(a))).length,
          applicants: newApplicants,
        } : null,
        creator: p ? {
          applied: apps.filter((a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED').length,
          offers: apps.filter((a) => a.status === 'OFFERED').length,
          active: myAsg.filter((a) => !closedAsg(a)).length,
          awaitingSatang: R.sum(myAsg.filter((a) => (a.deliveryAcceptedAt || a.cancelledAt) && !a.completedAt).map((a) => Math.max(0, n(a.netDueSatang) - R.paymentTotals(a.payments).confirmed))),
        } : null,
      };
    },

    sweep: () => sweep(true),
  };
  return api;
};

module.exports.CampboardError = CampboardError;
module.exports.cbLockId = cbLockId;
module.exports.UIDS = { PROFILE, SOCIAL, JOB, CAMPAIGN, APP, ASG, PAY, DISPUTE, BRAND };
