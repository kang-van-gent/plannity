'use strict';

/**
 * Direct-to-storage uploads (spec §6):
 *
 *   initiate  → quota reserved, session `reserved`, short-lived signed PUT URL
 *   (browser PUTs the file straight to the private quarantine bucket)
 *   complete  → `verifying` + a durable verify job (same transaction)
 *   verify    → real bytes checked, immutable final copy + thumbnail written,
 *               then asset/version created and reserved → used, all at once
 *
 * Every ending (ready, failed, expired, cancelled) is a conditional state
 * change, so the reservation is settled or released exactly once however many
 * times a request or job repeats. Nothing here holds a DB transaction open
 * across a network call.
 */
const { mediaConfig, quotaFor } = require('./config');
const { MediaError, StorageUnavailable, isMediaError } = require('./errors');
const keys = require('./keys');
const { inspectImage, ALLOWED } = require('./image');
const { storage } = require('./providers');
const quota = require('./quota');
const jobs = require('./jobs');
const { ownerOfBrand, planOf } = require('../entitlements');
const { roleFor } = require('../../utils/brand-access');
const { roleCan } = require('../../utils/permissions');
const { record } = require('../activity');

const SESSION = 'api::media.media-upload';
const ASSET = 'api::media.media-asset';
const VERSION = 'api::media.media-version';
const ACTIVE = ['reserved', 'uploading', 'verifying'];
const PENDING = ['reserved', 'uploading'];
const PLATFORMS = ['facebook', 'instagram', 'tiktok'];
const INPUT_FIELDS = new Set(['filename', 'mime', 'bytes', 'platformTags', 'idempotencyKey', 'folderId', 'productIds']);

const iso = (d) => new Date(d).toISOString();
const n = (v) => Number(v ?? 0) || 0;

function platformTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => !PLATFORMS.includes(v))) {
    throw new MediaError('INVALID_INPUT', 'Unknown platform tag', { fieldErrors: { platformTags: 'invalid' } });
  }
  return [...new Set(value)];
}

/** What the app sees of a session. Never a key, bucket or URL. */
function sessionView(s, asset = null) {
  return {
    id: s.uuid,
    state: s.state,
    filename: s.filename,
    bytes: n(s.expectedBytes),
    mime: s.expectedMime,
    errorCode: s.errorCode ?? null,
    expiresAt: s.expiresAt ? iso(s.expiresAt) : null,
    assetId: s.state === 'ready' ? s.assetUuid : null,
    asset,
  };
}

async function findSession(strapi, uuid) {
  if (typeof uuid !== 'string' || uuid.length > 64) return null;
  return strapi.documents(SESSION).findFirst({
    filters: { uuid },
    populate: { actor: { fields: ['id', 'name', 'username', 'email'] }, brand: { fields: ['documentId', 'name', 'archivedAt'] } },
  });
}

/** A session of this user, or NOT_FOUND (other people's sessions don't exist for them). */
async function ownSession(strapi, user, uuid) {
  const s = await findSession(strapi, uuid);
  if (!s || s.actor?.id !== user.id) throw new MediaError('NOT_FOUND', 'Upload not found');
  return s;
}

async function sign(strapi, s, c) {
  const st = storage(strapi);
  const left = Math.floor((new Date(s.expiresAt).getTime() - Date.now()) / 1000);
  const expiresIn = Math.max(1, Math.min(c.uploadUrlTtl, left));
  const signed = await st.quarantine.signUpload({ key: s.stagingKey, contentType: s.expectedMime, bytes: n(s.expectedBytes), expiresIn });
  const urlExpiresAt = new Date(Date.now() + expiresIn * 1000);
  if (!s.urlExpiresAt || urlExpiresAt > new Date(s.urlExpiresAt)) {
    await strapi.db.query(SESSION).update({ where: { id: s.id }, data: { urlExpiresAt } });
  }
  return { url: signed.url, method: signed.method, headers: signed.headers, expiresAt: iso(urlExpiresAt) };
}

