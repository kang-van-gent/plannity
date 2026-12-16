'use strict';

// Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md §9).
// `open` routes skip users-permissions: public reads, and the review portal (its own session header).
const r = (method, path, handler, config) => ({ method, path: `/campboard${path}`, handler: `growth.${handler}`, ...(config ? { config } : {}) });
const open = { auth: false };

module.exports = {
  routes: [
    r('GET', '/growth/status', 'status', open),
    r('GET', '/public/c/:slug', 'publicCampaign', open),
    r('GET', '/public/c/:slug/apply', 'applyContext'),
    r('POST', '/public/c/:slug/apply', 'quickApply'),

    r('GET', '/campaigns/:id/share', 'shareSettings'),
    r('PUT', '/campaigns/:id/share', 'saveShare'),
    r('PUT', '/campaigns/:id/source', 'saveSource'),
    r('GET', '/campaigns/:id/review-invitations', 'grants'),
    r('POST', '/campaigns/:id/review-invitations', 'issueGrant'),
    r('POST', '/campaigns/:id/review-invitations/:grantId/revoke', 'revokeGrant'),
    r('PATCH', '/applications/:id/review', 'brandReview'),
    r('GET', '/applications/:id/review-history', 'reviewHistory'),

    r('POST', '/review/start', 'reviewStart', open),
    r('POST', '/review/verify', 'reviewVerify', open),
    r('POST', '/review/logout', 'reviewLogout', open),
    r('GET', '/review/summary', 'reviewSummary', open),
    r('GET', '/review/applicants', 'reviewApplicants', open),
    r('PATCH', '/review/applicants/:id', 'reviewUpdate', open),
    r('POST', '/review/applicants/batch', 'reviewBatch', open),
    r('POST', '/review/claim', 'reviewClaim'),

    r('GET', '/transfers/mine', 'myTransfers'),
    r('GET', '/transfers/:id', 'transfer'),
    r('POST', '/transfers/:id/answer', 'answerTransfer'),
  ],
};
