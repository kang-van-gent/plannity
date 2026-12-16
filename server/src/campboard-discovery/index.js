'use strict';

/**
 * CampBoard activation & creator discovery bootstrap (plannity-campboard-discovery-spec.md).
 * Additive only: seeds (insert-only), real unique / GIN indexes, an expiry sweep. With the flags
 * off (campboardTemplatesEnabled / creatorDiscoveryEnabled / campboardInvitationsEnabled in App
 * settings) nothing new is shown or accepted; all data is kept, so turning a flag off is the rollback.
 */
const platform = require('../platform');
const { createDiscovery, FLAG } = require('./service');

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[discovery] ${sql.slice(0, 80)}…: ${e.message}`));
  await run('create unique index if not exists cb_campaign_templates_key_uq on cb_campaign_templates (template_key)');
  await run('create index if not exists cb_campaign_templates_status_ix on cb_campaign_templates (status, sort_order)');
  await run('create unique index if not exists cb_taxonomy_terms_key_uq on cb_taxonomy_terms (term_key)');
  await run('create unique index if not exists cb_creator_shortlists_key_uq on cb_creator_shortlists (shortlist_key)');
  await run('create index if not exists cb_creator_shortlists_brand_ix on cb_creator_shortlists (brand_id, created_at)');
  // One open invitation per campaign + creator (activeKey is cleared when it ends).
  await run('create unique index if not exists cb_campaign_invitations_active_uq on cb_campaign_invitations (active_key) where active_key is not null');
  await run('create index if not exists cb_campaign_invitations_profile_ix on cb_campaign_invitations (profile_id, status)');
  await run('create index if not exists cb_campaign_invitations_campaign_ix on cb_campaign_invitations (campaign_id, status)');
  await run('create index if not exists cb_campaign_invitations_limits_ix on cb_campaign_invitations (brand_id, created_at)');
  await run('create index if not exists cb_campaign_invitations_inviter_ix on cb_campaign_invitations (invited_by, created_at)');
  await run('create index if not exists cb_creator_rate_cards_profile_ix on cb_creator_rate_cards (profile_id, visibility, currency, unit)');
  // Directory: listed profiles, jsonb taxonomy links (GIN serves `?|`), account metrics.
  await run("create index if not exists cb_creator_profiles_directory_ix on cb_creator_profiles (directory_visibility, status) where directory_visibility = 'DISCOVERABLE'");
  await run('create index if not exists cb_creator_profiles_categories_gin on cb_creator_profiles using gin (categories)');
  await run('create index if not exists cb_creator_profiles_types_gin on cb_creator_profiles using gin (creator_types)');
  await run('create index if not exists cb_creator_social_accounts_metrics_ix on cb_creator_social_accounts (platform, followers)');
  await run('create index if not exists cb_creator_social_accounts_er_ix on cb_creator_social_accounts (engagement_formula, engagement_rate)');
  await run('create index if not exists cb_creator_social_accounts_handle_ix on cb_creator_social_accounts (lower(handle))');
  await run('create index if not exists cb_campaigns_template_ix on cb_campaigns (template_id) where template_id is not null');
}

let timer;
async function bootstrap(strapi) {
  platform.registerModule('campboard-discovery');
  await guards(strapi);
  const d = createDiscovery(strapi);
  // Seeds are labels and starter templates only (never people or campaigns), so they run with the flags off.
  try {
    const r = await d.seed();
    if (r.terms || r.templates) strapi.log.info(`[discovery] seeded ${r.terms} taxonomy terms, ${r.templates} templates`);
  } catch (e) { strapi.log.error(`[discovery] seed: ${e.message}`); }
  clearInterval(timer);
  timer = setInterval(() => {
    if (process.env.CAMPBOARD_ENABLED !== 'true' || !platform.flag(FLAG.invitations)) return;
    d.expireDue().catch((e) => strapi.log.error(`[discovery] expiry: ${e.message}`));
  }, 10 * 60_000);
  timer.unref?.();
  strapi.log.info(`[discovery] templates ${platform.flag(FLAG.templates) ? 'on' : 'off'}; creator discovery ${platform.flag(FLAG.discovery) ? 'on' : 'off'}; invitations ${platform.flag(FLAG.invitations) ? 'on' : 'off'}`);
}

module.exports = { bootstrap, guards };
