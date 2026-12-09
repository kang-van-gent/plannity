'use strict';

// Rewards admin, inside the shared staff console (/admin/rewards). Every handler requires an
// ACTIVE PlatformStaff membership, an MFA-unlocked session and platform.rewards.manage.
const r = (method, path, handler) => ({ method, path: `/admin/rewards${path}`, handler: `admin-rewards.${handler}` });

module.exports = {
  routes: [
    r('GET', '/templates', 'templates'),
    r('GET', '/events', 'list'),
    r('POST', '/events', 'create'),
    r('GET', '/events/:id', 'detail'),
    r('PATCH', '/events/:id/draft', 'saveDraft'),
    r('POST', '/events/:id/publish', 'publish'),
    r('POST', '/events/:id/pause', 'pause'),
    r('POST', '/events/:id/resume', 'resume'),
    r('POST', '/events/:id/archive', 'archive'),
    r('GET', '/events/:id/stats', 'stats'),
    r('GET', '/referrals/review', 'reviewQueue'),
    r('POST', '/referrals/:id/decision', 'decide'),
  ],
};
