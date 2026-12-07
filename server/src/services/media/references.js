'use strict';

/**
 * Library media attached to a post's platforms (plannity-hybrid-media-spec.md
 * §3, §4 Content editor / Review screen, §5 ContentMediaReference + MediaReview).
 *
 *  - A reference points at one exact revision; a newer revision of the same
 *    file never moves it. Pointing it at another revision is explicit and
 *    starts its review again.
 *  - Its review belongs to this destination only (approving the video for
 *    Instagram doesn't approve it for TikTok).
 *  - Adding, removing or moving media is a material change of the destination
 *    (revision bumped, earlier approval for automatic posting cleared).
 *  - Removing a reference never deletes the file; a file in use can't be trashed.
 *  - Automatic posting never uses these (services/publisher.js blocks it).
 * Rules: utils/media-refs.js. Callers have checked content permissions.
 */
const { mediaConfig } = require('./config');
const { MediaError } = require('./errors');
const keys = require('./keys');
const library = require('./library');
const { record } = require('../activity');
const R = require('../../utils/media-refs');

const REF = 'api::media.media-reference';
const VERSION = 'api::media.media-version';
const DEST = 'api::publish-destination.publish-destination';
const iso = (d) => (d ? new Date(d).toISOString() : null);
const userView = (u) => (u ? { id: String(u.id), name: u.name || u.username || '' } : null);

const REF_POPULATE = {
  destination: { fields: ['documentId', 'platform', 'status', 'mode', 'externalPostUrl'] },
  reviewedBy: { fields: ['id', 'name', 'username'] },
  addedBy: { fields: ['id', 'name', 'username'] },
};

/** Versions (with their asset) for a set of version uuids. */
async function versionsByUuid(strapi, uuids) {
  if (!uuids.length) return new Map();
  const rows = await strapi.documents(VERSION).findMany({
    filters: { uuid: { $in: [...new Set(uuids)] } },
    populate: { asset: { populate: library.ASSET_POPULATE } },
    limit: uuids.length,
  });
  return new Map(rows.map((v) => [v.uuid, v]));
}

/** What the app sees of one reference: the exact revision, the file it belongs to, and its review. */
function view(ref, version) {
  const asset = version?.asset ?? null;
  const rev = version ? library.revisionView(version) : null;
  const latest = asset ? library.currentVersion(asset) : null;
  return {
    id: ref.uuid,
    destinationId: ref.destination?.documentId ?? null,
    assetId: ref.assetUuid,
    versionId: ref.versionUuid,
    sortOrder: ref.sortOrder ?? 0,
    title: asset ? asset.displayName || asset.originalFilename || 'media' : null,
    kind: asset ? asset.mediaKind || 'image' : null,
    assetStatus: asset?.status ?? 'deleted',
    revision: rev,
    /** The file has a newer revision than the one this post uses. */
    latestVersionId: latest?.uuid ?? null,
    latestRevisionNumber: latest?.revisionNumber ?? (latest ? 1 : null),
    reviewStatus: ref.reviewStatus,
    reviewNote: ref.reviewNote ?? null,
    reviewedBy: userView(ref.reviewedBy),
    reviewedAt: iso(ref.reviewedAt),
    addedBy: userView(ref.addedBy),
    createdAt: iso(ref.createdAt),
  };
}

async function refsOf(strapi, destDocumentIds) {
  if (!destDocumentIds.length) return [];
  return strapi.documents(REF).findMany({
    filters: { destination: { documentId: { $in: destDocumentIds } } },
    populate: REF_POPULATE, sort: [{ sortOrder: 'asc' }, { id: 'asc' }], limit: destDocumentIds.length * 50,
  });
}

/** GET /contents/:id/media — every platform's media of a post, with review and readiness per platform. */
async function forContent(strapi, contentDocumentId) {
  const dests = await strapi.documents(DEST).findMany({ filters: { content: { documentId: contentDocumentId } }, sort: 'id:asc', limit: 20 });
  const refs = await refsOf(strapi, dests.map((d) => d.documentId));
  const versions = await versionsByUuid(strapi, refs.map((r) => r.versionUuid));
  const out = {};
  for (const d of dests) {
    const mine = refs.filter((r) => r.destination?.documentId === d.documentId).map((r) => view(r, versions.get(r.versionUuid)));
    out[d.documentId] = { references: mine, readiness: R.readiness(mine.map((m) => ({ reviewStatus: m.reviewStatus, source: m.revision?.source ?? 'native' })), d) };
  }
  return { destinations: out, maxPerDestination: mediaConfig().maxRefsPerDestination };
}

