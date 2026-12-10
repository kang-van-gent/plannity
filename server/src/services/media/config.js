'use strict';

/**
 * Media storage settings (plannity-context-backblaze-b2.md §2–3, Appendix A). Server-only:
 * nothing here may reach the Nuxt public runtime config. Usually set in the
 * Strapi admin (Content Manager → App settings), which overlays process.env.
 *
 * Read on every use (cheap), so a changed .env applies after a restart and tests
 * can set process.env. `problems` lists what's wrong; uploads stay off until it's
 * empty — there is no silent fallback to local disk.
 */

const num = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};
const bool = (name, fallback = false) => {
  const raw = String(process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(raw);
};
const str = (name) => String(process.env[name] ?? '').trim();
/** A whole number within [min, max], else the fallback. */
const bounded = (v, min, max, fallback) => (Number.isFinite(v) && v >= min && v <= max ? Math.floor(v) : fallback);
/**
 * Sizes can be given in bytes (MEDIA_X_BYTES, .env) or in MB/GB (MEDIA_X_MB / _GB —
 * what Content Manager → App settings sets). The MB/GB value wins when both are set.
 */
const size = (bytesName, unitName, unit, fallback) => {
  const raw = process.env[unitName];
  if (raw !== undefined && raw !== '') {
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 ? Math.round(v * unit) : NaN;
  }
  return num(bytesName, fallback);
};

/** Decimal units, as the spec says: 1 GB = 1,000,000,000 bytes. */
const MB = 1_000_000;
const GB = 1_000_000_000;

function mediaConfig() {
  const production = process.env.NODE_ENV === 'production';
  const provider = str('MEDIA_STORAGE_PROVIDER').toLowerCase() || 'backblaze';
  const c = {
    provider,
    production,
    uploadEnabled: bool('MEDIA_UPLOAD_ENABLED', false),
    workerEnabled: process.env.MEDIA_WORKER !== 'false',
    /** Backblaze B2 (S3-compatible API): two private buckets, each with its own restricted key. */
    b2: {
      endpoint: str('S3_ENDPOINT').replace(/\/$/, ''),
      region: str('S3_REGION'),
      mediaBucket: str('S3_MEDIA_BUCKET'),
      quarantineBucket: str('S3_QUARANTINE_BUCKET'),
      mediaAccessKeyId: str('S3_MEDIA_ACCESS_KEY_ID'),
      mediaSecretAccessKey: str('S3_MEDIA_SECRET_ACCESS_KEY'),
      quarantineAccessKeyId: str('S3_QUARANTINE_ACCESS_KEY_ID'),
      quarantineSecretAccessKey: str('S3_QUARANTINE_SECRET_ACCESS_KEY'),
      /** Only after test/b2.integration.test.js proved If-None-Match on PUT works on this account. */
      conditionalWrites: bool('S3_CONDITIONAL_WRITES', false),
    },
    /** Cloudflare R2: legacy/optional — keeps objects recorded as "r2" readable. */
    r2: {
      accountId: str('R2_ACCOUNT_ID'),
      endpoint: str('R2_ENDPOINT') || (str('R2_ACCOUNT_ID') ? `https://${str('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com` : ''),
      region: str('R2_REGION') || 'auto',
      accessKeyId: str('R2_ACCESS_KEY_ID'),
      secretAccessKey: str('R2_SECRET_ACCESS_KEY'),
      mediaBucket: str('R2_MEDIA_BUCKET'),
      quarantineBucket: str('R2_QUARANTINE_BUCKET') || str('R2_MEDIA_BUCKET'),
    },
    local: {
      dir: str('MEDIA_LOCAL_DIR'),
      publicUrl: (str('PUBLIC_URL') || 'http://localhost:1337').replace(/\/$/, ''),
    },
    uploadUrlTtl: num('MEDIA_UPLOAD_URL_TTL_SECONDS', 300),
    readUrlTtl: num('MEDIA_READ_URL_TTL_SECONDS', 300),
    sessionTtl: num('MEDIA_UPLOAD_SESSION_TTL_SECONDS', 900),
    maxImageBytes: size('MEDIA_MAX_IMAGE_BYTES', 'MEDIA_MAX_IMAGE_MB', MB, 10 * MB),
    maxImagePixels: num('MEDIA_MAX_IMAGE_PIXELS', 40_000_000),
    maxImageSide: num('MEDIA_MAX_IMAGE_SIDE', 12_000),
    /** Reserved on top of the original for the thumbnail (settled to the real size). */
    thumbnailBudget: num('MEDIA_THUMBNAIL_BUDGET_BYTES', 256_000),
    thumbnailSize: num('MEDIA_THUMBNAIL_SIZE', 480),
    // Stored copy: long side in px and JPEG quality (see services/media/image.js).
    storeMaxSide: num('MEDIA_STORE_MAX_SIDE', 2048),
    storeJpegQuality: num('MEDIA_STORE_JPEG_QUALITY', 82),
    quotas: {
      // plannity-context-backblaze-b2.md Appendix A §2: Solo 100 MB, Team 5 GB, Studio 20 GB (pooled per billing owner).
      solo: size('MEDIA_QUOTA_SOLO_BYTES', 'MEDIA_QUOTA_SOLO_GB', GB, 100 * MB),
      team: size('MEDIA_QUOTA_TEAM_BYTES', 'MEDIA_QUOTA_TEAM_GB', GB, 5 * GB),
      studio: size('MEDIA_QUOTA_STUDIO_BYTES', 'MEDIA_QUOTA_STUDIO_GB', GB, 20 * GB),
    },
    /**
     * Platform-wide guard (§7). beta_free_guard: never past 9 GB (the provider's
     * free 10 GB minus 1 GB headroom for drift and temporary objects);
     * paid_capacity: an explicit cap an operator approved; uploads_paused: no new
     * uploads. Reads, downloads, deletes and cleanup continue in every mode.
     */
    globalMode: ['beta_free_guard', 'paid_capacity', 'uploads_paused'].includes(str('MEDIA_GLOBAL_MODE')) ? str('MEDIA_GLOBAL_MODE') : str('MEDIA_GLOBAL_MODE') ? 'invalid' : 'beta_free_guard',
    globalBudget: size('MEDIA_GLOBAL_BUDGET_BYTES', 'MEDIA_GLOBAL_BUDGET_GB', GB, FREE_GUARD_BYTES),
    globalBudgetSet: !!(str('MEDIA_GLOBAL_BUDGET_BYTES') || str('MEDIA_GLOBAL_BUDGET_GB')),
    /** beta_free_guard alerts at fixed sizes (7 GB / 8.5 GB); other modes use the percentages of their cap. */
    globalWarnBytes: num('MEDIA_GLOBAL_WARN_BYTES', 7 * GB),
    globalCriticalBytes: num('MEDIA_GLOBAL_CRITICAL_BYTES', 8.5 * GB),
    globalWarnPercent: num('MEDIA_GLOBAL_WARN_PERCENT', 70),
    globalCriticalPercent: num('MEDIA_GLOBAL_CRITICAL_PERCENT', 90),
    /** Illustrative storage price for the spend estimate in alerts — check the provider's current rate. */
    storageUsdPerGbMonth: num('MEDIA_STORAGE_USD_PER_GB_MONTH', provider === 'r2' ? 0.015 : 0.006),
    /** Per-account warnings in the app (§9). */
    ownerWarnPercent: num('MEDIA_OWNER_WARN_PERCENT', 80),
    ownerCriticalPercent: num('MEDIA_OWNER_CRITICAL_PERCENT', 95),
    alertEmail: str('MEDIA_ALERT_EMAIL'),
    /** Uploads pause if the books haven't been checked for this long (§7: "if accounting is unknown, pause"). */
    reconcileMaxAgeHours: num('MEDIA_RECONCILE_MAX_AGE_HOURS', 48),
    /** Monthly storage packs (§2) — off until billing for them is approved. */
    addonsEnabled: bool('MEDIA_STORAGE_ADDONS_ENABLED', false),
    addonPacks: packs(str('MEDIA_STORAGE_ADDON_PACKS') || DEFAULT_PACKS),
    maxActiveSessions: num('MEDIA_MAX_ACTIVE_UPLOADS_PER_USER', 5),
    maxInitiationsPerHour: num('MEDIA_MAX_UPLOADS_PER_USER_HOUR', 60),
    trashDays: num('MEDIA_TRASH_DAYS', 7),
    /**
     * External links (plannity-hybrid-media-spec.md §2, §6): on for every plan; no storage
     * provider needed. They use no storage bytes, but records are rate-limited.
     * Out-of-range numbers fall back to the default instead of turning uploads off.
     */
    externalLinksEnabled: bool('MEDIA_EXTERNAL_LINKS_ENABLED', true),
    /** Exact hosts accepted (comma list, a subset of the built-in providers'); empty = all of them. */
    externalHosts: str('MEDIA_EXTERNAL_HOSTS'),
    externalDailyLimit: bounded(num('MEDIA_EXTERNAL_CREATE_DAILY_LIMIT', 100), 1, 10_000, 100),
    externalHourlyPerUser: bounded(num('MEDIA_EXTERNAL_CREATE_HOURLY_PER_USER', 30), 1, 1_000, 30),
    externalHourlyPerIp: bounded(num('MEDIA_EXTERNAL_CREATE_HOURLY_PER_IP', 60), 1, 10_000, 60),
    maxRefsPerDestination: bounded(num('MEDIA_MAX_REFS_PER_DESTINATION', 10), 1, 50, 10),
    /**
     * Native video uploads (spec §7) are not part of this build: the upload path accepts
     * images only. The flag is read so a request to turn it on is visible in the log,
     * but `nativeVideoEnabled` stays false until the Phase 2 safeguards exist.
     */
    nativeVideoRequested: bool('MEDIA_NATIVE_VIDEO_ENABLED', false),
    nativeVideoEnabled: false,
    workerConcurrency: Math.max(1, Math.min(8, num('MEDIA_WORKER_CONCURRENCY', 2) || 2)),
    jobMaxAttempts: 5,
    policyVersion: str('MEDIA_QUOTA_POLICY_VERSION') || 'proposal-2026-11',
  };
  c.providerProblems = { backblaze: b2Problems(c), r2: r2Problems(c), local: localProblems(c) };
  c.problems = problemsOf(c);
  /** Storage is usable for reads/cleanup (config is complete). */
  c.ready = c.problems.length === 0;
  /** New uploads may start. */
  c.canUpload = c.ready && c.uploadEnabled;
  return c;
}

/** Provider free allowance (B2: first 10 GB, account-wide). */
const FREE_TIER_BYTES = 10 * GB;
/** beta_free_guard never goes above this: free tier minus 1 GB headroom (§2). */
const FREE_GUARD_BYTES = 9 * GB;
const PROVIDERS = ['backblaze', 'r2', 'local'];
const DEFAULT_PACKS = '1gb:1000000000:1900,5gb:5000000000:4900,10gb:10000000000:7900,50gb:50000000000:19900';

/** "key:bytes:priceSatang,…" → [{ key, bytes, priceSatang }] (null entries = malformed). */
function packs(raw) {
  return raw.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [key, bytes, price] = x.split(':');
    const b = Number(bytes);
    const p = Number(price);
    return /^[a-z0-9_-]{1,20}$/.test(key || '') && Number.isSafeInteger(b) && b > 0 && Number.isInteger(p) && p > 0 ? { key, bytes: b, priceSatang: p } : null;
  });
}

