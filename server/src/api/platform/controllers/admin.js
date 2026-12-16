'use strict';

/**
 * /api/admin/* — the platform staff console API (01-super-admin-panel.md §7).
 * Every handler goes through requireStaff (flag → user → staff → MFA session → permission →
 * step-up). The rules live in src/platform/*; this file only maps HTTP to them.
 */
const G = require('../../../platform/guard');
const perms = require('../../../platform/permissions');
const { getModuleCapabilities } = require('../../../platform/capabilities');
const { createReviews, PERMISSION_FOR, ReviewError } = require('../../../platform/reviews');
const { createFeedback, FeedbackError } = require('../../../platform/feedback');
const { createAdmin, AdminError } = require('../../../platform/admin');
const session = require('../../../platform/staff-session');
const { registry } = require('../../../platform/modules');

const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const reviews = () => createReviews(strapi);
const feedback = () => createFeedback(strapi);
const admin = () => createAdmin(strapi);
const pricing = () => require('../../../platform/pricing').createPricingAdmin(strapi);
const files = () => require('../../../platform/files').createFilesAdmin(strapi);
const tiktokAccess = () => require('../../../services/social/tiktok-access').createTiktokAccess(strapi);
const KNOWN = [require('../../../services/campboard').CampboardError, ReviewError, FeedbackError, AdminError, require('../../../services/social/tiktok-access').AccessError];
const insights = () => require('../../../analytics/queries').createQueries(strapi);
const notices = () => require('../../../announcements/service').createAnnouncements(strapi);
const discovery = () => require('../../../campboard-discovery/service').createDiscovery(strapi);
const growth = () => require('../../../campboard-growth/service').createGrowth(strapi);
const income = () => require('../../../income').createIncome(strapi);
const { flag } = require('../../../platform/capabilities');

// Analytics reads: 60-second cache per (endpoint, filters); every staff role with the permission sees
// the same aggregates, so the permission is part of the route, not the key.
const insightCache = new Map();
async function cachedInsight(name, query, fn) {
  const key = `${name}:${JSON.stringify(Object.entries(query ?? {}).sort())}`;
  const hit = insightCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  const v = await fn();
  insightCache.set(key, { v, at: Date.now() });
  if (insightCache.size > 300) insightCache.delete(insightCache.keys().next().value);
  return v;
}
// Per-staff limits: 120 analytics reads / minute, 5 exports / hour (per process).
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const a = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (a.length >= max) { hits.set(key, a); return true; }
  a.push(now); hits.set(key, a);
  return false;
}
/** Analytics handler: flag on, permission, rate limit. */
const insight = (permission, fn, { live = false } = {}) => staff(permission, async (ctx, who) => {
  if (!flag('analytics_enabled') || (live && !flag('analytics_live_enabled'))) { G.fail(ctx, 409, 'MODULE_UNAVAILABLE', live ? 'Live activity is off (App settings → analyticsLiveEnabled)' : 'Product analytics is off (App settings → analyticsEnabled)'); return null; }
  if (limited(`q:${who.user.id}`, 120, 60_000)) { G.fail(ctx, 429, 'RATE_LIMITED', 'Too many requests. Wait a minute.'); return null; }
  return fn(ctx, who);
}, { stepUp: false });
const announcementsOn = (fn) => async (ctx, who, meta) => {
  if (!flag('announcements_enabled')) { G.fail(ctx, 409, 'MODULE_UNAVAILABLE', 'Announcements are off (App settings → announcementsEnabled)'); return null; }
  return fn(ctx, who, meta);
};
/** Spreadsheet formula-injection safe CSV. */
const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (rows) => (rows.length ? [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))].map((r) => r.map(csvCell).join(',')).join('\r\n') : '');

async function respond(ctx, fn) {
  try {
    const data = await fn();
    if (ctx.body === undefined || ctx.body === null || !ctx.body.error) ctx.body = { data };
  } catch (e) {
    if (KNOWN.some((K) => e instanceof K)) return G.fail(ctx, e.status, e.code, e.message, e.fieldErrors ? { fieldErrors: e.fieldErrors } : {});
    if (e?.code === '23505') return G.fail(ctx, 409, 'CONFLICT', 'This was just changed by someone else. Reload.');
    throw e;
  }
}

