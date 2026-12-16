'use strict';

/**
 * Admin console module slots. The shell lists these; feature branches (rewards,
 * notifications, chat) call registerAdminModule() from their own bootstrap instead of
 * editing the admin layout. A slot whose module is off shows as "unavailable".
 */
const perms = require('./permissions');

const slots = new Map();
function registerAdminModule({ key, label, path, permission, capability = 'admin', order = 100 }) {
  slots.set(key, { key, label, path, permission, capability, order });
}

// Core console sections (owned by the admin branch).
[
  ['overview', 'Overview', '/admin', null, 'admin', 0],
  ['reviews', 'Review queue', '/admin/reviews', ['platform.verification.review', 'platform.campaign.moderate', 'platform.dispute.review', 'platform.billing.review', 'platform.chat.report.review'], 'admin', 10],
  ['users', 'Users', '/admin/users', 'platform.users.read', 'admin', 20],
  ['brands', 'Brands', '/admin/brands', 'platform.users.read', 'admin', 30],
  ['campboard', 'CampBoard', '/admin/campboard', ['platform.campaign.moderate', 'platform.dispute.review'], 'admin', 40],
  ['feedback', 'Feedback', '/admin/feedback', 'platform.feedback.manage', 'admin', 50],
  ['billing', 'Billing', '/admin/billing', 'platform.billing.review', 'admin', 60],
  ['income', 'Income', '/admin/income', 'platform.income.read', 'admin', 62],
  ['pricing', 'Pricing', '/admin/pricing', 'platform.pricing.manage', 'admin', 65],
  ['files', 'Files', '/admin/files', 'platform.files.manage', 'admin', 67],
  ['tiktok', 'TikTok access', '/admin/tiktok', 'platform.integrations.manage', 'admin', 68],
  ['campboard-setup', 'Campaign setup', '/admin/campboard-setup', ['platform.campboard.catalog', 'platform.campaign.moderate'], 'admin', 45],
  ['campboard-transfers', 'Campaign transfers', '/admin/campboard-transfers', 'platform.campaign.transfer', 'campboardTransfer', 46],
  ['analytics', 'Product analytics', '/admin/analytics', 'platform.analytics.read', 'analytics', 5],
  ['announcements', 'Announcements', '/admin/announcements', 'platform.announcements.read', 'announcements', 69],
  // Slots filled by other branches; until they register, they show as unavailable.
  ['rewards', 'Rewards', '/admin/rewards', 'platform.rewards.manage', 'rewards', 70],
  ['notifications', 'Notifications', '/admin/notifications', 'platform.audit.read', 'notifications', 80],
  ['chat-reports', 'Chat reports', '/admin/chat-reports', 'platform.chat.report.review', 'chat', 90],
  ['audit', 'Audit log', '/admin/audit', 'platform.audit.read', 'admin', 100],
  ['staff', 'Staff', '/admin/staff', 'platform.staff.manage', 'admin', 110],
  ['design', 'Design system', '/admin/design', 'platform.design.manage', 'admin', 120],
].forEach(([key, label, path, permission, capability, order]) => registerAdminModule({ key, label, path, permission, capability, order }));

/** Nav entries for this staff member: only sections their role allows, with availability. */
function registry(capabilities, staff) {
  return [...slots.values()]
    // `permission` may be a list: any one of them opens the section.
    .filter((s) => !s.permission || [].concat(s.permission).some((p) => perms.staffCan(staff, p)))
    .sort((a, b) => a.order - b.order)
    .map((s) => ({ key: s.key, label: s.label, path: s.path, available: Boolean(capabilities[s.capability]) }));
}

module.exports = { registerAdminModule, registry };
