'use strict';

const { fail } = require('../../../utils/brand-access');
const createService = require('../../../services/campboard');
const { CONFIG: RULES } = require('../../../utils/campboard-rules');

// Thin HTTP layer: all rules live in src/services/campboard. Off unless CAMPBOARD_ENABLED=true
// (App settings → campboardEnabled, which writes that value as soon as it is saved).
let svc;
const service = () => (svc ??= createService({ strapi }));
const enabled = () => process.env.CAMPBOARD_ENABLED === 'true';
const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const q = (ctx) => ctx.query ?? {};

async function run(ctx, fn) {
  if (!enabled()) return fail(ctx, 501, 'NOT_IMPLEMENTED', 'CampBoard is not enabled on this server');
  if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  try {
    ctx.body = { data: await fn(service(), ctx.state.user) };
  } catch (e) {
    if (e instanceof createService.CampboardError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors);
    throw e;
  }
}
const h = (fn) => (ctx) => run(ctx, (s, u) => fn(s, u, ctx));

module.exports = {
  // Public: the switch plus the live, non-secret fee settings the marketing pages quote (never a hardcoded copy).
  status: (ctx) => { ctx.body = { data: { enabled: enabled(), publishCredits: RULES.publishCredits, applyCredits: RULES.applyCredits, maxSlots: RULES.maxSlots } }; },
  prefs: h((s, u) => s.prefs(u)),
  updatePrefs: h((s, u, ctx) => s.updatePrefs(u, body(ctx))),

  creatorMe: h((s, u) => s.creatorMe(u)),
  creatorSave: h((s, u, ctx) => s.creatorSave(u, body(ctx))),
  creatorAcceptTerms: h((s, u) => s.creatorAcceptTerms(u)),
  creatorRequestIdentity: h((s, u) => s.creatorRequestIdentity(u)),
  creatorAddSocial: h((s, u, ctx) => s.creatorAddSocial(u, body(ctx))),
  creatorRemoveSocial: h((s, u, ctx) => s.creatorRemoveSocial(u, ctx.params.id)),
  creatorStartChallenge: h((s, u, ctx) => s.creatorStartChallenge(u, ctx.params.id)),
  creatorSubmitChallenge: h((s, u, ctx) => s.creatorSubmitChallenge(u, ctx.params.id)),

  brandVerification: h((s, u, ctx) => s.brandVerification(u, ctx.params.brandId)),
  requestBrandVerification: h((s, u, ctx) => s.requestBrandVerification(u, ctx.params.brandId)),

  board: h((s, u, ctx) => s.board(u, q(ctx))),
  listing: h((s, u, ctx) => s.listing(u, ctx.params.id)),
  eligibility: h((s, u, ctx) => s.eligibility(u, ctx.params.id)),

  campaigns: h((s, u, ctx) => s.campaigns(u, q(ctx).brandId || null)),
  createDraft: h((s, u, ctx) => s.createDraft(u, body(ctx))),
  campaign: h((s, u, ctx) => s.campaign(u, ctx.params.id)),
  updateDraft: h((s, u, ctx) => s.updateDraft(u, ctx.params.id, body(ctx))),
  publishQuote: h((s, u, ctx) => s.publishQuote(u, ctx.params.id)),
  // The idempotency key may come as a header (the BFF forwards Idempotency-Key) or in the body.
  publish: h((s, u, ctx) => s.publish(u, ctx.params.id, { ...body(ctx), idempotencyKey: body(ctx).idempotencyKey ?? ctx.get('idempotency-key') })),
  recruitment: h((s, u, ctx) => s.recruitment(u, ctx.params.id, body(ctx).action)),
  cancel: h((s, u, ctx) => s.cancel(u, ctx.params.id, body(ctx).reason)),
  duplicate: h((s, u, ctx) => s.duplicate(u, ctx.params.id)),
  applications: h((s, u, ctx) => s.applications(u, ctx.params.id)),
  apply: h((s, u, ctx) => s.apply(u, ctx.params.id, body(ctx))),

  myApplications: h((s, u) => s.myApplications(u)),
  applicationAction: h((s, u, ctx) => s.applicationAction(u, ctx.params.id, body(ctx).action, body(ctx).version)),
  sendOffer: h((s, u, ctx) => s.sendOffer(u, ctx.params.id, body(ctx))),
  offerAction: h((s, u, ctx) => s.offerAction(u, ctx.params.id, ctx.params.action)),

  assignments: h((s, u, ctx) => s.assignments(u, q(ctx).scope === 'creator' ? 'creator' : 'hiring', q(ctx).brandId || null)),
  assignment: h((s, u, ctx) => s.assignment(u, ctx.params.id)),
  shipping: h((s, u, ctx) => s.shipping(u, ctx.params.id, body(ctx).action, body(ctx))),
  reportPayment: h((s, u, ctx) => s.reportPayment(u, ctx.params.id, { ...body(ctx), idempotencyKey: body(ctx).idempotencyKey ?? ctx.get('idempotency-key') })),
  proposeAmendment: h((s, u, ctx) => s.proposeAmendment(u, ctx.params.id, body(ctx))),
  openDispute: h((s, u, ctx) => s.openDispute(u, ctx.params.id, body(ctx))),
  comment: h((s, u, ctx) => s.comment(u, ctx.params.id, body(ctx).text)),
  submitRevision: h((s, u, ctx) => s.submitRevision(u, ctx.params.id, body(ctx))),
  review: h((s, u, ctx) => s.review(u, ctx.params.id, body(ctx).action, body(ctx).notes)),
  submitEvidence: h((s, u, ctx) => s.submitEvidence(u, ctx.params.id, body(ctx))),
  acceptDelivery: h((s, u, ctx) => s.acceptDelivery(u, ctx.params.id)),
  paymentAction: h((s, u, ctx) => s.paymentAction(u, ctx.params.id, ctx.params.action, body(ctx).note)),
  amendmentAction: h((s, u, ctx) => s.amendmentAction(u, ctx.params.id, ctx.params.action)),

  externalJobs: h((s, u, ctx) => s.externalJobs(u, q(ctx).includeArchived === 'true')),
  createExternalJob: h((s, u, ctx) => s.createExternalJob(u, body(ctx))),
  externalJob: h((s, u, ctx) => s.externalJob(u, ctx.params.id)),
  updateExternalJob: h((s, u, ctx) => s.updateExternalJob(u, ctx.params.id, body(ctx))),
  archiveExternalJob: h((s, u, ctx) => s.archiveExternalJob(u, ctx.params.id, body(ctx).archived !== false)),
  addExternalPayment: h((s, u, ctx) => s.addExternalPayment(u, ctx.params.id, body(ctx))),
  addExpense: h((s, u, ctx) => s.addExpense(u, ctx.params.id, body(ctx))),

  earnings: h((s, u, ctx) => s.earnings(u, q(ctx))),
  overview: h((s, u, ctx) => s.overview(u, q(ctx).brandId || null)),
  summary: h((s, u) => s.summary(u)),
};