/** For the publisher: the sources of a destination's references (automatic posting can't use them). */
async function sourcesFor(strapi, destDocumentId) {
  const refs = await refsOf(strapi, [destDocumentId]);
  const versions = await versionsByUuid(strapi, refs.map((r) => r.versionUuid));
  return refs.map((r) => ({ source: library.isExternal(versions.get(r.versionUuid)) ? 'external' : 'native', reviewStatus: r.reviewStatus }));
}

/** Material change of the destination: what would be posted changed, so earlier approval no longer holds. */
async function bumpDestination(strapi, dest) {
  const fresh = await strapi.documents(DEST).findOne({ documentId: dest.documentId, fields: ['revision'] });
  await strapi.documents(DEST).update({ documentId: dest.documentId, data: { revision: Number(fresh?.revision || 1) + 1, approvedRevision: null } });
}

function failAttach(code) {
  const map = {
    not_found: ['NOT_FOUND', 'File not found'],
    destination_locked: ['CONFLICT', 'This platform is scheduled or posted. Cancel or undo that first.'],
    not_ready: ['CONFLICT', 'This file is not available (in the trash or deleted).'],
    duplicate: ['CONFLICT', 'This revision is already on this platform.'],
    too_many: ['INVALID_INPUT', `A platform can have up to ${mediaConfig().maxRefsPerDestination} media items.`],
  };
  const [code2, msg] = map[code] ?? ['INVALID_INPUT', 'This media can’t be added.'];
  throw new MediaError(code2, msg, { fieldErrors: { media: code } });
}

async function findRef(strapi, dest, refId) {
  if (typeof refId !== 'string' || refId.length > 64) throw new MediaError('NOT_FOUND', 'Not found');
  const ref = await strapi.documents(REF).findFirst({ filters: { uuid: refId, destination: { documentId: dest.documentId } }, populate: REF_POPULATE });
  if (!ref) throw new MediaError('NOT_FOUND', 'This media was already removed from the post.');
  return ref;
}

const log = (strapi, content, user, action, changes) => record(strapi, {
  brandId: content.brand?.documentId, actor: user, action, entityType: 'content', entityId: content.documentId, entityTitle: content.title, changes,
});

/** POST /destinations/:id/media { assetId, versionId? } — attach a revision (default: the file's current one). */
async function attach(strapi, { dest, content, user, input }) {
  const body = input && typeof input === 'object' ? input : {};
  const asset = await library.findAsset(strapi, String(body.assetId ?? ''));
  const brandId = content.brand?.documentId;
  const sameBrand = !!asset && asset.brand?.documentId === brandId;
  const version = asset ? (body.versionId ? (asset.versions ?? []).find((v) => v.uuid === String(body.versionId)) : library.currentVersion(asset)) : null;
  const existing = await refsOf(strapi, [dest.documentId]);
  const c = mediaConfig();
  const err = R.attachError({
    destStatus: dest.status, count: existing.length, max: c.maxRefsPerDestination,
    alreadyThere: !!version && existing.some((r) => r.versionUuid === version.uuid), asset, version, sameBrand,
  });
  if (err) failAttach(err);

  const uuid = keys.uuid();
  try {
    await strapi.db.transaction(async () => {
      await strapi.documents(REF).create({
        data: {
          uuid, destination: dest.documentId, brand: brandId, assetUuid: asset.uuid, versionUuid: version.uuid,
          refKey: `${dest.documentId}:${version.uuid}`, sortOrder: existing.length ? Math.max(...existing.map((r) => r.sortOrder ?? 0)) + 1 : 0,
          reviewStatus: 'pending', addedBy: user.id,
        },
      });
      await bumpDestination(strapi, dest);
    });
  } catch (e) {
    if (/unique/i.test(String(e?.message))) failAttach('duplicate');
    throw e;
  }
  await log(strapi, content, user, 'content.media_attached', [{ field: 'media', from: null, to: `${asset.displayName} (${dest.platform})` }]);
  return forContent(strapi, content.documentId);
}

/** Destinations whose media can't change (scheduled automatically, posting, posted). */
function assertEditable(dest) {
  if (R.LOCKED_STATUSES.includes(dest.status)) throw new MediaError('CONFLICT', 'This platform is scheduled or posted. Cancel or undo that first.', { fieldErrors: { media: 'destination_locked' } });
}