/** The cap new uploads must stay under, for the current mode (null = paused). */
function globalCap(c) {
  if (c.globalMode === 'uploads_paused') return null;
  if (c.globalMode === 'beta_free_guard') return Math.min(c.globalBudget, FREE_GUARD_BYTES);
  return c.globalBudget;
}

/**
 * Alert thresholds as percentages of the current cap. In beta_free_guard they
 * come from the fixed sizes (7 GB / 8.5 GB) when those are below the cap.
 */
function globalThresholds(c, cap = globalCap(c)) {
  if (c.globalMode === 'beta_free_guard' && cap && c.globalWarnBytes < c.globalCriticalBytes && c.globalCriticalBytes < cap) {
    const pct = (b) => Math.round((b / cap) * 1000) / 10;
    return { warnPercent: pct(c.globalWarnBytes), criticalPercent: pct(c.globalCriticalBytes) };
  }
  return { warnPercent: c.globalWarnPercent, criticalPercent: c.globalCriticalPercent };
}

const B2_BUCKET = /^[A-Za-z0-9-]{6,63}$/;
const B2_ENDPOINT = /^https:\/\/s3\.([a-z0-9-]+)\.backblazeb2\.com$/;

function b2Problems(c) {
  const b = c.b2;
  const out = [];
  for (const [key, label] of [
    ['endpoint', 'S3 endpoint (S3_ENDPOINT)'], ['region', 'S3 region (S3_REGION)'],
    ['mediaBucket', 'S3 media bucket (S3_MEDIA_BUCKET)'], ['quarantineBucket', 'S3 quarantine bucket (S3_QUARANTINE_BUCKET)'],
    ['mediaAccessKeyId', 'S3 media key ID (S3_MEDIA_ACCESS_KEY_ID)'], ['mediaSecretAccessKey', 'S3 media application key (S3_MEDIA_SECRET_ACCESS_KEY)'],
    ['quarantineAccessKeyId', 'S3 quarantine key ID (S3_QUARANTINE_ACCESS_KEY_ID)'], ['quarantineSecretAccessKey', 'S3 quarantine application key (S3_QUARANTINE_SECRET_ACCESS_KEY)'],
  ]) {
    if (!b[key]) out.push(`${label} is not set in App settings`);
  }
  const m = b.endpoint ? B2_ENDPOINT.exec(b.endpoint) : null;
  if (b.endpoint && !m) out.push('S3_ENDPOINT must be the Backblaze S3 endpoint from the bucket page, e.g. https://s3.us-west-004.backblazeb2.com');
  if (m && b.region && m[1] !== b.region) out.push(`S3_REGION (${b.region}) must match the endpoint's region (${m[1]})`);
  for (const k of ['mediaBucket', 'quarantineBucket']) if (b[k] && !B2_BUCKET.test(b[k])) out.push(`${k === 'mediaBucket' ? 'S3_MEDIA_BUCKET' : 'S3_QUARANTINE_BUCKET'} must be 6–63 letters, digits or hyphens`);
  if (b.mediaBucket && b.mediaBucket === b.quarantineBucket) out.push('S3_QUARANTINE_BUCKET must be a separate private bucket from S3_MEDIA_BUCKET');
  return out;
}

