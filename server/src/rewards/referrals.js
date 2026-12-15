'use strict';

/**
 * Invite & Earn (02-rewards-events.md §3).
 *
 *  - Code: random PLAN-XXXXXX per user, created lazily, collision retried (unique index).
 *  - Attribution: only while creating a NEW account (sign-up form or the OAuth return within
 *    30 minutes of account creation), once per invitee, never self, one inviter, no levels.
 *  - Qualification reads current source records (never client claims) within the window:
 *      creator — verified social account + complete profile + a real campaign application
 *      hiring  — owns a verified brand + a published (not hidden) campaign
 *      general — 3 live content items + active on ≥ 2 Asia/Bangkok dates
 *    plus a verified email. One path only: multi-role accounts earn one activation bonus.
 *  - Reward: both sides in ONE transaction under the program budget (global quota + credit
 *    limit) and the inviter's monthly cap. Grant keys are unique per (referral, milestone,
 *    beneficiary). Risky cases wait in UNDER_REVIEW for staff; signals are never shown to users.
 */
const R = require('./rules');
const CB = require('../utils/campboard-rules');
const { UID, fail, tx, lockBudget, n, isUnique } = require('./db');

const PROFILE = 'api::campboard.creator-profile';
const SOCIAL = 'api::campboard.creator-social-account';
const APPLICATION = 'api::campboard.campaign-application';
const CAMPAIGN = 'api::campboard.campaign';
const BRAND = 'api::brand.brand';
const CONTENT = 'api::content.content';
const ACTIVITY = 'api::activity-log.activity-log';
const ATTACH_WINDOW_MS = 30 * 60_000;
const VELOCITY = { perDay: 10 }; // attributions to one inviter in 24 h before a case goes to review

