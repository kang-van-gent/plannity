'use strict';

/**
 * Product analytics + announcement board bootstrap (plannity-super-admin-analytics-announcements-spec.md).
 * Additive only: indexes, lifecycle producers, outbox consumers and timers. With the flags off
 * (analyticsEnabled / announcementsEnabled in App settings) nothing is recorded or shown.
 */
const platform = require('../platform');

async function bootstrap(strapi) {
  platform.registerModule('analytics');
  platform.registerModule('announcements');
  await require('./jobs').guards(strapi);
  await require('../announcements/service').guards(strapi);
  require('./producers').subscribe(strapi);
  require('./jobs').subscribeDeletes(strapi);
  platform.registerConsumer(require('./producers').consumer());
  platform.registerConsumer(require('../announcements/service').fanoutConsumer());
  if (process.env.PLANNITY_BACKGROUND_WORKER !== 'false') {
    require('./jobs').start(strapi);
    require('../announcements/service').start(strapi);
  }
  strapi.log.info(`[analytics] product analytics ${platform.flag('analytics_enabled') ? 'on' : 'off'}; announcements ${platform.flag('announcements_enabled') ? 'on' : 'off'}`);
}

module.exports = { bootstrap };
