'use strict';

/** GET /api/billing/catalog: the public price list (listed tiers, add-on and credit prices). No sign-in needed. */
module.exports = {
  async catalog(ctx) {
    ctx.set('Cache-Control', 'public, max-age=30');
    ctx.body = { data: require('../../../platform/pricing').publicCatalog() };
  },
};
