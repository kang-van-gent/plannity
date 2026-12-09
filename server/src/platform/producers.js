'use strict';

/**
 * Canonical "needs review" events, emitted from the owning write. DB lifecycles run inside the
 * write's transaction, so the outbox row commits (or rolls back) with the state change.
 * These fire whatever the console flag says; consumers decide whether to act.
 */
const crypto = require('node:crypto');
const { createEvent } = require('./outbox');

const PROFILE = 'api::campboard.creator-profile';
const SOCIAL = 'api::campboard.creator-social-account';
const BRAND = 'api::brand.brand';
const DISPUTE = 'api::campboard.campaign-dispute';
const ORDER = 'api::payment-order.payment-order';

/** (uid, params.data, result) → event input, or null. Exported for tests. */
function eventFor(uid, action, data, row) {
  if (!row?.documentId) return null;
  const id = row.documentId;
  const verification = (subjectType) => ({ type: 'verification.requested', aggregateType: subjectType, aggregateId: id, data: { verificationId: id, subjectType, subjectId: id } });
  if (action === 'afterUpdate') {
    if (uid === PROFILE && data?.identityStatus === 'PENDING') return verification('creator_identity');
    if (uid === SOCIAL && data?.ownership === 'PENDING_REVIEW') return verification('social_account');
    if (uid === BRAND && data?.campboardVerification === 'PENDING') return { ...verification('brand_business'), brandId: id };
    if (uid === ORDER && data?.status === 'awaiting_review') return { type: 'billing.purchase.review_requested', aggregateType: 'payment_order', aggregateId: id, data: { orderId: id, billingOwnerId: String(row.user?.id ?? row.user ?? 'unknown') } };
  }
  if (action === 'afterCreate' && uid === DISPUTE) {
    const asg = row.assignment?.documentId ?? data?.assignment;
    if (asg) return { type: 'campaign.dispute.opened', aggregateType: 'campaign_dispute', aggregateId: id, data: { assignmentId: String(typeof asg === 'object' ? asg.documentId ?? asg.id : asg), disputeId: id } };
  }
  return null;
}

function subscribeProducers(strapi) {
  const { events } = require('./index');
  const emit = async (event) => {
    const input = eventFor(event.model.uid, event.action, event.params?.data, event.result);
    if (!input) return;
    try {
      await events(strapi).append(createEvent({ ...input, correlationId: crypto.randomUUID() }));
    } catch (e) {
      // Never block the user's action on the queue; the reconcile scan opens the case later.
      strapi.log.error(`[platform] could not record ${input.type} for ${input.aggregateId}: ${e.message}`);
    }
  };
  strapi.db.lifecycles.subscribe({ models: [PROFILE, SOCIAL, BRAND, ORDER], afterUpdate: emit });
  strapi.db.lifecycles.subscribe({ models: [DISPUTE], afterCreate: emit });
}

module.exports = { subscribeProducers, eventFor };
