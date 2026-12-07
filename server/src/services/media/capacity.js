'use strict';

/**
 * Storage allocation & quota policy (plannity-context-backblaze-b2.md Appendix A §2–§4, §7).
 *
 *  - One pool per billing owner (brand.owner), shared by all their brands and by
 *    everyone they invite. Extra brands add nothing.
 *  - limit = plan base + every active storage grant (paid packs, staff grants).
 *  - available = max(0, limit − used − reserved); overLimit = used > limit.
 *  - Platform guard on top: a cap per mode (beta_free_guard ≤ 9 GB of the 10 GB free tier,
 *    paid_capacity = approved cap, uploads_paused), plus "pause if the books are
 *    unknown" (no recent reconciliation, or drift found).
 *
 * Integer bytes everywhere (decimal units). Read fresh on every check: a stale
 * plan cache must never grant extra capacity.
 */
const { mediaConfig, quotaFor, globalCap, globalThresholds, FREE_TIER_BYTES } = require('./config');
const { MediaError } = require('./errors');
const quota = require('./quota');
const { planOf, invalidate } = require('../entitlements');

const GRANT = 'api::media.storage-grant';
const ACCOUNT = 'api::media.storage-account';
const LEVELS = ['ok', 'warning', 'critical', 'full'];
const n = (v) => Number(v ?? 0) || 0;
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** Grants that count right now (started, not ended, not cancelled). */
async function activeGrants(strapi, ownerId, now = new Date()) {
  const rows = await strapi.documents(GRANT).findMany({
    filters: { ownerId, status: 'active', startsAt: { $lte: now.toISOString() }, expiresAt: { $gt: now.toISOString() } },
    sort: [{ expiresAt: 'asc' }], limit: 500,
  });
  return rows.map((g) => ({ id: g.documentId, packKey: g.packKey ?? null, bytes: n(g.bytes), startsAt: iso(g.startsAt), expiresAt: iso(g.expiresAt) }));
}

/** Plan base + grants, read fresh (the plan cache is dropped first). */
async function ownerCapacity(strapi, ownerId, c = mediaConfig()) {
  invalidate(ownerId);
  const [plan, grants] = await Promise.all([planOf(strapi, ownerId), activeGrants(strapi, ownerId)]);
  const baseBytes = quotaFor(c, plan.planKey);
  const grantBytes = grants.reduce((s, g) => s + g.bytes, 0);
  return { planKey: plan.planKey, planEnd: plan.periodEnd ?? null, baseBytes, grants, grantBytes, limitBytes: baseBytes + grantBytes };
}

/** ok / warning / critical / full from used + reserved against the limit. */
function levelOf({ usedBytes, reservedBytes, limitBytes }, warnPercent, criticalPercent) {
  const total = usedBytes + reservedBytes;
  if (usedBytes > limitBytes || total >= limitBytes) return 'full';
  const pct = limitBytes ? (total / limitBytes) * 100 : 100;
  if (pct >= criticalPercent) return 'critical';
  if (pct >= warnPercent) return 'warning';
  return 'ok';
}

/** The numbers the app shows for a pool (pure). */
function summarize({ limitBytes, usedBytes, reservedBytes }, c = mediaConfig()) {
  const total = usedBytes + reservedBytes;
  return {
    limitBytes, usedBytes, reservedBytes,
    availableBytes: Math.max(0, limitBytes - total),
    overLimit: usedBytes > limitBytes,
    /** How much to free (or add) before uploading again. */
    overByBytes: Math.max(0, usedBytes - limitBytes),
    percent: limitBytes ? Math.min(100, Math.round((total / limitBytes) * 1000) / 10) : 100,
    level: levelOf({ usedBytes, reservedBytes, limitBytes }, c.ownerWarnPercent, c.ownerCriticalPercent),
  };
}

