'use strict';

const { fail } = require('../../../utils/brand-access');
const createService = require('../../../services/campboard');
const { createGrowth } = require('../../../campboard-growth/service');

// Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md §9).
// Thin HTTP layer; the service authorizes every call. Review-portal routes are not users-permissions
// authenticated: they carry the reviewer's session in `x-review-session` (set by the Nuxt BFF from
// an HttpOnly cookie) and answer with no-store / no-referrer headers.
const enabled = () => process.env.CAMPBOARD_ENABLED === 'true';
const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const g = () => createGrowth(strapi);
const ip = (ctx) => String(ctx.request.ip ?? ctx.ip ?? 'unknown');

async function run(ctx, fn, { auth = true, review = false } = {}) {
  if (review) {
    ctx.set('Cache-Control', 'no-store');
    ctx.set('Referrer-Policy', 'no-referrer');
    ctx.set('X-Robots-Tag', 'noindex, nofollow');
  }
  if (!enabled()) return fail(ctx, 501, 'NOT_IMPLEMENTED', 'CampBoard is not enabled on this server');
  if (auth && !ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  try {
    ctx.body = { data: await fn(ctx.state.user) };
  } catch (e) {
    if (e instanceof createService.CampboardError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors);
    throw e;
  }
}
const h = (fn) => (ctx) => run(ctx, (u) => fn(u, ctx));
const session = (ctx) => String(ctx.request.headers['x-review-session'] ?? '');
const rv = (fn) => (ctx) => run(ctx, () => fn(ctx), { auth: false, review: true });

module.exports = {
  // Public: module switches only.
  status: (ctx) => { ctx.body = { data: g().status() }; },
  publicCampaign: (ctx) => run(ctx, () => g().publicCampaign(ctx.params.slug), { auth: false }),

  applyContext: h((u, ctx) => g().applyContext(u, ctx.params.slug)),
  quickApply: h((u, ctx) => g().quickApply(u, ctx.params.slug, body(ctx))),

  shareSettings: h((u, ctx) => g().shareSettings(u, ctx.params.id)),
  saveShare: h((u, ctx) => g().saveShare(u, ctx.params.id, body(ctx))),
  saveSource: h((u, ctx) => g().saveSource(u, ctx.params.id, body(ctx))),

  grants: h((u, ctx) => g().grants(u, ctx.params.id)),
  issueGrant: h((u, ctx) => g().issueGrant(u, ctx.params.id, body(ctx))),
  revokeGrant: h((u, ctx) => g().revokeGrant(u, ctx.params.id, ctx.params.grantId)),
  brandReview: h((u, ctx) => g().brandReview(u, ctx.params.id, body(ctx))),
  reviewHistory: h((u, ctx) => g().reviewHistory(u, ctx.params.id)),

  // External reviewer (no Plannity account): link → email code → session.
  reviewStart: rv((ctx) => g().reviewStart(String(body(ctx).token ?? ''), { ip: ip(ctx), resend: body(ctx).resend === true })),
  reviewVerify: rv((ctx) => g().reviewVerify(String(body(ctx).token ?? ''), String(body(ctx).code ?? ''), { ip: ip(ctx) })),
  reviewLogout: rv((ctx) => g().reviewLogout(session(ctx))),
  reviewSummary: rv((ctx) => g().reviewSummary(session(ctx))),
  reviewApplicants: rv((ctx) => g().reviewApplicants(session(ctx), ctx.query ?? {})),
  reviewUpdate: rv((ctx) => g().reviewUpdate(session(ctx), ctx.params.id, body(ctx))),
  reviewBatch: rv((ctx) => g().reviewBatch(session(ctx), body(ctx))),
  // Signed in to Plannity AND holding the review session (same invited email).
  reviewClaim: h((u, ctx) => g().reviewClaim(session(ctx), u, body(ctx))),

  myTransfers: h((u) => g().myTransfers(u)),
  transfer: h((u, ctx) => g().transfer(u, ctx.params.id)),
  answerTransfer: h((u, ctx) => g().answerTransfer(u, ctx.params.id, body(ctx))),
};
