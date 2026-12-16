'use strict';

/**
 * Recipient registry (03-notifications.md §3). One rule per canonical event type: it reads
 * the CURRENT state of the aggregate (never trusts names or ids from the client) and returns
 * the notices to create. The consumer then removes the actor (unless the rule says the actor
 * is the beneficiary), dedupes per user and applies preferences.
 *
 * Equivalent facts get ONE notice: e.g. an accepted offer notifies from
 * `campaign.offer.accepted`, not also from `campaign.assignment.created`.
 *
 * Notice: { userId, category, templateKey, params, resource?: {type,id}, brandId?, priority?,
 *           essential?, includeActor?, semanticKey, groupKey? }
 */
const { roleCan } = require('../utils/permissions');

const UID = {
  USER: 'plugin::users-permissions.user',
  BRAND: 'api::brand.brand',
  MEMBERSHIP: 'api::brand-membership.brand-membership',
  INVITATION: 'api::brand-invitation.brand-invitation',
  TASK: 'api::task.task',
  CAMPAIGN: 'api::campboard.campaign',
  APP: 'api::campboard.campaign-application',
  ASG: 'api::campboard.campaign-assignment',
  PROFILE: 'api::campboard.creator-profile',
  SOCIAL: 'api::campboard.creator-social-account',
  DISPUTE: 'api::campboard.campaign-dispute',
  FEEDBACK: 'api::feedback.feedback',
  ORDER: 'api::payment-order.payment-order',
  GRANT: 'api::reward.reward-grant',
};

const s = (v) => (v === null || v === undefined ? null : String(v));

function createLookups(strapi) {
  const docs = (uid) => strapi.documents(uid);
  return {
    /** Chat owns who may read a room; it answers with readers (minus sender, muted, already-read). */
    chatAlert: (conversationId, messageId) => require('../chat/service').createChat(strapi).alertRecipients(conversationId, messageId),
    /** Private-document requests own their names; the event carries ids only. */
    docRequest: (requestId) => require('../private-files/documents').createDocuments(strapi).noticeContext(requestId),
    /** Campaign invitations own their names; the event carries ids only. */
    campaignInvitation: (id) => require('../campboard-discovery/service').createDiscovery(strapi).noticeContext(id),
    /** Ownership transfer proposals (growth spec §7): ids and brands only. */
    /** User ids of a campaign's applicants who are still in the process or decided (not withdrawn). */
    async applicantsOf(campaignId) {
      const rows = await docs(UID.APP).findMany({ filters: { campaign: { documentId: campaignId }, status: { $ne: 'WITHDRAWN' } }, fields: ['id'], populate: { profile: { fields: ['id'], populate: { user: { fields: ['id'] } } } }, limit: 5000 });
      return [...new Set(rows.map((r) => r.profile?.user?.id).filter(Boolean).map(String))];
    },
    campaignTransfer: (id) => docs('api::campboard.campaign-transfer').findOne({ documentId: id, fields: ['documentId', 'campaignId', 'sourceBrandId', 'destinationBrandId', 'status', 'requestedBy'] }),
    tiktokAccess: (requestId) => require('../services/social/tiktok-access').createTiktokAccess(strapi).noticeContext(requestId),
    async members(brandId) {
      if (!brandId) return [];
      const rows = await docs(UID.MEMBERSHIP).findMany({ filters: { brand: { documentId: brandId }, status: 'active' }, fields: ['role'], populate: { user: { fields: ['id', 'blocked'] } }, limit: 500 });
      return rows.filter((m) => m.user && !m.user.blocked).map((m) => ({ userId: s(m.user.id), role: m.role }));
    },
    async brand(brandId) {
      if (!brandId) return null;
      return docs(UID.BRAND).findOne({ documentId: brandId, fields: ['documentId', 'name'], populate: { owner: { fields: ['id'] } } });
    },
    invitation: (id) => docs(UID.INVITATION).findOne({ documentId: id, fields: ['documentId', 'role', 'status'], populate: { brand: { fields: ['documentId', 'name'] }, invitedBy: { fields: ['id'] } } }),
    task: (id) => docs(UID.TASK).findOne({ documentId: id, fields: ['documentId', 'status'], populate: { content: { fields: ['documentId', 'title'] }, brand: { fields: ['documentId'] }, assignedBy: { fields: ['id'] }, assignee: { fields: ['status'], populate: { user: { fields: ['id'] } } } } }),
    campaign: (id) => docs(UID.CAMPAIGN).findOne({ documentId: id, fields: ['documentId', 'title', 'lifecycle'], populate: { brand: { fields: ['documentId', 'name'] }, author: { fields: ['id'] } } }),
    application: (id) => docs(UID.APP).findOne({ documentId: id, fields: ['documentId', 'status', 'offerStatus', 'offerExpiresAt', 'version'], populate: { campaign: { fields: ['documentId', 'title'], populate: { brand: { fields: ['documentId', 'name'] }, author: { fields: ['id'] } } }, profile: { fields: ['displayName'], populate: { user: { fields: ['id'] } } } } }),
    assignment: (id) => docs(UID.ASG).findOne({ documentId: id, fields: ['documentId', 'terms', 'version'], populate: { campaign: { fields: ['documentId', 'title'], populate: { author: { fields: ['id'] } } }, brand: { fields: ['documentId', 'name'] }, profile: { fields: ['displayName'], populate: { user: { fields: ['id'] } } } } }),
    profile: (id) => docs(UID.PROFILE).findOne({ documentId: id, fields: ['documentId', 'displayName'], populate: { user: { fields: ['id'] } } }),
    social: (id) => docs(UID.SOCIAL).findOne({ documentId: id, fields: ['documentId'], populate: { profile: { populate: { user: { fields: ['id'] } } } } }),
    dispute: (id) => docs(UID.DISPUTE).findOne({ documentId: id, fields: ['documentId', 'status'], populate: { opener: { fields: ['id'] } } }),
    feedback: (id) => docs(UID.FEEDBACK).findOne({ documentId: id, fields: ['documentId', 'subject'], populate: { owner: { fields: ['id'] } } }),
    order: (id) => docs(UID.ORDER).findOne({ documentId: id, fields: ['documentId', 'kind', 'credits', 'planKey', 'status'], populate: { user: { fields: ['id'] } } }),
    grant: (id) => docs(UID.GRANT).findOne({ documentId: id, fields: ['documentId', 'kind', 'beneficiaryId', 'definitionSnapshot', 'status'] }),
  };
}