/**
 * Ends a session that is in one of `from` states: releases its reservation once
 * and schedules the staging cleanup (after its last upload URL has expired, so
 * a replayed PUT is removed too). Returns false if it had already ended.
 */
async function endSession(strapi, s, from, to, errorCode = null, extraKeys = []) {
  let ended = false;
  await strapi.db.transaction(async ({ trx }) => {
    const r = await strapi.db.query(SESSION).updateMany({
      where: { uuid: s.uuid, state: { $in: from } },
      data: { state: to, errorCode, finishedAt: new Date() },
    });
    if (!r.count) return;
    ended = true;
    await quota.applyDelta(strapi, trx, {
      ownerKey: quota.ownerKeyOf(s.ownerId), reservedDelta: -n(s.reservedBytes),
      eventId: `release:${s.uuid}`, reason: `upload_${to}`, ref: s.uuid,
    });
    await jobs.enqueue(strapi, {
      type: 'cleanup_staging', operationKey: `cleanup:${s.uuid}`,
      payload: { sessionId: s.uuid, keys: extraKeys },
      runAt: new Date(Math.max(Date.now(), new Date(s.urlExpiresAt).getTime()) + 60_000),
    });
  });
  return ended;
}

async function expireIfDue(strapi, s) {
  if (PENDING.includes(s.state) && new Date(s.expiresAt) < new Date()) {
    await endSession(strapi, s, PENDING, 'expired', 'UPLOAD_EXPIRED');
    return true;
  }
  return false;
}

/** Throws RATE_LIMITED when the person has too many uploads open or started recently. */
async function checkRate(strapi, user, c) {
  const docs = strapi.documents(SESSION);
  const [recent, active] = await Promise.all([
    docs.count({ filters: { actor: { id: user.id }, createdAt: { $gt: iso(Date.now() - 3600_000) } } }),
    docs.count({ filters: { actor: { id: user.id }, state: { $in: ACTIVE }, expiresAt: { $gt: iso(Date.now()) } } }),
  ]);
  if (recent >= c.maxInitiationsPerHour) throw new MediaError('RATE_LIMITED', 'Too many uploads in the last hour. Please wait a little.', { retryAfter: 600 });
  if (active >= c.maxActiveSessions) throw new MediaError('RATE_LIMITED', 'Wait for the current uploads to finish.', { retryAfter: 3 });
}

/**
 * Starts one upload. `brand` was already checked for `media.upload` by the controller.
 * Idempotent per (user, idempotencyKey): repeating returns the same session.
 */
