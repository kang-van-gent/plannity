'use strict';

/**
 * The brand media library (spec §7–10): metadata from the database, bytes only
 * through short-lived signed URLs issued after a permission check. List
 * responses never contain URLs.
 */
const { mediaConfig } = require('./config');
const { MediaError } = require('./errors');
const keys = require('./keys');
const { bucketFor } = require('./providers');
const quota = require('./quota');
const jobs = require('./jobs');
const { platformTags } = require('./uploads');
const { record } = require('../activity');
const folders = require('./folders');
const { SOURCE_GROUPS } = require('../../utils/external-media');

const ASSET = 'api::media.media-asset';
const VERSION = 'api::media.media-version';
const REF = 'api::media.media-reference';
const VISIBLE = ['ready', 'trashed'];
const n = (v) => Number(v ?? 0) || 0;
const iso = (d) => (d ? new Date(d).toISOString() : null);

const ASSET_POPULATE = {
  brand: { fields: ['documentId'] },
  uploadedBy: { fields: ['id', 'name', 'username'] },
  versions: {
    fields: ['uuid', 'mime', 'bytes', 'thumbnailBytes', 'width', 'height', 'status', 'createdAt', 'objectKey', 'thumbnailKey', 'storageProvider', 'bucket', 'sha256',
      'sourceType', 'revisionNumber', 'externalUrl', 'externalProvider', 'externalPurpose', 'metadataOrigin', 'durationMs'],
    populate: { uploadedBy: { fields: ['id', 'name', 'username'] } },
  },
};

const currentVersion = (a) => (a.versions ?? []).find((v) => v.uuid === a.currentVersionUuid) ?? null;
/** Legacy rows have no source/kind: they are native images. */
const isExternal = (x) => x?.sourceType === 'external';
const kindOf = (a) => a.mediaKind || 'image';
const revisionOf = (v) => v?.revisionNumber ?? 1;

function purgeAt(a) {
  if (a.status !== 'trashed' || !a.trashedAt) return null;
  return iso(new Date(a.trashedAt).getTime() + mediaConfig().trashDays * 86400_000);
}

/** One revision as the app sees it. External: the link and what the person told us; unknown stays null. */
function revisionView(v) {
  const external = isExternal(v);
  return {
    id: v.uuid,
    number: revisionOf(v),
    source: external ? 'external' : 'native',
    status: v.status,
    mime: v.mime ?? null,
    bytes: external ? null : n(v.bytes),
    width: v.width ?? null,
    height: v.height ?? null,
    durationMs: v.durationMs ?? null,
    metadataOrigin: v.metadataOrigin ?? (external ? 'unknown' : 'verified'),
    externalUrl: external ? v.externalUrl ?? null : null,
    externalProvider: external ? v.externalProvider ?? null : null,
    externalPurpose: external ? v.externalPurpose ?? null : null,
    createdAt: iso(v.createdAt),
    createdBy: v.uploadedBy ? { id: String(v.uploadedBy.id), name: v.uploadedBy.name || v.uploadedBy.username || '' } : null,
  };
}

/** API shape of an asset (spec §7 envelope). */
function view(a) {
  const v = currentVersion(a);
  const external = isExternal(a);
  const live = (a.versions ?? []).filter((x) => x.status !== 'deleted');
  return {
    id: a.uuid,
    brandId: a.brand?.documentId ?? null,
    versionId: v?.uuid ?? null,
    status: a.status,
    kind: kindOf(a),
    source: external ? 'external' : 'native',
    displayName: a.displayName || a.originalFilename || (external ? 'link' : 'image'),
    filename: a.originalFilename,
    mime: v?.mime ?? null,
    // External links use no storage: size unknown, never guessed.
    bytes: external ? null : n(v?.bytes),
    width: v?.width ?? null,
    height: v?.height ?? null,
    durationMs: v?.durationMs ?? null,
    metadataOrigin: v ? revisionView(v).metadataOrigin : null,
    externalUrl: external ? v?.externalUrl ?? null : null,
    externalProvider: external ? v?.externalProvider ?? a.externalProvider ?? null : null,
    externalPurpose: external ? v?.externalPurpose ?? null : null,
    revisionNumber: revisionOf(v),
    revisionCount: Math.max(1, live.length),
    folderId: a.folderUuid ?? null,
    platformTags: Array.isArray(a.platformTags) ? a.platformTags : [],
    revision: a.revision ?? 1,
    createdAt: iso(a.createdAt),
    uploadedBy: a.uploadedBy ? { id: String(a.uploadedBy.id), name: a.uploadedBy.name || a.uploadedBy.username || '' } : null,
    trashedAt: iso(a.trashedAt),
    purgeAt: purgeAt(a),
  };
}