/** A billing owner's pool: plan, grants, counters and derived numbers. */
async function ownerPool(strapi, ownerId, c = mediaConfig()) {
  const cap = await ownerCapacity(strapi, ownerId, c);
  const acc = await quota.readAccount(strapi, quota.ownerKeyOf(ownerId));
  const used = acc?.usedBytes ?? 0;
  const reserved = acc?.reservedBytes ?? 0;
  // Capacity left once the earliest grant ends (shown before it happens, §2).
  const soon = cap.grants[0] ?? null;
  return {
    ...cap,
    ...summarize({ limitBytes: cap.limitBytes, usedBytes: used, reservedBytes: reserved }, c),
    nextGrantExpiry: soon ? { expiresAt: soon.expiresAt, bytes: soon.bytes, limitAfterBytes: cap.limitBytes - soon.bytes } : null,
  };
}

async function globalRow(strapi) {
  return strapi.documents(ACCOUNT).findFirst({ filters: { ownerKey: quota.GLOBAL } });
}

/** Platform guard state (§7). blockedBy: null | paused | accounting | full. */
async function globalState(strapi, c = mediaConfig()) {
  const row = await globalRow(strapi);
  const cap = globalCap(c);
  const usedBytes = n(row?.usedBytes);
  const reservedBytes = n(row?.reservedBytes);
  const orphanBytes = n(row?.orphanBytes);
  const exposureBytes = usedBytes + reservedBytes + orphanBytes;
  const lastReconciledAt = iso(row?.lastReconciledAt);
  const stale = !lastReconciledAt || Date.now() - Date.parse(lastReconciledAt) > c.reconcileMaxAgeHours * 3600_000;
  const drift = row?.reconcileStatus === 'drift';
  const percent = cap ? Math.round((exposureBytes / cap) * 1000) / 10 : 100;
  const t = globalThresholds(c, cap);
  let blockedBy = null;
  if (c.globalMode === 'uploads_paused') blockedBy = 'paused';
  else if (drift || stale) blockedBy = 'accounting';
  else if (cap !== null && usedBytes + reservedBytes >= cap) blockedBy = 'full';
  return {
    mode: c.globalMode, capBytes: cap, usedBytes, reservedBytes, orphanBytes, exposureBytes, percent,
    level: cap === null ? 'full' : levelOf({ usedBytes: exposureBytes, reservedBytes: 0, limitBytes: cap }, t.warnPercent, t.criticalPercent),
    warnPercent: t.warnPercent, criticalPercent: t.criticalPercent,
    blockedBy, uploadsOpen: !blockedBy,
    lastReconciledAt, reconcileStatus: row?.reconcileStatus ?? 'unknown', driftBytes: n(row?.driftBytes),
    inventoryAt: iso(row?.inventoryAt), missingObjects: row?.missingObjects ?? 0, alertLevel: row?.alertLevel ?? 'ok',
    /** Illustrative only (§7): storage above the free allowance at MEDIA_STORAGE_USD_PER_GB_MONTH; no downloads, requests or tax. */
    estimatedMonthlyUsd: Math.max(0, (exposureBytes - FREE_TIER_BYTES) / 1e9) * c.storageUsdPerGbMonth,
  };
}

/**
 * Why a new upload can't start now (null = it can). Distinguishes the
 * platform-wide pause/limit from this account's own storage being full (§9).
 */
async function uploadGate(strapi, ownerId, { bytes = 0 } = {}, c = mediaConfig()) {
  if (!c.uploadEnabled) return new MediaError('UPLOADS_DISABLED', 'Media uploads are not turned on yet.', { permanent: false });
  if (!c.ready) return new MediaError('STORAGE_UNAVAILABLE', 'Media storage is not available right now.', { permanent: false });
  const g = await globalState(strapi, c);
  if (g.blockedBy === 'paused' || g.blockedBy === 'accounting') return new MediaError('UPLOADS_PAUSED', 'Uploads are paused on Plannity for a while. Your files are safe and can still be viewed and downloaded.', { permanent: false });
  if (g.blockedBy === 'full' || (g.capBytes !== null && g.usedBytes + g.reservedBytes + bytes > g.capBytes)) {
    return new MediaError('GLOBAL_STORAGE_LIMIT', 'Plannity has reached its storage limit for now, so new uploads are paused. Your files are safe.', { permanent: false });
  }
  if (ownerId) {
    const pool = await ownerPool(strapi, ownerId, c);
    if (pool.overLimit || pool.usedBytes + pool.reservedBytes + bytes > pool.limitBytes) {
      return new MediaError('QUOTA_EXCEEDED', 'Your storage is full. Delete files or add storage to upload more.', { fieldErrors: { overByBytes: String(pool.overByBytes) } });
    }
  }
  return null;
}