async function initiate(strapi, { user, brand, input }) {
  const c = mediaConfig();
  if (!c.uploadEnabled) throw new MediaError('UPLOADS_DISABLED', 'Media uploads are not turned on yet.', { permanent: false });
  if (!c.ready) {
    strapi.log.error(`[media] storage misconfigured: ${c.problems.join('; ')}`);
    throw new MediaError('STORAGE_UNAVAILABLE', 'Media storage is not available right now.', { permanent: false });
  }
  if (brand.archivedAt) throw new MediaError('FORBIDDEN', 'This brand is archived.');

  const body = input && typeof input === 'object' ? input : {};
  const unknown = Object.keys(body).filter((k) => !INPUT_FIELDS.has(k));
  if (unknown.length) throw new MediaError('INVALID_INPUT', `Unknown field: ${unknown[0]}`, { fieldErrors: { [unknown[0]]: 'unknown' } });
  if (body.folderId || (Array.isArray(body.productIds) && body.productIds.length)) {
    throw new MediaError('INVALID_INPUT', 'Folders and products are not available yet.', { fieldErrors: { folderId: 'unsupported' } });
  }
  const idem = String(body.idempotencyKey ?? '');
  if (!/^[\w-]{8,80}$/.test(idem)) throw new MediaError('INVALID_INPUT', 'idempotencyKey is required', { fieldErrors: { idempotencyKey: 'invalid' } });
  if (typeof body.filename !== 'string' || !body.filename.trim() || body.filename.length > 255) {
    throw new MediaError('INVALID_INPUT', 'A file name is required', { fieldErrors: { filename: 'invalid' } });
  }
  if (!ALLOWED.includes(body.mime)) throw new MediaError('UNSUPPORTED_TYPE', 'Only JPG, PNG and WebP images can be uploaded.');
  const bytes = Number(body.bytes);
  if (!Number.isSafeInteger(bytes) || bytes <= 0) throw new MediaError('INVALID_INPUT', 'The file is empty.', { fieldErrors: { bytes: 'invalid' } });
  if (bytes > c.maxImageBytes) throw new MediaError('FILE_TOO_LARGE', `Images can be up to ${Math.floor(c.maxImageBytes / 1_000_000)} MB.`);
  const tags = platformTags(body.platformTags);
  const filename = keys.safeFilename(body.filename);

  // Same request again (retry, double click): same session, fresh URL if it's still open.
  const idempotencyKey = `${user.id}:${idem}`;
  const again = await strapi.documents(SESSION).findFirst({ filters: { idempotencyKey }, populate: { brand: { fields: ['documentId'] } } });
  if (again) return resume(strapi, again, brand, c);

  await checkRate(strapi, user, c);
  const ownerId = await ownerOfBrand(strapi, brand.documentId);
  if (!ownerId) throw new MediaError('FORBIDDEN', 'This brand has no owner account.');
  const plan = await planOf(strapi, ownerId);
  const ownerKey = quota.ownerKeyOf(ownerId);
  await quota.ensureAccount(strapi, ownerKey, quotaFor(c, plan.planKey), c.policyVersion);
  await quota.ensureAccount(strapi, quota.GLOBAL, c.globalBudget, c.policyVersion);

  const sessionId = keys.uuid();
  const reservedBytes = bytes + c.thumbnailBudget;
  const now = Date.now();
  const data = {
    uuid: sessionId, actor: user.id, brand: brand.documentId, ownerId,
    storageProvider: c.provider, stagingBucket: storage(strapi).quarantine.name,
    stagingKey: keys.stagingKey({ ownerId, brandId: brand.documentId, sessionId }),
    assetUuid: keys.uuid(), versionUuid: keys.uuid(),
    filename, expectedBytes: String(bytes), expectedMime: body.mime, reservedBytes: String(reservedBytes),
    platformTags: tags, state: 'reserved', idempotencyKey,
    expiresAt: new Date(now + c.sessionTtl * 1000), urlExpiresAt: new Date(now + c.uploadUrlTtl * 1000),
  };

  let created;
  try {
    await strapi.db.transaction(async ({ trx }) => {
      const mine = await quota.applyDelta(strapi, trx, { ownerKey, reservedDelta: reservedBytes, eventId: `reserve:${sessionId}`, reason: 'upload_reserved', ref: sessionId, withinLimit: true });
      if (mine === 'over_limit') throw new MediaError('QUOTA_EXCEEDED', 'Your storage is full. Delete files or upgrade your plan to upload more.');
      const all = await quota.applyDelta(strapi, trx, { ownerKey: quota.GLOBAL, reservedDelta: reservedBytes, eventId: `reserve:${sessionId}:global`, reason: 'upload_reserved', ref: sessionId, withinLimit: true });
      if (all === 'over_limit') {
        strapi.log.error('[media] global storage budget reached — new uploads are paused (MEDIA_GLOBAL_BUDGET_BYTES)');
        throw new MediaError('STORAGE_UNAVAILABLE', 'Uploads are paused right now. Please try again later.', { permanent: false });
      }
      created = await strapi.documents(SESSION).create({ data });
    });
  } catch (e) {
    if (isMediaError(e)) throw e;
    // Unique idempotency key: a parallel identical request won — use its session.
    const winner = await strapi.documents(SESSION).findFirst({ filters: { idempotencyKey }, populate: { brand: { fields: ['documentId'] } } });
    if (winner) return resume(strapi, winner, brand, c);
    throw e;
  }
  await budgetWarning(strapi);

  const s = { ...created, ...data, uuid: sessionId };
  try {
    return { session: sessionView(s), upload: await sign(strapi, s, c) };
  } catch (e) {
    await endSession(strapi, s, PENDING, 'failed', 'STORAGE_UNAVAILABLE');
    throw e;
  }
}

