'use strict';

const holidays = require('./seed/holidays.json');
const { configureBuiltInProviders, registerAppleProvider, registerGooglePhoto } = require('./auth/social-providers');
const { fulfillOrder } = require('./services/billing');
const { invalidate } = require('./services/entitlements');
const createPayments = require('./services/payments');
const destinations = require('./services/destinations');
const appSettings = require('./services/app-settings');
const mail = require('./services/mail');
const { resetWarning: resetSlip2goWarning } = require('./services/slip2go');
const publisher = require('./services/publisher');
const media = require('./services/media');
const mediaControl = require('./services/media/control');
const campboard = require('./services/campboard/bootstrap');
const GROWTH_OPEN = ['status', 'publicCampaign', 'reviewStart', 'reviewVerify', 'reviewLogout', 'reviewSummary', 'reviewApplicants', 'reviewUpdate', 'reviewBatch'];
const platform = require('./platform');

/**
 * Actions the signed-in ("authenticated") role may call.
 * Brand/content/revision access is brand-scoped by membership role
 * (src/utils/brand-access.js); the rest is owner-scoped (src/utils/owner-scoped.js).
 * Team and image endpoints check the member's role per brand themselves. Credit, payment and
 * generation tables are deliberately absent: they are written only by
 * server-side services.
 */
const AUTHENTICATED_ACTIONS = {
  'api::brand.brand': ['find', 'findOne', 'create', 'update'],
  'api::brand.brand-logo': ['upload', 'remove'],
  'api::content.content': ['find', 'findOne', 'create', 'update'],
  'api::content.content-import': ['import'],
  'api::content-revision.content-revision': ['find', 'findOne'],
  'api::holiday.holiday': ['find', 'findOne', 'create', 'delete'],
  'api::promotion-inquiry.promotion-inquiry': ['find', 'findOne', 'create'],
  // Feedback & support: submit (legacy payloads too), own tickets and public replies.
  'api::feedback.feedback': ['create', 'mine', 'mineOne', 'reply'],
  'api::team.team': ['get', 'invite', 'resend', 'cancel', 'updateRole', 'removeMember', 'leave', 'mine', 'acceptMine', 'declineMine', 'accept', 'decline'],
  'api::content-image.content-image': ['upload', 'reorder', 'replace', 'remove', 'download'],
  'api::publish-destination.publish-destination': ['list', 'replace', 'markPublished', 'autopost', 'tiktokCreator', 'publish', 'schedule', 'unschedule'],
  'api::social-connection.social-connection': ['list', 'connect', 'request', 'choose', 'test', 'disconnect', 'requestTiktokAccess', 'cancelTiktokAccess'],
  'api::activity-log.activity-log': ['list'],
  'api::payment-order.payment-order': ['myOrders', 'createMine', 'findMine', 'uploadSlip', 'createHandoff'],
  'api::credit-wallet.credit-wallet': ['balance', 'ledger'],
  'api::subscription.subscription': ['me'],
  'api::account.account': ['dashboard', 'verify', 'me', 'updateMe', 'avatarUpload', 'avatarSet', 'exportCsv'],
  'api::task.task': ['forContent', 'create', 'mine', 'forBrand', 'updateAssignment', 'transition'],
  'api::media.media': ['list', 'usage', 'accountStorage', 'folders', 'createFolder', 'updateFolder', 'deleteFolder', 'move', 'initiate', 'uploadStatus', 'renew', 'complete', 'cancel', 'readUrls', 'update', 'remove', 'restore', 'readUrl', 'download',
    // External links (plannity-hybrid-media-spec.md Phase 1)
    'createExternal', 'reviseExternal', 'revisions'],
  'api::media.media-reference': ['list', 'attach', 'detach', 'review', 'revision'],
  // CampBoard (plannity-campboard-spec.md). Routes answer 501 unless CAMPBOARD_ENABLED=true; every call re-checks membership.
  'api::campboard.campboard': Object.keys(require('./api/campboard/controllers/campboard')),
  // CampBoard templates, creator listing, Discover Creators, shortlists, invitations (discovery spec). Flags + roles checked per call.
  'api::campboard.discovery': Object.keys(require('./api/campboard/controllers/discovery')).filter((a) => !['status', 'taxonomy', 'publicCampaign'].includes(a)),
  // Campaign-led acquisition & ownership transfer (growth spec): quick apply, sourcing, review links, transfer answers.
  'api::campboard.growth': Object.keys(require('./api/campboard/controllers/growth')).filter((a) => !GROWTH_OPEN.includes(a)),
  // Staff console (01-super-admin-panel.md). Reachable by signed-in users only; the controller then requires
  // platform staff membership + MFA session + permission, and answers 404 to everyone else.
  'api::platform.admin': Object.keys(require('./api/platform/controllers/admin')),
  // Rewards Center (02-rewards-events.md): own rewards only; every handler re-checks the user and the server decides amounts.
  'api::reward.reward': Object.keys(require('./api/reward/controllers/reward')),
  // Rewards admin: same staff guard as the console (staff + MFA session + platform.rewards.manage).
  'api::reward.admin-rewards': Object.keys(require('./api/reward/controllers/admin-rewards')),
  // Notification Center (03-notifications.md): own inbox only (status is public below), plus the realtime ticket.
  'api::notification.notification': Object.keys(require('./api/notification/controllers/notification')).filter((a) => a !== 'status'),
  // Notification health for staff: same console guard (staff + MFA session + platform.audit.read / events.replay).
  'api::notification.admin-notifications': Object.keys(require('./api/notification/controllers/admin-notifications')),
  // Workroom chat (04-realtime-chat.md): every handler re-derives access from the assignment + brand role.
  'api::chat.chat': Object.keys(require('./api/chat/controllers/chat')).filter((a) => a !== 'status'),
  // Chat moderation: same console guard (staff + MFA session + platform.chat.report.review).
  'api::chat.admin-chat': Object.keys(require('./api/chat/controllers/admin-chat')),
  // Creator private documents + brand requests: every handler re-checks the owner / brand role.
  'api::private-file.private-file': Object.keys(require('./api/private-file/controllers/private-file')),
  // Product analytics ingestion (signed-in browsers) and the user's own announcement board.
  'api::analytics.analytics': ['ingest'],
  'api::announcement.announcement': Object.keys(require('./api/announcement/controllers/announcement')).filter((a) => a !== 'status'),
};

