'use strict';

/**
 * Credit wallet + append-only ledger. Purchases are granted exactly once per
 * order (ledger operationKey `purchase:<orderId>`), so re-saving a paid order
 * in the admin, or a verifier retrying, can never double-credit.
 */
const WALLET = 'api::credit-wallet.credit-wallet';
const LEDGER = 'api::credit-ledger.credit-ledger';
const ORDER = 'api::payment-order.payment-order';

async function walletFor(strapi, userId) {
  const w = await strapi.documents(WALLET).findFirst({ filters: { user: { id: userId } } });
  return w ?? strapi.documents(WALLET).create({ data: { user: userId, available: 0, reserved: 0, version: 1 } });
}

async function grantPurchase(strapi, orderDocumentId) {
  return strapi.db.transaction(async () => {
    const order = await strapi.documents(ORDER).findOne({ documentId: orderDocumentId, populate: { user: { fields: ['id'] } } });
    if (!order || order.status !== 'paid' || !order.user) return false;
    const opKey = `purchase:${order.documentId}`;
    if (await strapi.documents(LEDGER).findFirst({ filters: { operationKey: opKey } })) return false; // already granted
    const wallet = await lockWallet(strapi, order.user.id); // row lock: a concurrent spend/grant can't lose this update
    const available = Number(wallet.available) + Number(order.credits);
    await strapi.documents(WALLET).update({ documentId: wallet.documentId, data: { available, version: Number(wallet.version || 1) + 1 } });
    await strapi.documents(LEDGER).create({
      data: { wallet: wallet.documentId, operationKey: opKey, type: 'purchase', deltaAvailable: Number(order.credits), deltaReserved: 0, availableAfter: available, refType: 'payment', refId: order.documentId },
    });
    if (!order.paidAt) await strapi.documents(ORDER).update({ documentId: order.documentId, data: { paidAt: new Date().toISOString() } });
    strapi.log.info(`[credits] +${order.credits} credits for user ${order.user.id} (order ${order.reference || order.documentId})`);
    return true;
  });
}

/** Free trial credits for a verified account — exactly once per user (operationKey `trial:<userId>`). */
async function grantTrial(strapi, userId) {
  const amount = Number(process.env.TRIAL_CREDITS || 3);
  if (!amount) return 0;
  return strapi.db.transaction(async () => {
    const opKey = `trial:${userId}`;
    if (await strapi.documents(LEDGER).findFirst({ filters: { operationKey: opKey } })) return 0;
    const wallet = await lockWallet(strapi, userId);
    const available = Number(wallet.available) + amount;
    await strapi.documents(WALLET).update({ documentId: wallet.documentId, data: { available, version: Number(wallet.version || 1) + 1 } });
    await strapi.documents(LEDGER).create({ data: { wallet: wallet.documentId, operationKey: opKey, type: 'trial_grant', deltaAvailable: amount, deltaReserved: 0, availableAfter: available } });
    return amount;
  });
}

// ------------------------------------------------------------------ promotional lots (02-rewards-events.md §5 CREDIT)
//
// Promotional credits live in the SAME wallet (no second wallet). wallet.available stays the
// one canonical balance; each reward credit grant also opens a CreditLot that remembers how
// much of that balance is promotional, until when, and what it may pay for. Hence:
//   purchased available = wallet.available − Σ active lots.available   (never negative)
// Spending takes eligible promotional lots earliest-expiry first, then purchased credits.
// Expiry removes only the lot's unspent remainder, so purchased credits are never touched.
const LOT = 'api::reward.credit-lot';
const LOT_USE = 'api::reward.credit-lot-use';

class CreditError extends Error { constructor(code, message) { super(message); this.code = code; } }

/** Locks the wallet row for the rest of the current transaction (call inside strapi.db.transaction). */
async function lockWallet(strapi, userId) {
  const w = await walletFor(strapi, userId);
  await strapi.db.transaction(async ({ trx }) => {
    if (trx && strapi.db.config.connection.client === 'postgres') await trx.raw('select id from credit_wallets where id = ? for update', [w.id]);
  });
  return strapi.documents(WALLET).findOne({ documentId: w.documentId });
}

