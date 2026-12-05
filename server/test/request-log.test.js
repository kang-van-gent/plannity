'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const requestLog = require('../src/middlewares/request-log');

const { safePath, requestId } = requestLog;

function fakeCtx({ path = '/', route, method = 'GET', headers = {}, status = 200 } = {}) {
  const set = {};
  return {
    path, method, status, _matchedRoute: route, state: {}, headerSent: false,
    get: (h) => headers[h.toLowerCase()] ?? '',
    set: (k, v) => { set[k] = v; },
    sent: set,
  };
}

function fakeStrapi() {
  const lines = [];
  return { lines, log: { http: (m) => lines.push(['http', m]), warn: (m) => lines.push(['warn', m]) } };
}

test('request log: route pattern, never ids, tokens or query strings', () => {
  assert.equal(safePath(fakeCtx({ path: '/api/brands/k1x9a2b3c4d5e6f7g8h9i0j1', route: '/api/brands/:id' })), '/api/brands/:id');
  assert.equal(safePath(fakeCtx({ path: '/api/social/callback/meta', route: '/api/social/callback/:provider' })), '/api/social/callback/:provider');
  // No route matched: plain segments stay, anything token-like is masked.
  assert.equal(safePath(fakeCtx({ path: '/api/media/local/v1.AbC_dEf-GhI.jKl' })), '/api/media/local/:x');
  assert.equal(safePath(fakeCtx({ path: '/api/connect/google/redirect' })), '/api/connect/google/redirect');
  assert.equal(safePath(fakeCtx({ path: '/uploads/avatar_42_ab12cd.webp' })), '/uploads/avatar_42_ab12cd.webp');
  assert.equal(safePath(fakeCtx({ path: '/api/users/Someone@Example.com' })), '/api/users/:x');
  assert.equal(safePath(fakeCtx({ path: '/x', route: '(.*)' })), '/x');
  assert.ok(safePath(fakeCtx({ path: `/${'a/'.repeat(300)}` })).length <= 200);
});

test('request log: keeps a sane proxy request id, replaces anything else', () => {
  assert.equal(requestId(fakeCtx({ headers: { 'x-request-id': '0123456789abcdef0123456789abcdef' } })), '0123456789abcdef0123456789abcdef');
  for (const bad of ['', 'short', 'has space in it', 'x'.repeat(200), 'inject\nline']) {
    assert.match(requestId(fakeCtx({ headers: { 'x-request-id': bad } })), /^[0-9a-f-]{36}$/);
  }
});

test('request log: one line with status, time and id; slow ones at warn; Server-Timing set', async () => {
  const strapi = fakeStrapi();
  const mw = requestLog({}, { strapi });
  const ctx = fakeCtx({ path: '/api/brands/abc', route: '/api/brands/:id', headers: { 'x-request-id': 'nginx-0123456789' } });
  await mw(ctx, async () => {});
  assert.equal(ctx.sent['X-Request-Id'], 'nginx-0123456789');
  assert.match(ctx.sent['Server-Timing'], /^app;dur=\d+$/);
  assert.equal(strapi.lines.length, 1);
  assert.equal(strapi.lines[0][0], 'http');
  assert.match(strapi.lines[0][1], /^GET \/api\/brands\/:id 200 \d+ms rid=nginx-0123456789$/);

  process.env.SLOW_REQUEST_MS = '5';
  try {
    const slowStrapi = fakeStrapi();
    await requestLog({}, { strapi: slowStrapi })(fakeCtx({ path: '/api/dashboard', route: '/api/dashboard' }), () => new Promise((r) => setTimeout(r, 20)));
    assert.equal(slowStrapi.lines[0][0], 'warn');
    assert.match(slowStrapi.lines[0][1], / slow$/);
  } finally {
    delete process.env.SLOW_REQUEST_MS;
  }
});

test('request log: still logs when the handler throws', async () => {
  const strapi = fakeStrapi();
  const ctx = fakeCtx({ path: '/api/x', route: '/api/x', status: 500 });
  await assert.rejects(requestLog({}, { strapi })(ctx, async () => { throw new Error('boom'); }));
  assert.equal(strapi.lines.length, 1);
});
