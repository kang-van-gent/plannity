'use strict';

/**
 * Unified review queue (01-super-admin-panel.md §4).
 *
 * A ReviewCase is only a pointer + work state. Each case type has an adapter that reads the
 * real subject (creator profile, social account, brand, campaign, dispute, payment order),
 * decides whether it still needs review, and applies a decision THROUGH the subject's own
 * fields/rules. Source change + case + decision + audit + outbox event commit together.
 *
 *  - Cases are upserted from events (verification.requested, campaign.reported, …) and by a
 *    paginated reconcile scan, unique per (caseType, subjectId, reviewCycle) → no duplicates.
 *  - Decisions carry expectedVersion (case) and sourceVersion (subject updatedAt): stale → 409.
 *  - Staff cannot decide a case about themselves (or their own brand / order).
 *  - A payment exception is never approved here: /admin/billing reconciles it via the
 *    canonical transfer-claim path.
 */
const crypto = require('node:crypto');
const { createEvent } = require('./outbox');

const CASE = 'api::platform.review-case';
const DECISION = 'api::platform.review-decision';
const AUDIT = 'api::platform.admin-audit';
const PROFILE = 'api::campboard.creator-profile';
const SOCIAL = 'api::campboard.creator-social-account';
const BRAND = 'api::brand.brand';
const CAMPAIGN = 'api::campboard.campaign';
const DISPUTE = 'api::campboard.campaign-dispute';
const ORDER = 'api::payment-order.payment-order';
const FEEDBACK = 'api::feedback.feedback';

const OPEN_STATES = ['OPEN', 'IN_REVIEW', 'NEEDS_INFORMATION', 'ESCALATED', 'PENDING_ACTION'];
const TERMINAL = ['RESOLVED', 'REJECTED', 'CLOSED'];
const LEASE_MINUTES = 30;

class ReviewError extends Error {
  constructor(status, code, message) { super(message); Object.assign(this, { status, code }); }
}
const err = (status, code, message) => { throw new ReviewError(status, code, message); };

const mask = (email) => {
  if (!email || !email.includes('@')) return null;
  const [a, d] = email.split('@');
  return `${a.slice(0, 2)}${'•'.repeat(Math.max(1, a.length - 2))}@${d}`;
};
/** Some accounts use their email as username: never show it raw. */
const safeName = (v) => (v && String(v).includes('@') ? mask(String(v)) : v ?? null);
const ver = (row) => (row?.updatedAt ? new Date(row.updatedAt).toISOString() : null);
const userSafe = (u) => (u ? { id: u.id, username: safeName(u.username), name: u.name ?? null, emailMasked: mask(u.email), avatarUrl: u.avatarUrl ?? null, blocked: Boolean(u.blocked) } : null);
const USER_FIELDS = ['id', 'username', 'name', 'email', 'avatarUrl', 'blocked'];