function createReferrals(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const platform = () => require('../platform');
  const rewards = () => require('./service').createRewards(strapi);
  const enabled = () => platform().flag('rewards_enabled') && platform().flag('reward_referrals_enabled');

  /** The active referral program (a REFERRAL reward event) and its frozen version. */
  async function program(at = Date.now()) {
    const rows = await docs(UID.EVENT).findMany({ filters: { kind: 'REFERRAL', status: 'PUBLISHED', currentVersion: { $gt: 0 } }, sort: 'startAt:desc', limit: 5 });
    for (const e of rows) {
      if (R.phase(e, at) !== 'ACTIVE') continue;
      const v = await rewards().versionOf(e.documentId, e.currentVersion);
      if (v) return { event: e, version: v, config: v.config };
    }
    return null;
  }

  async function codeFor(userId) {
    const existing = await docs(UID.CODE).findFirst({ filters: { userId: String(userId) } });
    if (existing) return existing;
    for (let i = 0; i < 6; i++) {
      try {
        return await docs(UID.CODE).create({ data: { userId: String(userId), code: R.newReferralCode(), status: 'ACTIVE' } });
      } catch (e) {
        if (!isUnique(e)) throw e;
        const mine = await docs(UID.CODE).findFirst({ filters: { userId: String(userId) } }); // a parallel request made it
        if (mine) return mine;
      }
    }
    throw new Error('Could not allocate a referral code');
  }

  /** Generic answer for the sign-up form: is this a code we'd honour? Nothing about who owns it. */
  async function validate(raw) {
    const code = R.normalizeCode(raw);
    if (!code || !enabled() || !(await program())) return { valid: false };
    const row = await docs(UID.CODE).findFirst({ filters: { code, status: 'ACTIVE' } });
    return { valid: Boolean(row), code: row ? code : null };
  }

  /**
   * Records who invited a brand-new account. Silent no-op (never an error to the new user) when
   * the code is unknown, the program is off, the account is not new, or it was already attributed.
   */
  async function attach(inviteeId, raw, source = 'CODE', at = Date.now()) {
    if (!enabled()) return { attached: false, reason: 'off' };
    const code = R.normalizeCode(raw);
    if (!code) return { attached: false, reason: 'invalid' };
    const prog = await program(at);
    if (!prog) return { attached: false, reason: 'no_program' };
    const invitee = await strapi.db.query(UID.USER).findOne({ where: { id: inviteeId }, select: ['id', 'createdAt'] });
    if (!invitee || at - R.toMs(invitee.createdAt) > ATTACH_WINDOW_MS) return { attached: false, reason: 'not_new' };
    const owner = await docs(UID.CODE).findFirst({ filters: { code, status: 'ACTIVE' } });
    if (!owner) return { attached: false, reason: 'invalid' };
    if (owner.userId === String(inviteeId)) return { attached: false, reason: 'self' };
    return tx(strapi, [`referral:invitee:${inviteeId}`], async () => {
      if (await docs(UID.REFERRAL).findFirst({ filters: { inviteeId: String(inviteeId) } })) return { attached: false, reason: 'already' };
      const signals = [];
      const since = new Date(at - 864e5).toISOString();
      if ((await docs(UID.REFERRAL).count({ filters: { inviterId: owner.userId, attributedAt: { $gte: since } } })) >= VELOCITY.perDay) signals.push('velocity');
      // Circular: the inviter was themselves invited by this person (only possible via a corrected record).
      if (await docs(UID.REFERRAL).findFirst({ filters: { inviterId: String(inviteeId), inviteeId: owner.userId } })) signals.push('circular');
      try {
        const ref = await docs(UID.REFERRAL).create({ data: {
          inviterId: owner.userId, inviteeId: String(inviteeId), code, source: source === 'LINK' ? 'LINK' : 'CODE', policyVersion: prog.version.version, eventId: prog.event.documentId,
          status: 'PENDING', attributedAt: new Date(at).toISOString(), expiresAt: R.addDays(invitee.createdAt, prog.config.referral.windowDays), reviewSignals: signals,
        } });
        return { attached: true, referralId: ref.documentId };
      } catch (e) {
        if (isUnique(e)) return { attached: false, reason: 'already' };
        throw e;
      }
    });
  }

  // ------------------------------------------------------------------ qualification
  async function qualifyingPath(userId) {
    const u = await strapi.db.query(UID.USER).findOne({ where: { id: userId }, select: ['id', 'confirmed', 'blocked'] });
    if (!u || !u.confirmed || u.blocked) return { path: null, evidence: {} };
    // Creator path.
    const profile = await docs(PROFILE).findFirst({ filters: { user: { id: userId } }, fields: ['displayName', 'bio', 'categories', 'status'] });
    if (profile) {
      const complete = Boolean(profile.displayName && profile.bio && Array.isArray(profile.categories) && profile.categories.length);
      // A usable channel: bio-proven while that check is on, otherwise any channel not rejected.
      const ownership = CB.CONFIG.socialOwnershipCheck ? 'VERIFIED' : { $notIn: ['REJECTED', 'REVOKED'] };
      const social = await docs(SOCIAL).findFirst({ filters: { profile: { documentId: profile.documentId }, ownership }, fields: ['documentId'] });
      const app = await docs(APPLICATION).findFirst({ filters: { profile: { documentId: profile.documentId }, status: { $notIn: ['WITHDRAWN'] } }, fields: ['documentId'] });
      if (complete && social && app) return { path: 'creator', evidence: { profileId: profile.documentId, socialId: social.documentId, applicationId: app.documentId } };
    }
    // Hiring path.
    const brand = await docs(BRAND).findFirst({ filters: { owner: { id: userId }, campboardVerification: 'VERIFIED' }, fields: ['documentId'] });
    if (brand) {
      const camp = await docs(CAMPAIGN).findFirst({ filters: { brand: { documentId: brand.documentId }, lifecycle: { $in: ['RECRUITING', 'ACTIVE', 'COMPLETED'] }, moderationHidden: { $ne: true } }, fields: ['documentId'] });
      if (camp) return { path: 'hiring', evidence: { brandId: brand.documentId, campaignId: camp.documentId } };
    }
    // General path: 3 live content items and activity on 2 distinct local days.
    const contents = await docs(CONTENT).findMany({ filters: { owner: { id: userId }, archivedAt: { $null: true } }, fields: ['documentId', 'createdAt'], limit: 50 });
    if (contents.length >= 3) {
      const logs = await docs(ACTIVITY).findMany({ filters: { actor: { id: userId } }, fields: ['createdAt'], sort: 'createdAt:desc', limit: 200 });
      const days = new Set([...contents, ...logs].map((r) => R.bangkokDate(r.createdAt)));
      if (days.size >= 2) return { path: 'general', evidence: { contentIds: contents.slice(0, 3).map((c) => c.documentId), activeDays: days.size } };
    }
    return { path: null, evidence: {} };
  }

  /** Re-checks one referral against current source state. Never rewards past its window. */
  async function evaluate(referralId, at = Date.now()) {
    const ref = await docs(UID.REFERRAL).findOne({ documentId: referralId });
    if (!ref || !['ATTRIBUTED', 'PENDING', 'QUALIFIED'].includes(ref.status)) return ref?.status ?? null;
    if (ref.status !== 'QUALIFIED' && ref.expiresAt && at > R.toMs(ref.expiresAt)) {
      await docs(UID.REFERRAL).update({ documentId: ref.documentId, data: { status: 'EXPIRED' } });
      return 'EXPIRED';
    }
    if (!enabled()) return ref.status;
    const { path, evidence } = ref.status === 'QUALIFIED' ? { path: ref.qualifiedPath, evidence: {} } : await qualifyingPath(Number(ref.inviteeId));
    if (!path) return ref.status;
    const signals = Array.isArray(ref.reviewSignals) ? ref.reviewSignals : [];
    if (ref.status !== 'QUALIFIED') {
      try {
        await docs(UID.MILESTONE).create({ data: { referralId: ref.documentId, milestoneKey: 'activation', milestoneUid: `${ref.documentId}:activation`, state: 'QUALIFIED', qualifiedAt: new Date(at).toISOString(), evidenceRefs: evidence } });
      } catch (e) { if (!isUnique(e)) throw e; }
      await platform().events(strapi).append({ type: 'reward.referral.qualified', aggregateType: 'referral', aggregateId: ref.documentId, data: { referralId: ref.documentId } });
    }
    if (signals.length && !ref.decidedAt) {
      await docs(UID.REFERRAL).update({ documentId: ref.documentId, data: { status: 'UNDER_REVIEW', qualifiedPath: path } });
      await platform().events(strapi).append({ type: 'reward.referral.review_requested', aggregateType: 'referral', aggregateId: ref.documentId, data: { referralId: ref.documentId } });
      return 'UNDER_REVIEW';
    }
    return reward(ref.documentId, path, at);
  }

  /** Pays both sides of the activation milestone in one transaction (or leaves it QUALIFIED when the budget is out). */
  async function reward(referralId, path, at = Date.now()) {
    const ref0 = await docs(UID.REFERRAL).findOne({ documentId: referralId });
    return tx(strapi, [`referral:${referralId}`, `inviter:${ref0.inviterId}`], async () => {
      const ref = await docs(UID.REFERRAL).findOne({ documentId: referralId });
      if (ref.status === 'REWARDED') return 'REWARDED';
      const version = await rewards().versionOf(ref.eventId, ref.policyVersion);
      const cfg = version?.config?.referral;
      if (!cfg) return ref.status;
      const budget = await lockBudget(strapi, ref.eventId);
      // Inviter monthly cap (Asia/Bangkok month).
      const monthStart = new Date(Date.parse(`${R.bangkokDate(at).slice(0, 7)}-01T00:00:00Z`) - 7 * 3600_000).toISOString();
      const inviterThisMonth = (await docs(UID.GRANT).findMany({ filters: { source: 'REFERRAL', beneficiaryId: ref.inviterId, createdAt: { $gte: monthStart } }, fields: ['definitionSnapshot'], limit: 1000 }))
        .reduce((a, g) => a + n(g.definitionSnapshot?.amount), 0);
      const inviterAmount = inviterThisMonth + cfg.referrerCredits <= cfg.monthlyInviterCap ? cfg.referrerCredits : 0;
      const total = inviterAmount + cfg.inviteeCredits;
      const quotaOut = budget && ((budget.quotaTotal !== null && n(budget.granted) >= n(budget.quotaTotal)) || (budget.creditLimit !== null && budget.creditLimit !== undefined && n(budget.creditsGranted) + total > n(budget.creditLimit)));
      if (quotaOut) {
        // Subject to availability (disclosed): stays QUALIFIED; the sweep retries until the window ends.
        await docs(UID.REFERRAL).update({ documentId: ref.documentId, data: { status: 'QUALIFIED', qualifiedPath: path, reasonCode: 'REWARD_QUOTA_EXHAUSTED' } });
        return 'QUALIFIED';
      }
      const expiresInDays = cfg.creditExpiresInDays;
      const svc = rewards();
      const give = async (beneficiaryId, amount, role) => {
        if (!amount) return null;
        const g = await svc.issueGrant({ grantKey: `referral:${ref.documentId}:activation:${beneficiaryId}`, source: 'REFERRAL', referralId: ref.documentId, eventId: ref.eventId, eventVersion: ref.policyVersion, beneficiaryId, reward: { kind: 'CREDIT', amount, expiresInDays, skus: R.CREDIT_SKUS, role }, at });
        await platform().events(strapi).append({ type: 'reward.granted', aggregateType: 'reward_grant', aggregateId: g.documentId, data: { userId: beneficiaryId, eventDefinitionId: ref.eventId, grantId: g.documentId } });
        return g;
      };
      // Wallet rows are locked in ascending user id order, so two paired grants can never deadlock.
      const pair = [[ref.inviteeId, cfg.inviteeCredits, 'invitee'], [ref.inviterId, inviterAmount, 'inviter']].sort((a, b) => Number(a[0]) - Number(b[0]));
      for (const [who, amount, role] of pair) await give(who, amount, role);
      if (budget) await docs(UID.BUDGET).update({ documentId: budget.documentId, data: { granted: n(budget.granted) + 1, creditsGranted: n(budget.creditsGranted) + total } });
      const ms = await docs(UID.MILESTONE).findFirst({ filters: { milestoneUid: `${ref.documentId}:activation` } });
      if (ms) await docs(UID.MILESTONE).update({ documentId: ms.documentId, data: { state: inviterAmount || !cfg.referrerCredits ? 'REWARDED' : 'CAPPED' } });
      await docs(UID.REFERRAL).update({ documentId: ref.documentId, data: { status: 'REWARDED', qualifiedPath: path, reasonCode: inviterAmount || !cfg.referrerCredits ? null : 'INVITER_MONTHLY_CAP' } });
      return 'REWARDED';
    });
  }

  /** Staff decision on an UNDER_REVIEW referral. */
  async function decide(referralId, { approve, reasonCode, staffUserId }, at = Date.now()) {
    const ref = await docs(UID.REFERRAL).findOne({ documentId: String(referralId) });
    if (!ref) fail(404, 'NOT_FOUND', 'Referral not found');
    if (ref.status !== 'UNDER_REVIEW') fail(409, 'CONFLICT', `This referral is ${ref.status.toLowerCase()}, not waiting for review`);
    await docs(UID.REFERRAL).update({ documentId: ref.documentId, data: { decidedBy: String(staffUserId), decidedAt: new Date(at).toISOString(), reasonCode: reasonCode ?? null, ...(approve ? {} : { status: 'INELIGIBLE' }) } });
    if (!approve) return 'INELIGIBLE';
    if (ref.expiresAt && at > R.toMs(ref.expiresAt) + 14 * 864e5) fail(409, 'EXPIRED', 'Too long after the qualification window to reward');
    return reward(ref.documentId, ref.qualifiedPath ?? 'reviewed', at);
  }

  /** Inviter's view: their code and link, counts by minimal status, and their own reward history. No invitee details. */
  async function mine(userId, siteUrl) {
    const prog = await program();
    const code = enabled() && prog ? await codeFor(userId) : await docs(UID.CODE).findFirst({ filters: { userId: String(userId) } });
    const refs = await docs(UID.REFERRAL).findMany({ filters: { inviterId: String(userId) }, fields: ['status'], limit: 5000 });
    const count = (...s) => refs.filter((r) => s.includes(r.status)).length;
    const grants = await docs(UID.GRANT).findMany({ filters: { source: 'REFERRAL', beneficiaryId: String(userId) }, sort: 'createdAt:desc', limit: 100 });
    const cfg = prog?.config?.referral ?? null;
    const monthStart = new Date(Date.parse(`${R.bangkokDate().slice(0, 7)}-01T00:00:00Z`) - 7 * 3600_000);
    const earnedThisMonth = grants.filter((g) => g.definitionSnapshot?.role === 'inviter' && new Date(g.createdAt) >= monthStart).reduce((a, g) => a + n(g.definitionSnapshot?.amount), 0);
    const invited = await docs(UID.REFERRAL).findFirst({ filters: { inviteeId: String(userId) }, fields: ['status'] });
    return {
      enabled: enabled() && Boolean(prog),
      code: code?.code ?? null,
      link: code ? `${siteUrl}/register?ref=${encodeURIComponent(code.code)}` : null,
      program: prog ? { title: prog.config.title, terms: prog.config.terms, termsVersion: prog.config.termsVersion, referrerCredits: cfg.referrerCredits, inviteeCredits: cfg.inviteeCredits, monthlyInviterCap: cfg.monthlyInviterCap, windowDays: cfg.windowDays, creditExpiresInDays: cfg.creditExpiresInDays, endAt: prog.event.endAt } : null,
      counts: { pending: count('ATTRIBUTED', 'PENDING', 'UNDER_REVIEW'), qualified: count('QUALIFIED', 'REWARDED'), rewarded: count('REWARDED') },
      earnedThisMonth,
      history: grants.map((g) => ({ id: g.documentId, amount: n(g.definitionSnapshot?.amount), role: g.definitionSnapshot?.role ?? null, createdAt: g.createdAt, status: g.status })),
      // As an invitee: only whether this account was invited and how far along it is.
      invitedStatus: invited?.status ?? null,
    };
  }

  /** Bounded sweep: open referrals re-checked (facts may have changed without an event). */
  async function sweep(at = Date.now()) {
    const open = await docs(UID.REFERRAL).findMany({ filters: { status: { $in: ['ATTRIBUTED', 'PENDING', 'QUALIFIED'] } }, sort: 'updatedAt:asc', fields: ['documentId'], limit: 200 });
    for (const r of open) await evaluate(r.documentId, at).catch((e) => strapi.log.warn(`[rewards] referral ${r.documentId}: ${e.message}`));
    return open.length;
  }

  async function evaluateForInvitee(userId) {
    const ref = await docs(UID.REFERRAL).findFirst({ filters: { inviteeId: String(userId) }, fields: ['documentId'] });
    return ref ? evaluate(ref.documentId) : null;
  }

  return { program, codeFor, validate, attach, evaluate, evaluateForInvitee, reward, decide, mine, sweep, qualifyingPath };
}

module.exports = { createReferrals, ATTACH_WINDOW_MS };
