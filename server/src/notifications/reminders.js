'use strict';

/**
 * Deadline reminders (03-notifications.md §4). Two passes, both bounded and indexed:
 *
 *  plan()     reads canonical deadlines (offers, deliverables, payment due dates, reward grants,
 *             promo credit lots) inside a short horizon and inserts the reminder rows they need,
 *             unique on (source, sourceVersion, kind, recipient). Pending rows whose source no
 *             longer asks for them (deadline moved, work done) become CANCELLED.
 *  dispatch() leases due rows (FOR UPDATE SKIP LOCKED), reloads the source and sends only if it
 *             is still current. Stale → SKIPPED with a reason, never sent. After downtime it does
 *             not flood: late "due soon" reminders are skipped and only the latest overdue one goes.
 *
 * A reminder never changes a domain deadline. Deadlines on dates (deliverables, payments) mean
 * the end of that day in Asia/Bangkok.
 */
const R = require('../utils/campboard-rules');
const { roleCan } = require('../utils/permissions');

const REM = 'api::notification.notification-reminder';
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const HORIZON = 8 * DAY;
const LATE = { due_24h: 6 * HOUR, due_2h: HOUR, expiry_7d: DAY, expiry_1d: 6 * HOUR, overdue_1: DAY, overdue_2: DAY, overdue_3: DAY };
const BATCH = 100;

/** End of a Bangkok calendar day, as a UTC Date. */
const endOfBangkokDay = (ymd) => new Date(`${String(ymd).slice(0, 10)}T23:59:59+07:00`);

/** The schedule for one deadline: [kind, dueAt]. */
function schedule(sourceType, deadline) {
  const t = deadline.getTime();
  if (sourceType === 'OFFER') return [['due_24h', t - DAY], ['due_2h', t - 2 * HOUR]];
  if (sourceType === 'REWARD_GRANT' || sourceType === 'CREDIT_LOT') return [['expiry_7d', t - 7 * DAY], ['expiry_1d', t - DAY]];
  // Deliverables and payments: a day before, then at most one overdue reminder a day for three days.
  return [['due_24h', t - DAY], ['overdue_1', t + 1000], ['overdue_2', t + DAY], ['overdue_3', t + 2 * DAY]];
}

const TEMPLATE = {
  OFFER: { category: 'CAMPBOARD', due_24h: 'reminder.offer_due', due_2h: 'reminder.offer_due' },
  DELIVERABLE: { category: 'REMINDERS', due_24h: 'reminder.deliverable_due', overdue: 'reminder.deliverable_overdue' },
  PAYMENT: { category: 'REMINDERS', due_24h: 'reminder.payment_due', overdue: 'reminder.payment_overdue' },
  REWARD_GRANT: { category: 'REWARDS', expiry: 'reminder.reward_expiring' },
  CREDIT_LOT: { category: 'REWARDS', expiry: 'reminder.credits_expiring' },
};
const templateFor = (type, kind) => {
  const t = TEMPLATE[type];
  return t[kind] ?? t[kind.startsWith('overdue') ? 'overdue' : kind.startsWith('expiry') ? 'expiry' : 'due_24h'];
};

