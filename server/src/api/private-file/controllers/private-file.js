'use strict';

/**
 * /api/creator-docs/* (the creator's own private documents and the requests they received)
 * and /api/campaigns/:id/doc-requests, /api/doc-requests/* (a brand team asking applicants).
 * Session user only; every rule lives in src/private-files/documents.js.
 */
const { createDocuments } = require('../../../private-files/documents');
const blob = require('../../../private-files/blob');

const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const svc = () => createDocuments(strapi);
const enabled = () => process.env.CAMPBOARD_ENABLED === 'true';

function fail(ctx, status, code, message, fieldErrors = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, code, message, fieldErrors, requestId: ctx.state?.requestId ?? null } };
}

const handle = (fn) => async (ctx) => {
  if (!enabled()) return fail(ctx, 501, 'NOT_IMPLEMENTED', 'CampBoard is not enabled on this server');
  const user = ctx.state.user;
  if (!user) return fail(ctx, 401, 'UNAUTHORIZED', 'Sign in first');
  try {
    const data = await fn(ctx, user);
    if (Buffer.isBuffer(ctx.body)) return;
    ctx.body = { data };
  } catch (e) {
    if (e instanceof blob.FileError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors ?? {});
    throw e;
  }
};
const file = (ctx) => { const f = ctx.request.files?.file; return Array.isArray(f) ? f[0] : f; };

module.exports = {
  mine: handle((_ctx, user) => svc().mine(user)),
  upload: handle(async (ctx, user) => { const d = await svc().upload(user, file(ctx), ctx.request.body ?? {}); ctx.status = 201; return d; }),
  remove: handle((ctx, user) => svc().removeDoc(user, ctx.params.id)),
  ownFile: handle(async (ctx, user) => { blob.send(ctx, await svc().ownFile(user, ctx.params.id)); }),
  decide: handle((ctx, user) => svc().decide(user, ctx.params.id, ctx.params.action, body(ctx))),

  forCampaign: handle((ctx, user) => svc().forCampaign(user, ctx.params.id)),
  request: handle((ctx, user) => svc().create(user, ctx.params.id, body(ctx))),
  cancel: handle((ctx, user) => svc().cancel(user, ctx.params.id)),
  brandFile: handle(async (ctx, user) => { blob.send(ctx, await svc().brandFile(user, ctx.params.id, ctx.params.docId)); }),
};
