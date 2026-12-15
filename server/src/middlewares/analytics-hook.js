'use strict';

/**
 * Product analytics (spec §4): records login_succeeded and business_action_failed after the
 * response is decided. Never changes the response and does nothing while analytics is off.
 * Logic in src/analytics/producers.js.
 */
module.exports = (_config, { strapi }) => require('../analytics/producers').middleware(strapi);