async function resume(strapi, s, brand, c) {
  if (s.brand?.documentId !== brand.documentId) throw new MediaError('CONFLICT', 'This upload key was used for another brand.');
  if (await expireIfDue(strapi, s)) return { session: sessionView({ ...s, state: 'expired', errorCode: 'UPLOAD_EXPIRED' }), upload: null };
  if (!PENDING.includes(s.state)) return { session: sessionView(s), upload: null };
  return { session: sessionView(s), upload: await sign(strapi, s, c) };
}

/** A new upload URL for a session that's still open (the old one expired before the PUT). */
async function renewUrl(strapi, { user, sessionId }) {
  const c = mediaConfig();
  const s = await ownSession(strapi, user, sessionId);
  if (await expireIfDue(strapi, s)) throw new MediaError('UPLOAD_EXPIRED', 'This upload expired. Please upload the file again.');
  if (!PENDING.includes(s.state)) throw new MediaError('CONFLICT', 'This upload is already finished.');
  if (!c.canUpload) throw new MediaError('UPLOADS_DISABLED', 'Media uploads are not turned on right now.', { permanent: false });
  return { session: sessionView(s), upload: await sign(strapi, s, c) };
}

/** The browser finished its PUT: verify it (202). Repeating is harmless. */
async function complete(strapi, { user, sessionId }) {
  const s = await ownSession(strapi, user, sessionId);
  if (!PENDING.includes(s.state)) return sessionView(s);
  if (await expireIfDue(strapi, s)) throw new MediaError('UPLOAD_EXPIRED', 'This upload expired. Please upload the file again.');
  const role = await roleFor(strapi, s.brand?.documentId, user.id);
  if (!roleCan(role, 'media.upload')) {
    await endSession(strapi, s, PENDING, 'failed', 'FORBIDDEN');
    throw new MediaError('FORBIDDEN', 'You can no longer upload to this brand.');
  }
  await strapi.db.transaction(async () => {
    const r = await strapi.db.query(SESSION).updateMany({ where: { uuid: s.uuid, state: { $in: PENDING } }, data: { state: 'verifying' } });
    if (r.count) await jobs.enqueue(strapi, { type: 'verify', operationKey: `verify:${s.uuid}`, payload: { sessionId: s.uuid } });
  });
  jobs.kick(strapi);
  return sessionView({ ...s, state: 'verifying' });
}

async function status(strapi, { user, sessionId }) {
  let s = await ownSession(strapi, user, sessionId);
  if (await expireIfDue(strapi, s)) s = await findSession(strapi, sessionId);
  let asset = null;
  if (s.state === 'ready') {
    const library = require('./library');
    asset = await library.viewByUuid(strapi, s.assetUuid);
  }
  return sessionView(s, asset);
}

async function cancel(strapi, { user, sessionId }) {
  const s = await ownSession(strapi, user, sessionId);
  await endSession(strapi, s, PENDING, 'cancelled', null);
  return sessionView(await findSession(strapi, sessionId));
}

/* ------------------------------------------------------------------ worker */

/**
 * Verify job: checks the real bytes, writes the immutable final objects, then
 * commits asset + version + quota in one transaction. Safe to re-run at any
 * point (crash, lease expiry): final keys are fixed per session and are never
 * overwritten — an existing object is accepted only if its checksum matches.
 */
