'use strict';
/**
 * Staff brand palette (/admin/design) end to end against a running Strapi (LOCAL ONLY, *.test accounts).
 *
 *   DESIGN_IT_API=http://localhost:1337/api node --test test/design-admin.integration.test.js
 *
 * Sets a colour, checks the public copy, then restores whatever palette was there before.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const API = process.env.DESIGN_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set DESIGN_IT_API to run' : !local ? 'DESIGN_IT_API must be localhost' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const EMAIL = process.env.DESIGN_IT_EMAIL || 'studio@plannity.test';
const PW = process.env.DESIGN_IT_PASSWORD || 'Plannity123!';
const idem = () => `it-${Math.random().toString(36).slice(2)}-${Date.now()}`;

test('staff set the brand palette; the public copy follows', { skip, timeout: 60_000 }, async () => {
  const { jwt } = await (await fetch(`${API}/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: EMAIL, password: PW }) })).json();
  assert.ok(jwt, 'login');
  const call = async (method, path, data, key = method === 'POST' ? idem() : undefined) => {
    const res = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: data === undefined ? undefined : JSON.stringify({ data }) });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, data: body.data, error: body.error };
  };
  const reason = { reasonCode: 'IT_TEST', reason: 'integration test run' };
  const pub = async () => (await (await fetch(`${API}/design/theme`)).json()).data;

  const start = await call('GET', '/admin/design/theme');
  assert.equal(start.status, 200, JSON.stringify(start.error));
  assert.equal(start.data.defaults.brand, '#6C4CF5');

  assert.equal((await call('POST', '/admin/design/theme', { colors: { brand: '#123456' }, expectedVersion: start.data.version })).error?.fieldErrors?.reason, 'required');
  assert.equal((await call('POST', '/admin/design/theme', { ...reason, colors: { brand: 'red' }, expectedVersion: start.data.version })).error?.fieldErrors?.brand, 'invalid');
  assert.equal((await call('POST', '/admin/design/theme', { ...reason, colors: { brand: '#123456' }, expectedVersion: start.data.version + 9 })).error?.code, 'STALE');
  assert.equal((await call('POST', '/admin/design/theme', { ...reason, colors: { brand: '#123456' } }, '')).status, 400, 'Idempotency-Key required');

  const set = await call('POST', '/admin/design/theme', { ...reason, colors: { ...start.data.colors, brand: '#0e7c66', pink: '#ff4f8b' }, expectedVersion: start.data.version });
  assert.equal(set.status, 200, JSON.stringify(set.error));
  assert.equal(set.data.colors.brand, '#0E7C66');
  const p = await pub();
  assert.equal(p.colors.brand, '#0E7C66');
  assert.equal(p.colors.sun, start.data.colors.sun ?? '#FFB23F', 'unset colours fall back to the built-in ones');
  assert.equal(p.custom, true);

  // Restore what was there before the run.
  const back = await call('POST', '/admin/design/theme', { ...reason, colors: start.data.colors, expectedVersion: set.data.version });
  assert.equal(back.status, 200, JSON.stringify(back.error));
  assert.deepEqual(back.data.colors, start.data.colors);
});
