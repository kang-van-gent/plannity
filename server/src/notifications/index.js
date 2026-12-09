'use strict';

/**
 * Notification Center module (03-notifications.md). Installed from src/index.js bootstrap:
 *   - database guards: unique (user, semantic key) and reminder keys, the stable list index and
 *     a partial index for unread counts
 *   - registers the 'notifications' and 'realtime' modules (admin nav slot + capabilities)
 *   - one outbox consumer ('notifications.inbox') for every type in the recipient registry; it
 *     writes notices in the same transaction as its receipt, then sends realtime hints on commit
 *   - reminders (plan + dispatch) and retention on a timer
 *   - the shared realtime gateway on the HTTP server (live flag check per connection)
 * Flags: notifications_enabled (new notices, reminders), realtime_enabled (gateway). With
 * notifications off, events stay in the outbox as DONE for other consumers; this consumer is
 * skipped (no backfill on enabling, by design).
 */
const platform = require('../platform');
const { flag } = require('../platform/capabilities');
const { TYPES, resolve } = require('./recipients');
const { createNotifications } = require('./service');
const { createReminders } = require('./reminders');
const gateway = require('./gateway');

const CONSUMER = 'notifications.inbox';

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[notifications] ${sql.slice(0, 70)}…: ${e.message}`));
  await run('create unique index if not exists ntf_user_semantic_uq on ntf_notifications (user_id, semantic_key)');
  await run('create unique index if not exists ntf_user_semantic_key_uq on ntf_notifications (user_semantic_key)');
  await run('create index if not exists ntf_user_list_idx on ntf_notifications (user_id, id desc)');
  await run('create index if not exists ntf_user_created_idx on ntf_notifications (user_id, created_at, id)');
  await run('create index if not exists ntf_unread_idx on ntf_notifications (user_id, created_at) where read_at is null and hidden_at is null');
  await run('create index if not exists ntf_retention_idx on ntf_notifications (created_at) where read_at is not null');
  await run('create unique index if not exists ntf_pref_user_uq on ntf_preferences (user_id)');
  await run('create unique index if not exists ntf_reminder_key_uq on ntf_reminders (reminder_key)');
  await run("create index if not exists ntf_reminder_due_idx on ntf_reminders (due_at) where state = 'PENDING'");
  await run('create index if not exists ntf_reminder_source_idx on ntf_reminders (source_type, source_id, recipient_id)');
}

/** The consumer: resolve recipients from current state, create notices, hint on commit. */
function consumer() {
  return {
    key: CONSUMER,
    types: TYPES,
    enabled: () => flag('notifications_enabled'),
    async handle(event, { strapi }) {
      const svc = createNotifications(strapi);
      const notices = await resolve(strapi, event);
      if (!notices.length) return;
      const users = await svc.create(notices, { sourceEventId: event.id });
      if (!users.length) return;
      await strapi.db.transaction(async ({ onCommit }) => { onCommit(() => svc.hint(users)); });
    },
  };
}

/** Kills live sockets the moment an account is suspended (the lease would catch it within 5 min anyway). */
const suspensions = {
  key: 'realtime.sessions',
  types: ['user.account.suspended'],
  async handle(event) { gateway.disconnectUser(event.data.userId, 'suspended'); },
};

async function bootstrap(strapi) {
  await guards(strapi);
  platform.registerModule('notifications');
  platform.registerModule('realtime');
  platform.registerConsumer(consumer());
  platform.registerConsumer(suspensions);
  gateway.attach(strapi);

  const reminders = createReminders(strapi);
  const svc = createNotifications(strapi);
  let busy = false;
  let lastPlan = 0;
  let lastRetention = 0;
  const tick = async () => {
    if (busy || !flag('notifications_enabled')) return;
    busy = true;
    try {
      if (Date.now() - lastPlan > 5 * 60_000) { lastPlan = Date.now(); await reminders.plan(); }
      await reminders.dispatch();
      if (Date.now() - lastRetention > 6 * 3600_000) { lastRetention = Date.now(); await svc.retention(); }
    } catch (e) {
      strapi.log.warn(`[notifications] tick: ${e.message}`);
    } finally { busy = false; }
  };
  // Reminders are due-time jobs: one indexed scan a minute, bounded batches, no per-user timers.
  const timer = setInterval(tick, 60_000);
  timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
  strapi.log.info(`[notifications] ${flag('notifications_enabled') ? 'on' : 'off (App settings → notificationsEnabled)'}; ${TYPES.length} event types routed`);
}

module.exports = { bootstrap, consumer, CONSUMER };
