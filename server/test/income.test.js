'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { aggregate, parseFilters } = require('../src/income');
const T = require('../src/analytics/time');

// Range: 2026-12-01 .. 2026-12-03 (Bangkok), 3 days.
const F = { tz: 'Asia/Bangkok', from: '2026-12-01', days: 3, fromTs: T.midnight('2026-12-01', 'Asia/Bangkok'), toTs: T.midnight('2026-12-04', 'Asia/Bangkok') };
const at = (iso) => new Date(iso);
const row = (o) => ({ userId: 1, kind: 'credits', planKey: null, amount: 10000, discount: 0, status: 'paid', verifiedBy: 'slip2go', ...o });

test('income: gross, refunds and net; only orders paid inside the range', () => {
  const rows = [
    row({ paidAt: at('2026-12-01T03:00:00Z'), amount: 34900, kind: 'plan', planKey: 'team' }),
    row({ paidAt: at('2026-12-02T03:00:00Z'), amount: 20000, status: 'refunded' }),
    row({ paidAt: at('2026-11-30T16:59:59Z'), amount: 99900 }), // 23:59:59 Bangkok on Nov 30: outside
    row({ paidAt: at('2026-12-03T17:00:00Z'), amount: 99900 }), // 00:00 Bangkok on Dec 4: outside
  ];
  const r = aggregate(rows, F);
  assert.equal(r.gross, 54900);
  assert.equal(r.refunds, 20000);
  assert.equal(r.net, 34900);
  assert.equal(r.orders, 2);
  assert.equal(r.refundedOrders, 1);
});

test('income: daily series uses the reporting time zone and has every day', () => {
  const rows = [
    row({ paidAt: at('2026-11-30T17:30:00Z'), amount: 5000 }), // 00:30 Bangkok, Dec 1
    row({ paidAt: at('2026-12-02T10:00:00Z'), amount: 7000 }),
  ];
  const r = aggregate(rows, F);
  assert.deepEqual(r.series, [
    { date: '2026-12-01', amount: 5000, orders: 1 },
    { date: '2026-12-02', amount: 7000, orders: 1 },
    { date: '2026-12-03', amount: 0, orders: 0 },
  ]);
});

test('income: payers are distinct people; new = first ever payment in range', () => {
  const rows = [
    row({ userId: 1, paidAt: at('2026-12-01T03:00:00Z') }),
    row({ userId: 1, paidAt: at('2026-12-02T03:00:00Z') }),
    row({ userId: 2, paidAt: at('2026-12-02T03:00:00Z') }),
  ];
  const first = new Map([['1', at('2026-12-01T03:00:00Z')], ['2', at('2026-10-01T03:00:00Z')]]);
  const r = aggregate(rows, F, first);
  assert.equal(r.payers, 2);
  assert.equal(r.newPayers, 1);
  assert.equal(r.returningPayers, 1);
  assert.equal(r.averageOrder, 10000);
  assert.equal(r.averagePerPayer, 15000);
});

test('income: breakdowns by type, plan and method with shares', () => {
  const rows = [
    row({ paidAt: at('2026-12-01T03:00:00Z'), kind: 'plan', planKey: 'team', amount: 30000, verifiedBy: 'staff', discount: 5000 }),
    row({ paidAt: at('2026-12-01T04:00:00Z'), kind: 'credits', amount: 10000, verifiedBy: null }),
    row({ paidAt: at('2026-12-01T05:00:00Z'), kind: 'mystery', amount: 0 }),
  ];
  const r = aggregate(rows, F);
  assert.deepEqual(r.byKind.map((g) => [g.key, g.amount, g.share]), [['plan', 30000, 75], ['credits', 10000, 25], ['other', 0, 0]]);
  assert.deepEqual(r.byPlan.map((g) => g.key), ['team']);
  assert.deepEqual(r.byMethod.map((g) => g.key).sort(), ['slip2go', 'staff', 'unknown']);
  assert.equal(r.discounts, 5000);
});

test('income: an empty range gives zeros and N/A averages, never NaN', () => {
  const r = aggregate([], F);
  assert.equal(r.gross, 0);
  assert.equal(r.averageOrder, null);
  assert.equal(r.averagePerPayer, null);
  assert.equal(r.series.length, 3);
  assert.deepEqual(r.byKind, []);
});

test('income filters: validated range and previous period', () => {
  const f = parseFilters({ from: '2026-12-01', to: '2026-12-31', tz: 'Asia/Bangkok' });
  assert.equal(f.days, 30);
  assert.equal(f.prevFromTs.toISOString(), T.midnight('2026-11-01', 'Asia/Bangkok').toISOString());
  assert.throws(() => parseFilters({ from: '2026-12-31', to: '2026-12-01' }), /after/);
  assert.throws(() => parseFilters({ from: '2024-01-01', to: '2026-12-01' }), /366 days/);
  assert.throws(() => parseFilters({ tz: 'Nope/Zone' }), /time zone/);
});

test('income permission: Super Admin and Finance only', () => {
  const perms = require('../src/platform/permissions');
  assert.ok(perms.roleHas('SUPER_ADMIN', 'platform.income.read'));
  assert.ok(perms.roleHas('FINANCE_REVIEWER', 'platform.income.read'));
  for (const role of ['MODERATOR', 'SUPPORT', 'GROWTH_MANAGER']) assert.ok(!perms.roleHas(role, 'platform.income.read'), role);
});