/** Brand owners/admins (people allowed to manage money and the team). */
async function managers(L, brandId) {
  return (await L.members(brandId)).filter((m) => roleCan(m.role, 'member.invite')).map((m) => m.userId);
}
/** The campaign's hiring team: its author (while still able to review) plus owners/admins. Never every member. */
async function hiringTeam(L, brandId, authorId) {
  const ms = await L.members(brandId);
  const out = ms.filter((m) => roleCan(m.role, 'campaign.payment_report')).map((m) => m.userId);
  const author = ms.find((m) => m.userId === s(authorId) && roleCan(m.role, 'campaign.review'));
  if (author) out.push(author.userId);
  return out;
}
const financeTeam = async (L, brandId) => (await L.members(brandId)).filter((m) => roleCan(m.role, 'campaign.payment_report')).map((m) => m.userId);

const each = (ids, make) => [...new Set(ids.filter(Boolean).map(String))].map(make);
const asgTitle = (a) => a?.terms?.title || a?.campaign?.title || '';

/** Shared shape for assignment-level CampBoard facts. `to`: 'creator' | 'hiring' | 'finance' | 'both'. */
async function assignmentNotice(L, e, { to, templateKey, essential = false, extra = {}, key, priority }) {
  const a = await L.assignment(e.data.assignmentId);
  if (!a) return [];
  const brandId = a.brand?.documentId;
  const params = { brand: a.brand?.name, campaign: asgTitle(a), creator: a.profile?.displayName, ...extra };
  const base = { category: 'CAMPBOARD', templateKey, params, resource: { type: 'assignment', id: a.documentId }, brandId, essential, priority, semanticKey: key };
  const creator = s(a.profile?.user?.id);
  let ids = [];
  if (to === 'creator' || to === 'both') ids.push(creator);
  if (to === 'hiring' || to === 'both') ids = ids.concat(await hiringTeam(L, brandId, a.campaign?.author?.id));
  if (to === 'finance') ids = ids.concat(await financeTeam(L, brandId));
  return each(ids, (userId) => ({ ...base, userId }));
}

/** Who did it: creator or the hiring side? Decides the counterparty for two-sided facts. */
async function actorSide(L, e) {
  if (!e.actorUserId) return null;
  const a = await L.assignment(e.data.assignmentId);
  return s(a?.profile?.user?.id) === s(e.actorUserId) ? 'creator' : 'hiring';
}

