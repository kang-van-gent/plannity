'use strict';

/**
 * CampBoard database guarantees and staff-review hooks (spec §13, §2.3).
 *
 * - Strapi's `unique: true` is checked in application code only, so the invariants the spec
 *   relies on get real Postgres unique indexes and CHECK constraints here (idempotent).
 * - Staff review verification in the Strapi admin (Content Manager): setting a creator's
 *   identity, a social account's ownership or a brand verification to VERIFIED fills in the
 *   dates/method and, for social accounts, the global one-verified-owner key.
 * - A light sweep expires offers and closes recruitment past its date (the API also checks
 *   expiry synchronously, so a late sweep can never let an expired offer be accepted).
 */
const createService = require('./index');
const { UIDS } = createService;

const UNIQUE = [
  ['cb_preferences', 'user_key'], ['cb_creator_profiles', 'user_key'], ['cb_social_accounts', 'verified_key'], ['cb_brand_verifications', 'brand_key'],
  ['cb_campaigns', 'publish_key'], ['cb_campaign_briefs', 'revision_key'], ['cb_applications', 'app_key'], ['cb_offers', 'pending_key'],
  ['cb_assignments', 'offer_key'], ['cb_deliverables', 'deliverable_key'], ['cb_payments', 'idempotency_key'],
];
const CHECKS = [
  ['cb_campaigns', 'cb_campaigns_money_ck', 'slot_limit > 0 and budget_satang >= 0'],
  ['cb_offers', 'cb_offers_money_ck', 'gross_satang >= 0 and withholding_satang >= 0 and withholding_satang <= gross_satang and net_satang = gross_satang - withholding_satang'],
  ['cb_assignments', 'cb_assignments_money_ck', 'gross_satang >= 0 and withholding_satang >= 0 and net_due_satang >= 0'],
  ['cb_payments', 'cb_payments_amount_ck', 'amount_satang > 0'],
];
const INDEXES = [
  ['cb_campaigns', 'cb_campaigns_market_ix', 'lifecycle, recruitment_state, closes_on'],
  ['cb_applications', 'cb_applications_status_ix', 'status'],
  ['cb_offers', 'cb_offers_expiry_ix', 'status, expires_at'],
  ['cb_payments', 'cb_payments_status_ix', 'status'],
];

async function ensureConstraints(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const knex = strapi.db.connection;
  for (const [table, col] of UNIQUE) {
    try { await knex.raw(`create unique index if not exists ${table}_${col}_uq on ${table} (${col})`); } catch (e) { strapi.log.error(`[campboard] unique ${table}.${col}: ${e.message}`); }
  }
  for (const [table, name, expr] of CHECKS) {
    try {
      const exists = await knex.raw('select 1 from pg_constraint where conname = ?', [name]);
      if (!exists.rows.length) await knex.raw(`alter table ${table} add constraint ${name} check (${expr})`);
    } catch (e) { strapi.log.error(`[campboard] check ${name}: ${e.message}`); }
  }
  for (const [table, name, cols] of INDEXES) {
    try { await knex.raw(`create index if not exists ${name} on ${table} (${cols})`); } catch (e) { strapi.log.error(`[campboard] index ${name}: ${e.message}`); }
  }
}

const now = () => new Date().toISOString();
const inOneYear = () => new Date(Date.now() + 365 * 86400_000).toISOString();

function subscribeReviewHooks(strapi) {
  strapi.db.lifecycles.subscribe({
    models: [UIDS.SOCIAL, UIDS.PROFILE, UIDS.BRANDV],
    async beforeUpdate(event) {
      const data = event.params.data;
      if (!data) return;
      const uid = event.model.uid;
      if (uid === UIDS.SOCIAL && data.ownership !== undefined) {
        const row = await strapi.db.query(uid).findOne({ where: event.params.where, select: ['platform', 'handle', 'verifiedAt'] });
        if (data.ownership === 'VERIFIED') {
          // One active verified owner per platform account (backed by a unique index).
          data.verifiedKey = `${data.platform ?? row?.platform}:${data.handle ?? row?.handle}`;
          data.verifiedAt ??= row?.verifiedAt ?? now();
          data.method ??= 'BIO_CHALLENGE';
          data.challengeCode = null;
        } else data.verifiedKey = null;
      }
      if (uid === UIDS.PROFILE && data.identityStatus === 'VERIFIED') {
        const row = await strapi.db.query(uid).findOne({ where: event.params.where, select: ['identityVerifiedAt', 'identityExpiresAt'] });
        data.identityVerifiedAt ??= row?.identityVerifiedAt ?? now();
        data.identityExpiresAt ??= row?.identityExpiresAt ?? inOneYear();
        data.identityMethod ??= 'MANUAL_REVIEW';
      }
      if (uid === UIDS.BRANDV && data.status !== undefined && data.status !== 'PENDING') data.reviewedAt = now();
    },
  });
}

let timer;
function bootstrap(strapi) {
  subscribeReviewHooks(strapi);
  if (process.env.CAMPBOARD_ENABLED !== 'true') return ensureConstraints(strapi);
  const svc = createService({ strapi });
  clearInterval(timer);
  timer = setInterval(() => svc.sweep().catch((e) => strapi.log.error(`[campboard] sweep: ${e.message}`)), 5 * 60_000);
  timer.unref?.();
  strapi.log.info('[campboard] enabled');
  return ensureConstraints(strapi);
}

module.exports = { bootstrap, ensureConstraints };