function r2Problems(c) {
  const out = [];
  for (const [key, label] of [['endpoint', 'R2 Account ID (R2_ACCOUNT_ID)'], ['accessKeyId', 'R2 Access Key ID (R2_ACCESS_KEY_ID)'], ['secretAccessKey', 'R2 Secret Access Key (R2_SECRET_ACCESS_KEY)'], ['mediaBucket', 'R2 Media Bucket (R2_MEDIA_BUCKET)']]) {
    if (!c.r2[key]) out.push(`${label} is not set in App settings`);
  }
  if (c.r2.endpoint && !/^https:\/\/[^/]+$/.test(c.r2.endpoint.replace(/\/$/, ''))) out.push('R2_ENDPOINT must be an https origin, e.g. https://<ACCOUNT_ID>.r2.cloudflarestorage.com');
  return out;
}

function localProblems(c) {
  return c.production ? ['MEDIA_STORAGE_PROVIDER=local is for development only; production must use backblaze'] : [];
}

function problemsOf(c) {
  const out = [];
  if (c.globalMode === 'invalid') out.push('MEDIA_GLOBAL_MODE must be beta_free_guard, paid_capacity or uploads_paused');
  if (c.globalMode === 'paid_capacity' && !c.globalBudgetSet) out.push('paid_capacity needs an explicit global cap (Media global budget GB in App settings) approved by an operator');
  if (c.addonPacks.some((p) => !p)) out.push('MEDIA_STORAGE_ADDON_PACKS must look like 1gb:1000000000:1900,5gb:5000000000:4900');
  if (!(c.globalWarnPercent < c.globalCriticalPercent && c.globalCriticalPercent <= 100)) out.push('MEDIA_GLOBAL_WARN_PERCENT must be below MEDIA_GLOBAL_CRITICAL_PERCENT (≤ 100)');
  if (!(c.ownerWarnPercent < c.ownerCriticalPercent && c.ownerCriticalPercent <= 100)) out.push('MEDIA_OWNER_WARN_PERCENT must be below MEDIA_OWNER_CRITICAL_PERCENT (≤ 100)');
  if (!PROVIDERS.includes(c.provider)) out.push(`MEDIA_STORAGE_PROVIDER must be "backblaze", "r2" or "local" (got "${c.provider}")`);
  else out.push(...c.providerProblems[c.provider]);
  const numbers = {
    MEDIA_UPLOAD_URL_TTL_SECONDS: [c.uploadUrlTtl, 30, 3600],
    MEDIA_READ_URL_TTL_SECONDS: [c.readUrlTtl, 30, 3600],
    MEDIA_UPLOAD_SESSION_TTL_SECONDS: [c.sessionTtl, 60, 86400],
    MEDIA_MAX_IMAGE_BYTES: [c.maxImageBytes, 1, 100 * MB],
    MEDIA_MAX_IMAGE_PIXELS: [c.maxImagePixels, 1, 268_402_689],
    MEDIA_MAX_IMAGE_SIDE: [c.maxImageSide, 1, 65_000],
    MEDIA_THUMBNAIL_BUDGET_BYTES: [c.thumbnailBudget, 10_000, 5 * MB],
    MEDIA_THUMBNAIL_SIZE: [c.thumbnailSize, 64, 2048],
    MEDIA_STORE_MAX_SIDE: [c.storeMaxSide, 512, 8192],
    MEDIA_STORE_JPEG_QUALITY: [c.storeJpegQuality, 50, 95],
    MEDIA_QUOTA_SOLO_BYTES: [c.quotas.solo, 0, Number.MAX_SAFE_INTEGER],
    MEDIA_QUOTA_TEAM_BYTES: [c.quotas.team, 0, Number.MAX_SAFE_INTEGER],
    MEDIA_QUOTA_STUDIO_BYTES: [c.quotas.studio, 0, Number.MAX_SAFE_INTEGER],
    MEDIA_GLOBAL_BUDGET_BYTES: [c.globalBudget, 0, Number.MAX_SAFE_INTEGER],
    MEDIA_MAX_ACTIVE_UPLOADS_PER_USER: [c.maxActiveSessions, 1, 100],
    MEDIA_MAX_UPLOADS_PER_USER_HOUR: [c.maxInitiationsPerHour, 1, 10_000],
    MEDIA_TRASH_DAYS: [c.trashDays, 0, 365],
    MEDIA_GLOBAL_WARN_PERCENT: [c.globalWarnPercent, 1, 100],
    MEDIA_GLOBAL_CRITICAL_PERCENT: [c.globalCriticalPercent, 1, 100],
    MEDIA_OWNER_WARN_PERCENT: [c.ownerWarnPercent, 1, 100],
    MEDIA_OWNER_CRITICAL_PERCENT: [c.ownerCriticalPercent, 1, 100],
    MEDIA_RECONCILE_MAX_AGE_HOURS: [c.reconcileMaxAgeHours, 1, 720],
    MEDIA_GLOBAL_WARN_BYTES: [c.globalWarnBytes, 0, Number.MAX_SAFE_INTEGER],
    MEDIA_GLOBAL_CRITICAL_BYTES: [c.globalCriticalBytes, 0, Number.MAX_SAFE_INTEGER],
    MEDIA_STORAGE_USD_PER_GB_MONTH: [c.storageUsdPerGbMonth, 0, 10],
  };
  for (const [name, [v, min, max]] of Object.entries(numbers)) {
    if (!Number.isFinite(v) || v < min || v > max) out.push(`${name} must be a number between ${min} and ${max}`);
  }
  if (c.sessionTtl < c.uploadUrlTtl) out.push('MEDIA_UPLOAD_SESSION_TTL_SECONDS must be at least MEDIA_UPLOAD_URL_TTL_SECONDS');
  return out;
}

/**
 * Storage limit of a plan (pooled per billing owner): the tier's own size when staff set one in
 * /admin/pricing, else the App-settings quota of Solo/Team/Studio; other paid tiers get the Team quota.
 */
function quotaFor(c, planKey) {
  const tier = require('../plan-catalog').snapshot().byKey.get(planKey);
  if (tier?.storageMb) return tier.storageMb * MB;
  if (c.quotas[planKey] !== undefined) return c.quotas[planKey];
  return tier && planKey !== 'solo' ? c.quotas.team : c.quotas.solo;
}

module.exports = { mediaConfig, quotaFor, globalCap, globalThresholds, packs, MB, GB, FREE_TIER_BYTES, FREE_GUARD_BYTES, PROVIDERS };
