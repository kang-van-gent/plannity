'use strict';

/**
 * Reward coupons at checkout (02-rewards-events.md §5 COUPON). The discount is computed here
 * from the coupon's frozen rules and the server price — never from the client — and bound to
 * one immutable payment order: amountSatang is already the discounted amount, so the bank
 * transfer is checked against what the payer actually owes.
 *
 *   quote      → which of my coupons fit this order and what they take off
 *   reserve    → inside order creation: coupon RESERVED + CouponRedemption(orderId unique)
 *   onOrder    → order paid: CONSUMED / REDEEMED; order expired/rejected/failed: RELEASED
 *                (coupon available again unless its own deadline passed). Refunds never re-issue.
 */
const R = require('./rules');
const { UID, fail, tx, n } = require('./db');

// 'rejected' is not here: a rejected order still accepts a corrected slip, so its coupon stays reserved.
const CLOSED = ['expired', 'failed'];

function createCoupons(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const platform = () => require('../platform');

  async function isFirstPurchase(userId, sku) {
    const paid = await docs(UID.ORDER).findMany({ filters: { user: { id: userId }, status: { $in: ['paid', 'refunded'] }, provider: { $ne: 'reward' } }, fields: ['kind', 'planKey'], limit: 500 });
    return !paid.some((o) => R.skuOfOrder(o) === sku);
  }

  function usable(c, userId, at = Date.now()) {
    return c && c.ownerId === String(userId) && c.state === 'AVAILABLE' && (!c.expiresAt || R.toMs(c.expiresAt) > at);
  }

  /** My available coupons, each with its discount for this order (or why it does not apply). */
  async function quote(userId, { kind, planKey, listSatang }) {
    const sku = R.skuOfOrder({ kind, planKey });
    const first = await isFirstPurchase(userId, sku);
    const rows = await docs(UID.COUPON).findMany({ filters: { ownerId: String(userId), state: 'AVAILABLE' }, sort: 'expiresAt:asc', limit: 50 });
    return rows.filter((c) => usable(c, userId)).map((c) => {
      const d = R.couponDiscount(c.rules, { sku, listSatang, isFirstPurchase: first });
      return { couponId: c.documentId, grantId: c.grantId, expiresAt: c.expiresAt, rules: c.rules, applicable: !d.error, reason: d.reason ?? null, discountSatang: d.discountSatang ?? 0, netSatang: d.netSatang ?? n(listSatang) };
    });
  }

  /**
   * Call inside the order-creation transaction BEFORE creating the order. Returns
   * { discountSatang, netSatang, bind(orderDocumentId) } — bind() records the reservation.
   */
  async function reserve(userId, couponId, { kind, planKey, listSatang, reservedUntil }) {
    return tx(strapi, [`coupon:${couponId}`], async () => {
      const c = await docs(UID.COUPON).findOne({ documentId: String(couponId) });
      if (!usable(c, userId)) fail(409, 'COUPON_NOT_APPLICABLE', 'This coupon can’t be used (already used, reserved by another order, or expired)', { reason: 'unavailable' });
      const sku = R.skuOfOrder({ kind, planKey });
      const d = R.couponDiscount(c.rules, { sku, listSatang, isFirstPurchase: await isFirstPurchase(userId, sku) });
      if (d.error) fail(409, 'COUPON_NOT_APPLICABLE', 'This coupon doesn’t apply to this purchase', { reason: d.reason });
      return {
        ...d,
        async bind(orderId) {
          await docs(UID.REDEMPTION).create({ data: { couponId: c.documentId, orderId, status: 'RESERVED', reservedUntil, listSatang: n(listSatang), discountSatang: d.discountSatang } });
          await docs(UID.COUPON).update({ documentId: c.documentId, data: { state: 'RESERVED' } });
          await docs(UID.GRANT).update({ documentId: c.grantId, data: { status: 'RESERVED' } });
        },
      };
    });
  }

  /** Order status changed: consume on paid, release on expired/rejected/failed. Idempotent. */
  async function onOrder(orderId, status) {
    if (status !== 'paid' && !CLOSED.includes(status)) return null;
    const red = await docs(UID.REDEMPTION).findFirst({ filters: { orderId } });
    if (!red || red.status === 'CONSUMED') return null;
    if (red.status === 'RELEASED' && status !== 'paid') return null;
    return tx(strapi, [`coupon:${red.couponId}`], async () => {
      const r = await docs(UID.REDEMPTION).findOne({ documentId: red.documentId });
      const c = await docs(UID.COUPON).findOne({ documentId: r.couponId });
      const now = new Date().toISOString();
      if (r.status === 'RELEASED') {
        // An expired order was paid late (a transfer made in time is honoured). The discount was
        // already given on this order, so the coupon is spent here if it is still free; if another
        // order holds it, staff see a billing exception (never a silent debit).
        if (status !== 'paid' || r.status === 'CONSUMED') return null;
        if (c.state === 'AVAILABLE' || c.state === 'EXPIRED') {
          await docs(UID.REDEMPTION).update({ documentId: r.documentId, data: { status: 'CONSUMED' } });
          await docs(UID.COUPON).update({ documentId: c.documentId, data: { state: 'REDEEMED' } });
          await docs(UID.GRANT).update({ documentId: c.grantId, data: { status: 'REDEEMED', redeemedAt: now } });
          return 'CONSUMED';
        }
        strapi.log.error(`[rewards] billing exception: coupon ${c.documentId} discounted order ${orderId} (paid late) and is ${c.state} on another order`);
        return 'EXCEPTION';
      }
      if (r.status !== 'RESERVED') return null;
      if (status === 'paid') {
        await docs(UID.REDEMPTION).update({ documentId: r.documentId, data: { status: 'CONSUMED' } });
        await docs(UID.COUPON).update({ documentId: c.documentId, data: { state: 'REDEEMED' } });
        await docs(UID.GRANT).update({ documentId: c.grantId, data: { status: 'REDEEMED', redeemedAt: now, canonicalRef: `coupon:${c.documentId}` } });
        const g = await docs(UID.GRANT).findOne({ documentId: c.grantId });
        await platform().events(strapi).append({ type: 'reward.redeemed', aggregateType: 'reward_grant', aggregateId: c.grantId, data: { userId: c.ownerId, eventDefinitionId: g?.eventId ?? 'coupon', grantId: c.grantId } });
        return 'CONSUMED';
      }
      // Failed or abandoned checkout: the coupon comes back (or lapses if its own deadline passed).
      const lapsed = c.expiresAt && new Date(c.expiresAt) <= new Date();
      await docs(UID.REDEMPTION).update({ documentId: r.documentId, data: { status: 'RELEASED' } });
      await docs(UID.COUPON).update({ documentId: c.documentId, data: { state: lapsed ? 'EXPIRED' : 'AVAILABLE' } });
      await docs(UID.GRANT).update({ documentId: c.grantId, data: { status: lapsed ? 'EXPIRED' : 'AVAILABLE' } });
      return 'RELEASED';
    });
  }

  /** Safety net: reservations whose order already closed (a missed lifecycle) are settled. */
  async function sweep() {
    const open = await docs(UID.REDEMPTION).findMany({ filters: { status: 'RESERVED' }, limit: 200 });
    let settled = 0;
    for (const r of open) {
      const o = await docs(UID.ORDER).findOne({ documentId: r.orderId, fields: ['status', 'expiresAt'] });
      let status = o ? o.status : 'expired';
      // A rejected slip that nobody corrected within a day of the payment window gives the coupon back.
      if (status === 'rejected' && o.expiresAt && Date.parse(o.expiresAt) + 864e5 < Date.now()) status = 'expired';
      if (status === 'paid' || CLOSED.includes(status)) { await onOrder(r.orderId, status); settled++; }
    }
    return settled;
  }

  return { quote, reserve, onOrder, sweep, isFirstPurchase };
}

module.exports = { createCoupons };
