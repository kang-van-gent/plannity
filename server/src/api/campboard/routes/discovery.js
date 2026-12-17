'use strict';

// CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md §11). Signed-in
// routes need the users-permissions "authenticated" role (granted in src/index.js); the service
// then checks brand roles / ownership. Public ones carry no private data.
const r = (method, path, handler, config) => ({ method, path: `/campboard${path}`, handler: `discovery.${handler}`, ...(config ? { config } : {}) });
const open = { auth: false };

module.exports = {
  routes: [
    r('GET', '/discovery/status', 'status', open),
    r('GET', '/taxonomy', 'taxonomy', open),
    r('GET', '/public/campaigns/:id', 'publicCampaign', open),

    r('GET', '/templates', 'templates'),
    r('GET', '/templates/:id/prefill', 'templatePrefill'),

    r('GET', '/creator/listing', 'myListing'),
    r('PATCH', '/creator/listing', 'saveListing'),
    r('POST', '/creator/listing/directory', 'setDirectory'),
    r('GET', '/creator/listing/preview', 'listingPreview'),
    r('PUT', '/creator/socials/:id/metrics', 'saveMetrics'),
    r('POST', '/creator/rate-cards', 'createRateCard'),
    r('PUT', '/creator/rate-cards/:id', 'updateRateCard'),
    r('DELETE', '/creator/rate-cards/:id', 'deleteRateCard'),

    r('GET', '/creators', 'creators'),
    // Before /creators/:id so "youtube" is never read as a profile id.
    r('GET', '/creators/youtube', 'youtubeCreators'),
    r('GET', '/creators/:id', 'creator'),

    r('GET', '/brands/:brandId/shortlist', 'shortlist'),
    r('PUT', '/brands/:brandId/shortlist/:profileId', 'shortlistAdd'),
    r('DELETE', '/brands/:brandId/shortlist/:profileId', 'shortlistRemove'),

    r('POST', '/campaigns/:id/invitations', 'invite'),
    r('GET', '/campaigns/:id/invitations', 'campaignInvitations'),
    r('GET', '/invitations/mine', 'myInvitations'),
    r('POST', '/invitations/:id/withdraw', 'withdrawInvitation'),
    r('POST', '/invitations/:id/:action', 'respondInvitation'),
  ],
};
