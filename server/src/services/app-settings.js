'use strict';

/**
 * Admin-managed settings (Content Manager → App settings) layered over server/.env.
 *
 * A filled field wins; an empty field falls back to the value .env had when the
 * server started. Applied to process.env at boot and right after every save,
 * so the existing readers (Slip2Go, PromptPay, Meta/TikTok, mail, media storage) pick them up with
 * no restart. Secret fields are encrypted with SOCIAL_TOKEN_KEY (utils/secret-box)
 * before they are stored and decrypted only here, in memory.
 * SOCIAL_TOKEN_KEY itself must stay in .env: it can't protect the database from inside it.
 */
const { seal, open } = require('../utils/secret-box');

const UID = 'api::app-setting.app-setting';

/** field → environment variable. */
const MAP = {
  metaAppId: 'META_APP_ID',
  metaAppSecret: 'META_APP_SECRET',
  metaGraphVersion: 'META_GRAPH_VERSION',
  metaLoginConfigId: 'META_LOGIN_CONFIG_ID',
  tiktokClientKey: 'TIKTOK_CLIENT_KEY',
  tiktokClientSecret: 'TIKTOK_CLIENT_SECRET',
  tiktokAudited: 'TIKTOK_AUDITED',
  tiktokSandbox: 'TIKTOK_SANDBOX',
  socialTestMode: 'SOCIAL_FAKE',
  promptpayId: 'PROMPTPAY_ID',
  promptpayName: 'PROMPTPAY_NAME',
  promptpayType: 'PROMPTPAY_TYPE',
  receiverAccountType: 'PAYMENT_RECEIVER_ACCOUNT_TYPE',
  receiverAccountNumber: 'PAYMENT_RECEIVER_ACCOUNT_NUMBER',
  receiverNameTh: 'PAYMENT_RECEIVER_NAME_TH',
  receiverBankAccount: 'PAYMENT_RECEIVER_BANK_ACCOUNT',
  receiverBankType: 'PAYMENT_RECEIVER_BANK_TYPE',
  slip2goApiUrl: 'SLIP2GO_API_URL',
  slip2goSecretKey: 'SLIP2GO_SECRET_KEY',
  slip2goTimeoutMs: 'SLIP2GO_TIMEOUT_MS',
  slip2goAutoApprove: 'SLIP2GO_AUTO_APPROVE',
  slip2goGenerateQr: 'SLIP2GO_GENERATE_QR',
  paymentOrderTtlMinutes: 'PAYMENT_ORDER_TTL_MINUTES',
  mailEnabled: 'MAIL_ENABLED',
  brevoApiKey: 'BREVO_API_KEY',
  mailFromEmail: 'MAIL_FROM_EMAIL',
  mailFromName: 'MAIL_FROM_NAME',
  mailReplyTo: 'MAIL_REPLY_TO',
  mediaUploadEnabled: 'MEDIA_UPLOAD_ENABLED',
  mediaStorageProvider: 'MEDIA_STORAGE_PROVIDER',
  s3Endpoint: 'S3_ENDPOINT',
  s3Region: 'S3_REGION',
  s3MediaBucket: 'S3_MEDIA_BUCKET',
  s3QuarantineBucket: 'S3_QUARANTINE_BUCKET',
  s3MediaAccessKeyId: 'S3_MEDIA_ACCESS_KEY_ID',
  s3MediaSecretAccessKey: 'S3_MEDIA_SECRET_ACCESS_KEY',
  s3QuarantineAccessKeyId: 'S3_QUARANTINE_ACCESS_KEY_ID',
  s3QuarantineSecretAccessKey: 'S3_QUARANTINE_SECRET_ACCESS_KEY',
  s3ConditionalWrites: 'S3_CONDITIONAL_WRITES',
  r2AccountId: 'R2_ACCOUNT_ID',
  r2Endpoint: 'R2_ENDPOINT',
  r2AccessKeyId: 'R2_ACCESS_KEY_ID',
  r2SecretAccessKey: 'R2_SECRET_ACCESS_KEY',
  r2MediaBucket: 'R2_MEDIA_BUCKET',
  r2QuarantineBucket: 'R2_QUARANTINE_BUCKET',
  mediaMaxImageMb: 'MEDIA_MAX_IMAGE_MB',
  mediaQuotaSoloGb: 'MEDIA_QUOTA_SOLO_GB',
  mediaQuotaTeamGb: 'MEDIA_QUOTA_TEAM_GB',
  mediaQuotaStudioGb: 'MEDIA_QUOTA_STUDIO_GB',
  mediaGlobalBudgetGb: 'MEDIA_GLOBAL_BUDGET_GB',
  mediaTrashDays: 'MEDIA_TRASH_DAYS',
  mediaGlobalMode: 'MEDIA_GLOBAL_MODE',
  mediaStorageAddonsEnabled: 'MEDIA_STORAGE_ADDONS_ENABLED',
  mediaAlertEmail: 'MEDIA_ALERT_EMAIL',
  campboardEnabled: 'CAMPBOARD_ENABLED',
  platformAdminEnabled: 'PLATFORM_ADMIN_ENABLED',
  rewardsEnabled: 'REWARDS_ENABLED',
  rewardReferralsEnabled: 'REWARD_REFERRALS_ENABLED',
  notificationsEnabled: 'NOTIFICATIONS_ENABLED',
  realtimeEnabled: 'REALTIME_ENABLED',
  chatEnabled: 'CHAT_ENABLED',
  analyticsEnabled: 'ANALYTICS_ENABLED',
  analyticsLiveEnabled: 'ANALYTICS_LIVE_ENABLED',
  announcementsEnabled: 'ANNOUNCEMENTS_ENABLED',
  campboardTemplatesEnabled: 'CAMPBOARD_TEMPLATES_ENABLED',
  creatorDiscoveryEnabled: 'CREATOR_DISCOVERY_ENABLED',
  campboardInvitationsEnabled: 'CAMPBOARD_INVITATIONS_ENABLED',
  campboardPublicApplyEnabled: 'CAMPBOARD_PUBLIC_APPLY_ENABLED',
  campboardExternalReviewEnabled: 'CAMPBOARD_EXTERNAL_REVIEW_ENABLED',
  campboardTransferEnabled: 'CAMPBOARD_TRANSFER_ENABLED',
  campboardSourcingBrandIds: 'CAMPBOARD_SOURCING_BRAND_IDS',
  // Creator discovery v2: live YouTube channel lookup (plannity-creator-discovery-v2-spec.md).
  creatorYoutubeLookupEnabled: 'CREATOR_YOUTUBE_LOOKUP_ENABLED',
  youtubeApiKey: 'YOUTUBE_API_KEY',
  creatorYoutubeSearchBudgetPerDay: 'CREATOR_YOUTUBE_SEARCH_BUDGET_PER_DAY',
};
/** App settings fields that are not environment values. */
const NOT_ENV = ['mediaControlReason'];
const SECRETS = ['metaAppSecret', 'tiktokClientSecret', 'slip2goSecretKey', 'brevoApiKey', 'r2SecretAccessKey', 's3MediaSecretAccessKey', 's3QuarantineSecretAccessKey', 'youtubeApiKey'];

