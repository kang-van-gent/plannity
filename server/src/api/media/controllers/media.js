'use strict';

/**
 * Brand media library & direct uploads (plannity-context-backblaze-b2.md §7).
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

/** Loads a folder the user may act on (404 across brands). */
async function requireFolder(ctx, perm) {
  const user = ctx.state.user;
  if (!user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  const folder = await media.folders.find(strapi, ctx.params.folderId);
  const role = folder?.brand ? await roleFor(strapi, folder.brand.documentId, user.id) : null;
  if (!folder || !role) return fail(ctx, 404, 'NOT_FOUND', 'Folder not found');
  if (!roleCan(role, perm)) return fail(ctx, 403, 'FORBIDDEN', 'Your role in this brand does not allow this');
  const brand = await strapi.documents('api::brand.brand').findOne({ documentId: folder.brand.documentId, fields: ['archivedAt'] });
  if (brand?.archivedAt) return fail(ctx, 403, 'FORBIDDEN', 'This brand is archived.');
  return { folder, role };
}

/**
 * Per-IP limit on new link records (in memory, per process) on top of the per-person
 * and per-owner limits in the database. Behind a proxy set PLANNITY_TRUST_PROXY=true.
 */
const ipHits = new Map();
function ipAllowed(ctx) {
  const limit = media.mediaConfig().externalHourlyPerIp;
  const now = Date.now();
  const ip = String(ctx.request.ip || 'unknown');
  const recent = (ipHits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= limit) { ipHits.set(ip, recent); return false; }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 10_000) for (const [k, v] of ipHits) if (!v.some((t) => now - t < 3600_000)) ipHits.delete(k);
  return true;
}

const noStore = (ctx) => { ctx.set('Cache-Control', 'no-store'); ctx.set('Referrer-Policy', 'no-referrer'); };

let localImpl = null;
/**
 * Development storage. Uploads only while it is the current provider; reads also
 * after switching to B2, so files stored locally earlier stay viewable. Never in production.
 */
const local = ({ write }) => {
  const c = media.mediaConfig();
  if (c.providerProblems.local.length) return null;
  if (write && (c.provider !== 'local' || !c.ready)) return null;
  localImpl = localImpl ?? createLocalStorage(c);
  return localImpl;
};

