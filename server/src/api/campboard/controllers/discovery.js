'use strict';

const { fail } = require('../../../utils/brand-access');
const createService = require('../../../services/campboard');
const { createDiscovery } = require('../../../campboard-discovery/service');
const { flag } = require('../../../platform/capabilities');
const { sharedLookup } = require('../../../creator-sources/youtube-lookup');

// CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md §11). Thin HTTP
// layer: CampBoard must be on, then each module checks its own flag; the service re-checks
// brand roles / ownership on every call.
const enabled = () => process.env.CAMPBOARD_ENABLED === 'true';
const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const q = (ctx) => ctx.query ?? {};
const d = () => createDiscovery(strapi);
const cb = () => createService({ strapi });

async function run(ctx, fn, { auth = true } = {}) {
  if (!enabled()) return fail(ctx, 501, 'NOT_IMPLEMENTED', 'CampBoard is not enabled on this server');
  if (auth && !ctx.state.user) return fail(ctx, 401, 'UNAUTHENTICATED', 'Please sign in');
  try {
    ctx.body = { data: await fn(ctx.state.user) };
  } catch (e) {
    if (e instanceof createService.CampboardError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors);
    throw e;
  }
}
const h = (fn) => (ctx) => run(ctx, (u) => fn(u, ctx));

module.exports = {
  // Public: on/off per module (the app shows or hides entry points) — no data.
  status: (ctx) => {
    const discovery = enabled() && flag('creator_discovery_enabled');
    ctx.body = { data: { templates: enabled() && flag('campboard_templates_enabled'), discovery, invitations: discovery && flag('campboard_invitations_enabled'), youtube: discovery && flag('creator_youtube_lookup_enabled') && sharedLookup().configured() } };
  },
  // Public, safe: labels and aliases only (the public campaign page and signed-out onboarding need them).
  taxonomy: (ctx) => run(ctx, () => d().taxonomy(), { auth: false }),
  // Public campaign page: only campaigns the brand marked "anyone with the link", while open.
  publicCampaign: (ctx) => run(ctx, async () => {
    if (!flag('creator_discovery_enabled')) throw new createService.CampboardError(404, 'NOT_FOUND', 'This campaign is not open');
    return cb().publicListing(ctx.params.id);
  }, { auth: false }),

  templates: h((u, ctx) => d().templates(u, q(ctx).locale)),
  templatePrefill: h((u, ctx) => d().prefill(u, ctx.params.id, q(ctx))),

  myListing: h((u) => d().myListing(u)),
  saveListing: h((u, ctx) => d().saveListing(u, body(ctx))),
  setDirectory: h((u, ctx) => d().setDirectory(u, body(ctx))),
  listingPreview: h((u) => d().preview(u)),
  saveMetrics: h((u, ctx) => d().saveMetrics(u, ctx.params.id, body(ctx))),
  createRateCard: h((u, ctx) => d().saveRateCard(u, null, body(ctx))),
  updateRateCard: h((u, ctx) => d().saveRateCard(u, ctx.params.id, body(ctx))),
  deleteRateCard: h((u, ctx) => d().deleteRateCard(u, ctx.params.id)),

  creators: h((u, ctx) => d().search(u, q(ctx))),
  youtubeCreators: h((u, ctx) => d().youtubeSearch(u, q(ctx))),
  creator: h((u, ctx) => d().creator(u, ctx.params.id, q(ctx))),

  shortlist: h((u, ctx) => d().shortlist(u, ctx.params.brandId)),
  shortlistAdd: h((u, ctx) => d().addToShortlist(u, ctx.params.brandId, ctx.params.profileId, body(ctx))),
  shortlistRemove: h((u, ctx) => d().removeFromShortlist(u, ctx.params.brandId, ctx.params.profileId)),

  invite: h((u, ctx) => d().invite(u, ctx.params.id, body(ctx))),
  campaignInvitations: h((u, ctx) => d().campaignInvitations(u, ctx.params.id)),
  myInvitations: h((u) => d().myInvitations(u)),
  respondInvitation: h((u, ctx) => d().respond(u, ctx.params.id, ctx.params.action, body(ctx))),
  withdrawInvitation: h((u, ctx) => d().withdraw(u, ctx.params.id)),
};
