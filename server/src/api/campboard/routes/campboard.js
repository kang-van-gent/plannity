'use strict';

// CampBoard & Creator Workspace (plannity-campboard-spec.md §14). Every route needs a signed-in
// user (users-permissions "authenticated" role, granted in src/index.js); the service checks
// brand membership / assignment ownership on every call.
const r = (method, path, handler) => ({ method, path: `/campboard${path}`, handler: `campboard.${handler}` });

module.exports = {
  routes: [
    // Public: is CampBoard switched on (App settings → campboardEnabled)? The app shows or hides its menu from this.
    { method: 'GET', path: '/campboard/status', handler: 'campboard.status', config: { auth: false } },
    r('GET', '/prefs', 'prefs'),
    r('PATCH', '/prefs', 'updatePrefs'),

    r('GET', '/creator', 'creatorMe'),
    r('PUT', '/creator', 'creatorSave'),
    r('POST', '/creator/terms', 'creatorAcceptTerms'),
    r('POST', '/creator/identity', 'creatorRequestIdentity'),
    r('POST', '/creator/socials', 'creatorAddSocial'),
    r('DELETE', '/creator/socials/:id', 'creatorRemoveSocial'),
    r('POST', '/creator/socials/:id/challenge', 'creatorStartChallenge'),
    r('POST', '/creator/socials/:id/challenge/submit', 'creatorSubmitChallenge'),

    r('GET', '/brands/:brandId/verification', 'brandVerification'),
    r('POST', '/brands/:brandId/verification', 'requestBrandVerification'),

    r('GET', '/board', 'board'),
    r('GET', '/board/:id', 'listing'),
    r('GET', '/board/:id/eligibility', 'eligibility'),

    r('GET', '/campaigns', 'campaigns'),
    r('POST', '/campaigns', 'createDraft'),
    r('GET', '/campaigns/:id', 'campaign'),
    r('PUT', '/campaigns/:id', 'updateDraft'),
    r('GET', '/campaigns/:id/publish-quote', 'publishQuote'),
    r('POST', '/campaigns/:id/publish', 'publish'),
    r('POST', '/campaigns/:id/recruitment', 'recruitment'),
    r('POST', '/campaigns/:id/cancel', 'cancel'),
    r('POST', '/campaigns/:id/duplicate', 'duplicate'),
    r('GET', '/campaigns/:id/applications', 'applications'),
    r('POST', '/campaigns/:id/applications', 'apply'),

    r('GET', '/applications/mine', 'myApplications'),
    r('POST', '/applications/:id/action', 'applicationAction'),
    r('POST', '/applications/:id/offer', 'sendOffer'),
    r('POST', '/applications/:id/offer/:action', 'offerAction'),

    r('GET', '/assignments', 'assignments'),
    r('GET', '/assignments/:id', 'assignment'),
    r('POST', '/assignments/:id/shipping', 'shipping'),
    r('POST', '/assignments/:id/payments', 'reportPayment'),
    r('POST', '/assignments/:id/amendments', 'proposeAmendment'),
    r('POST', '/assignments/:id/disputes', 'openDispute'),
    r('POST', '/assignments/:id/comments', 'comment'),
    r('POST', '/deliverables/:id/revisions', 'submitRevision'),
    r('POST', '/deliverables/:id/review', 'review'),
    r('POST', '/deliverables/:id/evidence', 'submitEvidence'),
    r('POST', '/deliverables/:id/accept', 'acceptDelivery'),
    r('POST', '/payments/:id/:action', 'paymentAction'),
    r('POST', '/amendments/:id/:action', 'amendmentAction'),

    r('GET', '/external-jobs', 'externalJobs'),
    r('POST', '/external-jobs', 'createExternalJob'),
    r('GET', '/external-jobs/:id', 'externalJob'),
    r('PUT', '/external-jobs/:id', 'updateExternalJob'),
    r('POST', '/external-jobs/:id/archive', 'archiveExternalJob'),
    r('POST', '/external-jobs/:id/payments', 'addExternalPayment'),
    r('POST', '/external-jobs/:id/expenses', 'addExpense'),

    r('GET', '/earnings', 'earnings'),
    r('GET', '/overview', 'overview'),
    r('GET', '/summary', 'summary'),
  ],
};
