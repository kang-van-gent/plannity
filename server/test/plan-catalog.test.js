'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../src/services/plan-catalog');
const p = require('../src/utils/pricing');

const NOW = '2026-12-10T00:00:00.000Z';
const END = '2027-01-10T00:00:00.000Z';
const d = catalog.defaults({});
const tier = (o) => ({ nameTh: o.key, nameEn: o.key, featuresTh: [], featuresEn: [], highlight: false, version: 1, ...o });
const withTiers = (extra, fn) => {
  catalog._set({ tiers: [...d.tiers, ...extra], settings: d.settings });
  try { fn(); } finally { catalog._set(null); }
};
const brands = (n) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, createdAt: `2026-0${1 + (i % 9)}-0${1 + i % 9}T00:00:00.000Z${String(i).padStart(3, '0')}` }));

test('defaults keep the pre-catalog price list (no price change on first start)', () => {
  const c = p.pricing();
  assert.deepEqual(c.order, ['solo', 'team', 'studio']);
  assert.deepEqual([c.plans.solo.monthlySatang, c.plans.team.monthlySatang, c.plans.studio.monthlySatang], [0, 34900, 99900]);
  assert.equal(c.additionalBrandMonthlySatang, 9900);
  assert.equal(p.FREE_BRANDS, 2);
  assert.deepEqual(p.PAID_PLANS, ['team', 'studio']);
});

test('a new tier is sold, ranked and entitled from its data', () => {
  withTiers([tier({ key: 'agency', sortOrder: 30, status: 'active', monthlySatang: 199900, includedBrands: 6, maxMembers: 20, collaboration: true })], () => {
    assert.deepEqual(p.PLAN_KEYS, ['solo', 'team', 'studio', 'agency']);
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'agency' }), 199900);
    assert.equal(p.featureFlags('agency').taskAssignment, true);
    // Highest running plan wins by catalog order.
    const subs = [{ planKey: 'studio', status: 'active', periodStart: NOW, periodEnd: END }, { planKey: 'agency', status: 'active', periodStart: NOW, periodEnd: END }];
    assert.equal(p.activePlan(subs, NOW).planKey, 'agency');
    // Covers its 6 brands while it runs; the 7th needs a slot.
    const cov = p.brandCoverage({ brands: brands(7), planKey: 'agency', planEnd: END, slots: [], now: NOW });
    assert.deepEqual(cov.brands.map((b) => b.kind), ['included', 'included', 'plan', 'plan', 'plan', 'plan', 'none']);
    assert.equal(p.brandCreateErrorFor(p.brandCoverage({ brands: brands(5), planKey: 'agency', planEnd: END, slots: [], now: NOW }), 'agency'), null);
    assert.equal(p.brandCreateErrorFor(cov, 'agency'), 'brand_limit');
    // Brand add-on renewals are allowed with a capped plan.
    assert.equal(p.orderAmount({ kind: 'renewal', planKey: 'agency', brandIds: ['b6'] }), 199900 + 9900);
  });
});

test('hidden tiers renew but do not sell; archived tiers do neither but running periods count', () => {
  withTiers([
    tier({ key: 'legacy', sortOrder: 5, status: 'hidden', monthlySatang: 19900, includedBrands: 2, maxMembers: 3, collaboration: true }),
    tier({ key: 'old', sortOrder: 6, status: 'archived', monthlySatang: 9900, includedBrands: 2, maxMembers: 2, collaboration: true }),
  ], () => {
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'legacy' }), null);
    assert.equal(p.orderAmount({ kind: 'renewal', planKey: 'legacy', brandIds: [] }), 19900);
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'old' }), null);
    assert.equal(p.orderAmount({ kind: 'renewal', planKey: 'old', brandIds: [] }), null);
    assert.equal(p.activePlan([{ planKey: 'old', status: 'active', periodStart: NOW, periodEnd: END }], NOW).planKey, 'old');
    assert.equal(p.featureFlags('old').collaboration, true);
  });
});

test('unknown or base plan keys are never sold', () => {
  assert.equal(p.orderAmount({ kind: 'plan', planKey: 'solo' }), null);
  assert.equal(p.orderAmount({ kind: 'plan', planKey: 'nope' }), null);
  assert.equal(p.activePlan([{ planKey: 'nope', status: 'active', periodStart: NOW, periodEnd: END }], NOW).planKey, 'solo');
  assert.equal(p.featureFlags('nope').collaboration, false);
});

