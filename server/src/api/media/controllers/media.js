'use strict';

/**
 * Brand media library & direct uploads (plannity-context-cloudflare-r2.md §7).
 * Thin HTTP layer: permission checks here, rules in src/services/media.
 * Errors use the app's envelope; storage details never reach the response.
 */
const media = require('../../../services/media');
const { requireBrand, roleFor, fail } = require('../../../utils/brand-access');
const { roleCan } = require('../../../utils/permissions');
const { ownerOfBrand } = require('../../../services/entitlements');
const { isMediaError } = require('../../../services/media/errors');
const { createLocalStorage } = require('../../../services/media/providers/local');

const bodyOf = (ctx) => {
  const b = ctx.request.body;
  return b && typeof b === 'object' && b.data && typeof b.data === 'object' ? b.data : b ?? {};
};

/** Runs a handler and maps media errors to the API envelope. */
async function run(ctx, fn) {
  try {
    return await fn();
  } catch (e) {
    if (isMediaError(e)) {
      if (e.retryAfter) ctx.set('Retry-After', String(e.retryAfter));
      return fail(ctx, e.status, e.code, e.message, e.fieldErrors);
    }
    strapi.log.error(`[media] ${ctx.method} ${ctx.path} failed: ${e.message}`);
    return fail(ctx, 500, 'UNKNOWN', 'Something went wrong. Please try again.');
  }
}