async function setWallet(strapi, wallet, available) {
  await strapi.documents(WALLET).update({ documentId: wallet.documentId, data: { available, version: Number(wallet.version || 1) + 1 } });
  wallet.available = available;
  wallet.version = Number(wallet.version || 1) + 1;
}

const activeLots = (strapi, userId) => strapi.documents(LOT).findMany({ filters: { userId: String(userId), status: 'ACTIVE' }, limit: 1000, sort: ['expiresAt:asc', 'id:asc'] });

/** Expired lots of a (locked) wallet lose their unspent remainder; idempotent per lot. */
async function expireDueLots(strapi, wallet, userId, now = new Date()) {
  let expired = 0;
  for (const lot of await activeLots(strapi, userId)) {
    if (!lot.expiresAt || new Date(lot.expiresAt) > now) continue;
    const take = Math.min(Number(lot.available), Number(wallet.available));
    const opKey = `promo_expire:${lot.documentId}`;
    if (take > 0 && !(await strapi.documents(LEDGER).findFirst({ filters: { operationKey: opKey } }))) {
      await setWallet(strapi, wallet, Number(wallet.available) - take);
      await strapi.documents(LEDGER).create({ data: { wallet: wallet.documentId, operationKey: opKey, type: 'promo_expire', deltaAvailable: -take, deltaReserved: 0, availableAfter: wallet.available, refType: 'reward', refId: lot.sourceRef.slice(0, 250) } });
    }
    await strapi.documents(LOT).update({ documentId: lot.documentId, data: { status: 'EXPIRED', available: 0 } });
    expired += take;
  }
  return expired;
}

/**
 * Promotional credit grant: +amount to the wallet and a lot recording it, once per sourceRef.
 * Must run inside the caller's transaction (the reward claim). Returns the lot.
 */
async function grantPromoLot(strapi, { userId, amount, expiresAt, skus, sourceRef }) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new CreditError('INVALID_AMOUNT', 'Promotional amount must be a positive integer');
  return strapi.db.transaction(async () => {
    const existing = await strapi.documents(LOT).findFirst({ filters: { sourceRef } });
    if (existing) return existing;
    const wallet = await lockWallet(strapi, userId);
    const opKey = `promo:${sourceRef}`.slice(0, 250);
    await setWallet(strapi, wallet, Number(wallet.available) + amount);
    await strapi.documents(LEDGER).create({ data: { wallet: wallet.documentId, operationKey: opKey, type: 'promo_grant', deltaAvailable: amount, deltaReserved: 0, availableAfter: wallet.available, refType: 'reward', refId: sourceRef.slice(0, 250) } });
    return strapi.documents(LOT).create({ data: { walletId: wallet.documentId, userId: String(userId), sourceType: 'REWARD_GRANT', sourceRef, original: amount, available: amount, reserved: 0, expiresAt, eligibleSkus: skus, status: 'ACTIVE' } });
  });
}

/**
 * Spends credits for `sku` exactly once per operationKey: eligible promotional lots first
 * (earliest expiry), then purchased. Runs in (or joins) a transaction with the wallet row locked.
 * Returns { charged: boolean, fromPromo, fromPurchased }. Throws CreditError INSUFFICIENT_CREDITS.
 */