module.exports = {
  /** GET /brands/:brandId/media */
  async list(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      const { status, platform, q, cursor, limit, folder, kind, source } = ctx.query;
      noStore(ctx); // rows may carry members' share links
      ctx.body = await media.library.list(strapi, ok.brand.documentId, { status, platform, q, cursor, limit, folder, kind, source });
    });
  },

  /**
   * POST /brands/:brandId/media/external — save a link (Drive, Dropbox, a published post).
   * No request is ever made to the link (plannity-hybrid-media-spec.md §6).
   */
  async createExternal(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.upload');
    if (!ok) return;
    if (!ipAllowed(ctx)) { ctx.set('Retry-After', '600'); return fail(ctx, 429, 'RATE_LIMITED', 'Too many links from this network. Please wait a little.'); }
    await run(ctx, async () => {
      const asset = await media.external.create(strapi, { user: ctx.state.user, brand: ok.brand, input: bodyOf(ctx) });
      noStore(ctx);
      ctx.status = 201;
      ctx.body = { data: asset };
    });
  },

  /** POST /media/:assetId/revisions/external { url, revision, … } — a new link revision (the old ones stay). */
  async reviseExternal(ctx) {
    const ok = await requireAsset(ctx, 'media.update');
    if (!ok) return;
    const brand = await strapi.documents('api::brand.brand').findOne({ documentId: ok.asset.brand.documentId, fields: ['archivedAt'] });
    if (brand?.archivedAt) return fail(ctx, 403, 'FORBIDDEN', 'This brand is archived.');
    if (!ipAllowed(ctx)) { ctx.set('Retry-After', '600'); return fail(ctx, 429, 'RATE_LIMITED', 'Too many links from this network. Please wait a little.'); }
    await run(ctx, async () => {
      noStore(ctx);
      ctx.status = 201;
      ctx.body = { data: await media.external.revise(strapi, { asset: ok.asset, user: ctx.state.user, input: bodyOf(ctx) }) };
    });
  },

  /** GET /media/:assetId/revisions — every revision and the posts using each. */
  async revisions(ctx) {
    const ok = await requireAsset(ctx, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      noStore(ctx);
      ctx.body = { data: await media.external.revisions(strapi, { asset: ok.asset }) };
    });
  },

  /**
   * GET /brands/:brandId/storage-usage — upload limits and whether uploading works right now
   * for everyone in the brand; the pooled numbers only for the billing owner (§9).
   */
  async usage(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.read');
    if (!ok) return;
    await run(ctx, async () => {
      const capacity = require('../../../services/media/capacity');
      const policy = media.library.uploadPolicy();
      const canUpload = roleCan(ok.role, 'media.upload') && !ok.brand.archivedAt;
      const ownerId = await ownerOfBrand(strapi, ok.brand.documentId);
      const isOwner = ownerId === ctx.state.user.id;
      const pool = ownerId ? await capacity.ownerPool(strapi, ownerId) : null;
      const gate = ownerId ? await capacity.uploadGate(strapi, ownerId) : null;
      const brandBytes = ownerId ? (await capacity.brandBreakdown(strapi, ownerId)).get(ok.brand.documentId) : null;
      ctx.body = {
        data: {
          ...policy, canUpload,
          // What uploaders need to know: can I upload, and roughly how much room is left.
          status: { blockedBy: gate?.code ?? null, level: pool?.level ?? 'ok', availableBytes: canUpload ? pool?.availableBytes ?? 0 : null },
          brandBytes: brandBytes?.bytes ?? 0,
          brandLinks: brandBytes?.links ?? 0,
          usage: isOwner && pool ? { planKey: pool.planKey, limitBytes: pool.limitBytes, usedBytes: pool.usedBytes, reservedBytes: pool.reservedBytes, availableBytes: pool.availableBytes, overLimit: pool.overLimit, overByBytes: pool.overByBytes, level: pool.level, grantBytes: pool.grantBytes } : null,
          isBillingOwner: isOwner,
        },
      };
    });
  },

  /** GET /account/storage — the signed-in user's own storage pool (as a billing owner). */
  async accountStorage(ctx) {
    if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
    await run(ctx, async () => {
      ctx.set('Cache-Control', 'no-store');
      ctx.body = { data: await require('../../../services/media/capacity').accountStorage(strapi, ctx.state.user.id) };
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
        // Links have no stored file or thumbnail: nothing to sign (and nothing fetched).
        if (media.library.isExternal(asset)) { out.push({ id: asset.uuid, url: null }); continue; }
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

  /** GET /brands/:brandId/media/folders — every folder of the brand, with counts. */
  async folders(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.read');
    if (!ok) return;
    await run(ctx, async () => { ctx.body = { data: await media.folders.list(strapi, ok.brand.documentId) }; });
  },

  /** POST /brands/:brandId/media/folders { name, parentId? } */
  async createFolder(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.update');
    if (!ok) return;
    if (ok.brand.archivedAt) return fail(ctx, 403, 'FORBIDDEN', 'This brand is archived.');
    await run(ctx, async () => {
      ctx.status = 201;
      ctx.body = { data: await media.folders.create(strapi, { brand: ok.brand, user: ctx.state.user, input: bodyOf(ctx) }) };
    });
  },

  /** PATCH /media/folders/:folderId { name?, parentId?, revision } */
  async updateFolder(ctx) {
    const ok = await requireFolder(ctx, 'media.update');
    if (!ok) return;
    await run(ctx, async () => {
      ctx.body = { data: await media.folders.update(strapi, { folder: ok.folder, user: ctx.state.user, input: bodyOf(ctx) }) };
    });
  },

  /** DELETE /media/folders/:folderId?files=move|trash */
  async deleteFolder(ctx) {
    const files = ['move', 'trash'].includes(ctx.query.files) ? ctx.query.files : undefined;
    const ok = await requireFolder(ctx, files === 'trash' ? 'media.delete' : 'media.update');
    if (!ok) return;
    await run(ctx, async () => {
      ctx.body = { data: await media.folders.remove(strapi, { folder: ok.folder, user: ctx.state.user, files }) };
    });
  },

  /** POST /brands/:brandId/media/move { assetIds, folderId (null = top level) } */
  async move(ctx) {
    const ok = await requireBrand(ctx, ctx.params.brandId, 'media.update');
    if (!ok) return;
    await run(ctx, async () => {
      ctx.body = { data: await media.library.move(strapi, { brand: ok.brand, user: ctx.state.user, input: bodyOf(ctx) }) };
    });
  },

  /** Development storage only: signed PUT / GET (see providers/local.js). */
  async localPut(ctx) {
    const l = local({ write: true });
    if (!l) { ctx.status = 404; return; }
    await l.handlePut(ctx);
  },
  async localGet(ctx) {
    const l = local({ write: false });
    if (!l) { ctx.status = 404; return; }
    await l.handleGet(ctx);
  },
};