const RULES = {
  // ------------------------------------------------------------------ team
  async 'brand.invitation.created'(e, L) {
    if (!e.data.inviteeUserId) return []; // unknown email: the existing invitation email is the only path
    const inv = await L.invitation(e.data.invitationId);
    if (!inv || inv.status !== 'pending') return [];
    return [{ userId: s(e.data.inviteeUserId), category: 'TEAM', templateKey: 'team.invited', params: { brand: inv.brand?.name, role: inv.role }, resource: { type: 'invitation', id: inv.documentId }, semanticKey: `invitation:${inv.documentId}:created:${e.aggregateVersion ?? 1}` }];
  },
  async 'brand.invitation.accepted'(e, L) {
    const inv = await L.invitation(e.data.invitationId);
    if (!inv?.brand) return [];
    const ids = [s(inv.invitedBy?.id), ...(await managers(L, inv.brand.documentId))];
    return each(ids, (userId) => ({ userId, category: 'TEAM', templateKey: 'team.joined', params: { brand: inv.brand.name, member: e.data.memberName }, resource: { type: 'team', id: inv.brand.documentId }, brandId: inv.brand.documentId, semanticKey: `invitation:${inv.documentId}:accepted` }));
  },
  async 'brand.membership.changed'(e, L) {
    const b = await L.brand(e.data.brandId);
    if (!b || !['role', 'removed'].includes(e.data.change)) return [];
    const removed = e.data.change === 'removed';
    return [{
      userId: s(e.data.userId), category: 'TEAM', templateKey: removed ? 'team.removed' : 'team.role_changed', params: { brand: b.name, role: e.data.role },
      // Removal: the person can no longer open the brand, so no link.
      resource: removed ? null : { type: 'brand', id: b.documentId }, brandId: b.documentId, essential: removed,
      semanticKey: `membership:${b.documentId}:${e.data.userId}:${e.id}`,
    }];
  },

  // ------------------------------------------------------------------ content tasks
  async 'content.task.assigned'(e, L) {
    const t = e.data.taskId ? await L.task(e.data.taskId) : null;
    const userId = s(t?.assignee?.user?.id);
    if (!t || !userId || t.assignee.status !== 'active') return [];
    return [{ userId, category: 'CONTENT', templateKey: 'content.task_assigned', params: { content: t.content?.title }, resource: { type: 'content', id: t.content?.documentId }, brandId: t.brand?.documentId, semanticKey: `task:${t.documentId}:assigned:${userId}:${e.aggregateVersion ?? e.id}` }];
  },
  async 'content.review.requested'(e, L) {
    const t = e.data.taskId ? await L.task(e.data.taskId) : null;
    if (!t?.assignedBy) return [];
    return [{ userId: s(t.assignedBy.id), category: 'CONTENT', templateKey: 'content.review_requested', params: { content: t.content?.title }, resource: { type: 'content', id: t.content?.documentId }, brandId: t.brand?.documentId, groupKey: `review:${t.brand?.documentId}`, semanticKey: `task:${t.documentId}:review:${e.aggregateVersion ?? e.id}` }];
  },
  async 'content.review.decided'(e, L) {
    const t = e.data.taskId ? await L.task(e.data.taskId) : null;
    const userId = s(t?.assignee?.user?.id);
    if (!t || !userId) return [];
    const approved = e.data.decision === 'approved';
    return [{ userId, category: 'CONTENT', templateKey: approved ? 'content.review_approved' : 'content.review_changes', params: { content: t.content?.title }, resource: { type: 'content', id: t.content?.documentId }, brandId: t.brand?.documentId, semanticKey: `task:${t.documentId}:decided:${e.aggregateVersion ?? e.id}` }];
  },

  // ------------------------------------------------------------------ verification (the person's own result: actor is staff)
  async 'verification.decided'(e, L) {
    const { subjectType, subjectId, outcome } = e.data;
    const base = { category: 'ACCOUNT', essential: true, priority: 'HIGH', params: { outcome }, semanticKey: `verification:${subjectType}:${subjectId}:${e.id}` };
    if (subjectType === 'creator_identity') {
      const p = await L.profile(subjectId);
      return p?.user ? [{ ...base, userId: s(p.user.id), templateKey: 'account.identity_decided', resource: { type: 'creator_profile', id: p.documentId } }] : [];
    }
    if (subjectType === 'social_account') {
      const x = await L.social(subjectId);
      return x?.profile?.user ? [{ ...base, userId: s(x.profile.user.id), templateKey: 'account.social_decided', resource: { type: 'creator_profile', id: x.profile.documentId } }] : [];
    }
    if (subjectType === 'brand_business') {
      const b = await L.brand(subjectId);
      if (!b) return [];
      return each([s(b.owner?.id), ...(await managers(L, b.documentId))], (userId) => ({ ...base, userId, templateKey: 'account.brand_decided', params: { outcome, brand: b.name }, resource: { type: 'brand', id: b.documentId }, brandId: b.documentId }));
    }
    return [];
  },

  // ------------------------------------------------------------------ CampBoard: recruiting
  async 'campaign.application.created'(e, L) {
    const c = await L.campaign(e.data.campaignId);
    if (!c?.brand) return [];
    const ids = await hiringTeam(L, c.brand.documentId, c.author?.id);
    // Grouped in the inbox per campaign; each application is still its own fact.
    return each(ids, (userId) => ({ userId, category: 'CAMPBOARD', templateKey: 'cb.application_new', params: { campaign: c.title }, resource: { type: 'campaign', id: c.documentId }, brandId: c.brand.documentId, groupKey: `applications:${c.documentId}`, priority: 'LOW', semanticKey: `application:${e.data.applicationId}:created` }));
  },
  async 'campaign.application.decided'(e, L) {
    const a = await L.application(e.data.applicationId);
    if (!a?.profile?.user || !['SHORTLISTED', 'REJECTED', 'SELECTED'].includes(e.data.status)) return [];
    // SELECTED (growth spec §6) is a screening result from the hiring party, not a hire: one notice, no internal notes.
    return [{ userId: s(a.profile.user.id), category: 'CAMPBOARD', templateKey: { REJECTED: 'cb.application_rejected', SELECTED: 'cb.application_selected' }[e.data.status] ?? 'cb.application_shortlisted', params: { campaign: a.campaign?.title, brand: a.campaign?.brand?.name }, resource: { type: 'listing', id: a.campaign?.documentId }, semanticKey: `application:${a.documentId}:${e.data.status}:${e.aggregateVersion ?? e.id}` }];
  },
  async 'campaign.offer.created'(e, L) {
    const a = await L.application(e.data.applicationId);
    if (!a?.profile?.user) return [];
    return [{ userId: s(a.profile.user.id), category: 'CAMPBOARD', templateKey: 'cb.offer_new', params: { campaign: a.campaign?.title, brand: a.campaign?.brand?.name }, resource: { type: 'listing', id: a.campaign?.documentId }, essential: true, priority: 'HIGH', semanticKey: `offer:${e.data.offerId}:created` }];
  },
  async 'campaign.offer.accepted'(e, L) { return offerAnswer(e, L, 'cb.offer_accepted'); },
  async 'campaign.offer.declined'(e, L) { return offerAnswer(e, L, 'cb.offer_declined'); },
  async 'campaign.offer.expired'(e, L) {
    const a = await L.application(e.data.applicationId);
    if (!a?.campaign?.brand) return [];
    const creator = s(a.profile?.user?.id);
    const team = await hiringTeam(L, a.campaign.brand.documentId, a.campaign.author?.id);
    const params = { campaign: a.campaign.title, creator: a.profile?.displayName, brand: a.campaign.brand.name };
    return [
      ...(creator ? [{ userId: creator, category: 'CAMPBOARD', templateKey: 'cb.offer_expired_creator', params, resource: { type: 'listing', id: a.campaign.documentId }, essential: true, semanticKey: `offer:${e.data.offerId}:expired`, includeActor: true }] : []),
      ...each(team, (userId) => ({ userId, category: 'CAMPBOARD', templateKey: 'cb.offer_expired_team', params, resource: { type: 'campaign', id: a.campaign.documentId }, brandId: a.campaign.brand.documentId, semanticKey: `offer:${e.data.offerId}:expired` })),
    ];
  },
  async 'campaign.offer.revoked'(e, L) {
    const a = await L.application(e.data.applicationId);
    if (!a?.profile?.user) return [];
    return [{ userId: s(a.profile.user.id), category: 'CAMPBOARD', templateKey: 'cb.offer_revoked', params: { campaign: a.campaign?.title, brand: a.campaign?.brand?.name }, resource: { type: 'listing', id: a.campaign?.documentId }, essential: true, semanticKey: `offer:${e.data.offerId}:revoked` }];
  },
  async 'campaign.cancelled'(e, L) {
    const c = await L.campaign(e.data.campaignId);
    const ids = (e.data.affectedUserIds ?? []).map(String);
    if (!c || !ids.length) return [];
    return each(ids, (userId) => ({ userId, category: 'CAMPBOARD', templateKey: 'cb.campaign_cancelled', params: { campaign: c.title, brand: c.brand?.name }, resource: null, essential: true, semanticKey: `campaign:${c.documentId}:cancelled` }));
  },

  // ------------------------------------------------------------------ CampBoard: work
  async 'campaign.shipping.changed'(e, L) {
    const st = e.data.state;
    const to = st === 'SHIPPED' ? 'creator' : 'hiring';
    return assignmentNotice(L, e, { to, templateKey: `cb.shipping_${String(st).toLowerCase()}`, key: `assignment:${e.data.assignmentId}:shipping:${st}` });
  },
  'campaign.deliverable.submitted': (e, L) => assignmentNotice(L, e, { to: 'hiring', templateKey: 'cb.deliverable_submitted', extra: { n: e.data.ordinal }, key: `deliverable:${e.data.revisionId}:submitted` }),
  'campaign.deliverable.revision_requested': (e, L) => assignmentNotice(L, e, { to: 'creator', templateKey: 'cb.deliverable_revision', extra: { n: e.data.ordinal }, key: `deliverable:${e.data.revisionId}:revision` }),
  'campaign.deliverable.approved': (e, L) => assignmentNotice(L, e, { to: 'creator', templateKey: 'cb.deliverable_approved', extra: { n: e.data.ordinal }, key: `deliverable:${e.data.revisionId}:approved` }),
  'campaign.deliverable.accepted': (e, L) => assignmentNotice(L, e, { to: 'creator', templateKey: 'cb.deliverable_accepted', extra: { n: e.data.ordinal }, key: `deliverable:${e.data.deliverableId}:accepted` }),
  async 'campaign.amendment.requested'(e, L) {
    const side = await actorSide(L, e);
    return assignmentNotice(L, e, { to: side === 'creator' ? 'hiring' : 'creator', templateKey: 'cb.amendment_requested', essential: true, key: `amendment:${e.data.amendmentId}:requested` });
  },
  async 'campaign.amendment.decided'(e, L) {
    const side = await actorSide(L, e);
    return assignmentNotice(L, e, { to: side === 'creator' ? 'hiring' : 'creator', templateKey: 'cb.amendment_decided', extra: { decision: e.data.decision }, essential: true, key: `amendment:${e.data.amendmentId}:decided` });
  },
  // Payment: no amount or bank data in the notice; the assignment page shows it to authorized people.
  'campaign.payment.submitted': (e, L) => assignmentNotice(L, e, { to: 'creator', templateKey: 'cb.payment_submitted', essential: true, priority: 'HIGH', key: `payment:${e.data.paymentId}:submitted` }),
  'campaign.payment.confirmed': (e, L) => assignmentNotice(L, e, { to: 'finance', templateKey: 'cb.payment_confirmed', essential: true, key: `payment:${e.data.paymentId}:confirmed` }),
  'campaign.payment.disputed': (e, L) => assignmentNotice(L, e, { to: 'finance', templateKey: 'cb.payment_disputed', essential: true, priority: 'HIGH', key: `payment:${e.data.paymentId}:disputed` }),
  async 'campaign.dispute.opened'(e, L) {
    const d = await L.dispute(e.data.disputeId);
    const out = await assignmentNotice(L, e, { to: 'both', templateKey: 'cb.dispute_opened', essential: true, priority: 'HIGH', key: `dispute:${e.data.disputeId}:opened` });
    return out.filter((x) => x.userId !== s(d?.opener?.id)); // lifecycle-emitted: no actor on the envelope
  },
  'campaign.dispute.updated': (e, L) => assignmentNotice(L, e, { to: 'both', templateKey: 'cb.dispute_updated', essential: true, key: `dispute:${e.data.disputeId}:updated:${e.id}` }),
  'campaign.dispute.resolved': (e, L) => assignmentNotice(L, e, { to: 'both', templateKey: 'cb.dispute_resolved', essential: true, priority: 'HIGH', key: `dispute:${e.data.disputeId}:resolved` }),
  'campaign.assignment.completed': (e, L) => assignmentNotice(L, e, { to: 'both', templateKey: 'cb.assignment_completed', key: `assignment:${e.data.assignmentId}:completed` }),

  // ------------------------------------------------------------------ billing (the payer's own receipt)
  async 'billing.purchase.fulfilled'(e, L) {
    const o = await L.order(e.data.orderId);
    if (!o?.user) return [];
    return [{ userId: s(o.user.id), category: 'BILLING', templateKey: `billing.fulfilled_${o.kind === 'credits' || !o.kind ? 'credits' : 'plan'}`, params: { credits: o.credits ?? undefined, plan: o.planKey ?? undefined }, resource: { type: 'order', id: o.documentId }, essential: true, includeActor: true, semanticKey: `order:${o.documentId}:fulfilled` }];
  },
  async 'billing.purchase.rejected'(e, L) {
    const o = await L.order(e.data.orderId);
    if (!o?.user) return [];
    return [{ userId: s(o.user.id), category: 'BILLING', templateKey: 'billing.rejected', params: {}, resource: { type: 'order', id: o.documentId }, essential: true, priority: 'HIGH', semanticKey: `order:${o.documentId}:rejected` }];
  },

  // ------------------------------------------------------------------ rewards (own reward: actor may be the beneficiary)
  async 'reward.granted'(e, L) {
    const g = e.data.grantId ? await L.grant(e.data.grantId) : null;
    if (!g) return [];
    const amount = Number(g.definitionSnapshot?.amount);
    return [{ userId: s(g.beneficiaryId), category: 'REWARDS', templateKey: `reward.granted_${String(g.kind).toLowerCase()}`, params: Number.isFinite(amount) && amount > 0 ? { credits: amount } : {}, resource: { type: 'reward', id: g.documentId }, includeActor: true, semanticKey: `grant:${g.documentId}:granted` }];
  },
  async 'reward.expired'(e, L) {
    const g = e.data.grantId ? await L.grant(e.data.grantId) : null;
    if (!g) return [];
    return [{ userId: s(g.beneficiaryId), category: 'REWARDS', templateKey: 'reward.expired', params: {}, resource: { type: 'reward', id: g.documentId }, priority: 'LOW', includeActor: true, semanticKey: `grant:${g.documentId}:expired` }];
  },

  // ------------------------------------------------------------------ feedback (public replies and status only; internal notes never emit)
  async 'feedback.replied'(e, L) {
    const f = await L.feedback(e.data.feedbackId);
    if (!f?.owner) return [];
    return [{ userId: s(f.owner.id), category: 'FEEDBACK', templateKey: 'feedback.replied', params: {}, resource: { type: 'feedback', id: f.documentId }, semanticKey: `feedback:${f.documentId}:reply:${e.id}` }];
  },
  async 'feedback.updated'(e, L) {
    const f = await L.feedback(e.data.feedbackId);
    if (!f?.owner || !['RESOLVED', 'CLOSED'].includes(e.data.status)) return [];
    return [{ userId: s(f.owner.id), category: 'FEEDBACK', templateKey: 'feedback.resolved', params: {}, resource: { type: 'feedback', id: f.documentId }, semanticKey: `feedback:${f.documentId}:status:${e.data.status}:${e.id}` }];
  },

  // ------------------------------------------------------------------ account
  async 'user.account.restored'(e) {
    return [{ userId: s(e.data.userId), category: 'ACCOUNT', templateKey: 'account.restored', params: {}, resource: null, essential: true, semanticKey: `account:${e.data.userId}:restored:${e.id}` }];
  },
};