/** Loads an asset the user may act on (404 for other brands — ids can't be probed). */
async function requireAsset(ctx, perm) {
  const user = ctx.state.user;
  if (!user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  const asset = await media.library.findAsset(strapi, ctx.params.assetId);
  const role = asset?.brand ? await roleFor(strapi, asset.brand.documentId, user.id) : null;
  if (!asset || !role || ['deleting', 'deleted'].includes(asset.status)) return fail(ctx, 404, 'NOT_FOUND', 'File not found');
  if (!roleCan(role, perm)) return fail(ctx, 403, 'FORBIDDEN', 'Your role in this brand does not allow this');
  return { asset, role };
}

const noStore = (ctx) => { ctx.set('Cache-Control', 'no-store'); ctx.set('Referrer-Policy', 'no-referrer'); };

let localImpl = null;
const local = () => {
  const c = media.mediaConfig();
  if (c.provider !== 'local' || !c.ready) return null;
  localImpl = localImpl ?? createLocalStorage(c);
  return localImpl;
};

module.exports = {
  /** GET /brands/:brandId/media */
  async list(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      const { status, platform, q, cursor, limit } = ctx.query;
      ctx.body = await media.library.list(strapi, ok.brand.documentId, { status, platform, q, cursor, limit });
    });
  },

  /** GET /brands/:brandId/storage-usage — pooled numbers only for owners/admins. */
  async usage(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      const policy = media.library.uploadPolicy();
      const canUpload = roleCan(ok.role, 'media.upload') && !ok.brand.archivedAt;
      let usage = null;
      if (roleCan(ok.role, 'media.usage')) {
        const ownerId = await ownerOfBrand(strapi, ok.brand.documentId);
        usage = ownerId ? await media.library.usage(strapi, ownerId) : null;
      }
      ctx.body = { data: { ...policy, canUpload, usage } };
    });
  },

  /** POST /brands/:brandId/media/uploads */
  async initiate(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.upload');
    if (!ok) return;
    await run(ctx, async () => {
      const r = await media.uploads.initiate(strapi, { user: ctx.state.user, brand: ok.brand, input: bodyOf(ctx) });
      noStore(ctx);
      ctx.status = 201;
      ctx.body = { data: r };
    });
  },

  /** GET /media/uploads/:sessionId */
  async uploadStatus(ctx) {
    if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.uploads.status(strapi, { user: ctx.state.user, sessionId: ctx.params.sessionId }) };
    });
  },

  /** POST /media/uploads/:sessionId/url — a fresh PUT URL for an open session. */
  async renew(ctx) {
    if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.uploads.renewUrl(strapi, { user: ctx.state.user, sessionId: ctx.params.sessionId }) };
    });
  },

  /** POST /media/uploads/:sessionId/complete — 202 while verifying. */
  async complete(ctx) {
    if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
    await run(ctx, async () => {
      const s = await media.uploads.complete(strapi, { user: ctx.state.user, sessionId: ctx.params.sessionId });
      noStore(ctx);
      ctx.status = s.state === 'verifying' ? 202 : 200;
      ctx.body = { data: s };
    });
  },

  /** DELETE /media/uploads/:sessionId */
  async cancel(ctx) {
    if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
    await run(ctx, async () => {
      ctx.body = { data: await media.uploads.cancel(strapi, { user: ctx.state.user, sessionId: ctx.params.sessionId }) };
    });
  },

  /** PATCH /media/:assetId — rename / platform tags ({ revision } required). */
  async update(ctx) {
    const ok = await requireAsset(ctx, 'media.update');
    if (!ok) return;
    await run(ctx, async () => {
      ctx.body = { data: await media.library.update(strapi, { asset: ok.asset, user: ctx.state.user, input: bodyOf(ctx) }) };
    });
  },

  /** DELETE /media/:assetId — to the trash (?permanent=true from the trash: delete for good, owners/admins). */
  async remove(ctx) {
    const permanent = ['1', 'true'].includes(String(ctx.query.permanent ?? ''));
    const ok = await requireAsset(ctx, permanent ? 'media.purge' : 'media.delete');
    if (!ok) return;
    await run(ctx, async () => {
      ctx.body = { data: permanent ? await media.library.purge(strapi, { asset: ok.asset, user: ctx.state.user }) : await media.library.trash(strapi, { asset: ok.asset, user: ctx.state.user }) };
    });
  },

  /** POST /media/:assetId/restore */
  async restore(ctx) {
    const ok = await requireAsset(ctx, 'media.delete');
    if (!ok) return;
    await run(ctx, async () => {
      ctx.body = { data: await media.library.restore(strapi, { asset: ok.asset, user: ctx.state.user }) };
    });
  },

  /** GET /media/:assetId/versions/:versionId/read-url?variant=thumb|original */
  async readUrl(ctx) {
    const ok = await requireAsset(ctx, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      const variant = ctx.query.variant === 'thumb' ? 'thumb' : 'original';
      noStore(ctx);
      ctx.body = { data: await media.library.signedUrl(strapi, ok.asset, variant, ctx.params.versionId) };
    });
  },

  /** GET /media/:assetId/versions/:versionId/download — signed URL that downloads the exact original. */
  async download(ctx) {
    const ok = await requireAsset(ctx, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.library.signedUrl(strapi, ok.asset, 'download', ctx.params.versionId) };
    });
  },

  /** POST /media/read-urls { items: [{ id, variant }] } — thumbnails for a page of the grid (≤ 60). */
  async readUrls(ctx) {
    const user = ctx.state.user;
    if (!user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
    const items = Array.isArray(bodyOf(ctx).items) ? bodyOf(ctx).items.slice(0, 60) : [];
    await run(ctx, async () => {
      const roles = new Map();
      const out = [];
      for (const it of items) {
        const asset = await media.library.findAsset(strapi, String(it?.id ?? ''));
        const brandId = asset?.brand?.documentId;
        if (brandId && !roles.has(brandId)) roles.set(brandId, await roleFor(strapi, brandId, user.id));
        if (!asset || !roleCan(roles.get(brandId), 'media.read')) { out.push({ id: it?.id ?? null, url: null }); continue; }
        try {
          const variant = it.variant === 'original' ? 'original' : 'thumb';
          out.push({ id: asset.uuid, variant, ...(await media.library.signedUrl(strapi, asset, variant)) });
        } catch (e) {
          if (!isMediaError(e) || e.code === 'STORAGE_UNAVAILABLE') throw e;
          out.push({ id: asset.uuid, url: null });
        }
      }
      noStore(ctx);
      ctx.body = { data: out };
    });
  },

  /** Development storage only: signed PUT / GET (see providers/local.js). */
  async localPut(ctx) {
    const l = local();
    if (!l) { ctx.status = 404; return; }
    await l.handlePut(ctx);
  },
  async localGet(ctx) {
    const l = local();
    if (!l) { ctx.status = 404; return; }
    await l.handleGet(ctx);
  },
};