async function findAsset(strapi, uuid) {
  if (typeof uuid !== 'string' || uuid.length > 64) return null;
  return strapi.documents(ASSET).findFirst({ filters: { uuid }, populate: ASSET_POPULATE });
}

async function viewByUuid(strapi, uuid) {
  const a = await findAsset(strapi, uuid);
  return a ? view(a) : null;
}

/** Cursor = createdAt|id of the last row (stable while new uploads arrive). */
const encodeCursor = (a) => Buffer.from(`${iso(a.createdAt)}|${a.id}`).toString('base64url');
function decodeCursor(c) {
  try {
    const [at, id] = Buffer.from(String(c), 'base64url').toString('utf8').split('|');
    if (!at || !Number.isFinite(Number(id)) || Number.isNaN(Date.parse(at))) return null;
    return { at, id: Number(id) };
  } catch { return null; }
}

const NATIVE_ROW = { $or: [{ sourceType: { $null: true } }, { sourceType: 'native' }] };

/** `kind`: image | video | external; `source`: native | drive | dropbox | published → row filters. */
function typeFilters(query) {
  const out = [];
  const kind = query.kind || null;
  const source = query.source || null;
  if (kind && !['image', 'video', 'external'].includes(kind)) throw new MediaError('INVALID_INPUT', 'Unknown media type', { fieldErrors: { kind: 'invalid' } });
  if (source && !['native', ...Object.keys(SOURCE_GROUPS)].includes(source)) throw new MediaError('INVALID_INPUT', 'Unknown media source', { fieldErrors: { source: 'invalid' } });
  if (kind === 'image') out.push({ $or: [{ mediaKind: { $null: true } }, { mediaKind: 'image' }] });
  if (kind === 'video') out.push({ mediaKind: 'video' });
  if (kind === 'external') out.push({ sourceType: 'external' });
  if (source === 'native') out.push(NATIVE_ROW);
  else if (source) out.push({ sourceType: 'external', externalProvider: { $in: SOURCE_GROUPS[source] } });
  return out;
}

/**
 * GET /brands/:brandId/media — `status`: ready (default) | trashed;
 * `platform`: facebook | instagram | tiktok; `kind`: image | video | external;
 * `source`: native | drive | dropbox | published; `q`: name contains; `limit` ≤ 60.
 */