function createReminders(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const knex = () => strapi.db.connection;
  const notifications = () => require('./service').createNotifications(strapi);

  // ------------------------------------------------------------------ current deadlines (also used to revalidate)
  async function hiring(brandId, needFinance) {
    const ms = await docs('api::brand-membership.brand-membership').findMany({ filters: { brand: { documentId: brandId }, status: 'active' }, fields: ['role'], populate: { user: { fields: ['id'] } }, limit: 500 });
    return ms.filter((m) => m.user && roleCan(m.role, needFinance ? 'campaign.payment_report' : 'campaign.review')).map((m) => String(m.user.id));
  }

  /** Each source returns { sourceType, sourceId, version, deadline, recipients[], params, resource, brandId }. */
  const SOURCES = {
    async OFFER(filterId) {
      const until = new Date(Date.now() + HORIZON).toISOString();
      const rows = await docs('api::campboard.campaign-application').findMany({
        filters: { offerStatus: 'PENDING', offerExpiresAt: { $gt: new Date(Date.now() - DAY).toISOString(), $lte: until }, ...(filterId ? { documentId: filterId } : {}) },
        fields: ['documentId', 'offerExpiresAt'], populate: { campaign: { fields: ['documentId', 'title'] }, profile: { populate: { user: { fields: ['id'] } } } }, limit: 2000,
      });
      return rows.filter((a) => a.profile?.user).map((a) => ({
        sourceType: 'OFFER', sourceId: a.documentId, version: new Date(a.offerExpiresAt).toISOString(), deadline: new Date(a.offerExpiresAt),
        recipients: [String(a.profile.user.id)], params: { campaign: a.campaign?.title }, resource: { type: 'listing', id: a.campaign?.documentId },
      }));
    },
    async DELIVERABLE(filterId) {
      const asgId = filterId ? filterId.split('.')[0] : null;
      const rows = await docs('api::campboard.campaign-assignment').findMany({
        filters: { completedAt: { $null: true }, cancelledAt: { $null: true }, ...(asgId ? { documentId: asgId } : {}) },
        fields: ['documentId', 'deliverables', 'terms'], populate: { brand: { fields: ['documentId'] }, profile: { populate: { user: { fields: ['id'] } } } }, limit: 2000,
      });
      const out = [];
      const lo = Date.now() - 4 * DAY; const hi = Date.now() + HORIZON;
      for (const a of rows) {
        if (!a.profile?.user) continue;
        for (const d of Array.isArray(a.deliverables) ? a.deliverables : []) {
          // Only while the creator is the one who has to act.
          const creatorsTurn = d.state === 'NOT_STARTED' || d.state === 'REVISION_REQUESTED' || (d.state === 'APPROVED' && d.requiresPost);
          if (!d.dueDate || !creatorsTurn || (filterId && d.id !== filterId)) continue;
          const deadline = endOfBangkokDay(d.dueDate);
          if (deadline.getTime() < lo || deadline.getTime() > hi) continue;
          out.push({ sourceType: 'DELIVERABLE', sourceId: d.id, version: `${d.dueDate}:${d.state}`, deadline, recipients: [String(a.profile.user.id)], params: { campaign: a.terms?.title, n: d.ordinal }, resource: { type: 'assignment', id: a.documentId }, brandId: a.brand?.documentId });
        }
      }
      return out;
    },
    async PAYMENT(filterId) {
      const rows = await docs('api::campboard.campaign-assignment').findMany({
        filters: { deliveryAcceptedAt: { $notNull: true }, paymentDueDate: { $notNull: true }, cancelledAt: { $null: true }, completedAt: { $null: true }, ...(filterId ? { documentId: filterId } : {}) },
        fields: ['documentId', 'paymentDueDate', 'netDueSatang', 'terms'], populate: { brand: { fields: ['documentId', 'name'] } }, limit: 2000,
      });
      const out = [];
      for (const a of rows) {
        const deadline = endOfBangkokDay(a.paymentDueDate);
        if (deadline.getTime() < Date.now() - 4 * DAY || deadline.getTime() > Date.now() + HORIZON) continue;
        const payments = await docs('api::campboard.campaign-payment').findMany({ filters: { assignment: { documentId: a.documentId } }, fields: ['status', 'amountSatang'], limit: 100 });
        const disputes = await docs('api::campboard.campaign-dispute').findMany({ filters: { assignment: { documentId: a.documentId }, status: { $in: ['OPEN', 'UNDER_REVIEW'] } }, fields: ['reason'], limit: 20 });
        const st = R.derivePaymentState({ netDueSatang: Number(a.netDueSatang ?? 0), payments, deliveryAccepted: true, openPaymentDispute: disputes.some((d) => d.reason === 'NONPAYMENT') });
        if (st !== 'AWAITING_PAYMENT' && st !== 'PARTIAL') continue;
        out.push({ sourceType: 'PAYMENT', sourceId: a.documentId, version: String(a.paymentDueDate), deadline, recipients: await hiring(a.brand?.documentId, true), params: { campaign: a.terms?.title, brand: a.brand?.name }, resource: { type: 'assignment', id: a.documentId }, brandId: a.brand?.documentId });
      }
      return out;
    },
    async REWARD_GRANT(filterId) {
      const rows = await docs('api::reward.reward-grant').findMany({
        filters: { status: 'AVAILABLE', redeemBy: { $gt: new Date().toISOString(), $lte: new Date(Date.now() + HORIZON).toISOString() }, ...(filterId ? { documentId: filterId } : {}) },
        fields: ['documentId', 'redeemBy', 'beneficiaryId', 'kind'], limit: 2000,
      }).catch(() => []); // rewards not installed: nothing to remind
      return rows.map((g) => ({ sourceType: 'REWARD_GRANT', sourceId: g.documentId, version: new Date(g.redeemBy).toISOString(), deadline: new Date(g.redeemBy), recipients: [String(g.beneficiaryId)], params: { kind: g.kind }, resource: { type: 'reward', id: g.documentId } }));
    },
    async CREDIT_LOT(filterId) {
      const rows = await docs('api::reward.credit-lot').findMany({
        filters: { status: 'ACTIVE', available: { $gt: 0 }, expiresAt: { $gt: new Date().toISOString(), $lte: new Date(Date.now() + HORIZON).toISOString() }, ...(filterId ? { documentId: filterId } : {}) },
        fields: ['documentId', 'expiresAt', 'userId', 'available'], limit: 2000,
      }).catch(() => []);
      return rows.map((l) => ({ sourceType: 'CREDIT_LOT', sourceId: l.documentId, version: new Date(l.expiresAt).toISOString(), deadline: new Date(l.expiresAt), recipients: [String(l.userId)], params: {}, resource: null }));
    },
  };

  const keyOf = (r) => `${r.sourceType}:${r.sourceId}:${r.sourceVersion}:${r.kind}:${r.recipientId}`.slice(0, 250);

  /** What reminders should exist right now. Only future ones, plus the current overdue one. */
  async function desired() {
    const now = Date.now();
    const out = [];
    for (const [type, fn] of Object.entries(SOURCES)) {
      let items = [];
      try { items = await fn(); } catch (e) { strapi.log.warn(`[reminders] ${type}: ${e.message}`); }
      for (const it of items) {
        const sched = schedule(type, it.deadline);
        const overdue = sched.filter(([k, at]) => k.startsWith('overdue') && at <= now);
        const latestOverdue = overdue.length ? overdue[overdue.length - 1][0] : null;
        for (const [kind, at] of sched) {
          // Missed "due soon" windows are not sent late; past overdue ones collapse to the latest.
          if (at <= now - 10 * 60_000 && kind !== latestOverdue) continue;
          for (const recipientId of it.recipients) out.push({ sourceType: type, sourceId: it.sourceId, sourceVersion: it.version, kind, recipientId, dueAt: new Date(at) });
        }
      }
    }
    return out;
  }

  async function plan() {
    const want = await desired();
    const wantKeys = new Set();
    let created = 0;
    for (const r of want) {
      const reminderKey = keyOf(r);
      wantKeys.add(reminderKey);
      const ins = await knex().raw(
        `insert into ntf_reminders (document_id, reminder_key, source_type, source_id, source_version, recipient_id, kind, due_at, state, created_at, updated_at)
         values (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', now(), now()) on conflict (reminder_key) do nothing`,
        [docId(), reminderKey, r.sourceType, r.sourceId, String(r.sourceVersion).slice(0, 80), r.recipientId, r.kind, r.dueAt],
      );
      created += ins.rowCount ?? 0;
    }
    // Source changed or finished: its pending reminders are cancelled, not sent.
    const pending = await knex()('ntf_reminders').where({ state: 'PENDING' }).select('id', 'reminder_key').limit(20_000);
    const stale = pending.filter((p) => !wantKeys.has(p.reminder_key)).map((p) => p.id);
    for (let i = 0; i < stale.length; i += 500) {
      await knex()('ntf_reminders').whereIn('id', stale.slice(i, i + 500)).andWhere({ state: 'PENDING' }).update({ state: 'CANCELLED', skip_reason: 'source_changed', processed_at: new Date(), updated_at: new Date() });
    }
    return { created, cancelled: stale.length };
  }

  /** Leases due rows; several workers can run this safely. */
  async function lease() {
    const r = await knex().raw(
      `update ntf_reminders set lease_until = now() + interval '2 minutes' where id in (
         select id from ntf_reminders where state = 'PENDING' and due_at <= now() and (lease_until is null or lease_until < now())
         order by due_at limit ? for update skip locked)
       returning id, reminder_key, source_type, source_id, source_version, recipient_id, kind, due_at`, [BATCH]);
    return r.rows;
  }

  const finish = (id, state, reason = null, trx = null) => (trx ?? knex())('ntf_reminders').where({ id }).update({ state, skip_reason: reason, lease_until: null, processed_at: new Date(), updated_at: new Date() });

  async function dispatch() {
    const rows = await lease();
    let sent = 0;
    for (const r of rows) {
      try {
        const late = Date.now() - new Date(r.due_at).getTime();
        if (late > (LATE[r.kind] ?? DAY)) { await finish(r.id, 'SKIPPED', 'late'); continue; }
        // A newer overdue reminder for the same thing is already due: send that one only.
        if (r.kind.startsWith('overdue')) {
          const newer = await knex()('ntf_reminders').where({ source_type: r.source_type, source_id: r.source_id, recipient_id: r.recipient_id, state: 'PENDING' })
            .andWhere('kind', '>', r.kind).andWhere('kind', 'like', 'overdue%').andWhere('due_at', '<=', new Date()).first('id');
          if (newer) { await finish(r.id, 'SKIPPED', 'coalesced'); continue; }
        }
        // Reload the source NOW: version, completion and recipient permission must all still hold.
        const current = (await SOURCES[r.source_type](r.source_id)).find((x) => x.sourceId === r.source_id);
        if (!current) { await finish(r.id, 'SKIPPED', 'source_closed'); continue; }
        if (String(current.version).slice(0, 80) !== r.source_version) { await finish(r.id, 'SKIPPED', 'stale_version'); continue; }
        if (!current.recipients.includes(r.recipient_id)) { await finish(r.id, 'SKIPPED', 'not_recipient'); continue; }
        const hoursLeft = Math.round((current.deadline.getTime() - Date.now()) / HOUR);
        const daysLeft = Math.max(1, Math.round((current.deadline.getTime() - Date.now()) / DAY));
        const touched = await strapi.db.transaction(async ({ trx }) => {
          const users = await notifications().create([{
            userId: r.recipient_id, category: TEMPLATE[r.source_type].category, templateKey: templateFor(r.source_type, r.kind),
            params: { ...current.params, hours: Math.max(1, hoursLeft), days: r.kind.startsWith('overdue') ? Number(r.kind.slice(-1)) : daysLeft },
            resource: current.resource, brandId: current.brandId, priority: r.kind.startsWith('overdue') || r.kind === 'due_2h' ? 'HIGH' : 'NORMAL',
            semanticKey: `reminder:${r.reminder_key}`,
          }]);
          await finish(r.id, 'SENT', null, trx);
          return users;
        });
        notifications().hint(touched);
        sent += touched.length;
      } catch (e) {
        strapi.log.warn(`[reminders] ${r.reminder_key}: ${e.message}`);
        await knex()('ntf_reminders').where({ id: r.id }).update({ lease_until: null }).catch(() => {});
      }
    }
    return { leased: rows.length, sent };
  }

  async function health() {
    const rows = await knex()('ntf_reminders').select('state').count('* as n').groupBy('state');
    const out = { PENDING: 0, SENT: 0, SKIPPED: 0, CANCELLED: 0 };
    for (const r of rows) out[r.state] = Number(r.n);
    const overdue = await knex()('ntf_reminders').where({ state: 'PENDING' }).andWhere('due_at', '<', new Date(Date.now() - 15 * 60_000)).count('* as n').first();
    return { ...out, pendingLate: Number(overdue?.n ?? 0) };
  }

  return { plan, dispatch, health, schedule, SOURCES };
}

// Strapi document ids: 24 lowercase alphanumerics.
const docId = () => require('node:crypto').randomBytes(18).toString('base64').replace(/[^a-z0-9]/gi, '').toLowerCase().padEnd(24, '0').slice(0, 24);

module.exports = { createReminders, schedule, endOfBangkokDay, templateFor, REM };