async function offerAnswer(e, L, templateKey) {
  const a = await L.application(e.data.applicationId);
  if (!a?.campaign?.brand) return [];
  const team = await hiringTeam(L, a.campaign.brand.documentId, a.campaign.author?.id);
  const accepted = templateKey === 'cb.offer_accepted';
  return each(team, (userId) => ({
    userId, category: 'CAMPBOARD', templateKey, params: { campaign: a.campaign.title, creator: a.profile?.displayName },
    resource: accepted && e.data.assignmentId ? { type: 'assignment', id: e.data.assignmentId } : { type: 'campaign', id: a.campaign.documentId },
    brandId: a.campaign.brand.documentId, essential: true, semanticKey: `offer:${e.data.offerId}:${accepted ? 'accepted' : 'declined'}`,
  }));
}

/**
 * Workroom message (04-realtime-chat.md §5): ONE grouped alert per unread burst. The semantic key
 * includes the reader's read position, so further messages before they open the thread collapse
 * into the same notice, and a replayed event never duplicates. No message text, ever.
 */
RULES['chat.message.created'] = async (e, L) => {
  const r = await L.chatAlert(e.data.conversationId, e.data.messageId);
  if (!r) return [];
  return r.recipients.map((x) => ({
    userId: String(x.userId), category: 'MESSAGES', templateKey: x.role === 'creator' ? 'chat.message_from_brand' : r.senderSide === 'creator' ? 'chat.message_from_creator' : 'chat.message_from_team',
    params: { campaign: r.campaignTitle, brand: r.brandName, creator: r.creatorName },
    resource: { type: 'conversation', id: String(r.conv.id) }, brandId: r.conv.brand_id,
    groupKey: `chat:${r.conv.id}`, semanticKey: `chat:${r.conv.id}:after:${x.lastReadSeq}`,
  }));
};