async function list(strapi, brandDocumentId, query = {}) {
  const limit = Math.min(60, Math.max(1, Number(query.limit) || 40));
  const status = query.status === 'trashed' ? 'trashed' : 'ready';
  const wanted = query.platform || null;
  if (wanted && !['facebook', 'instagram', 'tiktok', 'untagged'].includes(wanted)) throw new MediaError('INVALID_INPUT', 'Unknown platform');
  const types = typeFilters(query);
  const search = typeof query.q === 'string' && query.q.trim()
    ? { $or: [{ displayName: { $containsi: query.q.trim().slice(0, 100) } }, { originalFilename: { $containsi: query.q.trim().slice(0, 100) } }] }
    : null;
  // folder: 'all' (default) | 'root' (top level) | a folder id. The trash ignores folders.
  const folder = status === 'trashed' || !query.folder || query.folder === 'all' ? undefined : query.folder === 'root' ? { $null: true } : String(query.folder);
  let after = null;
  if (query.cursor) {
    after = decodeCursor(query.cursor);
    if (!after) throw new MediaError('INVALID_INPUT', 'Bad cursor');
  }
  const filtersAfter = (a) => ({
    brand: { documentId: brandDocumentId },
    status,
    ...(folder !== undefined ? { folderUuid: folder } : {}),
    $and: [search, ...types, a && { $or: [{ createdAt: { $lt: a.at } }, { createdAt: a.at, id: { $lt: a.id } }] }].filter(Boolean),
  });

  // Platform tags are JSON, so that filter runs after reading; rounds stay bounded.
  const out = [];
  let more = false;
  const pageSize = wanted ? limit * 3 : limit + 1;
  for (let round = 0; round < 10 && !more; round++) {
    const rows = await strapi.documents(ASSET).findMany({
      filters: filtersAfter(after), populate: ASSET_POPULATE, sort: [{ createdAt: 'desc' }, { id: 'desc' }], limit: pageSize,
    });
    for (const r of rows) {
      const tags = Array.isArray(r.platformTags) ? r.platformTags : [];
      if (wanted && !(wanted === 'untagged' ? tags.length === 0 : tags.includes(wanted))) { after = { at: iso(r.createdAt), id: r.id }; continue; }
      if (out.length === limit) { more = true; break; }
      out.push(r);
      after = { at: iso(r.createdAt), id: r.id };
    }
    if (rows.length < pageSize) break;
  }
  return { data: out.map(view), nextCursor: more ? encodeCursor(out[out.length - 1]) : null };
}

/** Rename / re-tag with optimistic concurrency (409 if someone changed it first). */
async function update(strapi, { asset, user, input }) {
  if (asset.status !== 'ready') throw new MediaError('CONFLICT', 'Restore this file before editing it.');
  const body = input && typeof input === 'object' ? input : {};
  const revision = Number(body.revision);
  if (!Number.isInteger(revision)) throw new MediaError('INVALID_INPUT', 'revision is required', { fieldErrors: { revision: 'required' } });
  const data = {};
  const changes = [];
  if (body.displayName !== undefined) {
    const name = keys.safeFilename(String(body.displayName ?? ''), '').slice(0, 120);
    if (!name) throw new MediaError('INVALID_INPUT', 'Name is required', { fieldErrors: { displayName: 'required' } });
    if (name !== asset.displayName) { data.displayName = name; changes.push({ field: 'displayName', from: asset.displayName, to: name }); }
  }
  if (body.platformTags !== undefined) {
    const tags = platformTags(body.platformTags);
    const before = Array.isArray(asset.platformTags) ? asset.platformTags : [];
    if (tags.join() !== before.join()) { data.platformTags = tags; changes.push({ field: 'platformTags', from: before, to: tags }); }
  }
  if (!changes.length) return view(asset);
  const r = await strapi.db.query(ASSET).updateMany({ where: { uuid: asset.uuid, revision, status: 'ready' }, data: { ...data, revision: revision + 1 } });
  if (!r.count) throw new MediaError('CONFLICT', 'This file was changed by someone else. Reload and try again.');
  await record(strapi, { brandId: asset.brand.documentId, actor: user, action: 'media.updated', entityType: 'media', entityId: asset.uuid, entityTitle: data.displayName ?? asset.displayName, changes });
  return viewByUuid(strapi, asset.uuid);
}

/**
 * Posts (publish destinations) that use any revision of an asset. A file in use
 * can't go to the trash or be deleted: remove it from those posts first
 * (removing never deletes the file). References whose destination is gone don't count.
 */
async function references(strapi, asset) {
  const versionIds = (asset.versions ?? []).map((v) => v.uuid);
  if (!versionIds.length) return [];
  return strapi.db.query(REF).findMany({
    where: { versionUuid: { $in: versionIds }, destination: { id: { $notNull: true } } },
    select: ['uuid', 'versionUuid'], limit: 500,
  });
}

