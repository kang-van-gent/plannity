'use strict';
/**
 * Real Cloudflare R2 checks (plannity-context-cloudflare-r2.md §4, §14). Skipped
 * unless a DEV/TEST bucket is configured — never point this at production:
 *
 *   R2_TEST_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com \
 *   R2_TEST_ACCESS_KEY_ID=… R2_TEST_SECRET_ACCESS_KEY=… R2_TEST_BUCKET=plannity-media-test \
 *   node --test test/r2.integration.test.js
 *
 * Proves what the upload design relies on: the signed PUT enforces the declared
 * type, size and no-overwrite; private objects can't be read without a signature;
 * signed URLs expire; conditional writes never overwrite.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createR2Storage } = require('../src/services/media/providers/r2');

const env = (k) => process.env[k] || '';
const configured = env('R2_TEST_ENDPOINT') && env('R2_TEST_ACCESS_KEY_ID') && env('R2_TEST_SECRET_ACCESS_KEY') && env('R2_TEST_BUCKET');
const skip = configured ? false : 'set R2_TEST_* to run against a real test bucket';

const r2 = () => createR2Storage({ r2: { region: 'auto', endpoint: env('R2_TEST_ENDPOINT'), accessKeyId: env('R2_TEST_ACCESS_KEY_ID'), secretAccessKey: env('R2_TEST_SECRET_ACCESS_KEY'), mediaBucket: env('R2_TEST_BUCKET'), quarantineBucket: env('R2_TEST_BUCKET') } });
const key = (name) => `tmp/integration-test/${crypto.randomUUID()}/${name}`;
const body = Buffer.from(crypto.randomBytes(2048));
const put = (url, headers, data) => fetch(url, { method: 'PUT', headers, body: data });

test('signed PUT: exact type and size accepted, then no overwrite', { skip }, async () => {
  const s = r2();
  const k = key('ok');
  const up = await s.quarantine.signUpload({ key: k, contentType: 'image/jpeg', bytes: body.length, expiresIn: 120 });
  assert.equal((await put(up.url, up.headers, body)).status, 200);
  const h = await s.quarantine.head(k);
  assert.equal(h.bytes, body.length);
  assert.equal(h.contentType, 'image/jpeg');
  const again = await put(up.url, up.headers, body);
  assert.equal(again.status, 412, 'If-None-Match: * must stop a replayed PUT');
  await s.quarantine.delete(k);
});

test('signed PUT: other type, other size or missing If-None-Match are refused', { skip }, async () => {
  const s = r2();
  const k = key('bad');
  const up = await s.quarantine.signUpload({ key: k, contentType: 'image/jpeg', bytes: body.length, expiresIn: 120 });
  assert.equal((await put(up.url, { ...up.headers, 'Content-Type': 'image/png' }, body)).status, 403);
  assert.equal((await put(up.url, up.headers, Buffer.concat([body, Buffer.from('x')]))).status, 403);
  assert.equal((await put(up.url, up.headers, body.subarray(1))).status, 403);
  assert.equal((await put(up.url, { 'Content-Type': 'image/jpeg' }, body)).status, 403);
  assert.equal(await s.quarantine.head(k), null);
});

test('private bucket: no anonymous read; signed read works then expires', { skip }, async () => {
  const s = r2();
  const k = key('read');
  await s.media.putImmutable({ key: k, body, contentType: 'image/jpeg', metadata: { sha256: 'x' } });
  const plain = new URL(await s.media.signRead({ key: k, expiresIn: 60 }));
  plain.search = '';
  assert.ok([400, 401, 403].includes((await fetch(plain)).status), 'unsigned GET must fail');
  const ok = await fetch(await s.media.signRead({ key: k, expiresIn: 60, disposition: 'attachment; filename="a.jpg"' }));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-disposition'), 'attachment; filename="a.jpg"');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), body);
  const short = await s.media.signRead({ key: k, expiresIn: 1 });
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal((await fetch(short)).status, 403, 'expired URL must fail');
  await s.media.delete(k);
});

test('conditional writes and reads', { skip }, async () => {
  const s = r2();
  const k = key('cond');
  assert.equal((await s.media.putImmutable({ key: k, body, contentType: 'image/jpeg' })).conflict, false);
  assert.equal((await s.media.putImmutable({ key: k, body: Buffer.from('other'), contentType: 'image/jpeg' })).conflict, true);
  const r = await s.media.readBuffer(k, { maxBytes: body.length });
  assert.deepEqual(r.buffer, body);
  assert.deepEqual(await s.media.readBuffer(k, { ifMatch: '"0000"' }), { changed: true });
  assert.equal((await s.media.readBuffer(k, { maxBytes: 10 })).tooLarge, true);
  await s.media.delete(k);
  await s.media.delete(k); // already gone: fine
  assert.equal(await s.media.head(k), null);
});
