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
let owner;
/** The process-wide EventPublisher/dispatcher (recreated if Strapi reloads in the same process). */
function events(strapi) {
  if (!instance || owner !== strapi) { instance?.stop(); instance = outbox.createOutbox(strapi); owner = strapi; }
  return instance;
}
let sweep;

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

/** Admin tables: append-only audit/decisions, idempotency and queue indexes. */
async function adminGuards(strapi) {
  const knex = strapi.db.connection;
  const run = (sql) => knex.raw(sql).catch((e) => strapi.log.warn(`[platform] ${sql.slice(0, 60)}…: ${e.message}`));
  await run('create unique index if not exists platform_audit_idem_uq on platform_admin_audits (actor_user_id, idempotency_key) where idempotency_key is not null');
  await run('create index if not exists platform_audit_target_idx on platform_admin_audits (target_type, target_id, occurred_at)');
  await run('create index if not exists platform_audit_actor_idx on platform_admin_audits (actor_user_id, occurred_at)');
  await run('create unique index if not exists platform_case_key_uq on platform_review_cases (case_key)');
  await run('create index if not exists platform_case_queue_idx on platform_review_cases (case_type, status, priority, created_at)');
  await run('create index if not exists platform_case_assignee_idx on platform_review_cases (assigned_staff_id, status)');
  await run('create index if not exists platform_case_subject_idx on platform_review_cases (case_type, subject_id, review_cycle)');
  await run('create index if not exists feedbacks_status_idx on feedbacks (status, created_at)');
  await run('create index if not exists feedbacks_assignee_idx on feedbacks (assigned_staff_id, status)');
  // Append-only: the database itself refuses edits and deletes of audit and decision rows.
  await run(`create or replace function platform_append_only() returns trigger language plpgsql as $$
    begin raise exception 'append-only table %', tg_table_name using errcode = '42501'; end $$`);
  for (const t of ['platform_admin_audits', 'platform_review_decisions']) {
    await run(`drop trigger if exists ${t}_append_only on ${t}`);
    await run(`create trigger ${t}_append_only before update or delete on ${t} for each row execute function platform_append_only()`);
  }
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
  if (strapi.db.config.connection.client === 'postgres') await adminGuards(strapi);
  // Legacy rating-only feedback becomes GENERAL / NEW tickets (additive, idempotent).
  await strapi.db.query('api::feedback.feedback').updateMany({ where: { status: { $null: true } }, data: { status: 'NEW', type: 'GENERAL', priority: 'NORMAL', version: 1 } }).catch((e) => strapi.log.warn(`[platform] feedback backfill: ${e.message}`));
  require('./producers').subscribeProducers(strapi);
  outbox.registerConsumer({ ...require('./reviews').queueConsumer(), enabled: () => capabilities.flag('platform_admin_enabled') });
  outbox.registerConsumer({ ...require('./staff-alerts').consumer(), enabled: () => capabilities.flag('platform_admin_enabled') });
  // Safety net for missed events: open cases for anything waiting for review (paginated, idempotent).
  clearInterval(sweep);
  sweep = setInterval(() => {
    if (!capabilities.flag('platform_admin_enabled')) return;
    require('./reviews').createReviews(strapi).reconcile().catch((e) => strapi.log.error(`[platform] review reconcile: ${e.message}`));
  }, 10 * 60_000);
  sweep.unref?.();
  events(strapi).start();
  if (capabilities.devBypass()) strapi.log.warn('[platform] PLATFORM_ADMIN_DEV_BYPASS is ON: every signed-in user can open the staff console without MFA. Local testing only.');
  else if (process.env.PLATFORM_ADMIN_DEV_BYPASS === 'true') strapi.log.warn('[platform] PLATFORM_ADMIN_DEV_BYPASS ignored because NODE_ENV=production');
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
