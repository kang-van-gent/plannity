'use strict';

/**
 * Campaign-led acquisition & ownership transfer bootstrap (plannity-campboard-growth-transfer-spec.md).
 * Additive only: partial unique / lookup indexes, a deterministic attribution backfill and a sweep.
 * With the flags off (App settings → campboardPublicApplyEnabled / campboardExternalReviewEnabled /
 * campboardTransferEnabled) nothing new is accepted; data is kept. Turning a flag off halts new
 * operations — it never reverts an ownership change.
 */
const platform = require('../platform');
const { createGrowth, FLAG } = require('./service');

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[growth] ${sql.slice(0, 80)}…: ${e.message}`));
  // Stable public slug (never reused) and one sourcing record per campaign.
  await run('create unique index if not exists cb_campaigns_public_slug_uq on cb_campaigns (public_slug) where public_slug is not null');
  await run('create index if not exists cb_campaigns_result_due_ix on cb_campaigns (result_due_on) where result_due_on is not null');
  await run('create unique index if not exists cb_campaign_sources_campaign_uq on cb_campaign_sources (campaign_id)');
  // Review links / sessions: lookups by hash only; expiry and revocation scans.
  await run('create unique index if not exists cb_campaign_review_grants_token_uq on cb_campaign_review_grants (token_hash)');
  await run('create index if not exists cb_campaign_review_grants_campaign_ix on cb_campaign_review_grants (campaign_id, revoked_at, expires_at)');
  await run('create unique index if not exists cb_campaign_review_sessions_hash_uq on cb_campaign_review_sessions (session_hash)');
  await run('create index if not exists cb_campaign_review_sessions_grant_ix on cb_campaign_review_sessions (grant_id, revoked_at)');
  await run('create index if not exists cb_campaign_review_events_app_ix on cb_campaign_review_events (application_id, created_at)');
  await run('create index if not exists cb_campaign_applications_created_ix on cb_campaign_applications (submitted_at)');
  // Transfers: one completion per proposal; at most one open proposal per campaign is enforced under the campaign lock.
  await run('create unique index if not exists cb_campaign_transfers_completion_uq on cb_campaign_transfers (completion_key) where completion_key is not null');
  await run('create index if not exists cb_campaign_transfers_campaign_ix on cb_campaign_transfers (campaign_id, status)');
  await run('create index if not exists cb_campaign_transfers_dest_ix on cb_campaign_transfers (destination_brand_id, status)');
}

/** Original publisher attribution: deterministic for existing campaigns (their current brand), only where empty. */
async function backfill(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return 0;
  const r = await strapi.db.connection.raw(`
    update cb_campaigns c set original_brand_id = b.document_id
      from cb_campaigns_brand_lnk l join brands b on b.id = l.brand_id
     where l.campaign_id = c.id and c.original_brand_id is null and c.owner_changed_at is null`).catch((e) => { strapi.log.warn(`[growth] backfill: ${e.message}`); return null; });
  return r?.rowCount ?? 0;
}

let timer;
async function bootstrap(strapi) {
  platform.registerModule('campboard-growth');
  await guards(strapi);
  const n = await backfill(strapi);
  if (n) strapi.log.info(`[growth] original publisher recorded on ${n} campaigns`);
  const g = createGrowth(strapi);
  clearInterval(timer);
  timer = setInterval(() => {
    if (process.env.CAMPBOARD_ENABLED !== 'true') return;
    g.sweep().catch((e) => strapi.log.error(`[growth] sweep: ${e.message}`));
  }, 10 * 60_000);
  timer.unref?.();
  strapi.log.info(`[growth] public apply ${platform.flag(FLAG.publicApply) ? 'on' : 'off'}; external review ${platform.flag(FLAG.review) ? 'on' : 'off'}; transfer ${platform.flag(FLAG.transfer) ? 'on' : 'off'}`);
}

module.exports = { bootstrap, guards, backfill };
