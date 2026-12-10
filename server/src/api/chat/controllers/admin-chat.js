'use strict';

/**
 * /api/admin/chat-reports/* (04-realtime-chat.md §6). Staff see REPORTED messages only — never a
 * conversation search. Each report is a CHAT_REPORT review case; context needs a written reason
 * and is audited without copying message text into the audit row. Decisions go through the
 * canonical review decision (versioned, idempotent, audited) — this route only checks the type.
 */
const G = require('../../../platform/guard');
const { createChat } = require('../../../chat/service');
const { createReviews } = require('../../../platform/reviews');

const PERM = 'platform.chat.report.review';
const staff = (permission, fn) => async (ctx) => {
  const who = await G.requireStaff(ctx, permission);
  if (!who) return;
  const data = await fn(ctx, who);
  if (!ctx.body?.error) ctx.body = { data };
};
async function chatCase(ctx, id) {
  const c = await strapi.documents('api::platform.review-case').findOne({ documentId: String(id) });
  if (!c || c.caseType !== 'CHAT_REPORT') { G.fail(ctx, 404, 'NOT_FOUND', 'Case not found'); return null; }
  return c;
}

module.exports = {
  list: staff(PERM, async (ctx, who) => ({
    ...(await createReviews(strapi).list({ ...(ctx.query ?? {}), type: 'CHAT_REPORT' }, ['CHAT_REPORT'], who.user.id)),
    health: await createChat(strapi).health(),
  })),
  context: staff(PERM, async (ctx, who) => {
    const c = await chatCase(ctx, ctx.params.id);
    if (!c) return null;
    const reason = String(ctx.query.reason ?? '').trim();
    if (reason.length < 5) { G.fail(ctx, 400, 'INVALID_INPUT', 'Say why you need to see this'); return null; }
    const out = await createChat(strapi).reportContext(c.subjectId);
    if (!out) { G.fail(ctx, 404, 'NOT_FOUND', 'The message no longer exists'); return null; }
    await G.audit(strapi, ctx, who, { permission: PERM, action: 'chat.report.context', targetType: 'chat_message', targetId: c.subjectId, caseId: c.documentId, reason: reason.slice(0, 500) });
    return { case: createReviews(strapi).caseView(c), ...out };
  }),
  async decision(ctx) {
    const who = await G.requireStaff(ctx, PERM);
    if (!who) return;
    if (!(await chatCase(ctx, ctx.params.id))) return;
    return strapi.controller('api::platform.admin').decideReview(ctx);
  },
};
