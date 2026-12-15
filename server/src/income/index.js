'use strict';

/**
 * Income dashboard (staff console → Income). Built only from real payment orders:
 *  - income      = orders with status `paid` or `refunded`, dated by `paidAt` (when the money arrived)
 *  - refunds     = the `refunded` ones among them. There is no refund timestamp, so a refund is
 *                  counted against the original payment date (labelled in the UI).
 *  - pipeline    = orders not settled yet (waiting for a transfer / slip under review): NOT income.
 *  - subscriptions = active plan periods (a count of who is paying now, not money).
 * Amounts are satang (THB × 100) as charged. CampBoard fees are paid in credits, so they are already
 * inside credit-pack income; brand → creator campaign payments are not Plannity income and are excluded.
 */
const T = require('../analytics/time');
const { AdminError } = require('../platform/admin');

const KINDS = ['plan', 'renewal', 'brand_addon', 'storage_addon', 'credits'];
const MAX_RANGE_DAYS = 366;
const fail = (status, code, message, fieldErrors) => { throw new AdminError(status, code, message, fieldErrors); };
const num = (v) => Number(v ?? 0) || 0;
const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);

/** Range filters: [from, to) calendar days in `tz`, plus the previous period of the same length. */
function parseFilters(q = {}) {
  const tz = q.tz ? String(q.tz) : T.DEFAULT_TZ;
  if (!T.validTz(tz)) fail(400, 'INVALID_INPUT', 'Unknown time zone', { tz: 'invalid' });
  const today = T.dateIn(Date.now(), tz);
  const to = q.to ? String(q.to) : T.addDays(today, 1);
  const from = q.from ? String(q.from) : T.addDays(to, -30);
  if (!T.DATE.test(from) || !T.DATE.test(to)) fail(400, 'INVALID_INPUT', 'Dates must be YYYY-MM-DD', { from: 'invalid' });
  const days = T.daysBetween(from, to);
  if (days < 1) fail(400, 'INVALID_INPUT', '"to" must be after "from"', { to: 'invalid' });
  if (days > MAX_RANGE_DAYS) fail(400, 'RANGE_TOO_LONG', `Pick ${MAX_RANGE_DAYS} days or fewer`, { from: 'too_long' });
  const prevFrom = T.addDays(from, -days);
  return {
    tz, from, to, days, today,
    fromTs: T.midnight(from, tz), toTs: T.midnight(to, tz), prevFromTs: T.midnight(prevFrom, tz),
    includeInternal: q.includeInternal === 'true' || q.includeInternal === true,
  };
}

/**
 * Pure rollup of settled orders inside [fromTs, toTs).
 * rows: { userId, kind, planKey, amount, discount, status, verifiedBy, paidAt: Date }
 * firstPaid: Map userId → Date of that person's first ever settled order.
 */
function aggregate(rows, { fromTs, toTs, from, days, tz }, firstPaid = new Map()) {
  const inRange = rows.filter((r) => r.paidAt >= fromTs && r.paidAt < toTs);
  const gross = inRange.reduce((s, r) => s + r.amount, 0);
  const refundedRows = inRange.filter((r) => r.status === 'refunded');
  const refunds = refundedRows.reduce((s, r) => s + r.amount, 0);
  const payers = new Set(inRange.map((r) => String(r.userId)).filter((u) => u !== 'null' && u !== 'undefined'));
  const newPayers = [...payers].filter((u) => { const f = firstPaid.get(u); return f && f >= fromTs && f < toTs; });

  const group = (keyOf) => {
    const m = new Map();
    for (const r of inRange) {
      const k = keyOf(r);
      const g = m.get(k) ?? { key: k, amount: 0, orders: 0, payers: new Set() };
      g.amount += r.amount; g.orders += 1; if (r.userId != null) g.payers.add(String(r.userId));
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ key: g.key, amount: g.amount, orders: g.orders, payers: g.payers.size, share: pct(g.amount, gross) })).sort((a, b) => b.amount - a.amount);
  };

  const byDay = new Map();
  for (const r of inRange) { const d = T.dateIn(r.paidAt.getTime(), tz); byDay.set(d, (byDay.get(d) ?? 0) + r.amount); }
  const ordersByDay = new Map();
  for (const r of inRange) { const d = T.dateIn(r.paidAt.getTime(), tz); ordersByDay.set(d, (ordersByDay.get(d) ?? 0) + 1); }
  const series = [];
  for (let i = 0; i < days; i += 1) { const d = T.addDays(from, i); series.push({ date: d, amount: byDay.get(d) ?? 0, orders: ordersByDay.get(d) ?? 0 }); }

  return {
    gross, refunds, net: gross - refunds,
    orders: inRange.length, refundedOrders: refundedRows.length,
    payers: payers.size, newPayers: newPayers.length, returningPayers: payers.size - newPayers.length,
    averageOrder: inRange.length ? Math.round(gross / inRange.length) : null,
    averagePerPayer: payers.size ? Math.round(gross / payers.size) : null,
    discounts: inRange.reduce((s, r) => s + r.discount, 0),
    byKind: group((r) => (KINDS.includes(r.kind) ? r.kind : 'other')),
    byPlan: group((r) => r.planKey || 'none').filter((g) => g.key !== 'none'),
    byMethod: group((r) => r.verifiedBy || 'unknown'),
    series,
  };
}

