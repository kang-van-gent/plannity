'use strict';

/**
 * External media links (plannity-hybrid-media-spec.md §3A, §5, §6). A link is a
 * library asset whose revisions point at the creator's own storage (Google
 * Drive, Dropbox) or at a published post. Nothing is downloaded, previewed,
 * proxied or checked: there is no outbound request at all. Links use no storage
 * bytes, so they never touch the quota ledger, but how many can be created is
 * limited per billing owner (per day), per person and per IP (per hour).
 *
 * A replacement is a new revision (never an overwrite): posts keep pointing at
 * the exact revision they had until someone moves them, and a moved reference
 * needs a new review (services/media/references.js).
 */
const { mediaConfig } = require('./config');
const { MediaError } = require('./errors');
const keys = require('./keys');
const library = require('./library');
const { platformTags } = require('./uploads');
const { ownerOfBrand } = require('../entitlements');
const { record } = require('../activity');
const { checkExternalUrl, userMetadata, parseHostList, KINDS, PURPOSES } = require('../../utils/external-media');

const ASSET = 'api::media.media-asset';
const VERSION = 'api::media.media-version';
const REF = 'api::media.media-reference';
const DEST = 'api::publish-destination.publish-destination';
const CREATE_FIELDS = new Set(['title', 'url', 'purpose', 'mediaKind', 'platformTags', 'skuIds', 'folderId', 'width', 'height', 'durationSeconds', 'durationMs', 'idempotencyKey']);
const REVISE_FIELDS = new Set(['url', 'purpose', 'width', 'height', 'durationSeconds', 'durationMs', 'revision', 'idempotencyKey']);
const iso = (t) => new Date(t).toISOString();

const URL_MESSAGES = {
  required: 'Paste a link.',
  too_long: 'This link is too long.',
  malformed: 'This doesn’t look like a link.',
  https_only: 'Only secure (https://) links can be added.',
  credentials: 'Links with a user name or password can’t be added.',
  port: 'Links with a port number can’t be added.',
  host: 'Links from this site aren’t supported. Use Google Drive, Dropbox or a published Facebook, Instagram, TikTok or YouTube post.',
  folder: 'Link to one file, not a folder.',
  shape: 'This isn’t a share link to a single file or post.',
};

function checkUnknown(body, allowed) {
  const unknown = Object.keys(body).filter((k) => !allowed.has(k));
  if (unknown.length) throw new MediaError('INVALID_INPUT', `Unknown field: ${unknown[0]}`, { fieldErrors: { [unknown[0]]: 'unknown' } });
}

/** The link, checked against the allowlist; throws INVALID_EXTERNAL_URL / SOURCE_NOT_SUPPORTED. */
function linkOf(body, c) {
  const r = checkExternalUrl(body.url, { allowedHosts: parseHostList(c.externalHosts) });
  if (!r.ok) throw new MediaError(r.code, URL_MESSAGES[r.reason] ?? 'This link can’t be added.', { fieldErrors: { url: r.reason } });
  if (body.purpose !== undefined && body.purpose !== null) {
    const purpose = String(body.purpose).toLowerCase();
    if (!PURPOSES.includes(purpose)) throw new MediaError('INVALID_INPUT', 'Unknown link purpose', { fieldErrors: { purpose: 'invalid' } });
    // A Drive/Dropbox link is a source file; a social link is a published post — the host decides.
    if (purpose !== r.purpose) {
      throw new MediaError('SOURCE_NOT_SUPPORTED', r.purpose === 'published_post' ? 'This is a link to a published post, not a source file.' : 'This is a link to a source file, not a published post.', { fieldErrors: { purpose: 'mismatch' } });
    }
  }
  return r;
}

function metadataOf(body) {
  const m = userMetadata(body);
  const field = Object.keys(m.errors)[0];
  if (field) throw new MediaError('INVALID_INPUT', 'Check the dimensions and duration.', { fieldErrors: m.errors });
  return m;
}

function titleOf(value) {
  const title = String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!title) throw new MediaError('INVALID_INPUT', 'A title is required', { fieldErrors: { title: 'required' } });
  return title;
}

function idemKey(user, body) {
  if (body.idempotencyKey === undefined || body.idempotencyKey === null || body.idempotencyKey === '') return null;
  const k = String(body.idempotencyKey);
  if (!/^[\w-]{8,80}$/.test(k)) throw new MediaError('INVALID_INPUT', 'idempotencyKey is invalid', { fieldErrors: { idempotencyKey: 'invalid' } });
  return `${user.id}:${k}`;
}

