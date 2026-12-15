'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { seal, open } = require('../src/utils/secret-box');
const meta = require('../src/services/social/meta');
const tiktok = require('../src/services/social/tiktok');
const { SocialError } = require('../src/services/social/http');

test('secret box: round trip, fresh IV, tamper and wrong key rejected', () => {
  const a = seal('EAAB-page-token');
  const b = seal('EAAB-page-token');
  assert.notEqual(a, b);
  assert.ok(!a.includes('EAAB'));
  assert.equal(open(a), 'EAAB-page-token');
  const parts = a.split('.');
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('A') ? 'BB' : 'AA');
  assert.equal(open(parts.join('.')), null);
  assert.equal(open('garbage'), null);
  assert.equal(seal(null), null);
  const prev = process.env.SOCIAL_TOKEN_KEY;
  process.env.SOCIAL_TOKEN_KEY = 'another-key';
  assert.equal(open(a), null);
  if (prev === undefined) delete process.env.SOCIAL_TOKEN_KEY; else process.env.SOCIAL_TOKEN_KEY = prev;
});

test('meta: Graph errors map to actionable kinds', () => {
  const k = (status, error) => meta.classify(status, { error })?.kind;
  assert.equal(k(400, { code: 190, error_subcode: 460, type: 'OAuthException' }), 'auth');
  assert.equal(k(403, { code: 200 }), 'permission');
  assert.equal(k(403, { code: 10 }), 'permission');
  assert.equal(k(400, { code: 4 }), 'rate_limited');
  assert.equal(k(400, { code: 80001 }), 'rate_limited');
  assert.equal(k(500, { code: 2 }), 'unavailable');
  assert.equal(k(400, { code: 100 }), 'invalid');
  assert.equal(meta.classify(200, { data: [] }), null);
  assert.equal(meta.classify(400, { error: { code: 190, error_subcode: 463 } }).code, 'meta_190.463');
});

test('meta: authorize URL asks for publishing permissions, or uses a Login for Business configuration', () => {
  process.env.META_APP_ID = '123';
  let url = new URL(meta.authorizeUrl({ state: 's1', redirectUri: 'https://api.example.com/api/social/callback/meta' }));
  assert.equal(url.hostname, 'www.facebook.com');
  assert.equal(url.searchParams.get('state'), 's1');
  assert.equal(url.searchParams.get('client_id'), '123');
  for (const s of ['pages_manage_posts', 'instagram_content_publish', 'pages_show_list']) assert.ok(url.searchParams.get('scope').split(',').includes(s));
  process.env.META_LOGIN_CONFIG_ID = 'cfg9';
  url = new URL(meta.authorizeUrl({ state: 's1', redirectUri: 'x' }));
  assert.equal(url.searchParams.get('config_id'), 'cfg9');
  assert.equal(url.searchParams.get('scope'), null);
  delete process.env.META_LOGIN_CONFIG_ID; delete process.env.META_APP_ID;
});

test('tiktok: OAuth and API errors map to actionable kinds', () => {
  assert.equal(tiktok.classify(400, { error: 'invalid_grant', error_description: 'x' }).kind, 'auth');
  assert.equal(tiktok.classify(401, { error: { code: 'access_token_invalid' } }).kind, 'auth');
  assert.equal(tiktok.classify(403, { error: { code: 'scope_not_authorized' } }).kind, 'permission');
  assert.equal(tiktok.classify(401, { error: { code: 'scope_not_authorized' } }).kind, 'permission');
  assert.equal(tiktok.classify(429, { error: { code: 'rate_limit_exceeded' } }).kind, 'rate_limited');
  assert.equal(tiktok.classify(200, { data: {}, error: { code: 'ok' } }), null);
});

test('tiktok: authorize URL has comma-separated scopes and the state', () => {
  const url = new URL(tiktok.authorizeUrl({ state: 'st', redirectUri: 'https://api.example.com/api/social/callback/tiktok' }));
  assert.equal(url.origin + url.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(url.searchParams.get('scope'), 'user.info.basic,video.publish');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('state'), 'st');
});

