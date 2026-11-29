'use strict';

/**
 * Media storage settings (plannity-context-cloudflare-r2.md §2–3). Server-only:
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
  const provider = str('MEDIA_STORAGE_PROVIDER').toLowerCase() || 'r2';
  const c = {
    provider,
    production,
    uploadEnabled: bool('MEDIA_UPLOAD_ENABLED', false),
    workerEnabled: process.env.MEDIA_WORKER !== 'false',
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
    quotas: {
      // plannity-context-storage-quota.md §2: Solo 100 MB, Team 5 GB, Studio 20 GB (pooled per billing owner).
      solo: size('MEDIA_QUOTA_SOLO_BYTES', 'MEDIA_QUOTA_SOLO_GB', GB, 100 * MB),
      team: size('MEDIA_QUOTA_TEAM_BYTES', 'MEDIA_QUOTA_TEAM_GB', GB, 5 * GB),
      studio: size('MEDIA_QUOTA_STUDIO_BYTES', 'MEDIA_QUOTA_STUDIO_GB', GB, 20 * GB),
    },
    /**
     * Platform-wide guard (§7). beta_free_guard: never past the R2 free 10 GB;
     * paid_capacity: an explicit cap an operator approved; uploads_paused: no new
     * uploads. Reads, downloads, deletes and cleanup continue in every mode.
     */
    globalMode: ['beta_free_guard', 'paid_capacity', 'uploads_paused'].includes(str('MEDIA_GLOBAL_MODE')) ? str('MEDIA_GLOBAL_MODE') : str('MEDIA_GLOBAL_MODE') ? 'invalid' : 'beta_free_guard',
    globalBudget: size('MEDIA_GLOBAL_BUDGET_BYTES', 'MEDIA_GLOBAL_BUDGET_GB', GB, 10 * GB),
    globalBudgetSet: !!(str('MEDIA_GLOBAL_BUDGET_BYTES') || str('MEDIA_GLOBAL_BUDGET_GB')),
    globalWarnPercent: num('MEDIA_GLOBAL_WARN_PERCENT', 70),
    globalCriticalPercent: num('MEDIA_GLOBAL_CRITICAL_PERCENT', 90),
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
    workerConcurrency: Math.max(1, Math.min(8, num('MEDIA_WORKER_CONCURRENCY', 2) || 2)),
    jobMaxAttempts: 5,
    policyVersion: str('MEDIA_QUOTA_POLICY_VERSION') || 'proposal-2026-11',
  };
  c.problems = problemsOf(c);
  /** Storage is usable for reads/cleanup (config is complete). */
  c.ready = c.problems.length === 0;
  /** New uploads may start. */
  c.canUpload = c.ready && c.uploadEnabled;
  return c;
}

/** R2 Standard free allowance; beta_free_guard never goes above it. */
const FREE_TIER_BYTES = 10 * GB;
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
  if (c.globalMode === 'beta_free_guard') return Math.min(c.globalBudget, FREE_TIER_BYTES);
  return c.globalBudget;
}

function problemsOf(c) {
  const out = [];
  if (c.globalMode === 'invalid') out.push('MEDIA_GLOBAL_MODE must be beta_free_guard, paid_capacity or uploads_paused');
  if (c.globalMode === 'paid_capacity' && !c.globalBudgetSet) out.push('paid_capacity needs an explicit global cap (Media global budget GB in App settings) approved by an operator');
  if (c.addonPacks.some((p) => !p)) out.push('MEDIA_STORAGE_ADDON_PACKS must look like 1gb:1000000000:1900,5gb:5000000000:4900');
  if (!(c.globalWarnPercent < c.globalCriticalPercent && c.globalCriticalPercent <= 100)) out.push('MEDIA_GLOBAL_WARN_PERCENT must be below MEDIA_GLOBAL_CRITICAL_PERCENT (≤ 100)');
  if (!(c.ownerWarnPercent < c.ownerCriticalPercent && c.ownerCriticalPercent <= 100)) out.push('MEDIA_OWNER_WARN_PERCENT must be below MEDIA_OWNER_CRITICAL_PERCENT (≤ 100)');
  if (!['r2', 'local'].includes(c.provider)) out.push(`MEDIA_STORAGE_PROVIDER must be "r2" or "local" (got "${c.provider}")`);
  if (c.provider === 'local' && c.production) out.push('MEDIA_STORAGE_PROVIDER=local is for development only; production must use r2');
  if (c.provider === 'r2') {
    for (const [key, label] of [['endpoint', 'R2 Account ID (R2_ACCOUNT_ID)'], ['accessKeyId', 'R2 Access Key ID (R2_ACCESS_KEY_ID)'], ['secretAccessKey', 'R2 Secret Access Key (R2_SECRET_ACCESS_KEY)'], ['mediaBucket', 'R2 Media Bucket (R2_MEDIA_BUCKET)']]) {
      if (!c.r2[key]) out.push(`${label} is not set in App settings`);
    }
    if (c.r2.endpoint && !/^https:\/\/[^/]+$/.test(c.r2.endpoint.replace(/\/$/, ''))) out.push('R2_ENDPOINT must be an https origin, e.g. https://<ACCOUNT_ID>.r2.cloudflarestorage.com');
  }
  const numbers = {
    MEDIA_UPLOAD_URL_TTL_SECONDS: [c.uploadUrlTtl, 30, 3600],
    MEDIA_READ_URL_TTL_SECONDS: [c.readUrlTtl, 30, 3600],
    MEDIA_UPLOAD_SESSION_TTL_SECONDS: [c.sessionTtl, 60, 86400],
    MEDIA_MAX_IMAGE_BYTES: [c.maxImageBytes, 1, 100 * MB],
    MEDIA_MAX_IMAGE_PIXELS: [c.maxImagePixels, 1, 268_402_689],
    MEDIA_MAX_IMAGE_SIDE: [c.maxImageSide, 1, 65_000],
    MEDIA_THUMBNAIL_BUDGET_BYTES: [c.thumbnailBudget, 10_000, 5 * MB],
    MEDIA_THUMBNAIL_SIZE: [c.thumbnailSize, 64, 2048],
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
  };
  for (const [name, [v, min, max]] of Object.entries(numbers)) {
    if (!Number.isFinite(v) || v < min || v > max) out.push(`${name} must be a number between ${min} and ${max}`);
  }
  if (c.sessionTtl < c.uploadUrlTtl) out.push('MEDIA_UPLOAD_SESSION_TTL_SECONDS must be at least MEDIA_UPLOAD_URL_TTL_SECONDS');
  return out;
}

/** Storage limit of a plan (pooled per billing owner). */
function quotaFor(c, planKey) {
  return c.quotas[planKey] ?? c.quotas.solo;
}

module.exports = { mediaConfig, quotaFor, globalCap, packs, MB, GB, FREE_TIER_BYTES };
