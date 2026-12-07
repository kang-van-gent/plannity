'use strict';

/**
 * Library media on a post's platforms (plannity-hybrid-media-spec.md §4, §10).
 *   GET    /contents/:id/media                              content.read
 *   POST   /destinations/:id/media { assetId, versionId? }  content.update — attach an exact revision
 *   DELETE /destinations/:id/media/:refId                   content.update — detach only (file stays)
 *   POST   /destinations/:id/media/:refId/review            content.update — { action, note? }
 *   POST   /destinations/:id/media/:refId/revision          content.update — { versionId } (review restarts)
 * Every answer is the post's full media state, like GET. Access is checked on
 * the content's brand (404 outside it); media must be from the same brand.
 */
const media = require('../../../services/media');
const { requireContent, fail } = require('../../../utils/brand-access');
const { isMediaError } = require('../../../services/media/errors');

const DEST = 'api::publish-destination.publish-destination';
const bodyOf = (ctx) => {
  const b = ctx.request.body;
  return b && typeof b === 'object' && b.data && typeof b.data === 'object' ? b.data : b ?? {};
};

async function run(ctx, fn) {
  try {
    return await fn();
  } catch (e) {
    if (isMediaError(e)) return fail(ctx, e.status, e.code, e.message, e.fieldErrors);
    strapi.log.error(`[media-ref] ${ctx.method} ${ctx._matchedRoute ?? ''} failed: ${e.message}`);
    return fail(ctx, 500, 'UNKNOWN', 'Something went wrong. Please try again.');
  }
}

/** The destination and its content, after checking the member may edit the post. */
async function access(ctx) {
  if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  const dest = typeof ctx.params.id === 'string' && ctx.params.id.length <= 64
    ? await strapi.documents(DEST).findOne({ documentId: ctx.params.id, populate: { content: { fields: ['documentId'] } } })
    : null;
  if (!dest?.content) return fail(ctx, 404, 'NOT_FOUND', 'Not found');
  const ok = await requireContent(ctx, dest.content.documentId, 'content.update');
  if (!ok) return null;
  if (ok.content.archivedAt) return fail(ctx, 409, 'CONFLICT', 'This post is archived');
  return { ...ok, dest, user: ctx.state.user };
}

const noStore = (ctx) => { ctx.set('Cache-Control', 'no-store'); ctx.set('Referrer-Policy', 'no-referrer'); };

module.exports = {
  async list(ctx) {
    const ok = await requireContent(ctx, ctx.params.id, 'content.read');
    if (!ok) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.references.forContent(strapi, ok.content.documentId) };
    });
  },

  async attach(ctx) {
    const a = await access(ctx);
    if (!a) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.status = 201;
      ctx.body = { data: await media.references.attach(strapi, { dest: a.dest, content: a.content, user: a.user, input: bodyOf(ctx) }) };
    });
  },

  async detach(ctx) {
    const a = await access(ctx);
    if (!a) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.references.detach(strapi, { dest: a.dest, content: a.content, user: a.user, refId: ctx.params.refId }) };
    });
  },

  async review(ctx) {
    const a = await access(ctx);
    if (!a) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.references.review(strapi, { dest: a.dest, content: a.content, user: a.user, refId: ctx.params.refId, input: bodyOf(ctx) }) };
    });
  },

  async revision(ctx) {
    const a = await access(ctx);
    if (!a) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.references.switchRevision(strapi, { dest: a.dest, content: a.content, user: a.user, refId: ctx.params.refId, input: bodyOf(ctx) }) };
    });
  },
};
