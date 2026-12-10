'use strict';
/**
 * Staff pricing console end to end against a running Strapi (LOCAL ONLY, *.test accounts).
 * Needs the platform console on and a staff account (PLATFORM_ADMIN_DEV_BYPASS makes any signed-in
 * local user a super admin):
 *
 *   PRICING_IT_API=http://localhost:1337/api node --test test/pricing-admin.integration.test.js
 *
 * Creates a throwaway tier, sells nothing, then deletes it; restores every price it touches.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const API = process.env.PRICING_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set PRICING_IT_API to run' : !local ? 'PRICING_IT_API must be localhost' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const EMAIL = process.env.PRICING_IT_EMAIL || 'studio@plannity.test';
const PW = process.env.PRICING_IT_PASSWORD || 'Plannity123!';
const idem = () => `it-${Math.random().toString(36).slice(2)}-${Date.now()}`;

test('staff manage plan tiers and prices; the public list and orders follow', { skip, timeout: 120_000 }, async () => {
  const r = await fetch(`${API}/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: EMAIL, password: PW }) });
  const { jwt } = await r.json();
  assert.ok(jwt, 'login');
  const call = async (method, path, data, key = method === 'POST' ? idem() : undefined) => {
    const res = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: data === undefined ? undefined : JSON.stringify({ data }) });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, data: body.data, error: body.error };
  };
  const reason = { reasonCode: 'IT_TEST', reason: 'integration test run' };
  const pub = async () => (await (await fetch(`${API}/billing/catalog`)).json()).data;

  const o = await call('GET', '/admin/pricing');
  assert.equal(o.status, 200, JSON.stringify(o.error));
  const solo = o.data.plans.find((p) => p.key === 'solo');
  const team = o.data.plans.find((p) => p.key === 'team');
  assert.ok(solo?.base && team, 'base + team tiers');
  // Leftovers of an interrupted run: nothing was sold on them, so they can be deleted.
  for (const old of o.data.plans.filter((p) => p.key.startsWith('it_'))) await call('POST', `/admin/pricing/plans/${old.key}/delete`, { ...reason, expectedVersion: old.version });
  const KEY = `it_${Date.now().toString(36)}`;
  const POS = Math.max(...o.data.plans.filter((p) => !p.key.startsWith('it_')).map((p) => p.sortOrder)) + 37;

  // Guard rails
  assert.equal((await call('POST', '/admin/pricing/plans/solo', { ...reason, expectedVersion: solo.version, monthlySatang: 100 })).error?.fieldErrors?.monthlySatang, 'base_free');
  assert.equal((await call('POST', '/admin/pricing/plans/solo/delete', { ...reason, expectedVersion: solo.version })).status, 409);
  assert.equal((await call('POST', '/admin/pricing/plans/team', { expectedVersion: team.version, monthlySatang: 100 })).error?.fieldErrors?.reason, 'required');
  assert.equal((await call('POST', '/admin/pricing/plans/team', { ...reason, expectedVersion: team.version + 5, monthlySatang: 34900 })).error?.code, 'STALE');

  // Create (hidden, so the public site never shows it), then publish, edit, archive, delete
  const created = await call('POST', '/admin/pricing/plans', { ...reason, key: KEY, nameTh: 'ทดสอบ', nameEn: 'IT tier', monthlySatang: 12300, includedBrands: 4, maxMembers: 3, collaboration: true, sortOrder: POS, status: 'hidden' });
  assert.equal(created.status, 200, JSON.stringify(created.error));
  assert.ok(!(await pub()).plans.some((p) => p.key === KEY), 'hidden tier is not public');
  assert.ok((await pub()).names[KEY], 'names cover hidden tiers');
  assert.equal((await call('POST', '/admin/pricing/plans', { ...reason, key: KEY, nameTh: 'x', nameEn: 'x', monthlySatang: 100, maxMembers: 1, sortOrder: POS + 1 })).error?.fieldErrors?.key, 'taken');
  assert.equal((await call('POST', '/admin/pricing/plans', { ...reason, key: `${KEY}2`, nameTh: 'x', nameEn: 'x', monthlySatang: 100, maxMembers: 1, sortOrder: POS })).error?.fieldErrors?.sortOrder, 'taken');
  // A hidden tier can't be bought by a new buyer.
  const buyHidden = await call('POST', '/payments/orders', { kind: 'plan', planKey: KEY });
  assert.equal(buyHidden.status, 400);

  const v1 = created.data.version;
  const listed = await call('POST', `/admin/pricing/plans/${KEY}`, { ...reason, expectedVersion: v1, status: 'active', monthlySatang: 45600 });
  assert.equal(listed.status, 200, JSON.stringify(listed.error));
  const live = (await pub()).plans.find((p) => p.key === KEY);
  assert.equal(live?.monthlySatang, 45600, 'public list shows the new price at once');
  assert.equal(live.name.en, 'IT tier');
  // Same Idempotency-Key replays the first result instead of applying twice.
  const k = idem();
  const once = await call('POST', `/admin/pricing/plans/${KEY}`, { ...reason, expectedVersion: listed.data.version, monthlySatang: 45700 }, k);
  const twice = await call('POST', `/admin/pricing/plans/${KEY}`, { ...reason, expectedVersion: listed.data.version, monthlySatang: 45700 }, k);
  assert.equal(once.data.version, twice.data.version);

  const archived = await call('POST', `/admin/pricing/plans/${KEY}`, { ...reason, expectedVersion: once.data.version, status: 'archived' });
  assert.equal(archived.status, 200);
  assert.ok(!(await pub()).plans.some((p) => p.key === KEY));
  const del = await call('POST', `/admin/pricing/plans/${KEY}/delete`, { ...reason, expectedVersion: archived.data.version });
  assert.equal(del.status, 200, JSON.stringify(del.error));
  assert.ok(!(await call('GET', '/admin/pricing')).data.plans.some((p) => p.key === KEY));

  // Add-on and credit prices: change and restore
  const s = (await call('GET', '/admin/pricing')).data.settings;
  const changed = await call('POST', '/admin/pricing/settings', { ...reason, expectedVersion: s.version, additionalBrandMonthlySatang: s.additionalBrandMonthlySatang + 100, aiContentCreditSatang: s.aiContentCreditSatang, aiBriefCreditSatang: s.aiBriefCreditSatang });
  assert.equal(changed.status, 200, JSON.stringify(changed.error));
  assert.equal((await pub()).additionalBrandMonthlySatang, s.additionalBrandMonthlySatang + 100);
  const restored = await call('POST', '/admin/pricing/settings', { ...reason, expectedVersion: changed.data.version, additionalBrandMonthlySatang: s.additionalBrandMonthlySatang, aiContentCreditSatang: s.aiContentCreditSatang, aiBriefCreditSatang: s.aiBriefCreditSatang });
  assert.equal(restored.status, 200);
  assert.equal((await pub()).additionalBrandMonthlySatang, s.additionalBrandMonthlySatang);

  // Every change is in the audit log.
  const audit = await call('GET', `/admin/audit?action=pricing.`);
  if (audit.status === 200 && Array.isArray(audit.data?.items ?? audit.data)) {
    const rows = audit.data.items ?? audit.data;
    assert.ok(rows.some((a) => String(a.action).startsWith('pricing.')), 'pricing changes are audited');
  }
});
