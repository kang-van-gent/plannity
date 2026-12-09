'use strict';

/**
 * Turns a paid PromptPay order into what was bought — credits, one month of a
 * plan, or brand add-on capacity — exactly once per order (unique orderKey /
 * ledger operationKey), however many times the order is saved or re-verified.
 * Never activates anything from a client-side "success" screen.
 */
const P = require('../utils/pricing');
const { grantPurchase, ORDER } = require('./credits');
const { invalidate, planOf, SUB, ADDON } = require('./entitlements');

async function fulfillOrder(strapi, orderDocumentId) {
  const order = await strapi.documents(ORDER).findOne({ documentId: orderDocumentId, populate: { user: { fields: ['id'] } } });
  if (!order || order.status !== 'paid' || !order.user) return false;
  const done = await deliver(strapi, order);
  // Delivered now or earlier (idempotent keys): record it once, so the recovery job stops retrying.
  if (!order.fulfilledAt) {
    // The receipt fact commits with the fulfilledAt mark, so it is emitted exactly once per order.
    await strapi.db.transaction(async () => {
      const fresh = await strapi.documents(ORDER).findOne({ documentId: order.documentId, fields: ['fulfilledAt'] });
      if (fresh?.fulfilledAt) return;
      await strapi.documents(ORDER).update({ documentId: order.documentId, data: { fulfilledAt: new Date().toISOString() } });
      await require('../platform/facts').fact(strapi, { type: 'billing.purchase.fulfilled', aggregateType: 'payment_order', aggregateId: order.documentId, data: { orderId: order.documentId, billingOwnerId: String(order.user.id), kind: order.kind || 'credits' } });
    });
  }
  return done;
}

async function deliver(strapi, order) {
  const orderDocumentId = order.documentId;
  const kind = order.kind || 'credits';
  if (kind === 'credits') return grantPurchase(strapi, orderDocumentId);

  const orderKey = `order:${order.documentId}`;
  const ownerId = order.user.id;
  if (kind === 'storage_addon') return grantStorage(strapi, order, ownerId);
  // Brand renewals extend each brand from where its current cover ends.
  if (kind === 'renewal') invalidate(ownerId);
  const before = kind === 'renewal' ? await planOf(strapi, ownerId) : null;
  const done = await strapi.db.transaction(async () => {
    const uid = kind === 'plan' ? SUB : ADDON;
    const doneKey = kind === 'renewal' ? `${orderKey}:done` : orderKey;
    if (await strapi.documents(kind === 'renewal' ? ADDON : uid).findFirst({ filters: { orderKey: doneKey } })
      || (kind === 'renewal' && await strapi.documents(SUB).findFirst({ filters: { orderKey } }))) return false; // already fulfilled
    const now = new Date().toISOString();
    if (kind === 'renewal') {
      if (order.planKey) {
        const subs = await strapi.documents(SUB).findMany({ filters: { owner: { id: ownerId }, status: 'active' }, fields: ['planKey', 'status', 'periodStart', 'periodEnd'], limit: 500 });
        const period = P.nextPeriod(order.planKey, subs.map((x) => ({ ...x, periodStart: new Date(x.periodStart).toISOString(), periodEnd: new Date(x.periodEnd).toISOString() })), now);
        await strapi.documents(SUB).create({ data: { owner: ownerId, planKey: order.planKey, status: 'active', ...period, providerReference: order.reference, orderKey } });
      }
      const ids = Array.isArray(order.brandIds) ? order.brandIds : [];
      for (const brandId of ids) {
        const cover = before.coverage.brands.find((b) => b.id === brandId);
        if (!cover || cover.kind === 'included') continue; // not an owned extra brand (anymore)
        const start = P.renewalStart(cover.paidUntil, now);
        await strapi.documents(ADDON).create({ data: { owner: ownerId, type: 'brand', brand: brandId, quantity: 1, status: 'active', periodStart: start, periodEnd: P.addMonths(start, 1), providerReference: order.reference, orderKey: `${orderKey}:${brandId}` } });
      }
      // Marker row so a replayed order is recognised even when it only renewed brands.
      if (!order.planKey || ids.length) await strapi.documents(ADDON).create({ data: { owner: ownerId, type: 'brand', quantity: 1, status: 'cancelled', periodStart: now, periodEnd: now, providerReference: order.reference, orderKey: doneKey } });
      strapi.log.info(`[billing] renewal for user ${ownerId}: plan ${order.planKey || '—'}, ${ids.length} brand(s) (${order.reference})`);
    } else if (kind === 'plan') {
      const subs = await strapi.documents(SUB).findMany({ filters: { owner: { id: ownerId }, status: 'active' }, fields: ['planKey', 'status', 'periodStart', 'periodEnd'], limit: 500 });
      const period = P.nextPeriod(order.planKey, subs.map((s) => ({ ...s, periodStart: new Date(s.periodStart).toISOString(), periodEnd: new Date(s.periodEnd).toISOString() })), now);
      await strapi.documents(SUB).create({ data: { owner: ownerId, planKey: order.planKey, status: 'active', ...period, providerReference: order.reference, orderKey } });
      strapi.log.info(`[billing] ${order.planKey} for user ${ownerId}: ${period.periodStart} → ${period.periodEnd} (${order.reference})`);
    } else if (kind === 'brand_addon') {
      // Unused slots: given to locked brands first, otherwise waiting for a new brand.
      await strapi.documents(ADDON).create({ data: { owner: ownerId, type: 'brand', quantity: order.quantity, status: 'active', periodStart: now, periodEnd: P.addMonths(now, 1), providerReference: order.reference, orderKey } });
      strapi.log.info(`[billing] +${order.quantity} brand add-on(s) for user ${ownerId} (${order.reference})`);
    } else {
      return false;
    }
    if (!order.paidAt) await strapi.documents(ORDER).update({ documentId: order.documentId, data: { paidAt: now } });
    return true;
  });
  invalidate(ownerId);
  return done;
}

/**
 * A paid storage pack: one grant per order line (unique grantKey), +N bytes for one
 * month from now. Stacks with other packs; ends without renewing; when it ends the
 * capacity goes, never the files (plannity-context-backblaze-b2.md Appendix A §2).
 */
async function grantStorage(strapi, order, ownerId) {
  const GRANT = 'api::media.storage-grant';
  const grantKey = `order:${order.documentId}:storage`;
  const bytes = Number(order.storageBytes);
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    strapi.log.error(`[billing] storage order ${order.reference} has no pack size — not granted`);
    return false;
  }
  let created = false;
  await strapi.db.transaction(async () => {
    if (await strapi.documents(GRANT).findFirst({ filters: { grantKey } })) return; // already granted
    const now = new Date().toISOString();
    try {
      await strapi.documents(GRANT).create({ data: { ownerId, packKey: order.storagePack, bytes: String(bytes), startsAt: now, expiresAt: P.addMonths(now, 1), status: 'active', grantKey, orderReference: order.reference } });
      created = true;
    } catch (e) {
      if (!/unique|duplicate|constraint/i.test(e.message)) throw e; // a parallel delivery won
    }
    if (created && !order.paidAt) await strapi.documents(ORDER).update({ documentId: order.documentId, data: { paidAt: now } });
  });
  if (created) strapi.log.info(`[billing] +${bytes} bytes storage (${order.storagePack}) for user ${ownerId} (${order.reference})`);
  return created;
}

module.exports = { fulfillOrder, grantStorage };