function createIncome(strapi) {
  const knex = () => strapi.db.connection;
  const internalIds = async (F) => (F.includeInternal ? [] : (await require('../analytics/queries').createQueries(strapi).internalIds()).map(String));

  /** Settled orders paid in [since, until) with their payer. */
  async function settled(since, until, internal) {
    const rows = await knex()('payment_orders as o').leftJoin('payment_orders_user_lnk as l', 'l.payment_order_id', 'o.id')
      .whereIn('o.status', ['paid', 'refunded']).whereNotNull('o.paid_at').where('o.paid_at', '>=', since).where('o.paid_at', '<', until)
      .modify((w) => { if (internal.length) w.where((x) => x.whereNull('l.user_id').orWhereNotIn('l.user_id', internal.map(Number))); })
      .select('o.id', 'o.reference', 'o.kind', 'o.plan_key', 'o.quantity', 'o.credits', 'o.amount_satang', 'o.list_amount_satang', 'o.discount_satang',
        'o.coupon_id', 'o.verified_by', 'o.status', 'o.paid_at', 'o.currency', 'l.user_id')
      .orderBy('o.paid_at', 'desc');
    return rows.map((r) => ({
      id: r.id, reference: r.reference, kind: r.kind, planKey: r.plan_key, quantity: r.quantity, credits: r.credits,
      amount: num(r.amount_satang), listAmount: r.list_amount_satang == null ? null : num(r.list_amount_satang), discount: num(r.discount_satang),
      couponId: r.coupon_id, verifiedBy: r.verified_by, status: r.status, paidAt: new Date(r.paid_at), currency: r.currency || 'THB', userId: r.user_id,
    }));
  }

  async function firstPaidFor(userIds) {
    if (!userIds.length) return new Map();
    const rows = await knex()('payment_orders as o').join('payment_orders_user_lnk as l', 'l.payment_order_id', 'o.id')
      .whereIn('o.status', ['paid', 'refunded']).whereNotNull('o.paid_at').whereIn('l.user_id', userIds.map(Number))
      .groupBy('l.user_id').select('l.user_id').min('o.paid_at as first');
    return new Map(rows.map((r) => [String(r.user_id), new Date(r.first)]));
  }

  async function summary(q = {}) {
    const F = parseFilters(q);
    const internal = await internalIds(F);
    const rows = await settled(F.prevFromTs, F.toTs, internal);
    const users = [...new Set(rows.map((r) => r.userId).filter((u) => u != null).map(String))];
    const firstPaid = await firstPaidFor(users);
    const current = aggregate(rows, F, firstPaid);
    const previous = aggregate(rows, { ...F, fromTs: F.prevFromTs, toTs: F.fromTs, from: T.addDays(F.from, -F.days) }, firstPaid);
    delete previous.series;

    // Checkouts started in the range and what became of them (conversion of the payment step).
    const k = knex();
    const started = await k('payment_orders as o').leftJoin('payment_orders_user_lnk as l', 'l.payment_order_id', 'o.id')
      .where('o.created_at', '>=', F.fromTs).where('o.created_at', '<', F.toTs)
      .modify((w) => { if (internal.length) w.where((x) => x.whereNull('l.user_id').orWhereNotIn('l.user_id', internal.map(Number))); })
      .groupBy('o.status').select('o.status').count('* as n');
    const S = Object.fromEntries(started.map((r) => [r.status, num(r.n)]));
    const checkoutTotal = Object.values(S).reduce((s, n) => s + n, 0);
    const checkoutPaid = (S.paid ?? 0) + (S.refunded ?? 0);
    const checkoutOpen = (S.pending ?? 0) + (S.verifying ?? 0) + (S.awaiting_review ?? 0);

    // Not income yet: money on its way (snapshot, not range).
    const now = new Date();
    const open = await k('payment_orders as o').leftJoin('payment_orders_user_lnk as l', 'l.payment_order_id', 'o.id')
      .where((w) => w.whereIn('o.status', ['verifying', 'awaiting_review']).orWhere((x) => x.where('o.status', 'pending').where((y) => y.whereNull('o.expires_at').orWhere('o.expires_at', '>', now))))
      .modify((w) => { if (internal.length) w.where((x) => x.whereNull('l.user_id').orWhereNotIn('l.user_id', internal.map(Number))); })
      .groupBy('o.status').select('o.status').count('* as n').sum('o.amount_satang as amount');
    const O = Object.fromEntries(open.map((r) => [r.status, { orders: num(r.n), amount: num(r.amount) }]));
    const sumOf = (...st) => st.reduce((a, s) => ({ orders: a.orders + (O[s]?.orders ?? 0), amount: a.amount + (O[s]?.amount ?? 0) }), { orders: 0, amount: 0 });

    // Who is paying now: active plan periods (counts, not money).
    const subs = await k('subscriptions as s').leftJoin('subscriptions_owner_lnk as l', 'l.subscription_id', 's.id')
      .where('s.status', 'active').where('s.period_end', '>', now)
      .modify((w) => { if (internal.length) w.where((x) => x.whereNull('l.user_id').orWhereNotIn('l.user_id', internal.map(Number))); })
      .select('s.plan_key', 's.period_end', 'l.user_id');
    const soon = new Date(now.getTime() + 7 * T.DAY);
    const plans = new Map();
    for (const s of subs) {
      const g = plans.get(s.plan_key) ?? { plan: s.plan_key, active: 0, expiringIn7Days: 0 };
      g.active += 1; if (new Date(s.period_end) <= soon) g.expiringIn7Days += 1;
      plans.set(s.plan_key, g);
    }
    const currencies = [...new Set(rows.map((r) => r.currency))];

    return {
      as_of: now.toISOString(), timezone: F.tz, from: F.from, to: F.to, days: F.days, internal_excluded: !F.includeInternal,
      currency: currencies.length === 1 ? currencies[0] : 'THB', mixedCurrencies: currencies.length > 1 ? currencies : null,
      firstPaymentAt: (await k('payment_orders as o').leftJoin('payment_orders_user_lnk as l', 'l.payment_order_id', 'o.id').whereIn('o.status', ['paid', 'refunded'])
        .modify((w) => { if (internal.length) w.where((x) => x.whereNull('l.user_id').orWhereNotIn('l.user_id', internal.map(Number))); }).min('o.paid_at as t').first())?.t ?? null,
      current, previous,
      checkout: { started: checkoutTotal, paid: checkoutPaid, open: checkoutOpen, expired: S.expired ?? 0, rejected: (S.rejected ?? 0) + (S.failed ?? 0), conversion: pct(checkoutPaid, checkoutTotal - checkoutOpen) },
      pipeline: { waitingForTransfer: sumOf('pending'), slipUnderReview: sumOf('verifying', 'awaiting_review') },
      subscriptions: { active: subs.length, payingAccounts: new Set(subs.map((s) => s.user_id).filter(Boolean)).size, expiringIn7Days: [...plans.values()].reduce((s, g) => s + g.expiringIn7Days, 0), byPlan: [...plans.values()].sort((a, b) => b.active - a.active) },
      recent: rows.filter((r) => r.paidAt >= F.fromTs && r.paidAt < F.toTs).slice(0, 10).map(view),
    };
  }

  const view = (r) => ({
    reference: r.reference, kind: r.kind, plan: r.planKey, quantity: r.quantity, credits: r.credits, amount: r.amount, listAmount: r.listAmount,
    discount: r.discount, coupon: Boolean(r.couponId), status: r.status, verifiedBy: r.verifiedBy, paidAt: r.paidAt.toISOString(),
  });

  /** Paid orders in the range for the export (no names, emails or slips). */
  async function orders(q = {}) {
    const F = parseFilters(q);
    const rows = await settled(F.fromTs, F.toTs, await internalIds(F));
    return rows.map((r) => ({
      paid_at: r.paidAt.toISOString(), paid_date: T.dateIn(r.paidAt.getTime(), F.tz), reference: r.reference, kind: r.kind, plan: r.planKey ?? '',
      quantity: r.quantity ?? '', credits: r.credits ?? '', list_thb: r.listAmount == null ? '' : (r.listAmount / 100).toFixed(2), discount_thb: (r.discount / 100).toFixed(2),
      amount_thb: (r.amount / 100).toFixed(2), status: r.status, verified_by: r.verifiedBy ?? '', currency: r.currency,
    }));
  }

  return { summary, orders };
}

module.exports = { createIncome, aggregate, parseFilters, KINDS, MAX_RANGE_DAYS };