/** Throws RATE_LIMITED past the owner's daily or the person's hourly limit on new link records. */
async function checkLimits(strapi, { ownerId, user }, c) {
  const q = strapi.db.query(VERSION);
  const [byOwner, byUser] = await Promise.all([
    q.count({ where: { sourceType: 'external', createdAt: { $gt: iso(Date.now() - 86400_000) }, asset: { ownerId } } }),
    q.count({ where: { sourceType: 'external', createdAt: { $gt: iso(Date.now() - 3600_000) }, uploadedBy: { id: user.id } } }),
  ]);
  if (byOwner >= c.externalDailyLimit) throw new MediaError('RATE_LIMITED', `Up to ${c.externalDailyLimit} links can be added per day. Please try again tomorrow.`, { retryAfter: 3600 });
  if (byUser >= c.externalHourlyPerUser) throw new MediaError('RATE_LIMITED', 'Too many links in the last hour. Please wait a little.', { retryAfter: 600 });
}

/** A retried request with the same idempotency key: the revision it created. */
async function replay(strapi, idempotencyKey) {
  if (!idempotencyKey) return null;
  const v = await strapi.db.query(VERSION).findOne({ where: { idempotencyKey }, populate: { asset: { select: ['uuid'] } } });
  return v?.asset?.uuid ? library.viewByUuid(strapi, v.asset.uuid) : null;
}

/**
 * POST /brands/:brandId/media/external — a new link asset with revision 1.
 * `brand` was checked for `media.upload` by the controller.
 */
async function create(strapi, { user, brand, input }) {
  const c = mediaConfig();
  if (!c.externalLinksEnabled) throw new MediaError('EXTERNAL_LINKS_DISABLED', 'Adding links is turned off right now.', { permanent: false });
  if (brand.archivedAt) throw new MediaError('FORBIDDEN', 'This brand is archived.');
  const body = input && typeof input === 'object' ? input : {};
  checkUnknown(body, CREATE_FIELDS);
  if (Array.isArray(body.skuIds) && body.skuIds.length) throw new MediaError('INVALID_INPUT', 'Products are not available yet.', { fieldErrors: { skuIds: 'unsupported' } });
  const title = titleOf(body.title);
  const link = linkOf(body, c);
  const kind = body.mediaKind === undefined || body.mediaKind === null ? (link.purpose === 'published_post' ? 'link' : 'video') : String(body.mediaKind).toLowerCase();
  if (!KINDS.includes(kind)) throw new MediaError('INVALID_INPUT', 'Unknown media type', { fieldErrors: { mediaKind: 'invalid' } });
  const meta = metadataOf(body);
  const tags = platformTags(body.platformTags);
  const folderUuid = body.folderId ? (await require('./folders').inBrand(strapi, brand.documentId, String(body.folderId))).uuid : null;
  const idempotencyKey = idemKey(user, body);

  const again = await replay(strapi, idempotencyKey);
  if (again) return again;

  // The brand's billing owner — never a client-sent id.
  const ownerId = await ownerOfBrand(strapi, brand.documentId);
  if (!ownerId) throw new MediaError('FORBIDDEN', 'This brand has no owner account.');
  await checkLimits(strapi, { ownerId, user }, c);

  const assetUuid = keys.uuid();
  const versionUuid = keys.uuid();
  try {
    await strapi.db.transaction(async () => {
      const asset = await strapi.documents(ASSET).create({
        data: {
          uuid: assetUuid, brand: brand.documentId, ownerId, displayName: title, originalFilename: null, folderUuid,
          status: 'ready', mediaKind: kind, sourceType: 'external', externalProvider: link.provider,
          currentVersionUuid: versionUuid, platformTags: tags, revision: 1, uploadedBy: user.id,
        },
      });
      await strapi.documents(VERSION).create({
        data: {
          uuid: versionUuid, asset: asset.documentId, sourceType: 'external', revisionNumber: 1, revisionKey: `${assetUuid}:1`,
          externalUrl: link.url, externalProvider: link.provider, externalPurpose: link.purpose,
          width: meta.width, height: meta.height, durationMs: meta.durationMs, metadataOrigin: meta.metadataOrigin,
          bytes: '0', thumbnailBytes: 0, status: 'ready', uploadedBy: user.id, ...(idempotencyKey ? { idempotencyKey } : {}),
        },
      });
    });
  } catch (e) {
    // The same key raced in from a double click: hand back what the first request made.
    if (idempotencyKey && /unique/i.test(String(e?.message))) {
      const first = await replay(strapi, idempotencyKey);
      if (first) return first;
    }
    throw e;
  }
  // The link itself is never logged (it may carry an access key): title and provider only.
  await record(strapi, {
    brandId: brand.documentId, actor: user, action: 'media.link_added', entityType: 'media', entityId: assetUuid, entityTitle: title,
    changes: [{ field: 'source', from: null, to: link.provider }],
  });
  return library.viewByUuid(strapi, assetUuid);
}

