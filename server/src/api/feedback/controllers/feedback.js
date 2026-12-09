'use strict';

const { factories } = require('@strapi/strapi');
const { fail } = require('../../../utils/brand-access');
const { createFeedback, FeedbackError } = require('../../../platform/feedback');

// Every action is scoped to the signed-in user: own tickets only (others → 404), public replies only.
const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
async function run(ctx, fn) {
  if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  try {
    ctx.body = { data: await fn(createFeedback(strapi), ctx.state.user) };
  } catch (e) {
    if (e instanceof FeedbackError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors);
    throw e;
  }
}

module.exports = factories.createCoreController('api::feedback.feedback', () => ({
  create: (ctx) => run(ctx, (s, u) => s.submit(u, body(ctx))),
  mine: (ctx) => run(ctx, (s, u) => s.mine(u, ctx.query ?? {})),
  mineOne: (ctx) => run(ctx, (s, u) => s.one(u, ctx.params.id)),
  reply: (ctx) => run(ctx, (s, u) => s.userReply(u, ctx.params.id, body(ctx).body)),
}));
