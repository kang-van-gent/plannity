'use strict';
// Media storage foundation (plannity-context-cloudflare-r2.md §14 — unit level).
// The upload/quota/cleanup flow against a real Strapi is covered by the
// integration run described in docs; R2 itself by test/r2.integration.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');

const keys = require('../src/services/media/keys');
const { mediaConfig, quotaFor } = require('../src/services/media/config');
const { inspectImage } = require('../src/services/media/image');
const { createR2Storage } = require('../src/services/media/providers/r2');
const { createLocalStorage, makeToken, readToken } = require('../src/services/media/providers/local');
const jobs = require('../src/services/media/jobs');
const { writeOnce } = require('../src/services/media/uploads');
const { MediaError } = require('../src/services/media/errors');

function withEnv(env, fn) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try { return fn(); } finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}

const R2_ENV = { MEDIA_STORAGE_PROVIDER: 'r2', R2_ACCOUNT_ID: 'acc123', R2_ACCESS_KEY_ID: 'AK', R2_SECRET_ACCESS_KEY: 'SK', R2_MEDIA_BUCKET: 'plannity-media-test', R2_ENDPOINT: undefined, NODE_ENV: 'test', MEDIA_UPLOAD_ENABLED: 'true' };

test('keys: built from server ids only, never from names', () => {
  const ids = { ownerId: 12, brandId: 'abc123', assetId: 'a-1', versionId: 'v-1' };
  assert.equal(keys.stagingKey({ ownerId: 12, brandId: 'abc123', sessionId: 's-1' }), 'tmp/12/abc123/s-1/source');
  assert.equal(keys.originalKey(ids, 'image/jpeg'), 'owners/12/brands/abc123/assets/a-1/versions/v-1/original.jpg');
  assert.equal(keys.thumbnailKey(ids), 'owners/12/brands/abc123/assets/a-1/versions/v-1/thumb.webp');
  assert.throws(() => keys.originalKey({ ...ids, assetId: '../x' }, 'image/jpeg'));
  assert.throws(() => keys.stagingKey({ ownerId: 1, brandId: 'a/b', sessionId: 's' }));
  assert.throws(() => keys.originalKey(ids, 'image/svg+xml'));
});