/** A brand team asked a creator for private documents (one notice per creator). */
RULES['creator.documents.requested'] = async (e, L) => {
  const r = await L.docRequest(e.data.requestId);
  if (!r || r.status !== 'PENDING') return [];
  return [{
    userId: String(r.request.creator_user_id), category: 'CAMPBOARD', templateKey: 'files.docs_requested', params: { brand: r.brandName, campaign: r.campaignTitle },
    resource: { type: 'document_request', id: String(r.request.id) }, priority: 'HIGH', semanticKey: `docreq:${r.request.id}:requested`,
  }];
};
/** The creator answered (or revoked): tell the person who asked. */
RULES['creator.documents.decided'] = async (e, L) => {
  const r = await L.docRequest(e.data.requestId);
  const key = { APPROVED: 'files.docs_approved', DECLINED: 'files.docs_declined', REVOKED: 'files.docs_revoked' }[e.data.status];
  if (!r || !key) return [];
  return [{
    userId: String(r.request.requested_by), category: 'CAMPBOARD', templateKey: key, params: { creator: r.creatorName, campaign: r.campaignTitle },
    resource: { type: 'document_request', id: String(r.request.id) }, brandId: r.request.brand_id, groupKey: `docreq:${r.request.campaign_id}`,
    semanticKey: `docreq:${r.request.id}:${e.data.status}:${e.aggregateVersion ?? e.id}`,
  }];
};