/** DELETE /destinations/:id/media/:refId — removes it from this platform only; the file stays in the library. */
async function detach(strapi, { dest, content, user, refId }) {
  assertEditable(dest);
  const ref = await findRef(strapi, dest, refId);
  const versions = await versionsByUuid(strapi, [ref.versionUuid]);
  await strapi.db.transaction(async () => {
    await strapi.documents(REF).delete({ documentId: ref.documentId });
    await bumpDestination(strapi, dest);
  });
  const title = versions.get(ref.versionUuid)?.asset?.displayName ?? '';
  await log(strapi, content, user, 'content.media_detached', [{ field: 'media', from: `${title} (${dest.platform})`, to: null }]);
  return forContent(strapi, content.documentId);
}

/** POST /destinations/:id/media/:refId/review { action: approve | request_changes | reset, note? } */
async function review(strapi, { dest, content, user, refId, input }) {
  const body = input && typeof input === 'object' ? input : {};
  const err = R.reviewError(body.action, { note: body.note });
  if (err) throw new MediaError('INVALID_INPUT', err === 'note_required' ? 'Say what should change.' : 'Invalid review', { fieldErrors: { [err === 'invalid_action' ? 'action' : 'note']: err } });
  if (dest.status === 'published' || dest.status === 'publishing') throw new MediaError('CONFLICT', 'This platform is already posted.', { fieldErrors: { media: 'destination_locked' } });
  const ref = await findRef(strapi, dest, refId);
  const status = R.REVIEW_ACTIONS[body.action];
  const note = body.note ? String(body.note).trim().slice(0, 1000) : null;
  await strapi.documents(REF).update({
    documentId: ref.documentId,
    data: status === 'pending'
      ? { reviewStatus: 'pending', reviewNote: null, reviewedBy: null, reviewedAt: null }
      : { reviewStatus: status, reviewNote: note, reviewedBy: user.id, reviewedAt: new Date().toISOString() },
  });
  const versions = await versionsByUuid(strapi, [ref.versionUuid]);
  const title = versions.get(ref.versionUuid)?.asset?.displayName ?? '';
  await log(strapi, content, user, `content.media_${status === 'approved' ? 'approved' : status === 'pending' ? 'review_reset' : 'changes_requested'}`,
    [{ field: 'mediaReview', from: ref.reviewStatus, to: status }, ...(note ? [{ field: 'note', from: null, to: note }] : []), { field: 'media', from: null, to: `${title} (${dest.platform})` }]);
  return forContent(strapi, content.documentId);
}

/** POST /destinations/:id/media/:refId/revision { versionId } — use another revision of the same file; review starts over. */
async function switchRevision(strapi, { dest, content, user, refId, input }) {
  assertEditable(dest);
  const ref = await findRef(strapi, dest, refId);
  const asset = await library.findAsset(strapi, ref.assetUuid);
  const target = String(input?.versionId ?? '');
  const version = (asset?.versions ?? []).find((v) => v.uuid === target);
  if (!asset || asset.status !== 'ready' || !version || version.status !== 'ready') throw new MediaError('NOT_FOUND', 'That revision is not available.');
  if (version.uuid === ref.versionUuid) return forContent(strapi, content.documentId);
  const from = (asset.versions ?? []).find((v) => v.uuid === ref.versionUuid);
  try {
    await strapi.db.transaction(async () => {
      await strapi.documents(REF).update({
        documentId: ref.documentId,
        data: { versionUuid: version.uuid, refKey: `${dest.documentId}:${version.uuid}`, reviewStatus: 'pending', reviewNote: null, reviewedBy: null, reviewedAt: null },
      });
      await bumpDestination(strapi, dest);
    });
  } catch (e) {
    if (/unique/i.test(String(e?.message))) failAttach('duplicate');
    throw e;
  }
  await log(strapi, content, user, 'content.media_revision_changed', [{ field: 'revision', from: from?.revisionNumber ?? 1, to: version.revisionNumber ?? 1 }, { field: 'media', from: null, to: `${asset.displayName} (${dest.platform})` }]);
  return forContent(strapi, content.documentId);
}

/** A platform was removed from a post: its references go too (the files stay in the library). */
async function removeForDestinations(strapi, destDocumentIds) {
  if (!destDocumentIds.length) return 0;
  const rows = await strapi.db.query(REF).findMany({ where: { destination: { documentId: { $in: destDocumentIds } } }, select: ['id'], limit: destDocumentIds.length * 50 });
  if (!rows.length) return 0;
  const r = await strapi.db.query(REF).deleteMany({ where: { id: { $in: rows.map((x) => x.id) } } });
  return r?.count ?? 0;
}

module.exports = { forContent, sourcesFor, attach, detach, review, switchRevision, removeForDestinations, view, REF };
