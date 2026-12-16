'use strict';

/**
 * Platform staff permission namespace (01-super-admin-panel.md §2). Completely separate
 * from brand roles (src/utils/permissions.js): a brand Owner has no platform permission.
 * Default deny: an unknown role or permission answers false.
 */

const PLATFORM_PERMISSIONS = Object.freeze([
  'platform.users.read',
  'platform.users.suspend',
  'platform.verification.review',
  'platform.campaign.moderate',
  'platform.dispute.review',
  'platform.feedback.manage',
  'platform.billing.review',
  'platform.rewards.manage',
  'platform.pricing.manage',
  'platform.files.manage',
  'platform.integrations.manage',
  'platform.design.manage',
  'platform.chat.report.review',
  'platform.audit.read',
  'platform.staff.manage',
  'platform.sensitive.read',
  'platform.events.replay',
  // Product analytics & announcements (plannity-super-admin-analytics-announcements-spec.md §3)
  'platform.analytics.read',
  'platform.analytics.user_detail',
  'platform.analytics.export',
  'platform.announcements.read',
  'platform.announcements.write',
  'platform.announcements.publish',
  // Income dashboard (real payment orders; Finance + Super Admin)
  'platform.income.read',
  // CampBoard templates & creator taxonomy (discovery spec §10). Super Admin only.
  'platform.campboard.catalog',
  // Campaign ownership transfer (growth spec §7). Super Admin only; executing needs a fresh step-up.
  'platform.campaign.transfer',
]);

const ROLE_TEMPLATES = Object.freeze({
  SUPER_ADMIN: PLATFORM_PERMISSIONS,
  MODERATOR: ['platform.users.read', 'platform.verification.review', 'platform.campaign.moderate', 'platform.dispute.review', 'platform.chat.report.review', 'platform.sensitive.read'],
  SUPPORT: ['platform.users.read', 'platform.feedback.manage'],
  FINANCE_REVIEWER: ['platform.users.read', 'platform.billing.review', 'platform.income.read'],
  GROWTH_MANAGER: ['platform.rewards.manage', 'platform.analytics.read', 'platform.announcements.read', 'platform.announcements.write', 'platform.announcements.publish'],
});
const ROLE_KEYS = Object.freeze(Object.keys(ROLE_TEMPLATES));
const SETS = Object.fromEntries(Object.entries(ROLE_TEMPLATES).map(([k, v]) => [k, new Set(v)]));

/** Actions that need a fresh MFA step-up (and a reason) on top of the permission. */
const STEP_UP = Object.freeze(new Set(['platform.users.suspend', 'platform.billing.review', 'platform.staff.manage', 'platform.sensitive.read', 'platform.events.replay', 'platform.pricing.manage', 'platform.files.manage']));

const roleHas = (roleKey, permission) => Boolean(SETS[roleKey]?.has(permission));
const permissionsOf = (roleKey) => [...(ROLE_TEMPLATES[roleKey] ?? [])];

/** Pure check on a loaded staff record. */
function staffCan(staff, permission) {
  return Boolean(staff && staff.status === 'ACTIVE' && roleHas(staff.roleKey, permission));
}

module.exports = { PLATFORM_PERMISSIONS, ROLE_TEMPLATES, ROLE_KEYS, STEP_UP, roleHas, permissionsOf, staffCan };