// TikTok sandbox: staff added (or rejected / removed) the brand's TikTok account. Whoever asked,
// plus the brand's owners/admins (they are the ones who can connect).
RULES['social.tiktok_access.decided'] = async (e, L) => {
  const r = await L.tiktokAccess(e.data.requestId);
  const key = { ADDED: 'social.tiktok_access_added', REJECTED: 'social.tiktok_access_rejected', REMOVED: 'social.tiktok_access_removed' }[e.data.status];
  if (!r || !key) return [];
  const admins = (await L.members(r.request.brand_id)).filter((m) => m.role === 'owner' || m.role === 'admin').map((m) => m.userId);
  return each([s(r.request.requested_by), ...admins], (userId) => ({
    userId, category: 'ACCOUNT', templateKey: key, params: { brand: r.brandName, username: r.request.tiktok_username },
    resource: { type: 'channels', id: r.request.brand_id }, brandId: r.request.brand_id, priority: e.data.status === 'ADDED' ? 'HIGH' : undefined,
    semanticKey: `tiktok-access:${r.request.id}:${e.data.status}:${userId}`,
  }));
};

/** A brand invited a creator to apply (not hiring). One notice, to the creator only. */
RULES['campaign.invitation.created'] = async (e, L) => {
  const r = await L.campaignInvitation(e.data.invitationId);
  if (!r || r.invitation.status !== 'PENDING' || !r.invitation.creatorUserId) return [];
  return [{
    userId: String(r.invitation.creatorUserId), category: 'CAMPBOARD', templateKey: 'cb.invited', params: { brand: r.brandName, campaign: r.campaignTitle },
    resource: { type: 'campaign_invitation', id: r.invitation.documentId }, priority: 'HIGH', semanticKey: `invite:${r.invitation.documentId}:created`,
  }];
};
/** The creator accepted (an application now exists) or declined: tell whoever invited them. */
RULES['campaign.invitation.responded'] = async (e, L) => {
  const r = await L.campaignInvitation(e.data.invitationId);
  const key = { ACCEPTED: 'cb.invite_accepted', DECLINED: 'cb.invite_declined' }[e.data.status];
  if (!r || !key) return [];
  return [{
    userId: String(r.invitation.invitedBy), category: 'CAMPBOARD', templateKey: key, params: { creator: r.creatorName, campaign: r.campaignTitle },
    resource: { type: 'campaign_invitation', id: r.invitation.documentId }, brandId: r.invitation.brandId, groupKey: `invite:${r.invitation.campaignId}`,
    semanticKey: `invite:${r.invitation.documentId}:${e.data.status}`,
  }];
};

