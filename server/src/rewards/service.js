'use strict';

/**
 * Rewards Center (02-rewards-events.md §2, §4, §5): which events a user can see, eligibility
 * from source records, and the one claim path used by manual and automatic claims.
 *
 * Claim correctness: one transaction holds the scope's advisory lock, then the event's budget
 * row lock (always in that order), checks current eligibility / version / caps / window, and
 * inserts claim + grant + wallet lot or coupon + outbox events together. The claimKey is unique,
 * so a retry returns the same grant and two racing claims can never both succeed; the budget
 * row lock makes the last slot go to exactly one of 100 simultaneous claimers.
 */
const R = require('./rules');
const { UID, RewardError, fail, tx, lockBudget, n, isUnique } = require('./db');
const credits = require('../services/credits');
const { planOf, invalidate, SUB } = require('../services/entitlements');

const PROFILE = 'api::campboard.creator-profile';
const BRAND = 'api::brand.brand';

function createRewards(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const platform = () => require('../platform');
  const enabled = () => platform().flag('rewards_enabled');

  // ------------------------------------------------------------------ facts (source records only)
  async function factsOf(userId) {
    const u = await strapi.db.query(UID.USER).findOne({ where: { id: userId }, select: ['id', 'confirmed', 'blocked', 'createdAt', 'campboardPrefs'] });
    if (!u) return null;
    const [plan, paid, profile, brand] = await Promise.all([
      planOf(strapi, userId).catch(() => ({ planKey: 'solo' })),
      docs(UID.ORDER).findMany({ filters: { user: { id: userId }, status: 'paid', fulfilledAt: { $notNull: true }, provider: { $ne: 'reward' } }, fields: ['amountSatang'], sort: 'amountSatang:desc', limit: 1 }),
      docs(PROFILE).findFirst({ filters: { user: { id: userId } }, fields: ['identityStatus'] }),
      docs(BRAND).findFirst({ filters: { owner: { id: userId }, campboardVerification: 'VERIFIED', archivedAt: { $null: true } }, fields: ['documentId'] }),
    ]);
    return {
      userId: String(u.id), blocked: Boolean(u.blocked), emailVerified: u.confirmed === true, createdAt: u.createdAt,
      accountTypes: Array.isArray(u.campboardPrefs?.accountTypes) ? u.campboardPrefs.accountTypes : [],
      planKey: plan?.planKey ?? 'solo', fulfilledPurchaseSatang: n(paid[0]?.amountSatang),
      creatorIdentityVerified: profile?.identityStatus === 'VERIFIED', brandVerified: Boolean(brand),
    };
  }

  // ------------------------------------------------------------------ events
  const versionOf = (eventId, version) => docs(UID.VERSION).findFirst({ filters: { versionKey: `${eventId}:${version}` } });
  /** Claims are taken while the event is ACTIVE, plus the configured grace after it ends. */
  function claimWindowOpen(event, config, at = Date.now()) {
    const p = R.phase(event, at);
    if (p === 'ACTIVE') return { open: true, phase: p };
    if (p === 'ENDED' && event.status === 'PUBLISHED' && at < R.toMs(event.endAt) + n(config.claimGraceDays) * 864e5) return { open: true, phase: p };
    return { open: false, phase: p };
  }
  const scopeOf = (config, userId) => ({ scopeType: config.audience?.scope === 'BILLING_OWNER' ? 'BILLING_OWNER' : 'USER', scopeId: String(userId) }); // the user is their own billing owner (pricing.md)
  const claimKeyOf = (eventId, scope, period, ordinal) => `${eventId}:${scope.scopeType}:${scope.scopeId}:${period}:${ordinal}`;

  async function claimCounts(eventId, scope, period) {
    const base = { eventId, scopeType: scope.scopeType, scopeId: scope.scopeId };
    const [inPeriod, lifetime] = await Promise.all([docs(UID.CLAIM).count({ filters: { ...base, periodKey: period } }), docs(UID.CLAIM).count({ filters: base })]);
    return { inPeriod, lifetime };
  }

  /** Why a claim would fail right now (null = it can be claimed). Same checks as claim(). */
  function blocker({ event, config, facts, counts, budget, at }) {
    const w = claimWindowOpen(event, config, at);
    if (!w.open) return { code: w.phase === 'ENDED' || w.phase === 'ARCHIVED' ? 'EXPIRED' : 'NOT_ELIGIBLE', reason: w.phase.toLowerCase() };
    if (facts.blocked) return { code: 'NOT_ELIGIBLE', reason: 'account' };
    if (counts.inPeriod >= n(config.maxPerPeriod || 1) || (config.maxPerLifetime && counts.lifetime >= config.maxPerLifetime)) return { code: 'ALREADY_CLAIMED', reason: 'claimed' };
    if (!R.audienceMatches(config.audience, facts)) return { code: 'NOT_ELIGIBLE', reason: 'audience' };
    const ev = R.evaluateRule(config.rule, facts, { eventStartAt: event.startAt, at });
    if (!ev.ok) return { code: 'NOT_ELIGIBLE', reason: 'rule', failed: ev.failed };
    if (budget) {
      if (budget.quotaTotal !== null && budget.quotaTotal !== undefined && n(budget.granted) >= n(budget.quotaTotal)) return { code: 'REWARD_QUOTA_EXHAUSTED', reason: 'quota' };
      const amount = config.reward?.kind === 'CREDIT' ? n(config.reward.amount) : 0;
      if (amount && budget.creditLimit !== null && budget.creditLimit !== undefined && n(budget.creditsGranted) + amount > n(budget.creditLimit)) return { code: 'REWARD_QUOTA_EXHAUSTED', reason: 'budget' };
    }
    return null;
  }

  /** Public card fields only: no rule internals beyond the readable checklist, no other users. */
  function card(event, version, extra) {
    const c = version.config;
    const r = c.reward ?? {};
    const reward = { kind: r.kind };
    if (r.kind === 'CREDIT') Object.assign(reward, { amount: r.amount, expiresInDays: r.expiresInDays, skus: r.skus });
    if (r.kind === 'SUBSCRIPTION_TRIAL') Object.assign(reward, { planKey: r.planKey, trialDays: r.trialDays, activateWithinDays: r.activateWithinDays });
    if (r.kind === 'COUPON') Object.assign(reward, { coupon: { type: r.coupon.type, percent: r.coupon.percent ?? null, amountSatang: r.coupon.amountSatang ?? null, maxDiscountSatang: r.coupon.maxDiscountSatang ?? null, minPurchaseSatang: r.coupon.minPurchaseSatang ?? 0, skus: r.coupon.skus, firstPurchaseOnly: r.coupon.firstPurchaseOnly, redeemWithinDays: r.coupon.redeemWithinDays } });
    return {
      id: event.documentId, key: event.key, version: version.version, title: c.title, description: c.description, terms: c.terms, termsVersion: c.termsVersion, artwork: c.artwork ?? null,
      startAt: event.startAt, endAt: event.endAt, claimUntil: c.claimGraceDays ? R.addDays(event.endAt, c.claimGraceDays) : event.endAt,
      recurrence: c.recurrence, claimMode: c.claimMode, requirements: (c.rule?.items ?? []).map((i) => ({ type: i.type, params: i.params ?? {} })), ruleOp: c.rule?.op ?? 'AND',
      reward, ...extra,
    };
  }

  async function publishedEvents() {
    const rows = await docs(UID.EVENT).findMany({ filters: { kind: 'CLAIMABLE', status: { $in: ['PUBLISHED', 'PAUSED'] }, currentVersion: { $gt: 0 } }, sort: ['priority:asc', 'startAt:desc'], limit: 100 });
    const out = [];
    for (const e of rows) {
      const v = await versionOf(e.documentId, e.currentVersion);
      if (v) out.push([e, v]);
    }
    return out;
  }

  /** GET /rewards/events — cards with status and the reason a card is unavailable. */
  async function listEvents(user, at = Date.now()) {
    if (!enabled()) return [];
    const facts = await factsOf(user.id);
    const out = [];
    for (const [event, version] of await publishedEvents()) {
      const config = version.config;
      const ph = R.phase(event, at);
      if (ph === 'ENDED' && !claimWindowOpen(event, config, at).open) continue;
      const scope = scopeOf(config, user.id);
      const period = R.periodKey(config.recurrence, at);
      const counts = await claimCounts(event.documentId, scope, period);
      const budget = await docs(UID.BUDGET).findFirst({ filters: { eventId: event.documentId } });
      const why = blocker({ event, config, facts, counts, budget, at });
      if (why?.reason === 'audience') continue; // not targeted at this user: don't show it
      const remaining = budget?.quotaTotal ? Math.max(0, n(budget.quotaTotal) - n(budget.granted)) : null;
      out.push(card(event, version, {
        phase: ph, status: why ? (why.code === 'ALREADY_CLAIMED' ? 'CLAIMED' : why.code === 'REWARD_QUOTA_EXHAUSTED' ? 'SOLD_OUT' : why.reason === 'scheduled' ? 'SCHEDULED' : why.reason === 'paused' ? 'PAUSED' : why.code === 'EXPIRED' ? 'ENDED' : 'NOT_ELIGIBLE') : 'AVAILABLE',
        reasonCode: why?.code ?? null, unmet: why?.failed ?? [], periodKey: period, claimedThisPeriod: counts.inPeriod,
        // Remaining quota is shown only when it is trustworthy (a hard cap) and low enough to matter.
        remaining: remaining !== null && remaining <= 100 ? remaining : null,
      }));
    }
    return out;
  }

  /** The one claim path (manual button and automatic claims). Returns the grant view. */
  async function claim(user, eventId, { idempotencyKey = null, mode = 'MANUAL', at = Date.now() } = {}) {
    if (!enabled()) fail(409, 'NOT_ELIGIBLE', 'Rewards are paused right now');
    const event = await docs(UID.EVENT).findOne({ documentId: String(eventId) });
    if (!event || event.kind !== 'CLAIMABLE' || !event.currentVersion) fail(404, 'NOT_FOUND', 'Reward not found');
    const preVersion = await versionOf(event.documentId, event.currentVersion);
    if (!preVersion) fail(404, 'NOT_FOUND', 'Reward not found');
    const scope = scopeOf(preVersion.config, user.id);
    return tx(strapi, [`scope:${event.documentId}:${scope.scopeId}`], async ({ onCommit }) => {
      // Re-read inside the lock: the event may have been paused or republished meanwhile.
      const ev = await docs(UID.EVENT).findOne({ documentId: event.documentId });
      const version = await versionOf(ev.documentId, ev.currentVersion);
      const config = version.config;
      const period = R.periodKey(config.recurrence, at);
      if (idempotencyKey) {
        const prior = await docs(UID.CLAIM).findFirst({ filters: { eventId: ev.documentId, scopeId: scope.scopeId, idempotencyKey } });
        if (prior) return grantView(await docs(UID.GRANT).findFirst({ filters: { claimId: prior.documentId } }));
      }
      const facts = await factsOf(user.id);
      const counts = await claimCounts(ev.documentId, scope, period);
      const budget = await lockBudget(strapi, ev.documentId);
      const why = blocker({ event: ev, config, facts, counts, budget, at });
      if (why) fail(409, why.code, MESSAGES[why.code] ?? 'Not available', { reason: why.reason, unmet: why.failed ?? [] });

      // Lifetime one-time rewards keep the same key across versions, so a republish can't pay twice.
      const ordinal = counts.inPeriod + 1;
      const claimKey = claimKeyOf(ev.documentId, scope, period, ordinal);
      const nowIso = new Date(at).toISOString();
      let claimRow;
      try {
        claimRow = await docs(UID.CLAIM).create({ data: { eventId: ev.documentId, version: version.version, ...scope, periodKey: period, ordinal, claimKey, state: 'CLAIMED', idempotencyKey, mode, claimedAt: nowIso } });
      } catch (e) {
        if (isUnique(e)) fail(409, 'ALREADY_CLAIMED', MESSAGES.ALREADY_CLAIMED);
        throw e;
      }
      const grant = await issueGrant({
        grantKey: `event:${claimKey}`, source: 'EVENT', claimId: claimRow.documentId, eventId: ev.documentId, eventVersion: version.version,
        beneficiaryId: String(user.id), reward: config.reward, at,
      });
      if (budget) await docs(UID.BUDGET).update({ documentId: budget.documentId, data: { granted: n(budget.granted) + 1, creditsGranted: n(budget.creditsGranted) + (config.reward.kind === 'CREDIT' ? n(config.reward.amount) : 0) } });
      const evData = { userId: String(user.id), eventDefinitionId: ev.documentId, grantId: grant.documentId };
      await platform().events(strapi).append({ type: 'reward.claimed', aggregateType: 'reward_claim', aggregateId: claimRow.documentId, actorUserId: user.id, data: evData });
      await platform().events(strapi).append({ type: 'reward.granted', aggregateType: 'reward_grant', aggregateId: grant.documentId, actorUserId: user.id, data: evData });
      onCommit?.(() => strapi.log.info(`[rewards] ${mode.toLowerCase()} claim ${claimKey} → ${grant.kind} grant ${grant.documentId}`));
      return grantView(grant);
    });
  }

  /**
   * Creates a grant (inside the caller's transaction). Credits become a promotional lot at once
   * (auto-redeemed at claim); trials and coupons wait for an explicit Activate / Use.
   */
  async function issueGrant({ grantKey, source, claimId = null, eventId = null, eventVersion = null, referralId = null, beneficiaryId, reward, at = Date.now() }) {
    const existing = await docs(UID.GRANT).findFirst({ filters: { grantKey } });
    if (existing) return existing;
    const nowIso = new Date(at).toISOString();
    const base = { grantKey, source, claimId, eventId, eventVersion, referralId, beneficiaryId, kind: reward.kind, definitionSnapshot: reward };
    if (reward.kind === 'CREDIT') {
      const expiresAt = R.addDays(at, reward.expiresInDays);
      const g = await docs(UID.GRANT).create({ data: { ...base, status: 'REDEEMED', redeemedAt: nowIso, redeemBy: expiresAt } });
      const lot = await credits.grantPromoLot(strapi, { userId: Number(beneficiaryId), amount: n(reward.amount), expiresAt, skus: reward.skus ?? R.CREDIT_SKUS, sourceRef: grantKey });
      return docs(UID.GRANT).update({ documentId: g.documentId, data: { canonicalRef: `lot:${lot.documentId}` } });
    }
    if (reward.kind === 'SUBSCRIPTION_TRIAL') return docs(UID.GRANT).create({ data: { ...base, status: 'AVAILABLE', redeemBy: R.addDays(at, reward.activateWithinDays) } });
    if (reward.kind === 'COUPON') {
      const redeemBy = R.addDays(at, reward.coupon.redeemWithinDays);
      const g = await docs(UID.GRANT).create({ data: { ...base, status: 'AVAILABLE', redeemBy } });
      const coupon = await docs(UID.COUPON).create({ data: { grantId: g.documentId, ownerId: beneficiaryId, rules: reward.coupon, state: 'AVAILABLE', expiresAt: redeemBy } });
      return docs(UID.GRANT).update({ documentId: g.documentId, data: { canonicalRef: `coupon:${coupon.documentId}` } });
    }
    throw new RewardError(409, 'NOT_ELIGIBLE', 'This reward type is not available');
  }

  // ------------------------------------------------------------------ grants
  const titleCache = new Map();
  async function titleOf(eventId, version) {
    if (!eventId) return null;
    const k = `${eventId}:${version}`;
    if (!titleCache.has(k)) titleCache.set(k, versionOf(eventId, version).then((v) => v?.config?.title ?? null));
    return titleCache.get(k);
  }
  function grantView(g, at = Date.now()) {
    if (!g) return null;
    const lapsed = g.status === 'AVAILABLE' && g.redeemBy && R.toMs(g.redeemBy) <= at;
    return {
      id: g.documentId, kind: g.kind, source: g.source, status: lapsed ? 'EXPIRED' : g.status, eventId: g.eventId ?? null,
      reward: g.definitionSnapshot, redeemBy: g.redeemBy ?? null, redeemedAt: g.redeemedAt ?? null, createdAt: g.createdAt,
      couponId: g.canonicalRef?.startsWith('coupon:') ? g.canonicalRef.slice(7) : null,
    };
  }
  async function myGrants(user) {
    const rows = await docs(UID.GRANT).findMany({ filters: { beneficiaryId: String(user.id) }, sort: 'createdAt:desc', limit: 200 });
    const out = [];
    for (const g of rows) out.push({ ...grantView(g), title: await titleOf(g.eventId, g.eventVersion) });
    return out;
  }

  /** Activate a trial (coupons are used at checkout, credits are already in the wallet). */
  async function redeem(user, grantId, { at = Date.now() } = {}) {
    const g0 = await docs(UID.GRANT).findOne({ documentId: String(grantId) });
    if (!g0 || g0.beneficiaryId !== String(user.id)) fail(404, 'NOT_FOUND', 'Reward not found');
    if (g0.kind === 'COUPON') fail(409, 'COUPON_NOT_APPLICABLE', 'Use this coupon at checkout', { reason: 'use_at_checkout' });
    if (g0.kind !== 'SUBSCRIPTION_TRIAL') fail(409, 'ALREADY_CLAIMED', 'This reward is already in your account');
    const result = await tx(strapi, [`billing:${user.id}`], async () => {
      const g = await docs(UID.GRANT).findOne({ documentId: g0.documentId });
      if (g.status === 'REDEEMED') return grantView(g); // retry: same answer
      if (g.status !== 'AVAILABLE') fail(409, 'EXPIRED', MESSAGES.EXPIRED);
      if (g.redeemBy && R.toMs(g.redeemBy) <= at) {
        await docs(UID.GRANT).update({ documentId: g.documentId, data: { status: 'EXPIRED' } });
        fail(409, 'EXPIRED', MESSAGES.EXPIRED);
      }
      const def = g.definitionSnapshot;
      invalidate(user.id);
      const plan = await planOf(strapi, user.id);
      // Never overwrite or stack on a paid plan: keep the card until it expires.
      if (plan.planKey !== 'solo') fail(409, 'ENTITLEMENT_CONFLICT', 'You already have a paid plan. Keep this card and activate it when you are back on Solo (before it expires).', { planKey: plan.planKey });
      const orderKey = `reward-trial:${user.id}`; // one lifetime trial per owner (unique)
      if (await docs(SUB).findFirst({ filters: { orderKey } })) fail(409, 'ALREADY_CLAIMED', 'A reward trial was already used on this account');
      const start = new Date(at).toISOString();
      const sub = await docs(SUB).create({ data: { owner: user.id, planKey: def.planKey, status: 'active', periodStart: start, periodEnd: R.addDays(at, def.trialDays), providerReference: 'REWARD-TRIAL', orderKey } });
      const done = await docs(UID.GRANT).update({ documentId: g.documentId, data: { status: 'REDEEMED', redeemedAt: start, canonicalRef: `subscription:${sub.documentId}` } });
      await platform().events(strapi).append({ type: 'reward.redeemed', aggregateType: 'reward_grant', aggregateId: g.documentId, actorUserId: user.id, data: { userId: String(user.id), eventDefinitionId: g.eventId ?? 'referral', grantId: g.documentId } });
      return grantView(done);
    });
    invalidate(user.id);
    return result;
  }

  /** Automatic-claim events for one user (on email verification and when they open Rewards). */
  async function autoClaim(user, at = Date.now()) {
    if (!enabled()) return [];
    const got = [];
    for (const [event, version] of await publishedEvents()) {
      if (version.config.claimMode !== 'automatic') continue;
      try {
        got.push(await claim(user, event.documentId, { mode: 'AUTOMATIC', at }));
      } catch (e) {
        if (!(e instanceof RewardError)) strapi.log.warn(`[rewards] auto-claim ${event.key} for ${user.id}: ${e.message}`);
      }
    }
    return got;
  }

  /** Housekeeping: unused trial / coupon cards past their deadline become EXPIRED (coupons too). */
  async function expireGrants(at = Date.now()) {
    const due = await docs(UID.GRANT).findMany({ filters: { status: 'AVAILABLE', redeemBy: { $lte: new Date(at).toISOString() } }, limit: 200 });
    for (const g of due) {
      await tx(strapi, [g.kind === 'COUPON' ? `coupon:${g.canonicalRef?.slice(7)}` : `billing:${g.beneficiaryId}`], async () => {
        const fresh = await docs(UID.GRANT).findOne({ documentId: g.documentId });
        if (fresh.status !== 'AVAILABLE') return;
        await docs(UID.GRANT).update({ documentId: g.documentId, data: { status: 'EXPIRED' } });
        if (g.kind === 'COUPON') {
          const c = await docs(UID.COUPON).findFirst({ filters: { grantId: g.documentId } });
          if (c && c.state === 'AVAILABLE') await docs(UID.COUPON).update({ documentId: c.documentId, data: { state: 'EXPIRED' } });
        }
        await platform().events(strapi).append({ type: 'reward.expired', aggregateType: 'reward_grant', aggregateId: g.documentId, data: { userId: g.beneficiaryId, eventDefinitionId: g.eventId ?? 'referral', grantId: g.documentId } });
      });
    }
    return due.length;
  }

  /**
   * Menu badge (GET /rewards/me/summary): what's waiting for this person right now.
   *  - claimable: event cards they can get now (automatic ones are added when they open Rewards)
   *  - unused:    coupons / trials they hold and haven't used yet (still within their redeem window)
   *  - live:      "<eventId>:<version>" of running events shown to them, so the app can mark
   *               ones they haven't opened yet (seen state lives in the browser)
   */
  async function summary(user, at = Date.now()) {
    if (!enabled()) return { claimable: 0, unused: 0, live: [] };
    const cards = await listEvents(user, at);
    const unused = await docs(UID.GRANT).count({ filters: {
      beneficiaryId: String(user.id), status: 'AVAILABLE', kind: { $in: ['COUPON', 'SUBSCRIPTION_TRIAL'] },
      $or: [{ redeemBy: { $null: true } }, { redeemBy: { $gt: new Date(at).toISOString() } }],
    } });
    return {
      claimable: cards.filter((c) => c.status === 'AVAILABLE').length,
      unused,
      live: cards.filter((c) => c.phase === 'ACTIVE' && c.status !== 'ENDED').map((c) => `${c.id}:${c.version}`),
    };
  }

  return { factsOf, listEvents, summary, claim, issueGrant, myGrants, redeem, autoClaim, expireGrants, grantView, versionOf, claimWindowOpen };
}

const MESSAGES = {
  NOT_ELIGIBLE: 'You are not eligible for this reward yet',
  ALREADY_CLAIMED: 'You have already claimed this reward',
  REWARD_QUOTA_EXHAUSTED: 'This reward has run out',
  EXPIRED: 'This reward has ended',
};

module.exports = { createRewards, MESSAGES };