/** Guarded handler: (ctx, who) => data. */
const staff = (permission, fn, opts) => async (ctx) => {
  const who = await G.requireStaff(ctx, permission, opts);
  if (!who) return;
  await respond(ctx, () => fn(ctx, who));
};

/** Guarded + idempotent command: replays the first result for the same Idempotency-Key. */
const command = (permission, action, fn, opts) => staff(permission, async (ctx, who) => {
  const key = G.idempotencyKey(ctx);
  if (!key) { G.fail(ctx, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Missing Idempotency-Key header'); return null; }
  const prior = await G.priorResult(strapi, who, key, action);
  if (prior?.conflict) { G.fail(ctx, 409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different action'); return null; }
  if (prior?.replay) return prior.result;
  try {
    return await fn(ctx, who, { requestId: ctx.state.requestId, idempotencyKey: key });
  } catch (e) {
    // Two identical submissions raced: the loser answers with the winner's result.
    if (e?.code === '23505') { const again = await G.priorResult(strapi, who, key, action); if (again?.replay) return again.result; }
    throw e;
  }
}, opts);

const allowedCaseTypes = (who) => Object.entries(PERMISSION_FOR).filter(([, p]) => perms.staffCan(who.staff, p)).map(([t]) => t);
async function caseGuard(ctx, who, id) {
  const c = await strapi.documents('api::platform.review-case').findOne({ documentId: id });
  if (!c || !perms.staffCan(who.staff, PERMISSION_FOR[c.caseType])) { G.fail(ctx, 404, 'NOT_FOUND', 'Case not found'); return null; }
  return c;
}

module.exports = {
  /** Who am I in the console? Works before unlock so the app can show enroll/unlock screens. */
  async me(ctx) {
    const base = await G.requireStaffAccount(ctx);
    if (!base) return;
    const { user, staff: s } = base;
    const t = base.dev ? base.token : session.verifyToken(ctx.request.headers['x-staff-session']);
    const unlocked = Boolean(t && t.uid === user.id && t.sid === s.documentId && t.ep === Number(s.sessionEpoch ?? 1) && s.mfaEnabledAt);
    // The layout polls this: staying in the console counts as activity (sliding session).
    const renewed = unlocked && !base.dev ? G.renewSession(ctx, t) : null;
    const expiresAt = renewed?.expiresAt ?? (unlocked ? new Date(t.exp * 1000).toISOString() : null);
    const limitAt = unlocked && !base.dev ? new Date(((Number.isInteger(t.st) ? t.st : t.iat) + session.maxSeconds()) * 1000).toISOString() : null;
    ctx.body = { data: {
      userId: user.id, name: user.name || user.username, avatarUrl: user.avatarUrl ?? null, roleKey: s.roleKey, permissions: perms.permissionsOf(s.roleKey),
      mfa: base.dev ? { enrolled: true, recoveryCodesLeft: 0 } : admin().mfa.status(s), unlocked, devBypass: Boolean(base.dev), sessionExpiresAt: expiresAt, sessionLimitAt: limitAt, idleMinutes: Math.round(session.idleSeconds() / 60), steppedUp: unlocked && session.steppedUp(t),
      modules: registry(getModuleCapabilities(), s),
    } };
  },

  async mfaEnroll(ctx) {
    const base = await G.requireStaffAccount(ctx);
    if (!base) return;
    if (base.dev) return G.fail(ctx, 409, 'DEV_BYPASS', 'Local dev bypass is on: no authenticator needed');
    await respond(ctx, () => admin().mfa.enroll(base.user, base.staff));
  },
  async mfaConfirm(ctx) {
    const base = await G.requireStaffAccount(ctx);
    if (!base) return;
    if (base.dev) return G.fail(ctx, 409, 'DEV_BYPASS', 'Local dev bypass is on: no authenticator needed');
    if (G.mfaLimited(base.user.id)) return G.fail(ctx, 429, 'RATE_LIMITED', 'Too many attempts. Wait 5 minutes.');
    await respond(ctx, async () => {
      const r = await admin().mfa.confirm(base.user, base.staff, String(body(ctx).code ?? ''));
      if (!r) { G.mfaFailed(base.user.id); G.fail(ctx, 400, 'INVALID_CODE', 'That code is not right. Check the time on your phone and try again.'); return null; }
      G.mfaReset(base.user.id);
      return { recoveryCodes: r.recoveryCodes, staffSession: r.token, expiresIn: session.TTL_SECONDS };
    });
  },
  /** Unlock the console, or step up for a high-risk action. Same call, fresh token. */
  async unlock(ctx) {
    const base = await G.requireStaffAccount(ctx);
    if (!base) return;
    if (base.dev) return G.fail(ctx, 409, 'DEV_BYPASS', 'Local dev bypass is on: no authenticator needed');
    if (G.mfaLimited(base.user.id)) return G.fail(ctx, 429, 'RATE_LIMITED', 'Too many attempts. Wait 5 minutes.');
    await respond(ctx, async () => {
      const b = body(ctx);
      const r = await admin().mfa.unlock(base.user, base.staff, { code: b.code ? String(b.code) : null, recoveryCode: b.recoveryCode ? String(b.recoveryCode) : null });
      if (!r) {
        G.mfaFailed(base.user.id);
        await G.audit(strapi, ctx, base, { action: 'staff.unlock.failed', targetType: 'staff', targetId: String(base.user.id) });
        G.fail(ctx, 400, 'INVALID_CODE', 'That code is not right.');
        return null;
      }
      G.mfaReset(base.user.id);
      return { staffSession: r.token, expiresIn: session.TTL_SECONDS };
    });
  },
  lock(ctx) { ctx.body = { data: { locked: true } }; },

  overview: staff(null, async (_ctx, who) => {
    const types = allowedCaseTypes(who);
    const out = { reviews: types.length ? await reviews().counts(types) : null, modules: registry(getModuleCapabilities(), who.staff) };
    if (perms.staffCan(who.staff, 'platform.feedback.manage')) out.feedback = await feedback().counts();
    if (perms.staffCan(who.staff, 'platform.billing.review')) out.billing = { awaitingReview: await strapi.documents('api::payment-order.payment-order').count({ filters: { status: 'awaiting_review' } }) };
    if (perms.staffCan(who.staff, 'platform.dispute.review')) out.disputes = { open: await strapi.documents('api::campboard.campaign-dispute').count({ filters: { status: { $in: ['OPEN', 'UNDER_REVIEW'] } } }) };
    if (perms.staffCan(who.staff, 'platform.audit.read')) out.events = await require('../../../platform').events(strapi).health();
    return out;
  }),

  /**
   * Menu badges: how much work is waiting in each section this staff role can open. Counts
   * only (cheap indexed counts), polled by the console every minute.
   */
  badges: staff(null, async (_ctx, who) => {
    const can = (p) => perms.staffCan(who.staff, p);
    const caps = getModuleCapabilities();
    const out = {};
    const types = allowedCaseTypes(who).filter((t) => t !== 'CHAT_REPORT');
    if (types.length) out.reviews = Object.values((await reviews().counts(types)).open).reduce((a, b) => a + b, 0);
    if (can('platform.feedback.manage')) out.feedback = (await feedback().counts()).new;
    if (can('platform.billing.review')) out.billing = await strapi.documents('api::payment-order.payment-order').count({ filters: { status: 'awaiting_review' } });
    if (can('platform.dispute.review')) out.campboard = await strapi.documents('api::campboard.campaign-dispute').count({ filters: { status: { $in: ['OPEN', 'UNDER_REVIEW'] } } });
    if (caps.chat && can('platform.chat.report.review')) out['chat-reports'] = (await reviews().counts(['CHAT_REPORT'])).open.CHAT_REPORT ?? 0;
    if (can('platform.integrations.manage')) out.tiktok = Number((await strapi.db.connection('tiktok_access_requests').where({ status: 'PENDING' }).count('* as n').first().catch(() => null))?.n ?? 0);
    if (caps.rewards && can('platform.rewards.manage')) out.rewards = await strapi.documents('api::reward.referral').count({ filters: { status: 'UNDER_REVIEW' } }).catch(() => 0);
    if (caps.notifications && can('platform.audit.read')) {
      const r = await strapi.db.connection('platform_consumer_receipts').where({ consumer_key: 'notifications.inbox', status: 'FAILED' }).count('* as n').first().catch(() => null);
      out.notifications = Number(r?.n ?? 0);
    }
    return out;
  }),

  // ---------------------------------------------------------------- reviews
  listReviews: staff(null, async (ctx, who) => {
    const types = allowedCaseTypes(who);
    if (!types.length) { G.fail(ctx, 403, 'FORBIDDEN', 'Your staff role does not review cases'); return null; }
    return reviews().list(ctx.query ?? {}, types, who.user.id);
  }),
  getReview: staff(null, async (ctx, who) => (await caseGuard(ctx, who, ctx.params.id)) && reviews().detail(ctx.params.id)),
  assignReview: staff(null, async (ctx, who) => {
    if (!(await caseGuard(ctx, who, ctx.params.id))) return null;
    const b = body(ctx);
    if (b.staffUserId && who.staff.roleKey !== 'SUPER_ADMIN') { G.fail(ctx, 403, 'FORBIDDEN', 'Only a super admin assigns cases to others'); return null; }
    return reviews().assign(ctx.params.id, who, { expectedVersion: b.expectedVersion, release: Boolean(b.release), staffUserId: b.staffUserId });
  }),
  decideReview: command(null, 'case.', async (ctx, who, meta) => {
    const c = await caseGuard(ctx, who, ctx.params.id);
    if (!c) return null;
    return reviews().decide(ctx.params.id, who, body(ctx), meta);
  }),
  /** Restricted evidence: explicit click, sensitive permission, fresh MFA, reason — audited. */
  reviewEvidence: staff('platform.sensitive.read', async (ctx, who) => {
    const c = await caseGuard(ctx, who, ctx.params.id);
    if (!c) return null;
    const reason = String(body(ctx).reason ?? '').trim();
    if (reason.length < 5) { G.fail(ctx, 400, 'INVALID_INPUT', 'Say why you need to see this'); return null; }
    await G.audit(strapi, ctx, who, { permission: 'platform.sensitive.read', action: 'evidence.read', targetType: c.subjectType, targetId: c.subjectId, caseId: c.documentId, reason: reason.slice(0, 500) });
    return reviews().evidence(ctx.params.id);
  }),
  reconcileReviews: staff(null, async (ctx, who) => {
    if (!allowedCaseTypes(who).length) { G.fail(ctx, 403, 'FORBIDDEN', 'Not allowed'); return null; }
    return reviews().reconcile();
  }),

  // ---------------------------------------------------------------- users / brands / campboard
  listUsers: staff('platform.users.read', (ctx) => admin().searchUsers(ctx.query ?? {})),
  getUser: staff('platform.users.read', (ctx) => admin().userDetail(ctx.params.id)),
  suspendUser: command('platform.users.suspend', 'user.suspend', (ctx, who, meta) => admin().setSuspended(who, ctx.params.id, true, body(ctx), meta)),
  restoreUser: command('platform.users.suspend', 'user.restore', (ctx, who, meta) => admin().setSuspended(who, ctx.params.id, false, body(ctx), meta)),
  listBrands: staff('platform.users.read', (ctx) => admin().searchBrands(ctx.query ?? {})),
  campboardCases: staff(null, async (ctx, who) => {
    const types = allowedCaseTypes(who).filter((t) => t === 'CAMPAIGN_REPORT' || t === 'DISPUTE');
    if (!types.length) { G.fail(ctx, 403, 'FORBIDDEN', 'Not allowed'); return null; }
    return reviews().list(ctx.query ?? {}, types, who.user.id);
  }),

  // ---------------------------------------------------------------- feedback
  listFeedback: staff('platform.feedback.manage', (ctx, who) => feedback().list(ctx.query ?? {}, who.user.id)),
  getFeedback: staff('platform.feedback.manage', (ctx) => feedback().detail(ctx.params.id)),
  replyFeedback: staff('platform.feedback.manage', (ctx, who) => feedback().staffReply(who, ctx.params.id, body(ctx), ctx.state.requestId)),
  transitionFeedback: staff('platform.feedback.manage', (ctx, who) => feedback().transition(who, ctx.params.id, body(ctx), ctx.state.requestId)),

  // ---------------------------------------------------------------- billing
  billingExceptions: staff('platform.billing.review', (ctx) => admin().billingExceptions(ctx.query ?? {}), { stepUp: false }),
  reconcileBilling: command('platform.billing.review', 'billing.reconcile', (ctx, who, meta) => admin().reconcile(who, ctx.params.id, body(ctx), meta)),

  // ---------------------------------------------------------------- pricing (plan tiers, add-on and credit prices)
  pricingOverview: staff('platform.pricing.manage', () => pricing().overview(), { stepUp: false }),
  createPlanTier: command('platform.pricing.manage', 'pricing.plan.create', (ctx, who, meta) => pricing().createPlan(who, body(ctx), meta)),
  updatePlanTier: command('platform.pricing.manage', 'pricing.plan.update', (ctx, who, meta) => pricing().updatePlan(who, ctx.params.key, body(ctx), meta)),
  deletePlanTier: command('platform.pricing.manage', 'pricing.plan.delete', (ctx, who, meta) => pricing().deletePlan(who, ctx.params.key, body(ctx), meta)),
  // ---------------------------------------------------------------- design system (brand palette)
  designTheme: staff('platform.design.manage', () => require('../../../platform/design').createDesignAdmin(strapi).get(), { stepUp: false }),
  saveDesignTheme: command('platform.design.manage', 'design.theme.update', (ctx, who, meta) => require('../../../platform/design').createDesignAdmin(strapi).save(who, body(ctx), meta)),
  filesOverview: staff('platform.files.manage', () => files().overview(), { stepUp: false }),
  updateFilePolicy: command('platform.files.manage', 'files.policy.update', (ctx, who, meta) => files().update(who, body(ctx), meta)),
  listTiktokAccess: staff('platform.integrations.manage', (ctx) => tiktokAccess().list(ctx.query ?? {})),
  decideTiktokAccess: command('platform.integrations.manage', 'tiktok.access.', (ctx, who, meta) => tiktokAccess().decide(who, ctx.params.id, body(ctx), meta)),

  // ---------------------------------------------------------------- product analytics (spec §5, §7)
  analyticsOverview: insight('platform.analytics.read', (ctx) => cachedInsight('overview', ctx.query, () => insights().overview(ctx.query ?? {}))),
  analyticsEvents: insight('platform.analytics.read', (ctx) => insights().feed(ctx.query ?? {}), { live: true }),
  analyticsUsers: insight('platform.analytics.read', (ctx) => insights().users(ctx.query ?? {})),
  /** One person's journey: separate permission, audited on every open. */
  analyticsTimeline: insight('platform.analytics.user_detail', async (ctx, who) => {
    const data = await insights().timeline(String(ctx.params.ref), ctx.query ?? {});
    if (!ctx.query?.cursor) await G.audit(strapi, ctx, who, { permission: 'platform.analytics.user_detail', action: 'analytics.timeline.view', targetType: 'user_ref', targetId: String(ctx.params.ref) });
    return data;
  }),
  analyticsFunnels: insight('platform.analytics.read', (ctx) => cachedInsight('funnels', ctx.query, () => insights().funnels(ctx.query ?? {}))),
  analyticsRetention: insight('platform.analytics.read', (ctx) => cachedInsight('retention', ctx.query, () => insights().retention(ctx.query ?? {}))),
  analyticsFeatures: insight('platform.analytics.read', (ctx) => cachedInsight('features', ctx.query, () => insights().features(ctx.query ?? {}))),
  analyticsCampboard: insight('platform.analytics.read', (ctx) => cachedInsight('campboard', ctx.query, () => insights().campboard(ctx.query ?? {}))),
  analyticsHealth: staff('platform.analytics.read', (ctx) => insights().health(ctx.query ?? {}, {
    rejections: require('../../../analytics/ingest').rejectionCounts(),
    flags: { analytics: flag('analytics_enabled'), live: flag('analytics_live_enabled'), announcements: flag('announcements_enabled') },
  }), { stepUp: false }),
  /** Minimized CSV (aggregates or pseudonymous rows only). Audited, 5 per hour per staff member. */
  analyticsExport: insight('platform.analytics.export', async (ctx, who) => {
    const b = body(ctx);
    const kind = ['features', 'retention', 'funnel', 'series', 'users'].includes(b.kind) ? b.kind : null;
    if (!kind) { G.fail(ctx, 400, 'INVALID_INPUT', 'Pick what to export', { kind: 'invalid' }); return null; }
    if (limited(`x:${who.user.id}`, 5, 3600_000)) { G.fail(ctx, 429, 'RATE_LIMITED', 'Export limit reached (5 per hour)'); return null; }
    const q = b.filters && typeof b.filters === 'object' ? b.filters : {};
    const I = insights();
    let rows = [];
    if (kind === 'features') rows = (await I.features(q)).items.map((f) => ({ feature: f.feature, instrumented: f.instrumented, users: f.users, actions: f.actions, adoption_pct: f.adoption, actions_per_user: f.actionsPerUser, repeat_users: f.repeatUsers }));
    if (kind === 'retention') rows = (await I.retention(q)).cohorts.map((c) => ({ cohort_date: c.date, size: c.size, d1: c.d1?.rate ?? c.d1?.status, d7: c.d7?.rate ?? c.d7?.status, d14: c.d14?.rate ?? c.d14?.status, d30: c.d30?.rate ?? c.d30?.status, partial_coverage: c.partialCoverage }));
    if (kind === 'funnel') rows = (await I.funnels(q)).steps.map((st) => ({ step: st.event, users: st.users, step_conversion_pct: st.stepConversion, drop_off: st.dropOff, median_seconds_from_previous: st.medianSecondsFromPrevious }));
    if (kind === 'series') rows = (await I.overview(q)).series.map((d) => ({ date: d.date, active_users: d.activeUsers, signups: d.signups, brands_created: d.brandsCreated }));
    if (kind === 'users') rows = (await I.users({ ...q, limit: 100 })).items.map((u) => ({ ref: u.ref, role: u.role, signed_up_at: u.signedUpAt, first_activity_at: u.firstActivityAt, last_activity_at: u.lastActivityAt, brands: u.brands, meaningful_events: u.meaningfulEvents, sessions: u.sessions, activation: u.activation }));
    await G.audit(strapi, ctx, who, { permission: 'platform.analytics.export', action: 'analytics.export', targetType: 'analytics', targetId: kind, sanitizedDiff: { kind, rows: rows.length, filters: Object.keys(q) } });
    return { filename: `plannity-${kind}-${new Date().toISOString().slice(0, 10)}.csv`, csv: toCsv(rows), rows: rows.length };
  }),

  // ---------------------------------------------------------------- income (real payment orders)
  // ---------------------------------------------------------------- CampBoard setup (discovery spec §10)
  // Usable while the feature flags are off, so staff can prepare templates and labels first. Every write is audited.
  cbTemplates: staff('platform.campboard.catalog', () => discovery().admin.templates(), { stepUp: false }),
  cbCreateTemplate: command('platform.campboard.catalog', 'campaign_template.create', (ctx, who, meta) => discovery().admin.createTemplate(who, body(ctx), meta), { stepUp: false }),
  cbUpdateTemplate: command('platform.campboard.catalog', 'campaign_template.', (ctx, who, meta) => discovery().admin.updateTemplate(who, ctx.params.id, body(ctx), meta), { stepUp: false }),
  cbTemplateStatus: command('platform.campboard.catalog', 'campaign_template.', (ctx, who, meta) => discovery().admin.setTemplateStatus(who, ctx.params.id, String(body(ctx).status ?? ''), body(ctx), meta), { stepUp: false }),
  cbTerms: staff('platform.campboard.catalog', () => discovery().admin.terms(), { stepUp: false }),
  cbCreateTerm: command('platform.campboard.catalog', 'taxonomy.create', (ctx, who, meta) => discovery().admin.createTerm(who, body(ctx), meta), { stepUp: false }),
  cbUpdateTerm: command('platform.campboard.catalog', 'taxonomy.', (ctx, who, meta) => discovery().admin.updateTerm(who, ctx.params.id, body(ctx), meta), { stepUp: false }),
  cbCreators: staff('platform.campaign.moderate', (ctx) => discovery().admin.creators(ctx.query ?? {}), { stepUp: false }),
  cbModerateCreator: command('platform.campaign.moderate', 'creator_directory.', (ctx, who, meta) => discovery().admin.moderateCreator(who, ctx.params.id, body(ctx), meta), { stepUp: false }),
  cbReviewMetrics: command('platform.campaign.moderate', 'creator_metrics.', (ctx, who, meta) => discovery().admin.reviewMetrics(who, ctx.params.id, body(ctx), meta), { stepUp: false }),
  // Campaign ownership transfer (growth spec §7). Super Admin only (platform.campaign.transfer); executing needs a fresh step-up.
  cbTransfers: staff('platform.campaign.transfer', (ctx) => growth().admin.list(ctx.query ?? {}), { stepUp: false }),
  cbTransferCampaigns: staff('platform.campaign.transfer', (ctx) => growth().admin.campaigns(ctx.query ?? {}), { stepUp: false }),
  cbTransferBrands: staff('platform.campaign.transfer', (ctx) => growth().admin.brands(ctx.query ?? {}), { stepUp: false }),
  cbTransferPreview: staff('platform.campaign.transfer', (ctx) => growth().admin.preview(body(ctx)), { stepUp: false }),
  cbTransferPropose: command('platform.campaign.transfer', 'campaign_transfer.propose', (ctx, who, meta) => growth().admin.propose(who, body(ctx), meta), { stepUp: false }),
  cbTransferCancel: command('platform.campaign.transfer', 'campaign_transfer.cancel', (ctx, who, meta) => growth().admin.cancel(who, ctx.params.id, body(ctx), meta), { stepUp: false }),
  cbTransferExecute: command('platform.campaign.transfer', 'campaign_transfer.', (ctx, who, meta) => growth().admin.execute(who, ctx.params.id, body(ctx), meta), { stepUp: true }),
  cbAdoption: staff(null, (ctx, who) => {
    if (!perms.staffCan(who.staff, 'platform.campboard.catalog') && !perms.staffCan(who.staff, 'platform.campaign.moderate')) { G.fail(ctx, 403, 'FORBIDDEN', 'Not allowed'); return null; }
    return discovery().admin.adoption();
  }, { stepUp: false }),

  incomeSummary: staff('platform.income.read', (ctx, who) => {
    if (limited(`q:${who.user.id}`, 120, 60_000)) { G.fail(ctx, 429, 'RATE_LIMITED', 'Too many requests. Wait a minute.'); return null; }
    return income().summary(ctx.query ?? {});
  }, { stepUp: false }),
  /** Paid orders in the range as CSV: references and amounts only (no names, emails or slips). Audited, 5 per hour. */
  incomeExport: staff('platform.income.read', async (ctx, who) => {
    if (limited(`x:${who.user.id}`, 5, 3600_000)) { G.fail(ctx, 429, 'RATE_LIMITED', 'Export limit reached (5 per hour)'); return null; }
    const b = body(ctx);
    const q = b.filters && typeof b.filters === 'object' ? b.filters : {};
    const rows = await income().orders(q);
    await G.audit(strapi, ctx, who, { permission: 'platform.income.read', action: 'income.export', targetType: 'income', targetId: 'orders', sanitizedDiff: { rows: rows.length, from: q.from ?? null, to: q.to ?? null } });
    return { filename: `plannity-income-${q.from ?? ''}-${q.to ?? ''}.csv`.replace('--', '-'), csv: toCsv(rows), rows: rows.length };
  }, { stepUp: false }),

  // ---------------------------------------------------------------- announcements (spec §6, §7)
  listAnnouncements: staff('platform.announcements.read', announcementsOn((ctx) => notices().list(ctx.query ?? {})), { stepUp: false }),
  getAnnouncement: staff('platform.announcements.read', announcementsOn((ctx) => notices().detail(ctx.params.id)), { stepUp: false }),
  announcementMetrics: staff('platform.announcements.read', announcementsOn((ctx) => notices().metrics(ctx.params.id)), { stepUp: false }),
  announcementAudiencePreview: staff('platform.announcements.write', announcementsOn((ctx) => notices().preview(body(ctx))), { stepUp: false }),
  uploadAnnouncementMedia: staff('platform.announcements.write', announcementsOn((ctx) => notices().uploadMedia(ctx.request.files?.files)), { stepUp: false }),
  createAnnouncement: command('platform.announcements.write', 'announcement.create', announcementsOn((ctx, who, meta) => notices().create(who, body(ctx), meta)), { stepUp: false }),
  updateAnnouncement: command('platform.announcements.write', 'announcement.', announcementsOn((ctx, who, meta) => notices().update(who, ctx.params.id, body(ctx), meta)), { stepUp: false }),
  publishAnnouncement: command('platform.announcements.publish', 'announcement.', announcementsOn((ctx, who, meta) => notices().publish(who, ctx.params.id, body(ctx), meta)), { stepUp: false }),
  cancelAnnouncement: command('platform.announcements.publish', 'announcement.cancel', announcementsOn((ctx, who, meta) => notices().cancel(who, ctx.params.id, body(ctx), meta)), { stepUp: false }),
  archiveAnnouncement: command('platform.announcements.publish', 'announcement.archive', announcementsOn((ctx, who, meta) => notices().archive(who, ctx.params.id, body(ctx), meta)), { stepUp: false }),
  deleteAnnouncement: command('platform.announcements.write', 'announcement.delete_draft', announcementsOn((ctx, who, meta) => notices().removeDraft(who, ctx.params.id, body(ctx), meta)), { stepUp: false }),
  updatePricingSettings: command('platform.pricing.manage', 'pricing.settings.update', (ctx, who, meta) => pricing().updateSettings(who, body(ctx), meta)),

  // ---------------------------------------------------------------- audit / staff / events
  listAudit: staff('platform.audit.read', (ctx) => admin().listAudit(ctx.query ?? {})),
  listStaff: staff('platform.staff.manage', () => admin().listStaff(), { stepUp: false }),
  roles: staff(null, () => Object.entries(perms.ROLE_TEMPLATES).map(([key, list]) => ({ key, permissions: list }))),
  setStaffRoles: command('platform.staff.manage', 'staff.', (ctx, who, meta) => admin().setStaffRole(who, ctx.params.id, body(ctx), meta)),
  eventsHealth: staff('platform.audit.read', () => require('../../../platform').events(strapi).health()),
  replayEvent: staff('platform.events.replay', async (ctx, who) => {
    const r = await require('../../../platform').events(strapi).replay(ctx.params.eventId);
    if (!r) { G.fail(ctx, 404, 'NOT_FOUND', 'Event not found'); return null; }
    await G.audit(strapi, ctx, who, { permission: 'platform.events.replay', action: 'event.replay', targetType: 'event', targetId: ctx.params.eventId });
    return { eventId: ctx.params.eventId, status: r.status };
  }),
};