async function verify(strapi, { sessionId }, job) {
  const c = mediaConfig();
  const s = await findSession(strapi, sessionId);
  if (!s || s.state !== 'verifying') return;
  const st = storage(strapi);
  const fail = (code, extraKeys = []) => endSession(strapi, s, ['verifying'], 'failed', code, extraKeys);
  const expected = n(s.expectedBytes);

  const head = await st.quarantine.head(s.stagingKey);
  if (!head) {
    if ((job?.attempts ?? 1) < 3) throw new StorageUnavailable('staging object not found yet');
    return fail('PROCESSING_FAILED');
  }
  if (head.bytes !== expected) return fail('SIZE_MISMATCH');
  if (head.bytes > c.maxImageBytes) return fail('FILE_TOO_LARGE');

  const read = await st.quarantine.readBuffer(s.stagingKey, { maxBytes: expected, ifMatch: head.etag ?? undefined });
  if (!read) throw new StorageUnavailable('staging object disappeared');
  if (read.changed) return fail('PROCESSING_FAILED'); // replaced between HEAD and GET
  if (read.tooLarge || read.buffer.length !== expected) return fail('SIZE_MISMATCH');

  let info;
  try {
    info = await inspectImage(read.buffer, c, { expectedMime: s.expectedMime });
  } catch (e) {
    if (isMediaError(e)) return fail(e.code);
    throw e;
  }

  const ids = { ownerId: s.ownerId, brandId: s.brand.documentId, assetId: s.assetUuid, versionId: s.versionUuid };
  const objectKey = keys.originalKey(ids, info.mime);
  const thumbnailKey = keys.thumbnailKey(ids);
  const original = await writeOnce(st.media, { key: objectKey, body: read.buffer, contentType: info.mime, sha256: info.sha256 });
  if (!original) return fail('PROCESSING_FAILED');
  const thumbSha = require('node:crypto').createHash('sha256').update(info.thumbnail).digest('hex');
  const thumb = await writeOnce(st.media, { key: thumbnailKey, body: info.thumbnail, contentType: 'image/webp', sha256: thumbSha, derived: true });
  if (!thumb) return fail('PROCESSING_FAILED', [objectKey]);

  // Commit: the person must still be allowed to upload, and the brand still active.
  const brand = await strapi.documents('api::brand.brand').findOne({ documentId: s.brand.documentId, fields: ['documentId', 'archivedAt'] });
  const role = brand && s.actor ? await roleFor(strapi, brand.documentId, s.actor.id) : null;
  if (!brand || brand.archivedAt || !roleCan(role, 'media.upload')) return fail('FORBIDDEN', [objectKey, thumbnailKey]);

  const thumbBytes = thumb.bytes;
  const used = info.bytes + thumbBytes;
  let committed = false;
  await strapi.db.transaction(async ({ trx }) => {
    const r = await strapi.db.query(SESSION).updateMany({ where: { uuid: s.uuid, state: 'verifying' }, data: { state: 'ready', finishedAt: new Date(), errorCode: null } });
    if (!r.count) return;
    committed = true;
    const asset = await strapi.documents(ASSET).create({
      data: {
        uuid: s.assetUuid, brand: brand.documentId, ownerId: s.ownerId,
        displayName: s.filename.replace(/\.[a-z0-9]{2,5}$/i, '') || s.filename, originalFilename: s.filename,
        status: 'ready', currentVersionUuid: s.versionUuid, platformTags: s.platformTags ?? [], revision: 1, uploadedBy: s.actor.id,
      },
    });
    await strapi.documents(VERSION).create({
      data: {
        uuid: s.versionUuid, asset: asset.documentId, storageProvider: s.storageProvider, bucket: st.media.name,
        objectKey, thumbnailKey, bytes: String(info.bytes), thumbnailBytes: thumbBytes, mime: info.mime,
        width: info.width, height: info.height, sha256: info.sha256, etag: original.etag, status: 'ready', uploadedBy: s.actor.id,
      },
    });
    await quota.applyDelta(strapi, trx, { ownerKey: quota.ownerKeyOf(s.ownerId), usedDelta: used, reservedDelta: -n(s.reservedBytes), eventId: `settle:${s.uuid}`, reason: 'upload_ready', ref: s.versionUuid });
    // Global: the staging copy still exists, so its reservation stays until cleanup.
    await quota.applyDelta(strapi, trx, { ownerKey: quota.GLOBAL, usedDelta: used, eventId: `settle:${s.uuid}:global`, reason: 'upload_ready', ref: s.versionUuid });
    await jobs.enqueue(strapi, {
      type: 'cleanup_staging', operationKey: `cleanup:${s.uuid}`, payload: { sessionId: s.uuid, keys: [] },
      runAt: new Date(Math.max(Date.now(), new Date(s.urlExpiresAt).getTime()) + 60_000),
    });
  });
  if (committed) {
    await record(strapi, {
      brandId: brand.documentId, actor: s.actor, action: 'media.uploaded', entityType: 'media',
      entityId: s.assetUuid, entityTitle: s.filename, changes: [{ field: 'file', from: null, to: s.filename }],
    });
  }
}