/** Actions anyone may call without signing in (the public blog). */
const PUBLIC_ACTIONS = {
  'api::blog-post.blog-post': ['find', 'findOne'],
  // SEO & analytics settings read by the public website.
  'api::site-setting.site-setting': ['find'],
  // Whether CampBoard is switched on (App settings), so the app can show or hide it.
  'api::campboard.campboard': ['status'],
  // Discovery: module switches, safe taxonomy labels, and campaigns a brand made public by link.
  'api::campboard.discovery': ['status', 'taxonomy', 'publicCampaign'],
  // Growth: module switches, public campaign by slug, and the external review portal (its own email-code session).
  'api::campboard.growth': GROWTH_OPEN,
  // Whether the Notification Center / realtime gateway are on, so the app can show the bell.
  'api::notification.notification': ['status'],
  // Whether workroom chat is on, so the app can show Messages.
  'api::chat.chat': ['status'],
  // Product analytics: anonymous visitors' events (only with their analytics consent) + on/off.
  'api::analytics.analytics': ['ingest', 'status'],
  // Whether the announcement board is on, so the app can show ข่าวสาร.
  'api::announcement.announcement': ['status'],
};

async function grantPermissions(strapi, roleType, map) {
  const role = await strapi.db.query('plugin::users-permissions.role').findOne({ where: { type: roleType } });
  if (!role) return;
  const permissions = strapi.db.query('plugin::users-permissions.permission');
  for (const [uid, actions] of Object.entries(map)) {
    for (const action of actions) {
      const name = `${uid}.${action}`;
      const exists = await permissions.findOne({ where: { action: name, role: role.id } });
      if (!exists) await permissions.create({ data: { action: name, role: role.id } });
    }
  }
}

/** Curated Thai key dates (owner = null → shared, read-only). Runs once. */
async function seedHolidays(strapi) {
  const docs = strapi.documents('api::holiday.holiday');
  const count = await docs.count({ filters: { owner: { id: { $null: true } } } });
  if (count > 0) return;
  for (const h of holidays) await docs.create({ data: h });
  strapi.log.info(`[plannity] seeded ${holidays.length} curated key dates`);
}