test('price changes apply to new order amounts', () => {
  catalog._set({ tiers: d.tiers.map((t) => (t.key === 'team' ? { ...t, monthlySatang: 39900 } : t)), settings: { ...d.settings, additionalBrandMonthlySatang: 12900 } });
  try {
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'team' }), 39900);
    assert.equal(p.orderAmount({ kind: 'brand_addon', quantity: 2 }), 25800);
  } finally { catalog._set(null); }
});

test('staff tier validation protects the base plan and prices', () => {
  const { validateTier } = require('../src/platform/pricing');
  const ok = { nameTh: 'เอเจนซี', nameEn: 'Agency', monthlySatang: 199900, includedBrands: 6, maxMembers: 20, collaboration: true, sortOrder: 30, status: 'active' };
  assert.equal(validateTier(ok, { key: 'agency' }).monthlySatang, 199900);
  const fails = (input, key, field) => assert.throws(() => validateTier({ ...ok, ...input }, { key }), (e) => e.code === 'INVALID_INPUT' && field in e.fieldErrors);
  fails({ monthlySatang: 50 }, 'agency', 'monthlySatang');           // paid tiers cost at least ฿1
  fails({ monthlySatang: 12.5 }, 'agency', 'monthlySatang');         // whole satang only
  fails({ monthlySatang: 100 }, 'solo', 'monthlySatang');            // the base plan stays free
  fails({ monthlySatang: 0, sortOrder: 0, status: 'hidden' }, 'solo', 'status'); // and listed
  fails({ monthlySatang: 0, sortOrder: 0, includedBrands: null }, 'solo', 'includedBrands');
  fails({ sortOrder: 0 }, 'agency', 'sortOrder');                    // only the base plan is first
  fails({ maxMembers: 1 }, 'agency', 'maxMembers');                  // collaboration needs seats
  fails({ nameEn: '' }, 'agency', 'nameEn');
  fails({ featuresEn: Array(9).fill('x') }, 'agency', 'featuresEn');
  fails({ highlight: true, status: 'hidden' }, 'agency', 'highlight');
  assert.equal(validateTier({ ...ok, collaboration: false, maxMembers: 9 }, { key: 'agency' }).maxMembers, 1);
});

test('a running discount is what new orders pay; it ends on its date', () => {
  const later = new Date(Date.now() + 864e5).toISOString();
  const past = new Date(Date.now() - 1000).toISOString();
  withTiers([
    tier({ key: 'sale', sortOrder: 30, status: 'active', monthlySatang: 50000, discountSatang: 39900, discountEndsAt: later, includedBrands: 2, maxMembers: 5, collaboration: true }),
    tier({ key: 'ended', sortOrder: 31, status: 'active', monthlySatang: 50000, discountSatang: 39900, discountEndsAt: past, includedBrands: 2, maxMembers: 5, collaboration: true }),
    tier({ key: 'open', sortOrder: 32, status: 'active', monthlySatang: 50000, discountSatang: 29900, discountEndsAt: null, includedBrands: 2, maxMembers: 5, collaboration: true }),
  ], () => {
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'sale' }), 39900);
    assert.equal(p.pricing().plans.sale.listMonthlySatang, 50000);
    assert.equal(p.pricing().plans.sale.discountEndsAt, later);
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'ended' }), 50000);
    assert.equal(p.pricing().plans.ended.discountEndsAt, null);
    assert.equal(p.orderAmount({ kind: 'plan', planKey: 'open' }), 29900);
    assert.equal(p.orderAmount({ kind: 'renewal', planKey: 'sale', brandIds: [] }), 39900);
  });
});

test('discount validation', () => {
  const { validateTier } = require('../src/platform/pricing');
  const ok = { nameTh: 'x', nameEn: 'x', monthlySatang: 50000, includedBrands: 2, maxMembers: 5, collaboration: true, sortOrder: 30, status: 'active' };
  const fails = (input, key, field, code) => assert.throws(() => validateTier({ ...ok, ...input }, { key }), (e) => e.fieldErrors?.[field] === code);
  assert.equal(validateTier({ ...ok, discountSatang: 39900, discountEndsAt: '2027-01-01T00:00:00+07:00' }, { key: 'sale' }).discountEndsAt, '2026-12-31T17:00:00.000Z');
  fails({ discountSatang: 50000 }, 'sale', 'discountSatang', 'below_list');
  fails({ discountSatang: 50 }, 'sale', 'discountSatang', 'min_paid');
  fails({ monthlySatang: 0, sortOrder: 0, discountSatang: 100 }, 'solo', 'discountSatang', 'base_free');
  fails({ discountEndsAt: '2027-01-01T00:00:00Z' }, 'sale', 'discountEndsAt', 'needs_discount');
  fails({ discountSatang: 39900, discountEndsAt: 'soon' }, 'sale', 'discountEndsAt', 'invalid');
});