async function trash(strapi, { asset, user }) {
  if (asset.status === 'trashed') return view(asset);
  if (asset.status !== 'ready') throw new MediaError('CONFLICT', 'This file can\'t be moved to the trash now.');
  const refs = await references(strapi, asset);
  if (refs.length) throw new MediaError('MEDIA_IN_USE', 'This file is used by posts. Remove it from them first.', { fieldErrors: { references: String(refs.length) } });
  const r = await strapi.db.query(ASSET).updateMany({ where: { uuid: asset.uuid, status: 'ready' }, data: { status: 'trashed', trashedAt: new Date(), revision: (asset.revision ?? 1) + 1 } });
  if (r.count) await record(strapi, { brandId: asset.brand.documentId, actor: user, action: 'media.trashed', entityType: 'media', entityId: asset.uuid, entityTitle: asset.displayName });
  return viewByUuid(strapi, asset.uuid);
}

async function restore(strapi, { asset, user }) {
  if (asset.status === 'ready') return view(asset);
  if (asset.status !== 'trashed') throw new MediaError('NOT_FOUND', 'This file was already deleted.');
  // Back into its folder — or the top level if that folder was deleted meanwhile.
  const folderUuid = asset.folderUuid && (await folders.find(strapi, asset.folderUuid)) ? asset.folderUuid : null;
  const r = await strapi.db.query(ASSET).updateMany({ where: { uuid: asset.uuid, status: 'trashed' }, data: { status: 'ready', trashedAt: null, folderUuid, revision: (asset.revision ?? 1) + 1 } });
  if (r.count) await record(strapi, { brandId: asset.brand.documentId, actor: user, action: 'media.restored', entityType: 'media', entityId: asset.uuid, entityTitle: asset.displayName });
  return viewByUuid(strapi, asset.uuid);
}

/** Delete forever (from the trash): marks it `deleting` and queues the purge. Bytes are given back only once really deleted. */
async function purge(strapi, { asset, user }) {
  if (asset.status !== 'trashed') throw new MediaError('CONFLICT', 'Move the file to the trash first.');
  const refs = await references(strapi, asset);
  if (refs.length) throw new MediaError('MEDIA_IN_USE', 'This file is used by posts. Remove it from them first.', { fieldErrors: { references: String(refs.length) } });
  const done = await markDeleting(strapi, asset.uuid);
  if (done && user) await record(strapi, { brandId: asset.brand.documentId, actor: user, action: 'media.deleted', entityType: 'media', entityId: asset.uuid, entityTitle: asset.displayName });
  jobs.kick(strapi);
  return { id: asset.uuid, status: 'deleting' };
}

async function markDeleting(strapi, uuid) {
  let ok = false;
  await strapi.db.transaction(async () => {
    const r = await strapi.db.query(ASSET).updateMany({ where: { uuid, status: 'trashed' }, data: { status: 'deleting' } });
    if (!r.count) return;
    ok = true;
    await jobs.enqueue(strapi, { type: 'purge_asset', operationKey: `purge:${uuid}`, payload: { assetId: uuid } });
  });
  return ok;
}

/** Sweep: trash older than MEDIA_TRASH_DAYS is deleted for good. */
async function purgeExpiredTrash(strapi, limit = 100) {
  const before = new Date(Date.now() - mediaConfig().trashDays * 86400_000).toISOString();
  const due = await strapi.documents(ASSET).findMany({ filters: { status: 'trashed', trashedAt: { $lt: before } }, fields: ['uuid'], populate: { versions: { fields: ['uuid'] } }, limit });
  let count = 0;
  for (const a of due) {
    // Never purge work a post still points at (it can't normally be trashed while in use).
    if ((await references(strapi, a)).length) continue;
    if (await markDeleting(strapi, a.uuid)) count++;
  }
  return count;
}

