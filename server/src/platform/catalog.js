'use strict';

/**
 * Domain event catalog (00-shared-integration-contract.md §3). One registry for every
 * module: a type is emitted only if it is listed here, and its `data` must carry the
 * listed IDs. Payloads hold IDs and minimal non-sensitive metadata — never messages,
 * ID numbers, slips, private URLs, tokens, addresses or financial details.
 */

/** type → required keys in `data`. */
const CATALOG = Object.freeze({
  'user.registered': ['userId'],
  'user.email.verified': ['userId'],
  'user.account.suspended': ['userId', 'caseId'],
  'user.account.restored': ['userId', 'caseId'],
  'brand.invitation.created': ['invitationId', 'brandId'],
  'brand.invitation.accepted': ['invitationId', 'brandId'],
  'brand.invitation.declined': ['invitationId', 'brandId'],
  'brand.invitation.expired': ['invitationId', 'brandId'],
  'brand.membership.changed': ['brandId', 'userId'],
  'creator.profile.completed': ['creatorUserId', 'profileId'],
  'verification.requested': ['verificationId', 'subjectType', 'subjectId'],
  'verification.decided': ['verificationId', 'subjectType', 'subjectId'],
  'verification.revoked': ['verificationId', 'subjectType', 'subjectId'],
  'content.created': ['contentId'],
  'content.task.assigned': ['contentId'],
  'content.review.requested': ['contentId'],
  'content.review.decided': ['contentId'],
  'campaign.published': ['campaignId'],
  'campaign.paused': ['campaignId'],
  'campaign.cancelled': ['campaignId'],
  'campaign.completed': ['campaignId'],
  'campaign.reported': ['campaignId', 'reportId'],
  'campaign.moderated': ['campaignId', 'caseId'],
  'campaign.application.created': ['campaignId', 'applicationId'],
  'campaign.application.decided': ['campaignId', 'applicationId'],
  'campaign.application.withdrawn': ['campaignId', 'applicationId'],
  'campaign.offer.created': ['offerId', 'applicationId', 'campaignId'],
  'campaign.offer.accepted': ['offerId', 'applicationId', 'campaignId'],
  'campaign.offer.declined': ['offerId', 'applicationId', 'campaignId'],
  'campaign.offer.expired': ['offerId', 'applicationId', 'campaignId'],
  'campaign.offer.revoked': ['offerId', 'applicationId', 'campaignId'],
  'campaign.assignment.created': ['assignmentId', 'campaignId'],
  'campaign.assignment.changed': ['assignmentId', 'campaignId'],
  'campaign.assignment.completed': ['assignmentId', 'campaignId'],
  'campaign.shipping.changed': ['assignmentId'],
  'campaign.deliverable.submitted': ['assignmentId', 'deliverableId', 'revisionId'],
  'campaign.deliverable.revision_requested': ['assignmentId', 'deliverableId', 'revisionId'],
  'campaign.deliverable.approved': ['assignmentId', 'deliverableId', 'revisionId'],
  'campaign.deliverable.accepted': ['assignmentId', 'deliverableId', 'revisionId'],
  'campaign.amendment.requested': ['assignmentId', 'amendmentId'],
  'campaign.amendment.decided': ['assignmentId', 'amendmentId'],
  'campaign.payment.submitted': ['assignmentId', 'paymentId'],
  'campaign.payment.confirmed': ['assignmentId', 'paymentId'],
  'campaign.payment.disputed': ['assignmentId', 'paymentId'],
  'campaign.dispute.opened': ['assignmentId', 'disputeId'],
  'campaign.dispute.updated': ['assignmentId', 'disputeId'],
  'campaign.dispute.resolved': ['assignmentId', 'disputeId'],
  'campaign.capacity.upgraded': ['campaignId', 'entitlementId'],
  'billing.purchase.review_requested': ['orderId', 'billingOwnerId'],
  'billing.purchase.fulfilled': ['orderId', 'billingOwnerId'],
  'billing.purchase.rejected': ['orderId', 'billingOwnerId'],
  'billing.purchase.refunded': ['orderId', 'billingOwnerId'],
  'billing.subscription.activated': ['entitlementId', 'billingOwnerId'],
  'billing.subscription.expired': ['entitlementId', 'billingOwnerId'],
  'wallet.balance.changed': ['walletId'],
  'feedback.submitted': ['feedbackId', 'userId'],
  'feedback.updated': ['feedbackId', 'userId'],
  'feedback.replied': ['feedbackId', 'userId'],
  'admin.case.decided': ['caseId', 'subjectType', 'subjectId'],
  // A new review case is waiting (staff alerts: email + bell for the staff who can decide it).
  'admin.case.opened': ['caseId', 'caseType', 'subjectId'],
  'reward.eligible': ['userId', 'eventDefinitionId'],
  'reward.claimed': ['userId', 'eventDefinitionId'],
  'reward.granted': ['userId', 'eventDefinitionId'],
  'reward.redeemed': ['userId', 'eventDefinitionId'],
  'reward.expired': ['userId', 'eventDefinitionId'],
  'reward.revoked': ['userId', 'eventDefinitionId'],
  'reward.referral.qualified': ['referralId'],
  'reward.referral.review_requested': ['referralId'],
  'chat.message.created': ['conversationId', 'messageId', 'senderId'],
  'chat.message.reported': ['reportId', 'conversationId'],
  'creator.documents.requested': ['requestId', 'campaignId', 'creatorUserId'],
  'creator.documents.decided': ['requestId', 'campaignId'],
  'social.tiktok_access.requested': ['requestId'],
  'social.tiktok_access.decided': ['requestId', 'status'],
  // Product analytics (src/analytics/producers.js): an allowlisted product outcome, recorded after commit.
  'product.activity': ['name', 'entityType', 'entityRowId'],
  // Announcement board
  'announcement.published': ['announcementId', 'version'],
  // CampBoard direct invitations (discovery spec §9): not hiring; accepting starts a normal application.
  'campaign.invitation.created': ['invitationId', 'campaignId'],
  'campaign.invitation.responded': ['invitationId', 'campaignId', 'status'],
  // Campaign-led acquisition & ownership transfer (growth spec §10–11). Never tokens, emails or notes.
  'campaign.review.opened': ['campaignId', 'grantId'],
  'campaign.application.reviewed': ['campaignId', 'applicationId', 'action'],
  'campaign.result.overdue': ['campaignId', 'applicationId'],
  'campaign.transfer.proposed': ['transferId', 'campaignId'],
  'campaign.transfer.answered': ['transferId', 'campaignId', 'status'],
  'campaign.transfer.completed': ['transferId', 'campaignId'],
  'campaign.transfer.failed': ['transferId', 'campaignId', 'reasonCode'],
});