/** Case type adapters. `parties` = user ids who may not review this subject. */
const ADAPTERS = {
  IDENTITY: {
    subjectType: 'creator_identity',
    actions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'ESCALATE'],
    load: (s, id) => s.documents(PROFILE).findOne({ documentId: id, populate: { user: { fields: USER_FIELDS } } }),
    needsReview: (p) => p?.identityStatus === 'PENDING',
    parties: (p) => [p?.user?.id],
    meta: (p) => ({ subjectUserId: p.user?.id, title: p.displayName }),
    summary: (p) => ({ kind: 'Creator identity', displayName: p.displayName, status: p.identityStatus, method: p.identityMethod, profileStatus: p.status, region: p.region ?? null, user: userSafe(p.user), requestedAt: p.updatedAt }),
    evidence: (p) => ({ providerRef: p.identityProviderRef ?? null, reviewedBy: p.identityReviewedBy ?? null }),
    async apply(s, p, action, d) {
      const map = { APPROVE: 'VERIFIED', REJECT: 'REJECTED', REQUEST_CHANGES: 'REJECTED' };
      if (!map[action]) return null;
      await s.documents(PROFILE).update({ documentId: p.documentId, data: { identityStatus: map[action], identityReasonCode: action === 'APPROVE' ? null : d.reasonCode, identityReviewedBy: `staff:${d.actorUserId}` } });
      return { type: 'verification.decided', data: { verificationId: p.documentId, subjectType: 'creator_identity', subjectId: p.documentId, outcome: map[action], reasonCode: d.reasonCode }, userId: p.user?.id };
    },
    pending: (s, start) => s.documents(PROFILE).findMany({ filters: { identityStatus: 'PENDING' }, populate: { user: { fields: ['id'] } }, sort: 'id:asc', start, limit: 100 }),
  },
  SOCIAL: {
    subjectType: 'social_account',
    actions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'ESCALATE'],
    load: (s, id) => s.documents(SOCIAL).findOne({ documentId: id, populate: { profile: { fields: ['documentId', 'displayName'], populate: { user: { fields: USER_FIELDS } } } } }),
    needsReview: (x) => x?.ownership === 'PENDING_REVIEW',
    parties: (x) => [x?.profile?.user?.id],
    meta: (x) => ({ subjectUserId: x.profile?.user?.id, title: `${x.platform} @${x.handle}` }),
    // The challenge code and public profile URL are what staff compare; neither is a secret.
    summary: (x) => ({ kind: 'Social account ownership', platform: x.platform, handle: x.handle, profileUrl: x.profileUrl ?? null, challengeCode: x.challengeCode ?? null, ownership: x.ownership, followers: x.followers ?? null, creator: x.profile?.displayName ?? null, user: userSafe(x.profile?.user) }),
    evidence: () => ({}),
    async apply(s, x, action) {
      const map = { APPROVE: 'VERIFIED', REJECT: 'REJECTED', REQUEST_CHANGES: 'UNVERIFIED' };
      if (!map[action]) return null;
      await s.documents(SOCIAL).update({ documentId: x.documentId, data: { ownership: map[action], ...(action === 'APPROVE' ? { method: 'BIO_CHALLENGE', metricOrigin: 'MANUAL_REVIEWED' } : {}) } });
      return { type: 'verification.decided', data: { verificationId: x.documentId, subjectType: 'social_account', subjectId: x.documentId, outcome: map[action] }, userId: x.profile?.user?.id };
    },
    pending: (s, start) => s.documents(SOCIAL).findMany({ filters: { ownership: 'PENDING_REVIEW' }, populate: { profile: { populate: { user: { fields: ['id'] } } } }, sort: 'id:asc', start, limit: 100 }),
  },
  BUSINESS: {
    subjectType: 'brand_business',
    actions: ['APPROVE', 'REJECT', 'REQUEST_CHANGES', 'ESCALATE'],
    load: (s, id) => s.documents(BRAND).findOne({ documentId: id, populate: { owner: { fields: USER_FIELDS } } }),
    needsReview: (b) => b?.campboardVerification === 'PENDING',
    parties: (b) => [b?.owner?.id],
    meta: (b) => ({ subjectUserId: b.owner?.id, brandId: b.documentId, title: b.name }),
    summary: (b) => ({ kind: 'Brand business verification', name: b.name, status: b.campboardVerification, requestedAt: b.campboardVerificationRequestedAt ?? null, profile: b.profile ?? null, owner: userSafe(b.owner), archived: Boolean(b.archivedAt) }),
    evidence: (b) => ({ note: b.campboardVerificationNote ?? null }),
    async apply(s, b, action, d) {
      const map = { APPROVE: 'VERIFIED', REJECT: 'REJECTED', REQUEST_CHANGES: 'REJECTED' };
      if (!map[action]) return null;
      await s.documents(BRAND).update({ documentId: b.documentId, data: { campboardVerification: map[action], campboardVerificationNote: d.publicReason || d.reasonCode } });
      return { type: 'verification.decided', data: { verificationId: b.documentId, subjectType: 'brand_business', subjectId: b.documentId, outcome: map[action], reasonCode: d.reasonCode }, brandId: b.documentId, userId: b.owner?.id };
    },
    pending: (s, start) => s.documents(BRAND).findMany({ filters: { campboardVerification: 'PENDING' }, populate: { owner: { fields: ['id'] } }, sort: 'id:asc', start, limit: 100 }),
  },
  CAMPAIGN_REPORT: {
    subjectType: 'campaign',
    actions: ['HIDE_LISTING', 'RESTORE_LISTING', 'CLOSE', 'ESCALATE'],
    load: (s, id) => s.documents(CAMPAIGN).findOne({ documentId: id, populate: { brand: { fields: ['documentId', 'name'], populate: { owner: { fields: ['id'] } } } } }),
    needsReview: (c, extra) => Boolean(c) && (extra?.reportCount ?? 0) > 0,
    parties: (c) => [c?.brand?.owner?.id],
    meta: (c) => ({ brandId: c.brand?.documentId, title: c.title }),
    async summary(c, s) {
      const reports = await s.documents(FEEDBACK).findMany({ filters: { type: 'CAMPAIGN_ISSUE', campaign: { documentId: c.documentId } }, fields: ['documentId', 'subject', 'description', 'createdAt', 'status'], sort: 'createdAt:desc', limit: 20 });
      return { kind: 'Reported campaign', title: c.title, brand: c.brand?.name ?? null, lifecycle: c.lifecycle, recruitment: c.recruitmentState, hidden: Boolean(c.moderationHidden), brief: { summary: c.brief?.summary ?? c.brief?.description ?? null }, reports: reports.map((r) => ({ id: r.documentId, subject: r.subject, description: r.description, createdAt: r.createdAt, status: r.status })) };
    },
    evidence: () => ({}),
    async apply(s, c, action, d) {
      if (action !== 'HIDE_LISTING' && action !== 'RESTORE_LISTING') return action === 'CLOSE' ? { none: true } : null;
      const hidden = action === 'HIDE_LISTING';
      // Discovery only: assignments, payments and the workroom are untouched.
      await s.documents(CAMPAIGN).update({ documentId: c.documentId, data: { moderationHidden: hidden, moderationReasonCode: d.reasonCode } });
      return { type: 'campaign.moderated', data: { campaignId: c.documentId, caseId: d.caseId, outcome: hidden ? 'HIDDEN' : 'RESTORED' }, brandId: c.brand?.documentId };
    },
    // Reports are recorded as CAMPAIGN_ISSUE feedback; open ones (NEW) need a case.
    async pending(s, start) {
      const rows = await s.documents(FEEDBACK).findMany({ filters: { type: 'CAMPAIGN_ISSUE', status: 'NEW', campaign: { id: { $notNull: true } } }, populate: { campaign: { fields: ['documentId'] } }, sort: 'id:asc', start, limit: 100 });
      return rows.filter((r) => r.campaign).map((r) => ({ documentId: r.campaign.documentId, reportId: r.documentId }));
    },
  },
  DISPUTE: {
    subjectType: 'campaign_dispute',
    actions: ['RECORD_OUTCOME', 'REQUEST_CHANGES', 'ESCALATE', 'CLOSE'],
    load: (s, id) => s.documents(DISPUTE).findOne({ documentId: id, populate: { opener: { fields: USER_FIELDS }, assignment: { fields: ['documentId', 'grossSatang'], populate: { campaign: { fields: ['documentId', 'title'] }, brand: { fields: ['documentId', 'name'], populate: { owner: { fields: ['id'] } } }, profile: { fields: ['displayName'], populate: { user: { fields: ['id'] } } } } } } }),
    needsReview: (x) => x && (x.status === 'OPEN' || x.status === 'UNDER_REVIEW'),
    parties: (x) => [x?.opener?.id, x?.assignment?.profile?.user?.id, x?.assignment?.brand?.owner?.id],
    meta: (x) => ({ subjectUserId: x.opener?.id, brandId: x.assignment?.brand?.documentId, title: `${x.reason} · ${x.assignment?.campaign?.title ?? ''}` }),
    summary: (x) => ({ kind: 'Campaign dispute', reason: x.reason, status: x.status, openedBy: x.openedBy, details: x.details, outcome: x.outcome ?? null, campaign: x.assignment?.campaign?.title ?? null, brand: x.assignment?.brand?.name ?? null, creator: x.assignment?.profile?.displayName ?? null, assignmentId: x.assignment?.documentId ?? null, opener: userSafe(x.opener) }),
    evidence: () => ({}),
    async apply(s, x, action, d) {
      // Records the outcome only: never confirms a payment, moves money or deletes obligations.
      if (action === 'RECORD_OUTCOME') {
        if (!d.publicReason) err(400, 'INVALID_INPUT', 'Write the outcome both parties will see');
        await s.documents(DISPUTE).update({ documentId: x.documentId, data: { status: 'RESOLVED', outcome: d.publicReason.slice(0, 2000), resolvedAt: new Date().toISOString() } });
        return { type: 'campaign.dispute.resolved', data: { assignmentId: x.assignment?.documentId, disputeId: x.documentId }, brandId: x.assignment?.brand?.documentId };
      }
      if (action === 'REQUEST_CHANGES') {
        await s.documents(DISPUTE).update({ documentId: x.documentId, data: { status: 'UNDER_REVIEW' } });
        return { type: 'campaign.dispute.updated', data: { assignmentId: x.assignment?.documentId, disputeId: x.documentId }, brandId: x.assignment?.brand?.documentId };
      }
      if (action === 'CLOSE') {
        await s.documents(DISPUTE).update({ documentId: x.documentId, data: { status: 'CLOSED', outcome: d.publicReason || null, resolvedAt: new Date().toISOString() } });
        return { type: 'campaign.dispute.resolved', data: { assignmentId: x.assignment?.documentId, disputeId: x.documentId }, brandId: x.assignment?.brand?.documentId };
      }
      return null;
    },
    onAssign: (s, x) => (x.status === 'OPEN' ? s.documents(DISPUTE).update({ documentId: x.documentId, data: { status: 'UNDER_REVIEW' } }) : null),
    pending: (s, start) => s.documents(DISPUTE).findMany({ filters: { status: { $in: ['OPEN', 'UNDER_REVIEW'] } }, populate: { opener: { fields: ['id'] } }, sort: 'id:asc', start, limit: 100 }),
  },
  PAYMENT_EXCEPTION: {
    subjectType: 'payment_order',
    actions: ['REJECT', 'ESCALATE'],
    load: (s, id) => s.documents(ORDER).findOne({ documentId: id, populate: { user: { fields: USER_FIELDS } } }),
    needsReview: (o) => o?.status === 'awaiting_review',
    parties: (o) => [o?.user?.id],
    meta: (o) => ({ subjectUserId: o.user?.id, title: `${o.reference ?? o.documentId} · ${(Number(o.amountSatang) / 100).toFixed(2)} THB` }),
    summary: (o) => ({ kind: 'Payment exception', reference: o.reference, status: o.status, kindOfOrder: o.kind, credits: o.credits, amountSatang: Number(o.amountSatang), resultCode: o.resultCode ?? null, verifiedBy: o.verifiedBy ?? null, hasSlip: Boolean(o.slipUploadedAt), slipUploadedAt: o.slipUploadedAt ?? null, hasBankFacts: Boolean(o.verification?.claim), user: userSafe(o.user), createdAt: o.createdAt }),
    evidence: (o) => ({ bankFacts: o.verification?.claim ? { senderBankId: o.verification.claim.senderBankId, transRef: o.verification.claim.transRef, amountSatang: o.verification.claim.amountSatang, transferAt: o.verification.claim.transferAt } : null }),
    async apply(s, o, action, d) {
      if (action !== 'REJECT') return null;
      await s.documents(ORDER).update({ documentId: o.documentId, data: { status: 'rejected', reviewNote: (d.publicReason || d.reasonCode).slice(0, 500) } });
      return { type: 'billing.purchase.rejected', data: { orderId: o.documentId, billingOwnerId: String(o.user?.id ?? '') }, userId: o.user?.id };
    },
    pending: (s, start) => s.documents(ORDER).findMany({ filters: { status: 'awaiting_review' }, populate: { user: { fields: ['id'] } }, sort: 'id:asc', start, limit: 100 }),
  },
};

