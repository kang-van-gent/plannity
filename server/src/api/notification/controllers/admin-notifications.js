'use strict';

/**
 * /api/admin/notifications/* — aggregated health for staff (03-notifications.md §5). Counts and
 * sanitized error codes only: no notice text, params or recipients. Retry re-runs the INBOX
 * delivery for one event (its notification consumer), never the business event itself.
 */
const G = require('../../../platform/guard');
const { flag } = require('../../../platform/capabilities');
const { OUTBOX, RECEIPT } = require('../../../platform/outbox');
const { createReminders } = require('../../../notifications/reminders');
const { consumer, CONSUMER } = require('../../../notifications');
const gateway = require('../../../notifications/gateway');

const READ = 'platform.audit.read';
const REPLAY = 'platform.events.replay';
const knex = () => strapi.db.connection;
// Error text from consumers can contain ids; keep only a short code-like prefix.
const sanitize = (e) => String(e ?? '').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>').replace(/\d{6,}/g, '<n>').slice(0, 120);

const staff = (permission, fn) => async (ctx) => {
  const who = await G.requireStaff(ctx, permission);
  if (!who) return;
  const data = await fn(ctx, who);
  if (!ctx.body?.error) ctx.body = { data };
};

module.exports = {
  health: staff(READ, async () => {
    const since = new Date(Date.now() - 24 * 3600_000);
    const created = await knex()('ntf_notifications').where('created_at', '>=', since).count('* as n').first();
    const unread = await knex()('ntf_notifications').whereNull('read_at').count('* as n').first();
    const byCategory = await knex()('ntf_notifications').where('created_at', '>=', since).select('category').count('* as n').groupBy('category');
    const receipts = await knex()('platform_consumer_receipts').where({ consumer_key: CONSUMER }).select('status').count('* as n').groupBy('status');
    const lag = await knex()('platform_domain_outbox').where({ status: 'PENDING' }).min('created_at as oldest').first();
    return {
      enabled: flag('notifications_enabled'),
      inbox: { created24h: Number(created?.n ?? 0), unreadTotal: Number(unread?.n ?? 0), byCategory: Object.fromEntries(byCategory.map((r) => [r.category, Number(r.n)])) },
      consumer: { key: CONSUMER, ...Object.fromEntries(receipts.map((r) => [r.status, Number(r.n)])) },
      queueLagSeconds: lag?.oldest ? Math.round((Date.now() - new Date(lag.oldest).getTime()) / 1000) : 0,
      reminders: await createReminders(strapi).health(),
      realtime: gateway.stats(),
      channels: { in_app: true, email: false, push: false },
    };
  }),

  failures: staff(READ, async () => {
    const failed = await knex()('platform_consumer_receipts as r')
      .leftJoin('platform_domain_outbox as o', 'o.event_id', 'r.event_id')
      .where('r.consumer_key', CONSUMER).andWhere('r.status', 'FAILED')
      .select('r.event_id', 'o.type', 'r.attempts', 'r.last_error', 'r.updated_at').orderBy('r.updated_at', 'desc').limit(50);
    const skipped = await knex()('ntf_reminders').whereIn('state', ['SKIPPED', 'CANCELLED']).andWhere('processed_at', '>=', new Date(Date.now() - 7 * 864e5))
      .select('skip_reason').count('* as n').groupBy('skip_reason');
    return {
      deliveries: failed.map((f) => ({ id: f.event_id, channel: 'in_app', eventType: f.type ?? null, attempts: Number(f.attempts ?? 0), errorCode: sanitize(f.last_error), at: f.updated_at })),
      remindersSkipped7d: Object.fromEntries(skipped.map((r) => [r.skip_reason ?? 'unknown', Number(r.n)])),
    };
  }),

  /** Re-runs only the inbox consumer for one event id. Needs step-up (platform.events.replay). */
  retry: staff(REPLAY, async (ctx, who) => {
    const eventId = String(ctx.params.id ?? '');
    if (!/^[\w-]{8,64}$/.test(eventId)) return G.fail(ctx, 400, 'INVALID_INPUT', 'Bad id');
    const row = await strapi.documents(OUTBOX).findFirst({ filters: { eventId } });
    const receipt = await strapi.documents(RECEIPT).findFirst({ filters: { receiptKey: `${CONSUMER}:${eventId}` } });
    if (!row || !receipt) return G.fail(ctx, 404, 'NOT_FOUND', 'No inbox delivery for that event');
    if (receipt.status === 'DONE') return { id: eventId, status: 'DONE', replayed: false };
    const env = typeof row.envelope === 'string' ? JSON.parse(row.envelope) : row.envelope;
    try {
      await strapi.db.transaction(async () => {
        await consumer().handle(env, { strapi });
        await strapi.documents(RECEIPT).update({ documentId: receipt.documentId, data: { status: 'DONE', attempts: Number(receipt.attempts ?? 0) + 1, processedAt: new Date().toISOString(), lastError: null } });
        await G.audit(strapi, ctx, who, { permission: REPLAY, action: 'notifications.delivery.retry', targetType: 'event', targetId: eventId });
      });
      return { id: eventId, status: 'DONE', replayed: true };
    } catch (e) {
      await strapi.documents(RECEIPT).update({ documentId: receipt.documentId, data: { attempts: Number(receipt.attempts ?? 0) + 1, lastError: sanitize(e.message) } });
      return G.fail(ctx, 409, 'RETRY_FAILED', sanitize(e.message));
    }
  }),
};