/** Keys that must never travel in an event payload (checked recursively). */
const FORBIDDEN_KEYS = /^(message|body|text|comment|password|token|accessToken|refreshToken|secret|address|shippingAddress|nationalId|idNumber|slip|slipUrl|evidence|evidenceUrl|bank|bankAccount|accountNumber|email|phone)$/i;

const SCHEMA_VERSION = 1;

function findForbidden(value, path = 'data') {
  if (!value || typeof value !== 'object') return null;
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.test(k)) return `${path}.${k}`;
    const deeper = findForbidden(v, `${path}.${k}`);
    if (deeper) return deeper;
  }
  return null;
}

/** Returns an error string, or null when the envelope is valid. */
function validate(envelope) {
  if (!envelope || typeof envelope !== 'object') return 'envelope_missing';
  const required = CATALOG[envelope.type];
  if (!required) return `unknown_type:${envelope.type}`;
  if (envelope.schemaVersion !== SCHEMA_VERSION) return `unsupported_version:${envelope.schemaVersion}`;
  for (const k of ['id', 'occurredAt', 'aggregateType', 'aggregateId', 'correlationId']) if (!envelope[k]) return `missing:${k}`;
  const data = envelope.data ?? {};
  for (const k of required) if (data[k] === undefined || data[k] === null || data[k] === '') return `missing:data.${k}`;
  const bad = findForbidden(data);
  if (bad) return `sensitive_field:${bad}`;
  return null;
}

module.exports = { CATALOG, SCHEMA_VERSION, validate };