// .env as it was at startup, so clearing a field in the admin restores it.
const BOOT_ENV = Object.fromEntries(Object.values(MAP).map((k) => [k, process.env[k]]));

const isSealed = (v) => /^v1\.[\w-]+\.[\w-]+\.[\w-]*$/.test(String(v || ''));

/** Lifecycle hook: encrypts secrets typed in the admin before they are stored. */
function sealSecrets(data) {
  if (!data) return;
  for (const f of SECRETS) {
    if (typeof data[f] !== 'string') continue;
    const v = data[f].trim();
    data[f] = v ? (isSealed(v) ? v : seal(v)) : null;
  }
}

/** The environment values a settings row produces (pure: used by apply and the tests). */
function toEnv(row, boot = BOOT_ENV, log = null) {
  const out = {};
  for (const [field, key] of Object.entries(MAP)) {
    let v = row ? row[field] : null;
    if (v !== null && v !== undefined && SECRETS.includes(field)) {
      const plain = open(v);
      if (plain === null && log) log.error(`[settings] App settings → ${field} can't be decrypted (SOCIAL_TOKEN_KEY changed?) — paste it again. Using .env meanwhile.`);
      v = plain;
    }
    if (typeof v === 'string') v = v.trim();
    out[key] = v === null || v === undefined || v === '' ? boot[key] : String(v);
  }
  return out;
}

/** Loads the App settings row and applies it to process.env. Returns which keys come from the admin. */
async function apply(strapi) {
  let row = null;
  try {
    row = await strapi.documents(UID).findFirst();
  } catch (e) {
    strapi.log.error(`[settings] could not read App settings: ${e.message} — using .env`);
  }
  const env = toEnv(row, BOOT_ENV, strapi.log);
  const fromAdmin = [];
  for (const [field, key] of Object.entries(MAP)) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
    if (row && row[field] !== null && row[field] !== undefined && row[field] !== '') fromAdmin.push(key);
  }
  return fromAdmin;
}

module.exports = { apply, sealSecrets, toEnv, MAP, SECRETS, NOT_ENV, UID };