/**
 * Writes an immutable object, or accepts the one already there if it's the
 * same file (a previous attempt wrote it). Returns { etag, bytes } or null on a
 * conflicting object, which is never overwritten.
 */
async function writeOnce(bucket, { key, body, contentType, sha256, derived = false }) {
  const w = await bucket.putImmutable({ key, body, contentType, metadata: { sha256 } });
  if (!w.conflict) return { etag: w.etag, bytes: body.length };
  const h = await bucket.head(key);
  if (!h) throw new StorageUnavailable('object vanished after a conflict');
  // A derivative re-made by a later attempt may differ byte-wise; any thumbnail of this version will do.
  if (h.metadata?.sha256 === sha256 || derived) return { etag: h.etag, bytes: h.bytes };
  return null;
}

/** Gave up retrying a verification (storage kept failing): release the reservation. */
async function verifyGaveUp(strapi, { sessionId }) {
  const s = await findSession(strapi, sessionId);
  if (s) await endSession(strapi, s, ['verifying'], 'failed', 'STORAGE_UNAVAILABLE');
}

/** Cleanup job: removes the staging object (and any uncommitted final objects), then frees its global reservation. */
async function cleanupStaging(strapi, { sessionId, keys: extra = [] }) {
  const s = await findSession(strapi, sessionId);
  if (!s) return;
  const st = storage(strapi);
  await st.quarantine.delete(s.stagingKey);
  for (const key of extra) await st.media.delete(key);
  await strapi.db.transaction(async ({ trx }) => {
    const r = await strapi.db.query(SESSION).updateMany({ where: { uuid: s.uuid, stagingReleasedAt: { $null: true } }, data: { stagingReleasedAt: new Date() } });
    if (!r.count) return;
    await quota.applyDelta(strapi, trx, { ownerKey: quota.GLOBAL, reservedDelta: -n(s.reservedBytes), eventId: `staging:${s.uuid}:global`, reason: 'staging_deleted', ref: s.uuid });
  });
}

/** Expires abandoned sessions (sweep). */
async function expireAbandoned(strapi, limit = 200) {
  const due = await strapi.documents(SESSION).findMany({ filters: { state: { $in: PENDING }, expiresAt: { $lt: iso(Date.now()) } }, limit });
  for (const s of due) await endSession(strapi, s, PENDING, 'expired', 'UPLOAD_EXPIRED');
  return due.length;
}

const warned = { at: 0 };
async function budgetWarning(strapi) {
  if (Date.now() - warned.at < 3600_000) return;
  const g = await quota.readAccount(strapi, quota.GLOBAL);
  if (!g || !g.limitBytes) return;
  const pct = ((g.usedBytes + g.reservedBytes) / g.limitBytes) * 100;
  if (pct >= 70) {
    warned.at = Date.now();
    strapi.log.warn(`[media] global storage budget ${pct.toFixed(0)}% used (${g.usedBytes + g.reservedBytes} of ${g.limitBytes} bytes)`);
  }
}

jobs.register('verify', { run: verify, gaveUp: verifyGaveUp });
jobs.register('cleanup_staging', { run: cleanupStaging });

module.exports = {
  initiate, renewUrl, complete, status, cancel, verify, cleanupStaging, expireAbandoned, sessionView, endSession, writeOnce, PLATFORMS, platformTags,
};
