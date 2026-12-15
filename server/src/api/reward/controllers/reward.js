'use strict';

/**
 * /api/rewards/* — the user's Rewards Center (02-rewards-events.md §7). Maps HTTP onto
 * src/rewards/*; safe reason codes only (NOT_ELIGIBLE, ALREADY_CLAIMED,
 * REWARD_QUOTA_EXHAUSTED, EXPIRED, ENTITLEMENT_CONFLICT, COUPON_NOT_APPLICABLE).
 */
const platform = require('../../../platform');
const P = require('../../../utils/pricing');
const { RewardError } = require('../../../rewards/db');
const { createRewards } = require('../../../rewards/service');
const { createReferrals } = require('../../../rewards/referrals');
const { createCoupons } = require('../../../rewards/coupons');
const credits = require('../../../services/credits');

const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const rewards = () => createRewards(strapi);
const referrals = () => createReferrals(strapi);
const coupons = () => createCoupons(strapi);
const siteUrl = () => (process.env.FRONTEND_URL || process.env.PUBLIC_SITE_URL || 'https://plannity.space').replace(/\/+$/, '');

function fail(ctx, status, code, message, extra = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, code, message, fieldErrors: {}, requestId: ctx.state?.requestId ?? null, ...extra } };
}
async function respond(ctx, fn) {
  if (!ctx.state.user) return fail(ctx, 401, 'UNAUTHORIZED', 'Sign in first');
  try {
    ctx.body = { data: await fn(ctx.state.user) };
  } catch (e) {
    if (e instanceof RewardError) return fail(ctx, e.status, e.code, e.message, { ...(e.reason ? { reason: e.reason } : {}), ...(e.unmet?.length ? { unmet: e.unmet } : {}), ...(e.fieldErrors ? { fieldErrors: e.fieldErrors } : {}) });
    throw e;
  }
}
const idemKey = (ctx) => { const k = ctx.request.headers['idempotency-key']; return typeof k === 'string' && /^[\w.:-]{8,100}$/.test(k) ? k : null; };

// Referral code checks: 20 per 10 minutes per IP (no enumeration), generic answers only.
const checks = new Map();
function limited(key, max = 20, windowMs = 10 * 60_000) {
  const now = Date.now();
  const hits = (checks.get(key) ?? []).filter((t) => now - t < windowMs);
  hits.push(now);
  checks.set(key, hits);
  if (checks.size > 5000) for (const [k, v] of checks) if (!v.some((t) => now - t < windowMs)) checks.delete(k);
  return hits.length > max;
}

module.exports = {
  /** Public: is the Rewards Center switched on (so the app can show or hide it)? */
  async status(ctx) {
    ctx.body = { data: { enabled: platform.flag('rewards_enabled'), referrals: platform.flag('rewards_enabled') && platform.flag('reward_referrals_enabled') } };
  },

  events: (ctx) => respond(ctx, (u) => rewards().listEvents(u)),

  /** Menu badge: claimable cards, unused coupons/trials, running events (ids only). */
  summary: (ctx) => respond(ctx, (u) => rewards().summary(u)),

  /** Per-event eligibility checklist (missions with counted progress are P1). */
  progress: (ctx) => respond(ctx, async (u) => (await rewards().listEvents(u)).map((e) => ({ eventId: e.id, state: e.status === 'AVAILABLE' ? 'ELIGIBLE' : e.status === 'NOT_ELIGIBLE' ? 'INELIGIBLE' : e.status, unmet: e.unmet }))),

  /** My rewards (cards, coupons, credit grants) and the wallet split purchased / promotional. */
  grants: (ctx) => respond(ctx, async (u) => ({ grants: await rewards().myGrants(u), wallet: await credits.breakdown(strapi, u.id) })),

  /** Runs automatic-claim events for me (the page calls this on open). */
  sync: (ctx) => respond(ctx, async (u) => {
    const claimed = await rewards().autoClaim(u);
    if (platform.flag('reward_referrals_enabled')) await referrals().evaluateForInvitee(u.id).catch(() => null);
    return { claimed };
  }),

  claim: (ctx) => respond(ctx, (u) => rewards().claim(u, ctx.params.id, { idempotencyKey: idemKey(ctx), mode: 'MANUAL' })),
  redeem: (ctx) => respond(ctx, (u) => rewards().redeem(u, ctx.params.id)),

  referralMe: (ctx) => respond(ctx, (u) => referrals().mine(u.id, siteUrl())),

  async validateReferral(ctx) {
    if (limited(`v:${ctx.request.ip}`)) return fail(ctx, 429, 'RATE_LIMITED', 'Too many tries. Wait a few minutes.');
    const code = body(ctx).code;
    ctx.body = { data: await referrals().validate(typeof code === 'string' ? code : '') };
  },

  /** For accounts created through Google/Apple: the app forwards the ?ref code it kept in a cookie. Only brand-new accounts. */
  attachReferral: (ctx) => respond(ctx, async (u) => {
    if (limited(`a:${u.id}`, 5)) return { attached: false };
    const b = body(ctx);
    const r = await referrals().attach(u.id, typeof b.code === 'string' ? b.code : '', b.source === 'LINK' ? 'LINK' : 'CODE');
    return { attached: r.attached }; // no reason: never reveals whether a code exists
  }),

  /** Which of my coupons fit this purchase, priced from server config only. */
  quoteCoupons: (ctx) => respond(ctx, async (u) => {
    const b = body(ctx);
    const kind = typeof b.kind === 'string' ? b.kind : 'credits';
    const input = { kind, credits: Number(b.credits), planKey: b.planKey || null, quantity: Number(b.quantity), brandIds: b.brandIds, storagePack: typeof b.storagePack === 'string' ? b.storagePack : null };
    const listSatang = P.orderAmount(input);
    if (listSatang === null) return [];
    return coupons().quote(u.id, { kind, planKey: input.planKey, listSatang });
  }),
};
