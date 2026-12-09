'use strict';
/** Pure reward rules (02-rewards-events.md): periods, config bounds, eligibility, coupons, codes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/rewards/rules');
const { templates } = require('../src/rewards/admin');

const base = (over = {}) => R.normalizeConfig({
  title: { th: 'ทดสอบ', en: 'Test' }, startAt: '2027-01-01T00:00:00.000Z', endAt: '2027-02-01T00:00:00.000Z',
  reward: { kind: 'CREDIT', amount: 3 }, budget: { quotaTotal: 100, creditLimit: 300 }, ...over,
});
const AT = Date.parse('2026-12-20T00:00:00Z');

test('Asia/Bangkok periods: fixed Monday–Sunday weeks and local months', () => {
  // Sunday 2026-12-13 23:30 Bangkok = 16:30 UTC; Monday 00:10 Bangkok = Sunday 17:10 UTC.
  assert.equal(R.bangkokDate('2026-12-13T16:30:00Z'), '2026-12-13');
  assert.equal(R.bangkokDate('2026-12-13T17:10:00Z'), '2026-12-14');
  assert.equal(R.periodKey('weekly', '2026-12-13T16:30:00Z'), '2026-W50');
  assert.equal(R.periodKey('weekly', '2026-12-13T17:10:00Z'), '2026-W51');
  assert.equal(R.periodKey('monthly', '2026-12-31T17:30:00Z'), '2027-01'); // already Jan 1 in Bangkok
  assert.equal(R.periodKey('once'), 'lifetime');
  assert.equal(R.isoWeekKey('2027-01-01'), '2026-W53'); // ISO week-year boundary
});

test('phase follows trusted time, not a scheduler', () => {
  const ev = { status: 'PUBLISHED', startAt: '2027-01-01T00:00:00Z', endAt: '2027-02-01T00:00:00Z' };
  assert.equal(R.phase(ev, '2026-12-31T23:59:59Z'), 'SCHEDULED');
  assert.equal(R.phase(ev, '2027-01-01T00:00:00Z'), 'ACTIVE');
  assert.equal(R.phase(ev, '2027-02-01T00:00:00Z'), 'ENDED');
  assert.equal(R.phase({ ...ev, status: 'PAUSED' }, '2027-01-10T00:00:00Z'), 'PAUSED');
  assert.equal(R.phase({ ...ev, status: 'PAUSED' }, '2027-03-01T00:00:00Z'), 'ENDED');
  assert.equal(R.phase({ status: 'DRAFT' }), 'DRAFT');
});

test('config validation: bounds, contradictions and unsupported kinds', () => {
  assert.deepEqual(R.validateConfig(base(), { at: AT }), {});
  assert.equal(R.validateConfig(base({ endAt: '2026-12-01T00:00:00.000Z' }), { at: AT }).endAt, 'before_start');
  assert.equal(R.validateConfig(base({ startAt: '2026-01-01T00:00:00.000Z', endAt: '2026-02-01T00:00:00.000Z' }), { at: AT }).endAt, 'in_past');
  assert.equal(R.validateConfig(base({ reward: { kind: 'CREDIT', amount: 0 } }), { at: AT })['reward.amount'], 'invalid');
  assert.equal(R.validateConfig(base({ reward: { kind: 'CREDIT', amount: 1.5 } }), { at: AT })['reward.amount'], 'invalid');
  assert.equal(R.validateConfig(base({ reward: { kind: 'CAMPAIGN_CAPACITY' } }), { at: AT })['reward.kind'], 'unsupported');
  assert.equal(R.validateConfig(base({ reward: { kind: 'CREDIT', amount: 2, skus: ['payouts'] } }), { at: AT })['reward.skus'], 'invalid');
  assert.equal(R.validateConfig(base({ recurrence: 'once', maxPerLifetime: 3 }), { at: AT }).maxPerLifetime, 'once_means_one');
  assert.equal(R.validateConfig(base({ recurrence: 'weekly', reward: { kind: 'SUBSCRIPTION_TRIAL', planKey: 'team', trialDays: 30, activateWithinDays: 30 } }), { at: AT }).recurrence, 'trial_once_only');
  const pct = (c) => base({ reward: { kind: 'COUPON', coupon: { type: 'percent', skus: ['plan:studio'], redeemWithinDays: 30, maxDiscountSatang: 50000, ...c } } });
  assert.equal(R.validateConfig(pct({ percent: 0 }), { at: AT })['reward.coupon.percent'], 'invalid');
  assert.equal(R.validateConfig(pct({ percent: 101 }), { at: AT })['reward.coupon.percent'], 'invalid');
  assert.deepEqual(R.validateConfig(pct({ percent: 10 }), { at: AT }), {});
  assert.equal(R.validateConfig(pct({ percent: 10, maxDiscountSatang: null }), { at: AT })['reward.coupon.maxDiscountSatang'], 'required');
});

test('rules are a bounded AND/OR of allowlisted predicates only', () => {
  assert.equal(R.validateRule({ op: 'AND', items: [{ type: 'sql', params: { q: 'drop table' } }] }).rule, 'unknown_predicate');
  assert.equal(R.validateRule({ op: 'XOR', items: [{ type: 'open' }] }).rule, 'invalid');
  assert.equal(R.validateRule({ op: 'AND', items: Array(7).fill({ type: 'open' }) }).rule, 'invalid');
  assert.match(R.validateRule({ op: 'AND', items: [{ type: 'account_age_max_days', params: { days: 0 } }] }).rule, /invalid_param/);
  assert.match(R.validateRule({ op: 'AND', items: [{ type: 'open', params: { extra: 1 } }] }).rule, /unknown_param/);
  assert.deepEqual(R.validateRule({ op: 'OR', items: [{ type: 'email_verified' }, { type: 'account_age_max_days', params: { days: 7 } }] }), {});
});

test('eligibility is evaluated from server facts; old accounts are not rewarded retroactively', () => {
  const rule = { op: 'AND', items: [{ type: 'email_verified' }, { type: 'account_created_after_start' }, { type: 'plan_is_solo' }] };
  const start = '2027-01-01T00:00:00Z';
  const fresh = { emailVerified: true, createdAt: '2027-01-05T00:00:00Z', planKey: 'solo' };
  assert.equal(R.evaluateRule(rule, fresh, { eventStartAt: start }).ok, true);
  assert.deepEqual(R.evaluateRule(rule, { ...fresh, createdAt: '2026-06-01T00:00:00Z' }, { eventStartAt: start }).failed, ['account_created_after_start']);
  assert.deepEqual(R.evaluateRule(rule, { ...fresh, emailVerified: false, planKey: 'team' }, { eventStartAt: start }).failed, ['email_verified', 'plan_is_solo']);
  assert.equal(R.evaluateRule({ op: 'OR', items: [{ type: 'brand_verified' }, { type: 'creator_identity_verified' }] }, { creatorIdentityVerified: true }).ok, true);
  assert.equal(R.evaluateRule({ op: 'AND', items: [{ type: 'mystery' }] }, {}).ok, false);
  assert.equal(R.evaluateRule({ op: 'AND', items: [{ type: 'has_fulfilled_purchase', params: { minSatang: 10000 } }] }, { fulfilledPurchaseSatang: 9999 }).ok, false);
  assert.equal(R.evaluateRule({ op: 'AND', items: [{ type: 'account_age_max_days', params: { days: 7 } }] }, { createdAt: '2027-01-01T00:00:00Z' }, { at: Date.parse('2027-01-09T00:00:00Z') }).ok, false);
});

test('audience targeting uses onboarding intents, never privileges', () => {
  assert.equal(R.audienceMatches({ accountMode: 'any' }, { accountTypes: [] }), true);
  assert.equal(R.audienceMatches({ accountMode: 'creator' }, { accountTypes: ['hiring'] }), false);
  assert.equal(R.audienceMatches({ accountMode: 'creator' }, { accountTypes: ['creator', 'hiring'] }), true);
  assert.equal(R.audienceMatches({ accountMode: 'hiring' }, { accountTypes: ['creator'] }), false);
  assert.equal(R.audienceMatches({ accountMode: 'hiring' }, { accountTypes: [] }), true);
});

test('coupon maths in integer satang, rounded in the payer’s favour, single SKU rules', () => {
  const studio10 = { type: 'percent', percent: 10, maxDiscountSatang: 50000, minPurchaseSatang: 0, skus: ['plan:studio'], firstPurchaseOnly: true };
  assert.deepEqual(R.couponDiscount(studio10, { sku: 'plan:studio', listSatang: 99900, isFirstPurchase: true }), { discountSatang: 9990, netSatang: 89910 });
  assert.deepEqual(R.couponDiscount(studio10, { sku: 'plan:studio', listSatang: 99905, isFirstPurchase: true }), { discountSatang: 9990, netSatang: 89915 }); // floor, never a fraction
  assert.equal(R.couponDiscount(studio10, { sku: 'plan:team', listSatang: 34900, isFirstPurchase: true }).reason, 'sku');
  assert.equal(R.couponDiscount(studio10, { sku: 'plan:studio', listSatang: 99900, isFirstPurchase: false }).reason, 'first_purchase');
  assert.equal(R.couponDiscount({ ...studio10, percent: 90 }, { sku: 'plan:studio', listSatang: 99900, isFirstPurchase: true }).discountSatang, 50000); // max cap
  assert.equal(R.couponDiscount({ ...studio10, minPurchaseSatang: 100000 }, { sku: 'plan:studio', listSatang: 99900, isFirstPurchase: true }).reason, 'min_purchase');
  const fixed = { type: 'fixed', amountSatang: 200000, skus: ['credits'], firstPurchaseOnly: false };
  assert.deepEqual(R.couponDiscount(fixed, { sku: 'credits', listSatang: 5000, isFirstPurchase: false }), { discountSatang: 5000, netSatang: 0 }); // never below zero
  assert.equal(R.skuOfOrder({ kind: 'plan', planKey: 'studio' }), 'plan:studio');
  assert.equal(R.skuOfOrder({ kind: 'credits' }), 'credits');
});

test('referral codes: random, human-friendly, normalised, never derived from ids', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const c = R.newReferralCode();
    assert.match(c, /^PLAN-[2-9B-Z]{6}$/);
    assert.ok(![...c.slice(5)].some((ch) => 'AEIOUL01'.includes(ch)));
    seen.add(c);
  }
  assert.ok(seen.size > 1990, 'codes should practically never collide');
  assert.equal(R.normalizeCode(' plan-8x2k7p '), 'PLAN-8X2K7P'); // case, spaces and dashes don't matter
  assert.equal(R.normalizeCode('plan-8b2k7p'), 'PLAN-8B2K7P');
  assert.equal(R.normalizeCode('8B2K7P'), 'PLAN-8B2K7P');
  assert.equal(R.normalizeCode('PLAN-8B2K7'), null);
  assert.equal(R.normalizeCode('PLAN-8B2K7A'), null); // vowel never issued
  assert.equal(R.normalizeCode('PLAN-8B2K7P; drop'), null);
  assert.equal(R.normalizeCode(12345), null);
});

test('exposure preview is face value (credits × quota, capped), not cash', () => {
  const e = R.maxExposure(base(), 'CLAIMABLE', { creditPriceSatang: 1000 });
  assert.equal(e.total, 300);
  assert.equal(e.faceValueSatang, 300000);
  assert.equal(R.maxExposure(base({ budget: { quotaTotal: null } }), 'CLAIMABLE').faceValueSatang, null); // unbounded → step-up
  const ref = R.normalizeConfig({ budget: { quotaTotal: 1000, creditLimit: 3000 } }, 'REFERRAL');
  assert.equal(R.maxExposure(ref, 'REFERRAL').perClaim, 3);
  assert.equal(R.maxExposure(ref, 'REFERRAL').total, 3000);
});

test('launch templates validate and match the spec defaults', () => {
  for (const t of templates()) assert.deepEqual(R.validateConfig(R.normalizeConfig(t.config, t.kind), { kind: t.kind }), {}, t.key);
  const byKey = Object.fromEntries(templates().map((t) => [t.key, t]));
  assert.equal(byKey['welcome-trial'].config.reward.trialDays, 30);
  assert.deepEqual(byKey['invite-and-earn'].config.referral, { referrerCredits: 2, inviteeCredits: 1, monthlyInviterCap: 20, windowDays: 30, creditExpiresInDays: 60 });
  assert.equal(byKey['studio-starter'].config.reward.coupon.percent, 10);
  assert.equal(byKey['studio-starter'].config.reward.coupon.firstPurchaseOnly, true);
});
