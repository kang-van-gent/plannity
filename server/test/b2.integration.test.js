'use strict';
/**
 * Real Backblaze B2 checks (plannity-context-backblaze-b2.md §3 step 7, §14, §17).
 * Skipped unless a TEST/STAGING bucket is configured — never point this at production
 * and never use real client media:
 *
 *   B2_TEST_ENDPOINT=https://s3.<region>.backblazeb2.com B2_TEST_REGION=<region> \
 *   B2_TEST_BUCKET=plannity-media-test-<suffix> B2_TEST_KEY_ID=… B2_TEST_APPLICATION_KEY=… \
 *   [B2_TEST_QUARANTINE_BUCKET=… B2_TEST_QUARANTINE_KEY_ID=… B2_TEST_QUARANTINE_APPLICATION_KEY=…] \
 *   [B2_TEST_ORIGIN=https://staging.plannity.space]   # also checks the CORS preflight
 *   node --test test/b2.integration.test.js
 *
 * Proves what the upload design relies on: the signed PUT enforces the declared type
 * and size; a replayed PUT only adds a version and delete() purges every version;
 * private objects can't be read without a signature; signed URLs expire. It also
 * reports whether If-None-Match on PUT works — keep S3_CONDITIONAL_WRITES off unless
 * that probe passes (run it with S3_CONDITIONAL_WRITES=true to make it a hard check).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createB2Storage } = require('../src/services/media/providers/backblaze');

const env = (k) => process.env[k] || '';
const configured = ['B2_TEST_ENDPOINT', 'B2_TEST_REGION', 'B2_TEST_BUCKET', 'B2_TEST_KEY_ID', 'B2_TEST_APPLICATION_KEY'].every(env);
const skip = configured ? false : 'set B2_TEST_* to run against a real test bucket';

const b2 = (conditionalWrites = false) => createB2Storage({
  b2: {
    endpoint: env('B2_TEST_ENDPOINT'), region: env('B2_TEST_REGION'), conditionalWrites,
    mediaBucket: env('B2_TEST_BUCKET'), mediaAccessKeyId: env('B2_TEST_KEY_ID'), mediaSecretAccessKey: env('B2_TEST_APPLICATION_KEY'),
    quarantineBucket: env('B2_TEST_QUARANTINE_BUCKET') || env('B2_TEST_BUCKET'),
    quarantineAccessKeyId: env('B2_TEST_QUARANTINE_KEY_ID') || env('B2_TEST_KEY_ID'),
    quarantineSecretAccessKey: env('B2_TEST_QUARANTINE_APPLICATION_KEY') || env('B2_TEST_APPLICATION_KEY'),
  },
});
const key = (name) => `tmp/integration-test/${crypto.randomUUID()}/${name}`;
const body = Buffer.from(crypto.randomBytes(2048));
const put = (url, headers, data) => fetch(url, { method: 'PUT', headers, body: data });
const versionsOf = async (bucket, k) => (await bucket.listVersions({ prefix: k })).items.filter((v) => v.key === k);

test('signed PUT: exact type and size accepted; HEAD reports the version', { skip }, async () => {
  const s = b2();
  const k = key('ok');
  const up = await s.quarantine.signUpload({ key: k, contentType: 'image/jpeg', bytes: body.length, expiresIn: 120 });
  assert.equal((await put(up.url, up.headers, body)).status, 200);
  const h = await s.quarantine.head(k);
  assert.equal(h.bytes, body.length);
  assert.equal(h.contentType, 'image/jpeg');
  assert.ok(h.versionId, 'B2 should return a version id');
  await s.quarantine.delete(k);
  assert.equal(await s.quarantine.head(k), null);
});

test('signed PUT: other type or other size are refused', { skip }, async () => {
  const s = b2();
  const k = key('bad');
  const up = await s.quarantine.signUpload({ key: k, contentType: 'image/jpeg', bytes: body.length, expiresIn: 120 });
  assert.ok((await put(up.url, { ...up.headers, 'Content-Type': 'image/png' }, body)).status >= 400, 'type must be enforced by the signature');
  assert.ok((await put(up.url, up.headers, Buffer.concat([body, Buffer.from('x')]))).status >= 400, 'larger body must be refused');
  assert.ok((await put(up.url, up.headers, body.subarray(1))).status >= 400, 'smaller body must be refused');
  assert.equal(await s.quarantine.head(k), null);
});

test('replayed PUT adds a version; the checked version stays readable; delete() purges every version', { skip }, async () => {
  const s = b2();
  const k = key('replay');
  const up = await s.quarantine.signUpload({ key: k, contentType: 'image/jpeg', bytes: body.length, expiresIn: 120 });
  assert.equal((await put(up.url, up.headers, body)).status, 200);
  const first = await s.quarantine.head(k);
  const other = Buffer.from(crypto.randomBytes(body.length));
  const replay = await put(up.url, up.headers, other);
  if (replay.status === 200) {
    assert.equal((await versionsOf(s.quarantine, k)).length, 2);
    const pinned = await s.quarantine.readBuffer(k, { versionId: first.versionId, maxBytes: body.length });
    assert.deepEqual(pinned.buffer, body, 'a version-pinned read returns the bytes that were checked');
  }
  await s.quarantine.delete(k);
  assert.equal((await versionsOf(s.quarantine, k)).length, 0, 'no hidden versions left');
});

test('probe: If-None-Match on PUT (S3_CONDITIONAL_WRITES)', { skip }, async (t) => {
  const s = b2(true);
  const k = key('cond');
  const up = await s.quarantine.signUpload({ key: k, contentType: 'image/jpeg', bytes: body.length, expiresIn: 120 });
  const firstStatus = (await put(up.url, up.headers, body)).status;
  const secondStatus = (await put(up.url, up.headers, body)).status;
  const supported = firstStatus === 200 && secondStatus === 412;
  t.diagnostic(`conditional PUT: first ${firstStatus}, replay ${secondStatus} → ${supported ? 'SUPPORTED' : 'NOT supported — keep S3_CONDITIONAL_WRITES off'}`);
  await s.quarantine.delete(k);
  if (process.env.S3_CONDITIONAL_WRITES === 'true') assert.ok(supported, 'S3_CONDITIONAL_WRITES=true but this account does not refuse the replay');
});

test('private bucket: no anonymous read; signed read (with filename) works then expires', { skip }, async () => {
  const s = b2();
  const k = key('read');
  assert.equal((await s.media.putImmutable({ key: k, body, contentType: 'image/jpeg', metadata: { sha256: 'x' } })).conflict, false);
  const plain = new URL(await s.media.signRead({ key: k, expiresIn: 60 }));
  plain.search = '';
  assert.ok([400, 401, 403].includes((await fetch(plain)).status), 'unsigned GET must fail');
  const ok = await fetch(await s.media.signRead({ key: k, expiresIn: 60, disposition: 'attachment; filename="a.jpg"', contentType: 'image/jpeg' }));
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-disposition'), 'attachment; filename="a.jpg"');
  assert.deepEqual(Buffer.from(await ok.arrayBuffer()), body);
  const short = await s.media.signRead({ key: k, expiresIn: 1 });
  await new Promise((r) => setTimeout(r, 2500));
  assert.ok([400, 401, 403].includes((await fetch(short)).status), 'expired URL must fail');
  await s.media.delete(k);
});

test('write-once and pinned reads', { skip }, async () => {
  const s = b2();
  const k = key('once');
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

test('CORS: the browser origin may PUT to the quarantine bucket', { skip: skip || (!env('B2_TEST_ORIGIN') && 'set B2_TEST_ORIGIN to check CORS') }, async () => {
  const s = b2();
  const up = await s.quarantine.signUpload({ key: key('cors'), contentType: 'image/jpeg', bytes: 1, expiresIn: 60 });
  const pre = await fetch(up.url, {
    method: 'OPTIONS',
    headers: { Origin: env('B2_TEST_ORIGIN'), 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' },
  });
  assert.ok(pre.status < 300, `preflight status ${pre.status}`);
  assert.equal(pre.headers.get('access-control-allow-origin'), env('B2_TEST_ORIGIN'));
});