test('filenames: Thai kept, paths/control characters dropped, long names shortened', () => {
  assert.equal(keys.safeFilename('../../etc/ร้านกาแฟ\u0000 "cover".jpg'), 'ร้านกาแฟ cover.jpg');
  assert.equal(keys.safeFilename('C:\\Users\\me\\pic.png'), 'pic.png');
  assert.equal(keys.safeFilename('...'), 'image');
  assert.equal(keys.safeFilename(`${'a'.repeat(300)}.jpeg`).length, 120);
  assert.ok(keys.safeFilename(`${'a'.repeat(300)}.jpeg`).endsWith('.jpeg'));
  assert.equal(keys.downloadName('photo.png', 'image/jpeg'), 'photo.jpg');
  const cd = keys.contentDisposition('ร้าน "x".jpg');
  assert.match(cd, /^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
  assert.ok(!/[\r\n]/.test(cd));
});

test('config: R2 settings validated, local refused in production, no silent fallback', () => {
  withEnv(R2_ENV, () => {
    const c = mediaConfig();
    assert.deepEqual(c.problems, []);
    assert.equal(c.r2.endpoint, 'https://acc123.r2.cloudflarestorage.com');
    assert.equal(c.r2.quarantineBucket, 'plannity-media-test');
    assert.equal(c.canUpload, true);
    assert.equal(quotaFor(c, 'team'), 10_000_000_000);
    assert.equal(quotaFor(c, 'unknown'), 1_000_000_000);
  });
  withEnv({ ...R2_ENV, R2_SECRET_ACCESS_KEY: undefined }, () => {
    const c = mediaConfig();
    assert.equal(c.canUpload, false);
    assert.ok(c.problems.some((p) => p.includes('R2_SECRET_ACCESS_KEY')));
  });
  withEnv({ MEDIA_STORAGE_PROVIDER: 'local', NODE_ENV: 'production', MEDIA_UPLOAD_ENABLED: 'true' }, () => {
    assert.ok(mediaConfig().problems.some((p) => p.includes('development only')));
  });
  withEnv({ ...R2_ENV, MEDIA_MAX_IMAGE_BYTES: 'ten' }, () => {
    assert.ok(mediaConfig().problems.some((p) => p.startsWith('MEDIA_MAX_IMAGE_BYTES')));
  });
  withEnv({ ...R2_ENV, MEDIA_UPLOAD_ENABLED: undefined }, () => assert.equal(mediaConfig().canUpload, false)); // off by default
});

const C = { maxImagePixels: 40_000_000, maxImageSide: 12_000, thumbnailSize: 480, thumbnailBudget: 256_000 };
const solid = (w, h, fmt, opts = {}) => sharp({ create: { width: w, height: h, channels: 3, background: '#3366aa' } })[fmt](opts).toBuffer();

test('images: JPEG/PNG/WebP verified from the real bytes, thumbnail made', async () => {
  for (const [fmt, mime] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
    const buf = await solid(1200, 800, fmt);
    const info = await inspectImage(buf, C, { expectedMime: mime });
    assert.equal(info.mime, mime);
    assert.deepEqual([info.width, info.height, info.bytes], [1200, 800, buf.length]);
    assert.match(info.sha256, /^[0-9a-f]{64}$/);
    const t = await sharp(info.thumbnail).metadata();
    assert.deepEqual([t.format, t.width, t.height], ['webp', 480, 320]);
    assert.equal(t.exif, undefined);
  }
});

test('images: sideways EXIF photos report the size people see; thumbnail upright', async () => {
  const buf = await sharp({ create: { width: 400, height: 200, channels: 3, background: '#fff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const info = await inspectImage(buf, C);
  assert.deepEqual([info.width, info.height], [200, 400]);
  const t = await sharp(info.thumbnail).metadata();
  assert.deepEqual([t.width, t.height], [200, 400]);
});

test('images: wrong type, corrupt data, animation, SVG and huge images are refused', async () => {
  const reject = async (buf, opts, c = C) => {
    await assert.rejects(inspectImage(buf, c, opts), (e) => e instanceof MediaError && e.code === 'INVALID_MEDIA' && e.permanent);
  };
  const png = await solid(100, 100, 'png');
  await reject(png, { expectedMime: 'image/jpeg' });
  const jpeg = await sharp({ create: { width: 800, height: 600, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg().toBuffer();
  await reject(jpeg.subarray(0, Math.floor(jpeg.length / 2)));
  await reject(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
  await reject(Buffer.from('GIF89a........'));
  const frame = (bg) => sharp({ create: { width: 20, height: 20, channels: 3, background: bg } }).png().toBuffer();
  const twoFrames = await sharp([await frame('#f00'), await frame('#0f0')], { join: { animated: true } }).webp({ loop: 0 }).toBuffer();
  await reject(twoFrames);
  await reject(await solid(3000, 100, 'png'), {}, { ...C, maxImageSide: 2000 });
  await reject(await solid(1000, 1000, 'png'), {}, { ...C, maxImagePixels: 500_000 });
});

test('R2: upload URLs sign type, size and no-overwrite; no checksum headers a browser cannot send', async () => {
  const s = createR2Storage({ r2: { region: 'auto', endpoint: 'https://acc.r2.cloudflarestorage.com', accessKeyId: 'AK', secretAccessKey: 'SK', mediaBucket: 'm', quarantineBucket: 'q' } });
  const up = await s.quarantine.signUpload({ key: 'tmp/1/b/s/source', contentType: 'image/png', bytes: 4242, expiresIn: 300 });
  const url = new URL(up.url);
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host;if-none-match');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
  assert.ok(![...url.searchParams.keys()].some((k) => /checksum/i.test(k)));
  assert.deepEqual(up.headers, { 'Content-Type': 'image/png', 'If-None-Match': '*' });
  const read = new URL(await s.media.signRead({ key: 'owners/1/x.jpg', expiresIn: 120, disposition: 'attachment; filename="x.jpg"' }));
  assert.equal(read.searchParams.get('response-content-disposition'), 'attachment; filename="x.jpg"');
  assert.equal(read.searchParams.get('X-Amz-Expires'), '120');
});

test('local dev storage: signed tokens can not be altered or reused after expiry; no overwrite', async () => {
  const t = makeToken({ op: 'put', b: 'quarantine', k: 'tmp/1/b/s/source', exp: Date.now() + 60_000 });
  assert.equal(readToken(t).k, 'tmp/1/b/s/source');
  const [payload, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ op: 'put', b: 'media', k: 'owners/9/x', exp: Date.now() + 60_000 })).toString('base64url');
  assert.equal(readToken(`${forged}.${sig}`), null);
  assert.equal(readToken(`${payload}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`), null);
  assert.equal(readToken(makeToken({ op: 'get', exp: Date.now() - 1 })), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plannity-media-'));
  const s = createLocalStorage({ local: { dir, publicUrl: 'http://localhost:1337' } });
  const first = await s.media.putImmutable({ key: 'owners/1/a.jpg', body: Buffer.from('one'), contentType: 'image/jpeg', metadata: { sha256: 'x' } });
  const second = await s.media.putImmutable({ key: 'owners/1/a.jpg', body: Buffer.from('two'), contentType: 'image/jpeg' });
  assert.equal(first.conflict, false);
  assert.equal(second.conflict, true);
  assert.equal((await s.media.readBuffer('owners/1/a.jpg')).buffer.toString(), 'one');
  assert.deepEqual((await s.media.readBuffer('owners/1/a.jpg', { ifMatch: '"nope"' })), { changed: true });
  assert.deepEqual((await s.media.readBuffer('owners/1/a.jpg', { maxBytes: 2 })), { tooLarge: true, bytes: 3 });
  await assert.rejects(s.media.head('../../etc/passwd'));
  await s.media.delete('owners/1/a.jpg');
  assert.equal(await s.media.head('owners/1/a.jpg'), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('write-once: a retry accepts its own earlier write, never a different object', async () => {
  const objects = new Map();
  const bucket = {
    async putImmutable({ key, body, metadata }) { if (objects.has(key)) return { conflict: true }; objects.set(key, { body, metadata }); return { etag: '"e1"', conflict: false }; },
    async head(key) { const o = objects.get(key); return o ? { bytes: o.body.length, etag: '"e1"', metadata: o.metadata } : null; },
  };
  const body = Buffer.from('original');
  assert.deepEqual(await writeOnce(bucket, { key: 'k', body, contentType: 'image/jpeg', sha256: 'aaa' }), { etag: '"e1"', bytes: 8 });
  assert.deepEqual(await writeOnce(bucket, { key: 'k', body, contentType: 'image/jpeg', sha256: 'aaa' }), { etag: '"e1"', bytes: 8 }); // crash + retry
  assert.equal(await writeOnce(bucket, { key: 'k', body: Buffer.from('other'), contentType: 'image/jpeg', sha256: 'bbb' }), null); // conflicting
  assert.equal(objects.get('k').body.toString(), 'original');
});

test('jobs: backoff grows 5s → 30s → 2m → 10m with a little jitter', () => {
  const near = (v, base) => v >= base * 1000 && v <= base * 1200;
  assert.ok(near(jobs.backoff(1), 5));
  assert.ok(near(jobs.backoff(2), 30));
  assert.ok(near(jobs.backoff(3), 120));
  assert.ok(near(jobs.backoff(4), 600));
  assert.ok(near(jobs.backoff(9), 600));
});

test('config: App settings sizes in MB/GB win over byte values from .env', () => {
  withEnv({ ...R2_ENV, MEDIA_MAX_IMAGE_BYTES: '5000000', MEDIA_MAX_IMAGE_MB: '12.5', MEDIA_QUOTA_TEAM_GB: '25', MEDIA_GLOBAL_BUDGET_GB: '0.5' }, () => {
    const c = mediaConfig();
    assert.equal(c.maxImageBytes, 12_500_000);
    assert.equal(c.quotas.team, 25_000_000_000);
    assert.equal(c.globalBudget, 500_000_000);
    assert.equal(c.quotas.solo, 1_000_000_000);
  });
  withEnv({ ...R2_ENV, MEDIA_QUOTA_SOLO_GB: 'lots' }, () => assert.ok(mediaConfig().problems.some((p) => p.startsWith('MEDIA_QUOTA_SOLO_BYTES'))));
});

test('App settings: R2 fields map to the media config, the secret key is stored encrypted', () => {
  const settings = require('../src/services/app-settings');
  const row = { mediaUploadEnabled: true, mediaStorageProvider: 'r2', r2AccountId: 'a'.repeat(32), r2AccessKeyId: 'AK', r2MediaBucket: 'plannity-media-prod', r2SecretAccessKey: 'super-secret' };
  settings.sealSecrets(row);
  assert.notEqual(row.r2SecretAccessKey, 'super-secret');
  assert.match(row.r2SecretAccessKey, /^v1\./);
  const env = settings.toEnv(row, {});
  assert.equal(env.R2_SECRET_ACCESS_KEY, 'super-secret');
  assert.equal(env.MEDIA_UPLOAD_ENABLED, 'true');
  withEnv({ NODE_ENV: 'test', R2_ENDPOINT: undefined, R2_QUARANTINE_BUCKET: undefined, ...Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) }, () => {
    const c = mediaConfig();
    assert.deepEqual(c.problems, []);
    assert.equal(c.canUpload, true);
    assert.equal(c.r2.endpoint, `https://${'a'.repeat(32)}.r2.cloudflarestorage.com`);
  });
});