const CASE_TYPES = Object.keys(ADAPTERS);
/** Which permission decides which case type. */
const PERMISSION_FOR = {
  IDENTITY: 'platform.verification.review', SOCIAL: 'platform.verification.review', BUSINESS: 'platform.verification.review',
  CAMPAIGN_REPORT: 'platform.campaign.moderate', DISPUTE: 'platform.dispute.review', PAYMENT_EXCEPTION: 'platform.billing.review',
  CHAT_REPORT: 'platform.chat.report.review',
};
/** Event → case type (consumer 'admin.review-queue'). */
const EVENT_CASES = {
  'verification.requested': (e) => ({ creator_identity: 'IDENTITY', social_account: 'SOCIAL', brand_business: 'BUSINESS' })[e.data.subjectType] && { caseType: ({ creator_identity: 'IDENTITY', social_account: 'SOCIAL', brand_business: 'BUSINESS' })[e.data.subjectType], subjectId: e.data.subjectId },
  'campaign.reported': (e) => ({ caseType: 'CAMPAIGN_REPORT', subjectId: e.data.campaignId, report: true }),
  'campaign.dispute.opened': (e) => ({ caseType: 'DISPUTE', subjectId: e.data.disputeId }),
  'billing.purchase.review_requested': (e) => ({ caseType: 'PAYMENT_EXCEPTION', subjectId: e.data.orderId }),
};