test('fake provider: refused in production, and a revoked Page fails the Meta test as "auth"', async () => {
  const http = require('../src/services/social/http');
  process.env.SOCIAL_FAKE = 'true';
  process.env.NODE_ENV = 'production';
  assert.equal(http.fakeMode(), false);
  process.env.NODE_ENV = 'test';
  assert.equal(http.fakeMode(), true);
  const ok = await meta.test({ platform: 'instagram', externalAccountId: '1784000111', scopes: [] }, 'fake-page-token-1110001');
  assert.ok(ok.checks.every((c) => c.ok));
  assert.deepEqual(ok.checks.map((c) => c.key), ['token', 'permissions', 'account', 'quota']);
  await assert.rejects(meta.test({ platform: 'facebook', externalAccountId: '1110003' }, 'fake-revoked-1110003'), (e) => e instanceof SocialError && e.kind === 'auth');
  const tt = await tiktok.test({ scopes: ['user.info.basic'] }, 'fake-tt-access-1');
  assert.equal(tt.checks.find((c) => c.key === 'permissions').ok, false);
  delete process.env.SOCIAL_FAKE;
});

test('tiktok sandbox access: usernames from @handle, plain text or a profile link', () => {
  const { normalizeUsername } = require('../src/services/social/tiktok-access');
  assert.equal(normalizeUsername('@Plannity.Shop'), 'plannity.shop');
  assert.equal(normalizeUsername('  my_brand '), 'my_brand');
  assert.equal(normalizeUsername('https://www.tiktok.com/@cafe.bkk?lang=th'), 'cafe.bkk');
  assert.equal(normalizeUsername('tiktok.com/@cafe_bkk/video/123'), 'cafe_bkk');
  for (const bad of ['', '@', 'a', 'has space', 'trailing.', 'x'.repeat(25), 'emoji😀', 'https://instagram.com/@x']) assert.equal(normalizeUsername(bad), null, bad);
});

test('tiktok sandbox access: new request emails each staff member who handles it, once', async () => {
  const mailPath = require.resolve('../src/services/mail');
  const realMail = require.cache[mailPath];
  const sent = [];
  require.cache[mailPath] = { id: mailPath, filename: mailPath, loaded: true, exports: { ready: () => true, sendTemplate: async (_s, name, to, data) => { sent.push({ name, to, data }); return true; } } };
  try {
    delete require.cache[require.resolve('../src/services/social/tiktok-access')];
    const { staffMail } = require('../src/services/social/tiktok-access');
    const tables = {
      tiktok_access_requests: [{ id: 7, status: 'PENDING', tiktok_username: 'cafe.bkk', brand_id: 'b1', requested_by: 5, note: 'ด่วน', created_at: new Date(), staff_notified_at: null }],
      up_users: [{ id: 1, email: 'boss@x.test', name: 'Boss', locale: 'th', blocked: false }, { id: 2, email: 'mod@x.test', name: 'Mod', locale: 'en', blocked: false }, { id: 5, email: 'mai@x.test', name: 'Mai', username: 'mai' }],
      brands: [{ document_id: 'b1', name: 'Cafe BKK' }],
    };
    const knex = (t) => {
      let rows = [...tables[t]];
      const q = {
        where(o) { rows = rows.filter((r) => Object.entries(o).every(([k, v]) => r[k] === v)); return q; },
        whereIn(k, vs) { rows = rows.filter((r) => vs.includes(r[k])); return q; },
        select() { return Promise.resolve(rows); },
        first() { return Promise.resolve(rows[0]); },
        update(patch) { rows.forEach((r) => Object.assign(tables[t].find((x) => x.id === r.id), patch)); return Promise.resolve(rows.length); },
      };
      return q;
    };
    const strapi = {
      db: { connection: knex },
      log: { info() {}, warn() {} },
      documents: () => ({ findMany: async () => [{ userKey: '1', roleKey: 'SUPER_ADMIN' }, { userKey: '2', roleKey: 'MODERATOR' }] }),
    };
    const event = { data: { requestId: '7' } };
    await staffMail.handle(event, { strapi });
    assert.deepEqual(sent.map((m) => m.to), ['boss@x.test'], 'only staff whose role can manage TikTok access');
    assert.equal(sent[0].name, 'tiktokAccessRequested');
    assert.equal(sent[0].data.username, 'cafe.bkk');
    assert.equal(sent[0].data.brandName, 'Cafe BKK');
    assert.ok(tables.tiktok_access_requests[0].staff_notified_at, 'marked as notified');
    await staffMail.handle(event, { strapi });
    assert.equal(sent.length, 1, 'a redelivered event does not email again');
  } finally {
    if (realMail) require.cache[mailPath] = realMail; else delete require.cache[mailPath];
  }
});
