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

    // Income dashboard (real payment orders)
    r('GET', '/income', 'incomeSummary'),
    // CampBoard templates, creator taxonomy, directory moderation (plannity-campboard-discovery-spec.md §10)
    r('GET', '/campboard/templates', 'cbTemplates'),
    r('POST', '/campboard/templates', 'cbCreateTemplate'),
    r('PATCH', '/campboard/templates/:id', 'cbUpdateTemplate'),
    r('POST', '/campboard/templates/:id/status', 'cbTemplateStatus'),
    r('GET', '/campboard/taxonomy', 'cbTerms'),
    r('POST', '/campboard/taxonomy', 'cbCreateTerm'),
    r('PATCH', '/campboard/taxonomy/:id', 'cbUpdateTerm'),
    r('GET', '/campboard/creators', 'cbCreators'),
    r('POST', '/campboard/creators/:id/moderation', 'cbModerateCreator'),
    r('POST', '/campboard/socials/:id/metrics-review', 'cbReviewMetrics'),
    r('GET', '/campboard/adoption', 'cbAdoption'),
    // Campaign ownership transfer (growth spec §7): no campaign create/edit here — preview, propose, execute, history.
    r('GET', '/campboard/transfers', 'cbTransfers'),
    r('GET', '/campboard/transfers/campaigns', 'cbTransferCampaigns'),
    r('GET', '/campboard/transfers/brands', 'cbTransferBrands'),
    r('POST', '/campboard/transfers/preview', 'cbTransferPreview'),
    r('POST', '/campboard/transfers', 'cbTransferPropose'),
    r('POST', '/campboard/transfers/:id/cancel', 'cbTransferCancel'),
    r('POST', '/campboard/transfers/:id/execute', 'cbTransferExecute'),
    r('POST', '/income/exports', 'incomeExport'),
    // Product analytics (spec §7: /api/super-admin/analytics/* → /api/admin/insights/* here; 'insights'/'activity' because ad blockers drop URLs with /analytics/ and /events)
    r('GET', '/insights/overview', 'analyticsOverview'),
    r('GET', '/insights/activity', 'analyticsEvents'),
    r('GET', '/insights/users', 'analyticsUsers'),
    r('GET', '/insights/users/:ref/timeline', 'analyticsTimeline'),
    r('GET', '/insights/funnels', 'analyticsFunnels'),
    r('GET', '/insights/retention', 'analyticsRetention'),
    r('GET', '/insights/features', 'analyticsFeatures'),
    r('GET', '/insights/campboard', 'analyticsCampboard'),
    r('GET', '/insights/health', 'analyticsHealth'),
    r('POST', '/insights/exports', 'analyticsExport'),

    // Announcements (spec §7)
    r('GET', '/announcements', 'listAnnouncements'),
    r('POST', '/announcements', 'createAnnouncement'),
    r('POST', '/announcements/audience-preview', 'announcementAudiencePreview'),
    r('POST', '/announcements/media', 'uploadAnnouncementMedia'),
    r('GET', '/announcements/:id', 'getAnnouncement'),
    r('PATCH', '/announcements/:id', 'updateAnnouncement'),
    r('GET', '/announcements/:id/metrics', 'announcementMetrics'),
    r('POST', '/announcements/:id/publish', 'publishAnnouncement'),
    r('POST', '/announcements/:id/cancel', 'cancelAnnouncement'),
    r('POST', '/announcements/:id/archive', 'archiveAnnouncement'),
    r('POST', '/announcements/:id/delete', 'deleteAnnouncement'),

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