/**
 * Team Workspace migration: brands created before memberships existed get an
 * Owner membership for their creator, so nobody loses access. Idempotent.
 */
async function backfillOwnerMemberships(strapi) {
  const brands = await strapi.documents('api::brand.brand').findMany({
    filters: { memberships: { id: { $null: true } } },
    populate: { owner: { fields: ['id'] } },
    limit: 10000,
  });
  for (const b of brands) {
    if (!b.owner) continue;
    await strapi.documents('api::brand-membership.brand-membership').create({
      data: { brand: b.documentId, user: b.owner.id, role: 'owner', status: 'active', joinedAt: b.createdAt, memberKey: `${b.documentId}:${b.owner.id}` },
    });
  }
  if (brands.length) strapi.log.info(`[plannity] created owner memberships for ${brands.length} existing brands`);
}

module.exports = {
  register({ strapi }) {
    registerAppleProvider(strapi);
    registerGooglePhoto(strapi);
  },

  async bootstrap({ strapi }) {
    // Admin-managed settings (Content Manager → App settings) override .env; applied before anything reads them.
    const fromAdmin = await appSettings.apply(strapi);
    if (fromAdmin.length) strapi.log.info(`[settings] from App settings: ${fromAdmin.join(', ')}`);
    // Every email (ours and Strapi's sign-up / forgot-password ones) goes out through Brevo with Plannity's design.
    strapi.plugin('email').provider = mail.provider(strapi);
    try { await mail.syncAuthTemplates(strapi); } catch (e) { strapi.log.error(`[mail] could not update the sign-up/reset email templates: ${e.message}`); }
    const c = mail.config();
    if (c.enabled && !mail.ready(c)) strapi.log.warn('[mail] mail is on but the Brevo API key or sender address is missing — emails are only logged');
    try {
      // Sign-up needs the confirmation email when this is on: without working mail nobody can finish signing up.
      const adv = await strapi.store({ type: 'plugin', name: 'users-permissions' }).get({ key: 'advanced' });
      if (adv?.email_confirmation && !mail.ready(c)) {
        strapi.log.error('[mail] Users & Permissions → "Enable email confirmation" is ON but mail is not sending (App settings → Mail / Brevo). New email sign-ups will never get their confirmation link.');
      }
    } catch { /* store not ready: nothing to check */ }
    const payments = createPayments({ strapi });
    strapi.db.lifecycles.subscribe({
      models: [appSettings.UID],
      async beforeCreate(event) { await mediaControl.beforeSave(strapi, event); appSettings.sealSecrets(event.params.data); },
      async beforeUpdate(event) { await mediaControl.beforeSave(strapi, event); appSettings.sealSecrets(event.params.data); },
      async afterCreate(event) { await mediaControl.afterSave(strapi, event); await reapply(); },
      async afterUpdate(event) { await mediaControl.afterSave(strapi, event); await reapply(); },
    });
    async function reapply() {
      const keys = await appSettings.apply(strapi);
      strapi.log.info(`[settings] App settings saved and applied${keys.length ? `: ${keys.join(', ')}` : ' (all from .env)'}`);
      resetSlip2goWarning();
      media.bootstrap(strapi); // storage settings apply at once (and the worker starts if it wasn't running)
      payments.healthCheck().catch((e) => strapi.log.error(`[slip2go] health check error: ${e.message}`));
    }
    await grantPermissions(strapi, 'authenticated', AUTHENTICATED_ACTIONS);
    // Plan tiers and add-on/credit prices (staff-managed in /admin/pricing): seeded once from the built-in list, then cached.
    await require('./services/plan-catalog').bootstrap(strapi);
    await campboard.bootstrap(strapi);
    // Shared platform foundation: event outbox dispatcher + indexes (00-shared-integration-contract.md).
    await platform.bootstrap(strapi);
    // Rewards, referral & marketing events (02-rewards-events.md): guards, consumers, coupon settlement, sweeps.
    await require('./rewards').bootstrap(strapi);
    // Notification Center & realtime gateway (03-notifications.md): inbox consumer, reminders, /realtime.
    await require('./notifications').bootstrap(strapi);
    // Private files (file policy + creator documents) before chat, which reads the policy.
    await require('./private-files').bootstrap(strapi);
    await require('./services/social/tiktok-access').guards(strapi);
    // New TikTok sandbox requests → email the staff who handle them.
    require('./platform').registerConsumer(require('./services/social/tiktok-access').staffMail);
    // Workroom chat: after notifications (it registers rooms on that module's realtime gateway).
    await require('./chat').bootstrap(strapi);
    // Product analytics & announcements (plannity-super-admin-analytics-announcements-spec.md): indexes,
    // after-commit producers, outbox consumers and timers. Everything stays idle while their flags are off.
    await require('./analytics').bootstrap(strapi);
    // CampBoard activation & creator discovery: taxonomy/template seeds, indexes, invitation expiry (flags default off).
    await require('./campboard-discovery').bootstrap(strapi);
    // Campaign-led acquisition & ownership transfer: slug/review/transfer indexes, attribution backfill, reminders (flags default off).
    await require('./campboard-growth').bootstrap(strapi);
    await grantPermissions(strapi, 'public', PUBLIC_ACTIONS);
    await seedHolidays(strapi);
    await configureBuiltInProviders(strapi);
    await backfillOwnerMemberships(strapi);
    // Multi-platform content: every existing post gets its platform as a manual destination (never auto-posted).
    await destinations.backfill(strapi);

    // New posts — from the editor, AI generation or "duplicate" — start with their platform as a destination.
    strapi.db.lifecycles.subscribe({
      models: ['api::content.content'],
      async afterCreate(event) {
        const documentId = event.result?.documentId;
        if (!documentId) return;
        try { await destinations.ensureFor(strapi, documentId); } catch (e) { strapi.log.error(`[destinations] could not add the default destination for ${documentId}: ${e.message}`); }
      },
    });

    // An order becomes "paid" — by staff in the admin today, by the slip
    // verifier later — and what it bought is delivered: credits, a plan month
    // or brand add-ons. Idempotent per order.
    strapi.db.lifecycles.subscribe({
      models: ['api::payment-order.payment-order'],
      async afterUpdate(event) {
        const r = event.result;
        if (r && r.status === 'paid' && r.documentId && !r.fulfilledAt) {
          try {
            // Staff approvals with Slip2Go facts obey the same one-transfer-one-order rule.
            const order = await strapi.documents('api::payment-order.payment-order').findOne({ documentId: r.documentId });
            if (await payments.claimForStaffApproval(order)) await fulfillOrder(strapi, r.documentId);
          } catch (e) { strapi.log.error(`[billing] fulfilment failed for ${r.documentId}: ${e.message}`); }
        }
      },
    });
    // Slip2Go: report connection/quota at startup; every 5 min finish interrupted
    // checks and undelivered payments; daily, delete slips past retention.
    payments.healthCheck().catch((e) => strapi.log.error(`[slip2go] health check error: ${e.message}`));
    const every = (ms, fn) => { const t = setInterval(() => fn().catch((e) => strapi.log.error(`[payments] job failed: ${e.message}`)), ms); t.unref?.(); };
    // Only the designated process runs periodic payment recovery and cleanup.
    if (process.env.PLANNITY_BACKGROUND_WORKER !== 'false') {
      every(5 * 60_000, () => payments.recover());
      every(24 * 3600_000, () => payments.purgeOldSlips());
    }

    // Automatic posting: every minute, post what's due and follow TikTok posts until they're live.
    if (process.env.AUTOPOST_WORKER !== 'false') {
      const t = setInterval(() => publisher.runDue(strapi).catch((e) => strapi.log.error(`[publish] worker failed: ${e.message}`)), 60_000);
      t.unref?.();
    }

    // Media library storage (Backblaze B2): report the config, then verify uploads / clean up / purge in the background.
    media.bootstrap(strapi);

    // Staff can also grant, extend or cancel plans/add-ons in the admin; entitlements follow at once.
    strapi.db.lifecycles.subscribe({
      models: ['api::subscription.subscription', 'api::subscription-add-on.subscription-add-on', 'api::brand.brand'],
      afterCreate: () => invalidate(),
      afterUpdate: () => invalidate(),
      afterDelete: () => invalidate(),
    });
  },
};
