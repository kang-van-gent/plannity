'use strict';

/**
 * Module capability flags (00-shared-integration-contract.md §4). Every flag is off unless
 * its env value is exactly 'true'; App settings writes these env values on save. Feature
 * branches read their own flag here instead of editing shared layout/navigation.
 */

const FLAGS = Object.freeze({
  platform_admin_enabled: 'PLATFORM_ADMIN_ENABLED',
  rewards_enabled: 'REWARDS_ENABLED',
  reward_referrals_enabled: 'REWARD_REFERRALS_ENABLED',
  reward_checkin_enabled: 'REWARD_CHECKIN_ENABLED',
  reward_capacity_enabled: 'REWARD_CAPACITY_ENABLED',
  notifications_enabled: 'NOTIFICATIONS_ENABLED',
  notification_email_enabled: 'NOTIFICATION_EMAIL_ENABLED',
  realtime_enabled: 'REALTIME_ENABLED',
  chat_enabled: 'CHAT_ENABLED',
  chat_attachments_enabled: 'CHAT_ATTACHMENTS_ENABLED',
  analytics_enabled: 'ANALYTICS_ENABLED',
  analytics_live_enabled: 'ANALYTICS_LIVE_ENABLED',
  announcements_enabled: 'ANNOUNCEMENTS_ENABLED',
  // CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md), one per module.
  campboard_templates_enabled: 'CAMPBOARD_TEMPLATES_ENABLED',
  creator_discovery_enabled: 'CREATOR_DISCOVERY_ENABLED',
  campboard_invitations_enabled: 'CAMPBOARD_INVITATIONS_ENABLED',
  // Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md §12).
  campboard_public_apply: 'CAMPBOARD_PUBLIC_APPLY_ENABLED',
  campboard_external_review: 'CAMPBOARD_EXTERNAL_REVIEW_ENABLED',
  campboard_transfer: 'CAMPBOARD_TRANSFER_ENABLED',
  // Creator discovery v2: live YouTube channel lookup tab (also needs YOUTUBE_API_KEY).
  creator_youtube_lookup_enabled: 'CREATOR_YOUTUBE_LOOKUP_ENABLED',
});

/**
 * LOCAL TESTING ONLY. PLATFORM_ADMIN_DEV_BYPASS=true opens the staff console without a staff
 * row, authenticator, unlock or step-up (see guard.js). Ignored when NODE_ENV=production.
 */
const devBypass = (env = process.env) => env.PLATFORM_ADMIN_DEV_BYPASS === 'true' && env.NODE_ENV !== 'production';

const flag = (name, env = process.env) => {
  const key = FLAGS[name];
  if (!key) throw new Error(`Unknown feature flag ${name}`);
  if (name === 'platform_admin_enabled' && devBypass(env)) return true;
  return env[key] === 'true';
};

/** A module is available only when its code is installed (registered) AND its flag is on. */
const installed = new Set(['admin']);
const registerModule = (key) => installed.add(key);

function getModuleCapabilities(env = process.env) {
  const on = (mod, name) => installed.has(mod) && flag(name, env);
  return {
    admin: on('admin', 'platform_admin_enabled'),
    rewards: on('rewards', 'rewards_enabled'),
    notifications: on('notifications', 'notifications_enabled'),
    realtime: on('realtime', 'realtime_enabled'),
    chat: on('chat', 'chat_enabled'),
    analytics: on('analytics', 'analytics_enabled'),
    announcements: on('announcements', 'announcements_enabled'),
    campboardTemplates: on('campboard-discovery', 'campboard_templates_enabled'),
    creatorDiscovery: on('campboard-discovery', 'creator_discovery_enabled'),
    campboardInvitations: on('campboard-discovery', 'campboard_invitations_enabled'),
    campboardPublicApply: on('campboard-growth', 'campboard_public_apply'),
    campboardExternalReview: on('campboard-growth', 'campboard_external_review'),
    campboardTransfer: on('campboard-growth', 'campboard_transfer'),
  };
}

module.exports = { devBypass, FLAGS, flag, getModuleCapabilities, registerModule };