module.exports = { activeGrants, ownerCapacity, ownerPool, levelOf, summarize, globalState, globalRow, uploadGate, LEVELS, GRANT };

/** Bytes per brand of one owner (stored files, trash included) — informational, no per-brand limit (§3). */
async function brandBreakdown(strapi, ownerId) {
  const versions = await strapi.db.query('api::media.media-version').findMany({
    where: { status: { $in: ['ready', 'deleting'] }, asset: { ownerId } },
    select: ['bytes', 'thumbnailBytes', 'sourceType'],
    populate: { asset: { select: ['status', 'uuid'], populate: { brand: { select: ['documentId'] } } } },
  });
  const per = new Map();
  for (const v of versions) {
    const id = v.asset?.brand?.documentId;
    if (!id) continue;
    const e = per.get(id) ?? { bytes: 0, trashBytes: 0, files: 0, links: 0, assets: new Set() };
    per.set(id, e);
    // External links store no bytes: counted apart, never as files (plannity-hybrid-media-spec.md §4).
    if (v.sourceType === 'external') {
      if (v.asset.status !== 'trashed' && !e.assets.has(v.asset.uuid)) { e.assets.add(v.asset.uuid); e.links++; }
      continue;
    }
    const b = n(v.bytes) + n(v.thumbnailBytes);
    e.bytes += b;
    if (v.asset.status === 'trashed') e.trashBytes += b;
    else if (!e.assets.has(v.asset.uuid)) { e.assets.add(v.asset.uuid); e.files++; }
    per.set(id, e);
  }
  return per;
}

/** GET /account/storage — the signed-in billing owner's whole pool (§9). */
async function accountStorage(strapi, ownerId, c = mediaConfig()) {
  const [pool, per, g, brands] = await Promise.all([
    ownerPool(strapi, ownerId, c),
    brandBreakdown(strapi, ownerId),
    globalState(strapi, c),
    strapi.documents('api::brand.brand').findMany({ filters: { owner: { id: ownerId } }, fields: ['documentId', 'name', 'color', 'logoUrl', 'archivedAt'], sort: [{ createdAt: 'asc' }], limit: 1000 }),
  ]);
  const gate = await uploadGate(strapi, ownerId, {}, c);
  return {
    ...pool,
    trashBytes: [...per.values()].reduce((s, e) => s + e.trashBytes, 0),
    externalLinks: [...per.values()].reduce((s, e) => s + e.links, 0),
    brands: brands.map((b) => {
      const e = per.get(b.documentId);
      return { id: b.documentId, name: b.name, color: b.color, logoUrl: b.logoUrl ?? null, archived: !!b.archivedAt, bytes: e?.bytes ?? 0, trashBytes: e?.trashBytes ?? 0, files: e?.files ?? 0, links: e?.links ?? 0 };
    }),
    uploads: { open: !gate, blockedBy: gate?.code ?? null },
    platform: { mode: g.mode, paused: g.blockedBy === 'paused' || g.blockedBy === 'accounting', full: g.blockedBy === 'full' },
    thresholds: { warnPercent: c.ownerWarnPercent, criticalPercent: c.ownerCriticalPercent },
    addons: { enabled: c.addonsEnabled, packs: c.addonsEnabled ? c.addonPacks.filter(Boolean) : [] },
    trashDays: c.trashDays,
    externalLinksEnabled: c.externalLinksEnabled,
    nativeVideoEnabled: c.nativeVideoEnabled,
  };
}

module.exports.brandBreakdown = brandBreakdown;
module.exports.accountStorage = accountStorage;