/** Purge job: deletes each version's objects, then (only then) gives the bytes back, once. */
async function purgeJob(strapi, { assetId }) {
  const a = await findAsset(strapi, assetId);
  if (!a || a.status !== 'deleting') return;
  for (const v of a.versions ?? []) {
    if (v.status === 'deleted') continue;
    if (isExternal(v) || !v.objectKey) {
      // A link: nothing stored, nothing to give back. The source file stays with its owner.
      await strapi.db.query(VERSION).updateMany({ where: { uuid: v.uuid, status: { $in: ['ready', 'deleting'] } }, data: { status: 'deleted' } });
      continue;
    }
    // The bucket this version was written to — not today's default provider.
    const bucket = bucketFor(strapi, v.storageProvider, v.bucket);
    await strapi.db.query(VERSION).updateMany({ where: { uuid: v.uuid, status: 'ready' }, data: { status: 'deleting' } });
    // On B2 this removes every stored version, so the bytes really stop counting.
    await bucket.delete(v.objectKey);
    if (v.thumbnailKey) await bucket.delete(v.thumbnailKey);
    await strapi.db.transaction(async ({ trx }) => {
      const r = await strapi.db.query(VERSION).updateMany({ where: { uuid: v.uuid, status: 'deleting' }, data: { status: 'deleted' } });
      if (!r.count) return;
      const bytes = n(v.bytes) + n(v.thumbnailBytes);
      await quota.applyDelta(strapi, trx, { ownerKey: quota.ownerKeyOf(a.ownerId), usedDelta: -bytes, eventId: `purge:${v.uuid}`, reason: 'media_deleted', ref: v.uuid });
      await quota.applyDelta(strapi, trx, { ownerKey: quota.GLOBAL, usedDelta: -bytes, eventId: `purge:${v.uuid}:global`, reason: 'media_deleted', ref: v.uuid });
    });
  }
  await strapi.db.query(ASSET).updateMany({ where: { uuid: a.uuid, status: 'deleting' }, data: { status: 'deleted', deletedAt: new Date() } });
}
jobs.register('purge_asset', { run: purgeJob });

/**
 * Short-lived read URLs. `variant`: thumb (library grid) | original (preview)
 * | download (original with a download filename). Callers checked permission.
 */
async function signedUrl(strapi, asset, variant, versionUuid = null) {
  if (!VISIBLE.includes(asset.status)) throw new MediaError('NOT_FOUND', 'This file is no longer available.');
  const v = versionUuid ? (asset.versions ?? []).find((x) => x.uuid === versionUuid) : currentVersion(asset);
  if (!v || v.status !== 'ready') throw new MediaError('NOT_FOUND', 'This file is no longer available.');
  // Links are opened at their source by the person, with their own access — never signed or proxied here.
  if (isExternal(v) || !v.objectKey) throw new MediaError('NOT_FOUND', 'This is a link: open it at its source.');
  const c = mediaConfig();
  const bucket = bucketFor(strapi, v.storageProvider, v.bucket);
  const expiresAt = new Date(Date.now() + c.readUrlTtl * 1000).toISOString();
  if (variant === 'thumb' && v.thumbnailKey) {
    return { url: await bucket.signRead({ key: v.thumbnailKey, expiresIn: c.readUrlTtl, contentType: 'image/webp' }), expiresAt };
  }
  const name = keys.downloadName(asset.displayName || asset.originalFilename, v.mime);
  const disposition = keys.contentDisposition(name, variant === 'download' ? 'attachment' : 'inline');
  return { url: await bucket.signRead({ key: v.objectKey, expiresIn: c.readUrlTtl, disposition, contentType: v.mime }), expiresAt, filename: name };
}

/** What every member may know about uploading (no usage numbers). */
function uploadPolicy() {
  const c = mediaConfig();
  return {
    uploadsEnabled: c.canUpload,
    maxImageBytes: c.maxImageBytes,
    maxImagePixels: c.maxImagePixels,
    maxImageSide: c.maxImageSide,
    allowedTypes: ['image/jpeg', 'image/png', 'image/webp'],
    // One drop or pick may queue this many; the queue uploads `concurrency` at a time and waits
    // when the per-user limits (MEDIA_MAX_ACTIVE_UPLOADS_PER_USER / …_PER_USER_HOUR) are reached.
    maxBatch: Math.min(50, c.maxInitiationsPerHour),
    concurrency: 3,
    // Each upload reserves its size plus this much (the thumbnail) until it is processed.
    reserveExtraBytes: c.thumbnailBudget,
    trashDays: c.trashDays,
    // External links (plannity-hybrid-media-spec.md §2): every plan, no storage used.
    externalLinksEnabled: c.externalLinksEnabled,
    nativeVideoEnabled: c.nativeVideoEnabled,
    maxRefsPerDestination: c.maxRefsPerDestination,
  };
}