// ------------------------------------------------------------------ campaign-led acquisition & transfer (growth spec §10)
/** The promised result date passed with no outcome: tell the creator it is still unconfirmed (never a rejection). */
RULES['campaign.result.overdue'] = async (e, L) => {
  const a = await L.application(e.data.applicationId);
  if (!a?.profile?.user || !['APPLIED', 'SHORTLISTED'].includes(a.status)) return [];
  return [{ userId: s(a.profile.user.id), category: 'CAMPBOARD', templateKey: 'cb.result_overdue', params: { campaign: a.campaign?.title }, resource: { type: 'listing', id: a.campaign?.documentId }, semanticKey: `result-overdue:${a.documentId}` }];
};
/** Staff proposed moving a campaign to this brand: its billing owner decides. */
RULES['campaign.transfer.proposed'] = async (e, L) => {
  const t = await L.campaignTransfer(e.data.transferId);
  const b = await L.brand(t?.destinationBrandId);
  const c = await L.campaign(e.data.campaignId);
  if (!t || !b?.owner) return [];
  return [{ userId: s(b.owner.id), category: 'CAMPBOARD', templateKey: 'cb.transfer_proposed', params: { campaign: c?.title, brand: b.name }, resource: { type: 'campaign_transfer', id: t.documentId }, brandId: b.documentId, priority: 'HIGH', essential: true, semanticKey: `transfer:${t.documentId}:proposed` }];
};
/** The destination owner answered: tell the staff member who proposed it. */
RULES['campaign.transfer.answered'] = async (e, L) => {
  const t = await L.campaignTransfer(e.data.transferId);
  const c = await L.campaign(e.data.campaignId);
  if (!t?.requestedBy) return [];
  return [{ userId: s(t.requestedBy), category: 'STAFF', templateKey: e.data.status === 'ACCEPTED' ? 'cb.transfer_accepted' : 'cb.transfer_declined', params: { campaign: c?.title }, resource: { type: 'campaign_transfer', id: t.documentId }, semanticKey: `transfer:${t.documentId}:${e.data.status}` }];
};
/** Done: the new owner's team, the old owner's team (no link: their access ended) and every applicant (new recipient of their data). */
RULES['campaign.transfer.completed'] = async (e, L) => {
  const c = await L.campaign(e.data.campaignId);
  if (!c) return [];
  const from = await L.brand(e.data.fromBrandId);
  const to = await L.brand(e.data.toBrandId);
  const k = `transfer:${e.data.transferId}`;
  const out = [];
  for (const userId of [s(to?.owner?.id), ...(await managers(L, e.data.toBrandId))]) out.push({ userId, category: 'CAMPBOARD', templateKey: 'cb.transfer_received', params: { campaign: c.title, brand: to?.name }, resource: { type: 'campaign', id: c.documentId }, brandId: e.data.toBrandId, semanticKey: `${k}:to` });
  for (const userId of [s(from?.owner?.id), ...(await managers(L, e.data.fromBrandId))]) out.push({ userId, category: 'CAMPBOARD', templateKey: 'cb.transfer_sent', params: { campaign: c.title, brand: to?.name }, brandId: e.data.fromBrandId, semanticKey: `${k}:from` });
  for (const a of await L.applicantsOf(c.documentId)) out.push({ userId: a, category: 'CAMPBOARD', templateKey: 'cb.campaign_owner_changed', params: { campaign: c.title, brand: to?.name }, resource: { type: 'listing', id: c.documentId }, semanticKey: `${k}:applicant` });
  return out;
};

const TYPES = Object.keys(RULES);

/** Runs the rule, drops the actor (unless includeActor) and duplicate users. */
async function resolve(strapi, event, lookups = createLookups(strapi)) {
  const rule = RULES[event.type];
  if (!rule) return [];
  const notices = (await rule(event, lookups)) ?? [];
  const seen = new Set();
  const actor = event.actorUserId ? String(event.actorUserId) : null;
  const out = [];
  for (const n of notices) {
    if (!n?.userId || n.userId === 'null' || n.userId === 'undefined') continue;
    if (actor && n.userId === actor && !n.includeActor) continue;
    if (seen.has(n.userId)) continue;
    seen.add(n.userId);
    out.push(n);
  }
  return out;
}

module.exports = { RULES, TYPES, resolve, createLookups, UID };
