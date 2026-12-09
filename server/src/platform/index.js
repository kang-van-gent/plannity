'use strict';

/**
 * Platform foundation shared by Admin, Rewards, Notifications and Chat
 * (00-shared-integration-contract.md). Import from here, not from the files directly:
 *
 *   const platform = require('../platform');
 *   await strapi.db.transaction(async () => {
 *     …source change…
 *     await platform.events(strapi).append({ type: 'feedback.submitted', aggregateType: 'feedback', aggregateId: id, actorUserId: user.id, data: { feedbackId: id, userId: String(user.id) } });
 *   });
 *   platform.registerConsumer({ key: 'notifications.inbox', types: ['feedback.replied'], enabled: () => platform.flag('notifications_enabled'), handle: async (event, { strapi }) => … });
 */
const catalog = require('./catalog');
const outbox = require('./outbox');
const perms = require('./permissions');
const capabilities = require('./capabilities');
const links = require('./links');

const STAFF = 'api::platform.platform-staff';

let instance;
/** The process-wide EventPublisher/dispatcher. */
function events(strapi) {
  if (!instance) instance = outbox.createOutbox(strapi);
  return instance;
}

/** Active staff membership for a user id, or null. Never derived from account type, email or brand role. */
async function staffOf(strapi, userId) {
  if (!userId) return null;
  return strapi.documents(STAFF).findFirst({ filters: { userKey: String(userId), status: 'ACTIVE' } });
}

/**
 * canPlatform(actor, permission, caseRef?) — permission check only. The admin HTTP layer
 * additionally requires a verified staff session (MFA) and step-up where perms.STEP_UP says so.
 */
async function canPlatform(strapi, actor, permission, _caseRef) {
  if (!actor?.id || !perms.PLATFORM_PERMISSIONS.includes(permission)) return false;
  return perms.staffCan(await staffOf(strapi, actor.id), permission);
}

/** Creates DB guards and starts the dispatcher. Called once from src/index.js bootstrap. */
async function bootstrap(strapi) {
  if (strapi.db.config.connection.client === 'postgres') {
    const knex = strapi.db.connection;
    // Strapi's `unique` is only checked by the documents service; these make it hold under races.
    for (const [name, table, col] of [
      ['platform_outbox_event_uq', 'platform_domain_outbox', 'event_id'],
      ['platform_receipts_key_uq', 'platform_consumer_receipts', 'receipt_key'],
      ['platform_staff_user_uq', 'platform_staff', 'user_key'],
    ]) await knex.raw(`create unique index if not exists ${name} on ${table} (${col})`).catch((e) => strapi.log.warn(`[platform] ${name}: ${e.message}`));
    // Dispatcher scan: only due PENDING rows.
    await knex.raw('create index if not exists platform_outbox_due_idx on platform_domain_outbox (available_at, id) where status = \'PENDING\'').catch((e) => strapi.log.warn(`[platform] outbox index: ${e.message}`));
    await knex.raw('create index if not exists platform_outbox_status_idx on platform_domain_outbox (status, created_at)').catch(() => {});
    await knex.raw('create index if not exists platform_receipts_event_idx on platform_consumer_receipts (event_id)').catch(() => {});
  }
  events(strapi).start();
  strapi.log.info(`[platform] outbox dispatcher on; admin console ${capabilities.flag('platform_admin_enabled') ? 'enabled' : 'off (App settings → platformAdminEnabled)'}`);
}

module.exports = {
  ...catalog,
  createEvent: outbox.createEvent,
  registerConsumer: outbox.registerConsumer,
  EventError: outbox.EventError,
  events,
  ...perms,
  ...capabilities,
  resolveResourceLink: links.resolveResourceLink,
  staffOf,
  canPlatform,
  bootstrap,
  STAFF,
};