/**
 * For trusted backend code only (the publishing worker): a temporary URL a
 * social platform can fetch the exact version from. Issue it at dispatch time
 * with the TTL that provider needs; it can't be revoked before it expires.
 */
async function issueProviderReadUrl(strapi, { versionId, ttlSeconds = 3600 }) {
  const v = await strapi.documents(VERSION).findFirst({ filters: { uuid: versionId, status: 'ready' }, populate: { asset: { fields: ['uuid', 'status'] } } });
  if (!v || v.asset?.status !== 'ready') throw new MediaError('NOT_FOUND', 'Media version not available');
  // External links are never fetched or handed to a platform (spec §6, §11).
  if (isExternal(v) || !v.objectKey) throw new MediaError('EXTERNAL_AUTO_PUBLISH_UNSUPPORTED', 'Linked media can\'t be posted automatically');
  const ttl = Math.max(60, Math.min(7 * 86400, Number(ttlSeconds) || 3600));
  return { url: await bucketFor(strapi, v.storageProvider, v.bucket).signRead({ key: v.objectKey, expiresIn: ttl, contentType: v.mime }), mime: v.mime, width: v.width, height: v.height, bytes: n(v.bytes), expiresAt: new Date(Date.now() + ttl * 1000).toISOString() };
}

/**
 * Moves files (same brand, not in the trash) into a folder — or to the top
 * level with folderId null. Only the database changes. Up to 100 at a time.
 */
async function move(strapi, { brand, user, input }) {
  const body = input && typeof input === 'object' ? input : {};
  const ids = Array.isArray(body.assetIds) ? [...new Set(body.assetIds.map(String))] : [];
  if (!ids.length || ids.length > 100) throw new MediaError('INVALID_INPUT', 'Choose 1 to 100 files', { fieldErrors: { assetIds: 'invalid' } });
  const target = body.folderId ? (await folders.inBrand(strapi, brand.documentId, String(body.folderId))).uuid : null;
  const rows = await strapi.documents(ASSET).findMany({ filters: { uuid: { $in: ids }, brand: { documentId: brand.documentId }, status: 'ready' }, fields: ['uuid', 'displayName', 'folderUuid', 'revision'], limit: 100 });
  if (rows.length !== ids.length) throw new MediaError('NOT_FOUND', 'Some files are no longer available. Reload and try again.');
  const moving = rows.filter((r) => (r.folderUuid ?? null) !== target);
  for (const r of moving) {
    await strapi.db.query(ASSET).updateMany({ where: { uuid: r.uuid, status: 'ready' }, data: { folderUuid: target, revision: (r.revision ?? 1) + 1 } });
  }
  if (moving.length) {
    const to = target ? (await folders.find(strapi, target))?.name ?? null : null;
    await record(strapi, {
      brandId: brand.documentId, actor: user, action: 'media.moved', entityType: 'media', entityId: moving[0].uuid,
      entityTitle: moving.length === 1 ? moving[0].displayName : `${moving.length}`, changes: [{ field: 'folder', from: null, to }],
    });
  }
  const after = await strapi.documents(ASSET).findMany({ filters: { uuid: { $in: ids } }, populate: ASSET_POPULATE, limit: 100 });
  return after.map(view);
}

module.exports = {
  move, revisionView, isExternal, currentVersion, ASSET_POPULATE,
  view, viewByUuid, findAsset, list, update, trash, restore, purge, purgeJob, purgeExpiredTrash, signedUrl, uploadPolicy,
  issueProviderReadUrl, references, encodeCursor, decodeCursor,
};
