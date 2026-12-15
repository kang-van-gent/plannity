'use strict';

// Platform staff console (01-super-admin-panel.md §7). All routes need a signed-in user
// (granted to the authenticated role in src/index.js); the controller then requires an ACTIVE
// PlatformStaff membership, an MFA-unlocked staff session and the route's permission.
// Unknown to normal users: they get 404 for every route, and nothing when the flag is off.
const r = (method, path, handler) => ({ method, path: `/admin${path}`, handler: `admin.${handler}` });

module.exports = {
  routes: [
    r('GET', '/me', 'me'),
    r('POST', '/mfa/enroll', 'mfaEnroll'),
    r('POST', '/mfa/confirm', 'mfaConfirm'),
    r('POST', '/session/unlock', 'unlock'),
    r('POST', '/session/lock', 'lock'),
    r('GET', '/overview', 'overview'),
    r('GET', '/badges', 'badges'),

    r('GET', '/reviews', 'listReviews'),
    r('POST', '/reviews/reconcile', 'reconcileReviews'),
    r('GET', '/reviews/:id', 'getReview'),
    r('POST', '/reviews/:id/assign', 'assignReview'),
    r('POST', '/reviews/:id/decision', 'decideReview'),
    r('POST', '/reviews/:id/evidence', 'reviewEvidence'),

    r('GET', '/users', 'listUsers'),
    r('GET', '/users/:id', 'getUser'),
    r('POST', '/users/:id/suspend', 'suspendUser'),
    r('POST', '/users/:id/restore', 'restoreUser'),
    r('GET', '/brands', 'listBrands'),
    r('GET', '/campboard/cases', 'campboardCases'),

    r('GET', '/feedback', 'listFeedback'),
    r('GET', '/feedback/:id', 'getFeedback'),
    r('POST', '/feedback/:id/replies', 'replyFeedback'),
    r('POST', '/feedback/:id/transition', 'transitionFeedback'),

    r('GET', '/billing/exceptions', 'billingExceptions'),
    r('POST', '/billing/exceptions/:id/reconcile', 'reconcileBilling'),

    r('GET', '/pricing', 'pricingOverview'),
    r('POST', '/pricing/plans', 'createPlanTier'),
    r('POST', '/pricing/plans/:key', 'updatePlanTier'),
    r('POST', '/pricing/plans/:key/delete', 'deletePlanTier'),
    r('POST', '/pricing/settings', 'updatePricingSettings'),

    r('GET', '/files', 'filesOverview'),
    r('POST', '/files/policy', 'updateFilePolicy'),
    r('GET', '/tiktok-access', 'listTiktokAccess'),
    r('POST', '/tiktok-access/:id/decide', 'decideTiktokAccess'),

    r('GET', '/design/theme', 'designTheme'),
    r('POST', '/design/theme', 'saveDesignTheme'),

    r('GET', '/audit', 'listAudit'),
    r('GET', '/staff', 'listStaff'),
    r('GET', '/roles', 'roles'),
    r('POST', '/staff/:id/roles', 'setStaffRoles'),
    r('GET', '/events/health', 'eventsHealth'),
    r('POST', '/events/:eventId/replay', 'replayEvent'),
  ],
};