/**
 * POST /media/:assetId/revisions/external — the file changed at its source (or a
 * better link): a new revision becomes current. Posts keep their exact revision.
 * `{ revision }` (the asset's) guards against two people replacing at once.
 */
async function revise(strapi, { asset, user, input }) {
  const c = mediaConfig();
  if (!c.externalLinksEnabled) throw new MediaError('EXTERNAL_LINKS_DISABLED', 'Adding links is turned off right now.', { permanent: false });
  if (!library.isExternal(asset)) throw new MediaError('CONFLICT', 'Only links can get a new link revision.');
  if (asset.status !== 'ready') throw new MediaError('CONFLICT', 'Restore this file before changing it.');
  const body = input && typeof input === 'object' ? input : {};
  checkUnknown(body, REVISE_FIELDS);
  const revision = Number(body.revision);
  if (!Number.isInteger(revision)) throw new MediaError('INVALID_INPUT', 'revision is required', { fieldErrors: { revision: 'required' } });
  const current = library.currentVersion(asset);
  const link = linkOf({ ...body, purpose: body.purpose ?? current?.externalPurpose ?? undefined }, c);
  const meta = metadataOf(body);
  const idempotencyKey = idemKey(user, body);
  const again = await replay(strapi, idempotencyKey);
  if (again) return again;
  await checkLimits(strapi, { ownerId: asset.ownerId, user }, c);

  const number = Math.max(0, ...(asset.versions ?? []).map((v) => v.revisionNumber ?? 1)) + 1;
  const versionUuid = keys.uuid();
  let created = false;
  try {
    await strapi.db.transaction(async () => {
      const r = await strapi.db.query(ASSET).updateMany({
        where: { uuid: asset.uuid, revision, status: 'ready' },
        data: { currentVersionUuid: versionUuid, externalProvider: link.provider, revision: revision + 1 },
      });
      if (!r.count) return;
      // Unique revisionKey: two replacements can never get the same number.
      await strapi.documents(VERSION).create({
        data: {
          uuid: versionUuid, asset: asset.documentId, sourceType: 'external', revisionNumber: number, revisionKey: `${asset.uuid}:${number}`,
          externalUrl: link.url, externalProvider: link.provider, externalPurpose: link.purpose,
          width: meta.width, height: meta.height, durationMs: meta.durationMs, metadataOrigin: meta.metadataOrigin,
          bytes: '0', thumbnailBytes: 0, status: 'ready', uploadedBy: user.id, ...(idempotencyKey ? { idempotencyKey } : {}),
        },
      });
      created = true;
    });
  } catch (e) {
    if (/unique/i.test(String(e?.message))) {
      const first = await replay(strapi, idempotencyKey);
      if (first) return first;
      throw new MediaError('CONFLICT', 'This file was changed by someone else. Reload and try again.');
    }
    throw e;
  }
  if (!created) throw new MediaError('CONFLICT', 'This file was changed by someone else. Reload and try again.');
  await record(strapi, {
    brandId: asset.brand.documentId, actor: user, action: 'media.link_revised', entityType: 'media', entityId: asset.uuid, entityTitle: asset.displayName,
    changes: [{ field: 'revision', from: current?.revisionNumber ?? 1, to: number }],
  });
  return library.viewByUuid(strapi, asset.uuid);
}

/**
 * GET /media/:assetId/revisions — every revision (newest first) and where each is
 * used, so nobody removes or replaces work blindly. Usage lists only posts in
 * the asset's own brand (references can't cross brands).
 */
async function revisions(strapi, { asset }) {
  const versions = [...(asset.versions ?? [])].filter((v) => v.status !== 'deleted').sort((a, b) => (b.revisionNumber ?? 1) - (a.revisionNumber ?? 1));
  const refs = await strapi.db.query(REF).findMany({
    where: { versionUuid: { $in: versions.map((v) => v.uuid) }, destination: { id: { $notNull: true } }, brand: { documentId: asset.brand.documentId } },
    select: ['uuid', 'versionUuid', 'reviewStatus'],
    populate: { destination: { select: ['documentId', 'platform', 'status'], populate: { content: { select: ['documentId', 'title'] } } } },
    limit: 500,
  });
  const usage = (uuid) => refs.filter((r) => r.versionUuid === uuid && r.destination?.content).map((r) => ({
    referenceId: r.uuid, reviewStatus: r.reviewStatus, destinationId: r.destination.documentId, platform: r.destination.platform,
    destinationStatus: r.destination.status, contentId: r.destination.content.documentId, contentTitle: r.destination.content.title,
  }));
  return versions.map((v) => ({ ...library.revisionView(v), current: v.uuid === asset.currentVersionUuid, usedBy: usage(v.uuid) }));
}

module.exports = { create, revise, revisions, URL_MESSAGES, DEST };