/** Event types the review-queue consumer listens to (extended by registerCaseType). */
const QUEUE_TYPES = Object.keys(EVENT_CASES);
/**
 * A feature module (chat) adds its own case type: adapter + the event that opens a case.
 * Called from the module's bootstrap; the permission must already be in PERMISSION_FOR.
 */
function registerCaseType(caseType, adapter, events = {}) {
  if (!PERMISSION_FOR[caseType]) throw new Error(`No permission for case type ${caseType}`);
  ADAPTERS[caseType] = adapter;
  if (!CASE_TYPES.includes(caseType)) CASE_TYPES.push(caseType);
  for (const [type, map] of Object.entries(events)) {
    EVENT_CASES[type] = map;
    if (!QUEUE_TYPES.includes(type)) QUEUE_TYPES.push(type);
  }
}

function createReviews(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const isPg = () => strapi.db.config.connection.client === 'postgres';
  const lockId = (key) => { let h = 0x811c9dc5; for (const ch of `pf:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return h | 0; };
  function tx(key, fn) {
    return strapi.db.transaction(async ({ trx }) => {
      if (isPg() && trx) await trx.raw('select pg_advisory_xact_lock(?)', [lockId(key)]);
      return fn();
    });
  }
  const outbox = () => require('./index').events(strapi);

  /** Opens (or refreshes) the case for a subject. Safe to call repeatedly. */
  async function upsertCase(caseType, subjectId, { report = false, eventId } = {}) {
    const ad = ADAPTERS[caseType];
    if (!ad || !subjectId) return null;
    return tx(`case:${caseType}:${subjectId}`, async () => {
      const latest = (await docs(CASE).findMany({ filters: { caseType, subjectId: String(subjectId) }, sort: 'reviewCycle:desc', limit: 1 }))[0];
      if (latest && OPEN_STATES.includes(latest.status)) {
        const data = {};
        if (report) data.reportCount = Number(latest.reportCount ?? 0) + 1;
        if (latest.status === 'NEEDS_INFORMATION' && !report) { data.status = 'IN_REVIEW'; data.version = Number(latest.version) + 1; }
        if (eventId) data.lastEventId = eventId;
        return Object.keys(data).length ? docs(CASE).update({ documentId: latest.documentId, data }) : latest;
      }
      const subject = await ad.load(strapi, String(subjectId));
      if (!ad.needsReview(subject, { reportCount: report ? 1 : 0 })) return latest ?? null;
      const cycle = Number(latest?.reviewCycle ?? 0) + 1;
      const meta = ad.meta(subject);
      const created = await docs(CASE).create({
        data: {
          caseType, subjectType: ad.subjectType, subjectId: String(subjectId), reviewCycle: cycle, caseKey: `${caseType}:${subjectId}:${cycle}`,
          status: 'OPEN', priority: caseType === 'PAYMENT_EXCEPTION' || caseType === 'DISPUTE' ? 'HIGH' : 'NORMAL', version: 1,
          subjectUserId: meta.subjectUserId ? String(meta.subjectUserId) : null, brandId: meta.brandId ?? null, title: String(meta.title ?? '').slice(0, 200),
          reportCount: report ? 1 : 0, openedAt: new Date().toISOString(), sourceVersion: ver(subject), lastEventId: eventId ?? null,
        },
      });
      // Same transaction: the staff who can decide it get an email + a bell notice (staff-alerts.js).
      await outbox().append(createEvent({
        type: 'admin.case.opened', aggregateType: 'review_case', aggregateId: created.documentId, aggregateVersion: 1, brandId: meta.brandId ?? undefined,
        data: { caseId: created.documentId, caseType, subjectId: String(subjectId) },
      }));
      return created;
    });
  }

  /** Backfill: open a case for every subject that needs review but has none. Paginated, idempotent. */
  async function reconcile({ maxPages = 20 } = {}) {
    const out = {};
    for (const [caseType, ad] of Object.entries(ADAPTERS)) {
      let n = 0;
      for (let page = 0; page < maxPages; page += 1) {
        const rows = await ad.pending(strapi, page * 100);
        for (const r of rows) {
          const before = await docs(CASE).count({ filters: { caseType, subjectId: r.documentId, status: { $in: OPEN_STATES } } });
          if (before) continue;
          const c = await upsertCase(caseType, r.documentId, { report: caseType === 'CAMPAIGN_REPORT' });
          if (c && OPEN_STATES.includes(c.status)) n += 1;
        }
        if (rows.length < 100) break;
      }
      // Cases whose subject was settled elsewhere (e.g. order paid by Slip2Go) are closed, not left dangling.
      const open = await docs(CASE).findMany({ filters: { caseType, status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFORMATION'] } }, limit: 200 });
      for (const c of open) {
        if (caseType === 'CAMPAIGN_REPORT') continue;
        const subject = await ad.load(strapi, c.subjectId);
        if (!ad.needsReview(subject) && !(caseType === 'DISPUTE' && subject)) {
          await docs(CASE).update({ documentId: c.documentId, data: { status: 'CLOSED', resolvedAt: new Date().toISOString(), version: Number(c.version) + 1 } });
        }
      }
      out[caseType] = n;
    }
    return out;
  }

  async function getCase(id) {
    const c = await docs(CASE).findOne({ documentId: id });
    if (!c) err(404, 'NOT_FOUND', 'Case not found');
    return c;
  }

  function caseView(c) {
    return {
      id: c.documentId, caseType: c.caseType, subjectType: c.subjectType, subjectId: c.subjectId, reviewCycle: c.reviewCycle, status: c.status, priority: c.priority,
      title: c.title, reportCount: c.reportCount ?? 0, assignedStaffId: c.assignedStaffId ?? null, assignedUntil: c.assignedUntil ?? null,
      version: c.version, openedAt: c.openedAt ?? c.createdAt, resolvedAt: c.resolvedAt ?? null, ageHours: Math.round((Date.now() - new Date(c.openedAt ?? c.createdAt).getTime()) / 3600_000),
    };
  }

  async function list({ type, status, assigned, cursor, limit = 25 }, allowedTypes, me) {
    const filters = { caseType: { $in: type && allowedTypes.includes(type) ? [type] : allowedTypes } };
    if (status === 'open' || !status) filters.status = { $in: OPEN_STATES };
    else if (status === 'closed') filters.status = { $in: TERMINAL };
    else filters.status = status;
    if (assigned === 'me') filters.assignedStaffId = String(me);
    if (assigned === 'none') filters.assignedStaffId = { $null: true };
    if (cursor) filters.id = { $gt: Number(cursor) };
    const rows = await docs(CASE).findMany({ filters, sort: 'id:asc', limit: Math.min(Number(limit) || 25, 100) + 1 });
    const more = rows.length > (Math.min(Number(limit) || 25, 100));
    const page = more ? rows.slice(0, -1) : rows;
    return { items: page.map(caseView), nextCursor: more ? String(page[page.length - 1].id) : null };
  }

  async function detail(id) {
    const c = await getCase(id);
    const ad = ADAPTERS[c.caseType];
    const subject = ad ? await ad.load(strapi, c.subjectId) : null;
    const decisions = await docs(DECISION).findMany({ filters: { caseKey: c.caseKey }, sort: 'occurredAt:asc', limit: 100 });
    return {
      case: caseView(c),
      available: Boolean(ad),
      subject: subject ? await ad.summary(subject, strapi) : null,
      sourceVersion: ver(subject),
      stillNeedsReview: subject ? ad.needsReview(subject, { reportCount: c.reportCount }) : false,
      actions: ad && OPEN_STATES.includes(c.status) ? ad.actions : (TERMINAL.includes(c.status) ? ['REOPEN'] : []),
      history: decisions.map((d) => ({ id: d.documentId, action: d.action, actorUserId: d.actorUserId, reasonCode: d.reasonCode, publicReason: d.publicReason ?? null, privateNote: d.privateNote ?? null, occurredAt: d.occurredAt })),
    };
  }

  /** Assignment lease: claim (or release) the case so two staff don't work it at once. */
  async function assign(id, who, { expectedVersion, release = false, staffUserId } = {}) {
    return tx(`case:${id}`, async () => {
      const c = await getCase(id);
      if (Number(expectedVersion) !== Number(c.version)) err(409, 'STALE_CASE', 'This case changed. Reload it.');
      if (!OPEN_STATES.includes(c.status)) err(409, 'INVALID_TRANSITION', 'This case is closed');
      const now = Date.now();
      const heldByOther = c.assignedStaffId && c.assignedStaffId !== String(who.user.id) && c.assignedUntil && new Date(c.assignedUntil).getTime() > now;
      const target = staffUserId ? String(staffUserId) : String(who.user.id);
      if (heldByOther && who.staff.roleKey !== 'SUPER_ADMIN') err(409, 'ASSIGNED_TO_OTHER', 'Another staff member is working on this case');
      const ad = ADAPTERS[c.caseType];
      const data = release
        ? { assignedStaffId: null, assignedUntil: null, version: Number(c.version) + 1 }
        : { assignedStaffId: target, assignedUntil: new Date(now + LEASE_MINUTES * 60_000).toISOString(), status: c.status === 'OPEN' ? 'IN_REVIEW' : c.status, version: Number(c.version) + 1 };
      if (!release && ad?.onAssign) { const subject = await ad.load(strapi, c.subjectId); if (subject) await ad.onAssign(strapi, subject); }
      const next = await docs(CASE).update({ documentId: c.documentId, data });
      await docs(AUDIT).create({ data: { actorUserId: String(who.user.id), staffRole: who.staff.roleKey, permission: PERMISSION_FOR[c.caseType], action: release ? 'case.release' : 'case.assign', targetType: c.subjectType, targetId: c.subjectId, caseId: c.documentId, sanitizedDiff: { assignedStaffId: data.assignedStaffId ?? null }, occurredAt: new Date().toISOString() } });
      return caseView(next);
    });
  }

  /**
   * Applies a staff decision. Everything — subject change, case, decision row, audit, event —
   * commits in one transaction; any failure (stale source, self-review…) changes nothing.
   */
  async function decide(id, who, input, { requestId, idempotencyKey } = {}) {
    const action = String(input.action ?? '');
    const reasonCode = String(input.reasonCode ?? '').trim().slice(0, 60);
    if (!reasonCode) err(400, 'INVALID_INPUT', 'Choose a reason');
    const publicReason = input.publicReason ? String(input.publicReason).trim().slice(0, 1000) : null;
    const privateNote = input.privateNote ? String(input.privateNote).trim().slice(0, 2000) : null;

    return tx(`case:${id}`, async () => {
      const c = await getCase(id);
      if (Number(input.expectedVersion) !== Number(c.version)) err(409, 'STALE_CASE', 'This case changed since you opened it. Reload it.');
      const ad = ADAPTERS[c.caseType];
      if (!ad) err(409, 'MODULE_UNAVAILABLE', 'This case type has no handler on this server');
      const now = new Date().toISOString();
      const heldByOther = c.assignedStaffId && c.assignedStaffId !== String(who.user.id) && c.assignedUntil && new Date(c.assignedUntil) > new Date();
      if (heldByOther) err(409, 'ASSIGNED_TO_OTHER', 'Another staff member is working on this case');

      let caseStatus;
      let event = null;
      let selfReview = false;
      if (action === 'REOPEN') {
        if (!TERMINAL.includes(c.status)) err(409, 'INVALID_TRANSITION', 'Only closed cases can be reopened');
        caseStatus = 'IN_REVIEW';
      } else {
        if (!OPEN_STATES.includes(c.status)) err(409, 'INVALID_TRANSITION', 'This case is already closed');
        if (!ad.actions.includes(action)) err(400, 'INVALID_INPUT', 'This action is not available for this case');
        const subject = await ad.load(strapi, c.subjectId);
        if (!subject) err(409, 'SOURCE_GONE', 'The item under review no longer exists');
        // Super Admins may decide their own cases (recorded as selfReview in the audit); everyone else needs another reviewer.
        selfReview = ad.parties(subject).filter(Boolean).map(String).includes(String(who.user.id));
        if (selfReview && who.staff?.roleKey !== 'SUPER_ADMIN') err(403, 'SELF_REVIEW', 'You cannot decide a case about yourself or your own brand. Ask another reviewer.');
        if (input.sourceVersion && input.sourceVersion !== ver(subject)) err(409, 'STALE_SOURCE', 'The submission changed since you opened it. Reload and review the latest version.');
        if (action !== 'ESCALATE' && action !== 'CLOSE' && c.caseType !== 'CAMPAIGN_REPORT' && !ad.needsReview(subject)) err(409, 'STALE_SOURCE', 'This item is no longer waiting for review');
        if (action === 'ESCALATE') caseStatus = 'ESCALATED';
        else {
          event = await ad.apply(strapi, subject, action, { reasonCode, publicReason, actorUserId: who.user.id, caseId: c.documentId });
          if (!event) err(400, 'INVALID_INPUT', 'This action is not available for this case');
          caseStatus = ad.statusFor?.[action] ?? { APPROVE: 'RESOLVED', REJECT: 'REJECTED', REQUEST_CHANGES: 'NEEDS_INFORMATION', HIDE_LISTING: 'RESOLVED', RESTORE_LISTING: 'RESOLVED', RECORD_OUTCOME: 'RESOLVED', CLOSE: 'CLOSED' }[action];
          if (c.caseType === 'IDENTITY' && action === 'REQUEST_CHANGES') caseStatus = 'NEEDS_INFORMATION';
        }
      }

      const next = await docs(CASE).update({
        documentId: c.documentId,
        data: { status: caseStatus, version: Number(c.version) + 1, resolvedAt: TERMINAL.includes(caseStatus) ? now : null, assignedStaffId: TERMINAL.includes(caseStatus) ? null : c.assignedStaffId, assignedUntil: TERMINAL.includes(caseStatus) ? null : c.assignedUntil },
      });
      // Reports resolved with the case leave the user's ticket in a matching state.
      if (c.caseType === 'CAMPAIGN_REPORT' && TERMINAL.includes(caseStatus)) {
        const open = await docs(FEEDBACK).findMany({ filters: { type: 'CAMPAIGN_ISSUE', status: 'NEW', campaign: { documentId: c.subjectId } }, limit: 200 });
        for (const f of open) await docs(FEEDBACK).update({ documentId: f.documentId, data: { status: 'RESOLVED', lastActivityAt: now } });
      }
      const decision = await docs(DECISION).create({ data: { case: c.id, caseKey: c.caseKey, action, actorUserId: String(who.user.id), reasonCode, publicReason, privateNote, sourceVersion: input.sourceVersion ?? null, idempotencyKey: idempotencyKey ?? null, occurredAt: now } });
      const result = { caseId: c.documentId, status: caseStatus, version: next.version, decisionId: decision.documentId };
      await docs(AUDIT).create({ data: { actorUserId: String(who.user.id), staffRole: who.staff.roleKey, permission: PERMISSION_FOR[c.caseType], action: `case.${action.toLowerCase()}`, targetType: c.subjectType, targetId: c.subjectId, caseId: c.documentId, reasonCode, sanitizedDiff: { from: c.status, to: caseStatus, ...(selfReview ? { selfReview: true } : {}) }, result, requestId: requestId ?? null, idempotencyKey: idempotencyKey ?? null, occurredAt: now } });
      if (event?.type) {
        await outbox().append(createEvent({ type: event.type, aggregateType: c.subjectType, aggregateId: c.subjectId, actorUserId: who.user.id, brandId: event.brandId, correlationId: requestId || crypto.randomUUID(), data: event.data }));
      }
      return result;
    });
  }

  async function evidence(id) {
    const c = await getCase(id);
    const ad = ADAPTERS[c.caseType];
    const subject = ad ? await ad.load(strapi, c.subjectId) : null;
    return { case: caseView(c), evidence: subject ? ad.evidence(subject) : {} };
  }

  async function counts(allowedTypes) {
    const out = {};
    for (const t of allowedTypes) out[t] = await docs(CASE).count({ filters: { caseType: t, status: { $in: OPEN_STATES } } });
    const oldest = await docs(CASE).findMany({ filters: { caseType: { $in: allowedTypes }, status: { $in: OPEN_STATES } }, sort: 'id:asc', limit: 1 });
    return { open: out, oldestOpenHours: oldest[0] ? Math.round((Date.now() - new Date(oldest[0].openedAt ?? oldest[0].createdAt).getTime()) / 3600_000) : 0 };
  }

  return { upsertCase, reconcile, list, detail, assign, decide, evidence, counts, caseView };
}

/** Consumer: requests/reports → cases. Registered at boot. */
function queueConsumer() {
  return {
    key: 'admin.review-queue',
    types: QUEUE_TYPES,
    async handle(event, { strapi }) {
      const target = EVENT_CASES[event.type]?.(event);
      if (!target) return;
      await createReviews(strapi).upsertCase(target.caseType, target.subjectId, { report: Boolean(target.report), eventId: event.id });
    },
  };
}

module.exports = { createReviews, queueConsumer, registerCaseType, ADAPTERS, CASE_TYPES, PERMISSION_FOR, OPEN_STATES, TERMINAL, ReviewError, EVENT_CASES };
