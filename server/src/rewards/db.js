'use strict';

/**
 * Shared plumbing for the rewards module: one transaction holding pg advisory locks in a fixed
 * order (scope → coupon → referral → billing), row locks on budget counters, and typed errors
 * that map to the API envelope's safe reason codes.
 */
const UID = Object.freeze({
  EVENT: 'api::reward.reward-event',
  VERSION: 'api::reward.reward-event-version',
  BUDGET: 'api::reward.reward-budget',
  CLAIM: 'api::reward.reward-claim',
  GRANT: 'api::reward.reward-grant',
  COUPON: 'api::reward.coupon',
  REDEMPTION: 'api::reward.coupon-redemption',
  CODE: 'api::reward.referral-code',
  REFERRAL: 'api::reward.referral',
  MILESTONE: 'api::reward.referral-milestone',
  USER: 'plugin::users-permissions.user',
  ORDER: 'api::payment-order.payment-order',
});

class RewardError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; Object.assign(this, extra); }
}
const fail = (status, code, message, extra) => { throw new RewardError(status, code, message, extra); };

const LOCK_ORDER = ['scope', 'coupon', 'referral', 'inviter', 'billing'];
const lockId = (key) => { let h = 0x811c9dc5; for (const ch of `rw:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193); return h | 0; };
const isPg = (strapi) => strapi.db.config.connection.client === 'postgres';

/** fn runs in one transaction (joining the caller's, if any) holding the advisory locks. */
function tx(strapi, keys, fn) {
  const sorted = [...new Set(keys.filter(Boolean))].sort((a, b) => LOCK_ORDER.indexOf(a.split(':')[0]) - LOCK_ORDER.indexOf(b.split(':')[0]) || a.localeCompare(b));
  return strapi.db.transaction(async ({ trx, onCommit }) => {
    if (isPg(strapi) && trx) for (const k of sorted) await trx.raw('select pg_advisory_xact_lock(?)', [lockId(k)]);
    return fn({ trx, onCommit });
  });
}

/** Row-locks an event's budget counters for the rest of the transaction and returns them. */
async function lockBudget(strapi, eventId) {
  const row = await strapi.documents(UID.BUDGET).findFirst({ filters: { eventId } });
  if (!row) return null;
  await strapi.db.transaction(async ({ trx }) => {
    if (isPg(strapi) && trx) await trx.raw('select id from reward_budgets where id = ? for update', [row.id]);
  });
  return strapi.documents(UID.BUDGET).findOne({ documentId: row.documentId });
}

const n = (v) => Number(v ?? 0);
const isUnique = (e) => e?.code === '23505' || /unique|duplicate/i.test(String(e?.message));

module.exports = { UID, RewardError, fail, tx, lockBudget, isPg, n, isUnique };
