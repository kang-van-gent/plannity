'use strict';

/**
 * Rewards module (02-rewards-events.md). Installed from src/index.js bootstrap:
 *   - database guards: unique keys that make every claim/grant/lot/redemption idempotent under races
 *   - registers the 'rewards' module (admin nav slot becomes available when REWARDS_ENABLED=true)
 *   - consumes domain facts (email verified, verification decided, campaign published …) to run
 *     automatic claims and referral qualification; a bounded sweep covers anything missed
 *   - settles coupon reservations when a payment order is paid / expires / is rejected
 * Flags: rewards_enabled (new claims + module), reward_referrals_enabled (attribution + referral grants).
 * Earned rewards stay redeemable and promotional lots keep expiring with the flags off.
 */
const platform = require('../platform');
const credits = require('../services/credits');
const { createRewards } = require('./service');
const { createCoupons } = require('./coupons');
const { createReferrals } = require('./referrals');

const FACT_TYPES = ['user.email.verified', 'verification.decided', 'campaign.published', 'campaign.application.created', 'content.created', 'billing.purchase.fulfilled'];

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const knex = strapi.db.connection;
  const run = (sql) => knex.raw(sql).catch((e) => strapi.log.warn(`[rewards] ${sql.slice(0, 70)}…: ${e.message}`));
  for (const [name, table, cols] of [
    ['rw_event_key_uq', 'reward_events', 'key'],
    ['rw_version_key_uq', 'reward_event_versions', 'version_key'],
    ['rw_budget_event_uq', 'reward_budgets', 'event_id'],
    ['rw_claim_key_uq', 'reward_claims', 'claim_key'],
    ['rw_grant_key_uq', 'reward_grants', 'grant_key'],
    ['rw_lot_source_uq', 'reward_credit_lots', 'source_ref'],
    ['rw_lot_use_uq', 'reward_credit_lot_uses', 'use_key'],
    ['rw_coupon_grant_uq', 'reward_coupons', 'grant_id'],
    ['rw_redemption_order_uq', 'reward_coupon_redemptions', 'order_id'],
    ['rw_refcode_user_uq', 'reward_referral_codes', 'user_id'],
    ['rw_refcode_code_uq', 'reward_referral_codes', 'code'],
    ['rw_referral_invitee_uq', 'reward_referrals', 'invitee_id'],
    ['rw_milestone_uq', 'reward_referral_milestones', 'milestone_uid'],
  ]) await run(`create unique index if not exists ${name} on ${table} (${cols})`);
  // One live reservation per coupon (a coupon can't be on two open orders).
  await run("create unique index if not exists rw_redemption_active_uq on reward_coupon_redemptions (coupon_id) where status = 'RESERVED'");
  // Lookup indexes.
  await run('create index if not exists rw_event_status_idx on reward_events (status, start_at)');
  await run('create index if not exists rw_claim_scope_idx on reward_claims (event_id, scope_type, scope_id, period_key)');
  await run('create index if not exists rw_grant_owner_idx on reward_grants (beneficiary_id, status, redeem_by)');
  await run('create index if not exists rw_grant_event_idx on reward_grants (event_id, created_at)');
  await run('create index if not exists rw_referral_inviter_idx on reward_referrals (inviter_id, status, attributed_at)');
  await run('create index if not exists rw_lot_wallet_idx on reward_credit_lots (user_id, status, expires_at)');
  // Non-negative integer amounts and budget bounds, enforced by the database itself.
  for (const [name, table, check] of [
    ['rw_lot_amounts_ck', 'reward_credit_lots', 'original >= 0 and available >= 0 and reserved >= 0 and available <= original'],
    ['rw_lot_use_amount_ck', 'reward_credit_lot_uses', 'amount > 0'],
    ['rw_budget_counts_ck', 'reward_budgets', 'granted >= 0 and reserved >= 0 and credits_granted >= 0 and (quota_total is null or granted <= quota_total) and (credit_limit is null or credits_granted <= credit_limit)'],
    ['rw_redemption_amount_ck', 'reward_coupon_redemptions', 'discount_satang >= 0 and discount_satang <= list_satang'],
  ]) await run(`do $$ begin if not exists (select 1 from pg_constraint where conname = '${name}') then alter table ${table} add constraint ${name} check (${check}); end if; end $$`);
  // Immutable published versions.
  await run(`create or replace function rw_version_immutable() returns trigger language plpgsql as $$
    begin raise exception 'published reward versions are immutable' using errcode = '42501'; end $$`);
  await run('drop trigger if exists reward_event_versions_immutable on reward_event_versions');
  await run('create trigger reward_event_versions_immutable before update or delete on reward_event_versions for each row execute function rw_version_immutable()');
}

/** Which user does a fact concern (for referral qualification)? Only IDs from the envelope. */
async function userOfFact(strapi, env) {
  if (env.type === 'user.email.verified') return Number(env.data.userId);
  if (env.actorUserId) return Number(env.actorUserId);
  return null;
}

let sweepTimer;
async function bootstrap(strapi) {
  await guards(strapi);
  platform.registerModule('rewards');
  const rewards = createRewards(strapi);
  const coupons = createCoupons(strapi);
  const referrals = createReferrals(strapi);

  platform.registerConsumer({
    key: 'rewards.facts',
    types: FACT_TYPES,
    enabled: () => platform.flag('rewards_enabled'),
    async handle(env) {
      const userId = await userOfFact(strapi, env);
      if (!userId) return;
      if (env.type === 'user.email.verified') await rewards.autoClaim({ id: userId });
      await referrals.evaluateForInvitee(userId);
    },
  });

  // Coupon reservations follow their payment order (paid → consumed; expired/rejected/failed → released).
  strapi.db.lifecycles.subscribe({
    models: ['api::payment-order.payment-order'],
    async afterUpdate(event) {
      const r = event.result;
      if (!r?.documentId || !r.couponId) return;
      try { await coupons.onOrder(r.documentId, r.status); } catch (e) { strapi.log.error(`[rewards] coupon settle for order ${r.documentId}: ${e.message}`); }
    },
  });

  clearInterval(sweepTimer);
  if (process.env.PLANNITY_BACKGROUND_WORKER !== 'false') {
    sweepTimer = setInterval(async () => {
      try {
        // Obligations run whatever the flags say: deadlines, expiry, releasing abandoned checkouts.
        await rewards.expireGrants();
        await coupons.sweep();
        await credits.expireLotsSweep(strapi);
        if (platform.flag('rewards_enabled') && platform.flag('reward_referrals_enabled')) await referrals.sweep();
      } catch (e) { strapi.log.error(`[rewards] sweep: ${e.message}`); }
    }, 5 * 60_000);
    sweepTimer.unref?.();
  }
  strapi.log.info(`[rewards] module installed; ${platform.flag('rewards_enabled') ? 'enabled' : 'off (App settings → rewardsEnabled)'}${platform.flag('reward_referrals_enabled') ? ', referrals on' : ''}`);
}

module.exports = { bootstrap, guards, FACT_TYPES };