async function spend(strapi, { userId, amount, operationKey, refType, refId, sku }) {
  return strapi.db.transaction(async () => {
    if (await strapi.documents(LEDGER).findFirst({ filters: { operationKey } })) return { charged: false, fromPromo: 0, fromPurchased: 0 };
    const wallet = await lockWallet(strapi, userId);
    await expireDueLots(strapi, wallet, userId);
    if (Number(wallet.available) < amount) throw new CreditError('INSUFFICIENT_CREDITS', 'Not enough credits');
    let left = amount;
    for (const lot of await activeLots(strapi, userId)) {
      if (!left) break;
      if (Number(lot.available) <= 0 || (Array.isArray(lot.eligibleSkus) && !lot.eligibleSkus.includes(sku))) continue;
      const take = Math.min(left, Number(lot.available));
      const rest = Number(lot.available) - take;
      await strapi.documents(LOT).update({ documentId: lot.documentId, data: { available: rest, status: rest === 0 ? 'SPENT' : 'ACTIVE' } });
      await strapi.documents(LOT_USE).create({ data: { operationKey, lotId: lot.documentId, amount: take, useKey: `${operationKey}:${lot.documentId}`.slice(0, 220) } });
      left -= take;
    }
    await setWallet(strapi, wallet, Number(wallet.available) - amount);
    await strapi.documents(LEDGER).create({ data: { wallet: wallet.documentId, operationKey, type: 'consume', deltaAvailable: -amount, deltaReserved: 0, availableAfter: wallet.available, refType, refId } });
    return { charged: true, fromPromo: amount - left, fromPurchased: left };
  });
}

/** Removes the unspent remainder of one lot (fraud/error revoke). Spent promo stays spent (recorded as an exception by the caller). */
async function revokeLot(strapi, lotDocumentId) {
  return strapi.db.transaction(async () => {
    const lot = await strapi.documents(LOT).findOne({ documentId: lotDocumentId });
    if (!lot || lot.status !== 'ACTIVE') return { removed: 0, spent: lot ? Number(lot.original) - Number(lot.available) : 0 };
    const wallet = await lockWallet(strapi, lot.userId);
    const take = Math.min(Number(lot.available), Number(wallet.available));
    if (take > 0) {
      await setWallet(strapi, wallet, Number(wallet.available) - take);
      await strapi.documents(LEDGER).create({ data: { wallet: wallet.documentId, operationKey: `promo_revoke:${lot.documentId}`, type: 'promo_revoke', deltaAvailable: -take, deltaReserved: 0, availableAfter: wallet.available, refType: 'reward', refId: lot.sourceRef.slice(0, 250) } });
    }
    await strapi.documents(LOT).update({ documentId: lot.documentId, data: { status: 'REVOKED', available: 0 } });
    return { removed: take, spent: Number(lot.original) - Number(lot.available) };
  });
}

/** Wallet split for display: purchased vs promotional, and promotional credits expiring soon. */
async function breakdown(strapi, userId, { soonDays = 14, now = new Date() } = {}) {
  const wallet = await walletFor(strapi, userId);
  const lots = (await activeLots(strapi, userId)).filter((l) => Number(l.available) > 0 && (!l.expiresAt || new Date(l.expiresAt) > now));
  const promo = Math.min(lots.reduce((a, l) => a + Number(l.available), 0), Number(wallet.available));
  const soon = now.getTime() + soonDays * 864e5;
  return {
    available: Number(wallet.available), reserved: Number(wallet.reserved),
    purchasedAvailable: Number(wallet.available) - promo, promoAvailable: promo,
    promoLots: lots.map((l) => ({ id: l.documentId, available: Number(l.available), expiresAt: l.expiresAt ?? null, skus: l.eligibleSkus ?? [], expiringSoon: Boolean(l.expiresAt && new Date(l.expiresAt).getTime() <= soon) })),
  };
}

/** Background sweep: expire due lots across wallets (bounded batch). */
async function expireLotsSweep(strapi, { limit = 200 } = {}) {
  const due = await strapi.documents(LOT).findMany({ filters: { status: 'ACTIVE', expiresAt: { $lte: new Date().toISOString() } }, fields: ['userId'], limit });
  let n = 0;
  for (const userId of new Set(due.map((l) => l.userId))) {
    n += await strapi.db.transaction(async () => expireDueLots(strapi, await lockWallet(strapi, userId), userId));
  }
  return n;
}

module.exports = { walletFor, grantPurchase, grantTrial, grantPromoLot, spend, revokeLot, breakdown, expireLotsSweep, lockWallet, CreditError, WALLET, LEDGER, ORDER, LOT, LOT_USE };
