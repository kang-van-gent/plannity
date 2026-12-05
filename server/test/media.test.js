'use strict';
// Media storage foundation (plannity-context-backblaze-b2.md §14 — unit level).
// The upload/quota/cleanup flow against a real Strapi is covered by the
// integration run described in docs; B2 itself by test/b2.integration.test.js.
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
const { createB2Storage } = require('../src/services/media/providers/backblaze');
const { createLocalStorage, makeToken, readToken } = require('../src/services/media/providers/local');
const jobs = require('../src/services/media/jobs');
const { writeOnce } = require('../src/services/media/uploads');
const { MediaError } = require('../src/services/media/errors');

function withEnv(env, fn) {
  const saved = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try { return fn(); } finally { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } }
}

const B2_ENV = {
  MEDIA_STORAGE_PROVIDER: 'backblaze', S3_ENDPOINT: 'https://s3.us-west-004.backblazeb2.com', S3_REGION: 'us-west-004',
  S3_MEDIA_BUCKET: 'plannity-media-test1', S3_QUARANTINE_BUCKET: 'plannity-quarantine-test1',
  S3_MEDIA_ACCESS_KEY_ID: 'MEDIAKEY', S3_MEDIA_SECRET_ACCESS_KEY: 'ms', S3_QUARANTINE_ACCESS_KEY_ID: 'QUARKEY', S3_QUARANTINE_SECRET_ACCESS_KEY: 'qs',
  S3_CONDITIONAL_WRITES: undefined, NODE_ENV: 'test', MEDIA_UPLOAD_ENABLED: 'true',
};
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

test('config: Backblaze B2 is the default and is validated; no silent fallback', () => {
  withEnv(B2_ENV, () => {
    const c = mediaConfig();
    assert.deepEqual(c.problems, []);
    assert.equal(c.provider, 'backblaze');
    assert.equal(c.canUpload, true);
    assert.equal(c.b2.conditionalWrites, false); // not relied on until proven on the account
    assert.equal(c.globalBudget, 9_000_000_000);
  });
  withEnv({ ...B2_ENV, MEDIA_STORAGE_PROVIDER: undefined }, () => assert.equal(mediaConfig().provider, 'backblaze'));
  withEnv({ ...B2_ENV, S3_QUARANTINE_SECRET_ACCESS_KEY: undefined }, () => {
    const c = mediaConfig();
    assert.equal(c.canUpload, false);
    assert.ok(c.problems.some((p) => p.includes('S3_QUARANTINE_SECRET_ACCESS_KEY')));
  });
  withEnv({ ...B2_ENV, S3_REGION: 'eu-central-003' }, () => assert.ok(mediaConfig().problems.some((p) => p.includes("must match the endpoint's region"))));
  withEnv({ ...B2_ENV, S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com' }, () => assert.ok(mediaConfig().problems.some((p) => p.startsWith('S3_ENDPOINT'))));
  withEnv({ ...B2_ENV, S3_QUARANTINE_BUCKET: 'plannity-media-test1' }, () => assert.ok(mediaConfig().problems.some((p) => p.includes('separate private bucket'))));
  withEnv({ ...B2_ENV, MEDIA_STORAGE_PROVIDER: 's3' }, () => assert.ok(mediaConfig().problems.some((p) => p.startsWith('MEDIA_STORAGE_PROVIDER must be'))));
  // R2 settings missing don't block B2, but R2 can't be used for reads either.
  withEnv({ ...B2_ENV, R2_ACCOUNT_ID: undefined, R2_ACCESS_KEY_ID: undefined }, () => assert.ok(mediaConfig().providerProblems.r2.length > 0));
});

test('config: R2 settings validated, local refused in production, no silent fallback', () => {
  withEnv(R2_ENV, () => {
    const c = mediaConfig();
    assert.deepEqual(c.problems, []);
    assert.equal(c.r2.endpoint, 'https://acc123.r2.cloudflarestorage.com');
    assert.equal(c.r2.quarantineBucket, 'plannity-media-test');
    assert.equal(c.canUpload, true);
    assert.equal(quotaFor(c, 'team'), 5_000_000_000);
    assert.equal(quotaFor(c, 'studio'), 20_000_000_000);
    assert.equal(quotaFor(c, 'unknown'), 100_000_000);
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

test('images: JPEG/PNG/WebP verified from the real bytes, stored as JPEG, thumbnail made', async () => {
  for (const [fmt, mime] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
    const buf = await solid(1200, 800, fmt);
    const info = await inspectImage(buf, C, { expectedMime: mime });
    assert.equal(info.source.mime, mime);
    assert.deepEqual([info.source.width, info.source.height, info.source.bytes], [1200, 800, buf.length]);
    assert.equal(info.mime, 'image/jpeg'); // opaque → JPEG, whatever was uploaded
    assert.deepEqual([info.width, info.height, info.bytes], [1200, 800, info.body.length]);
    assert.equal((await sharp(info.body).metadata()).format, 'jpeg');
    assert.match(info.sha256, /^[0-9a-f]{64}$/);
    assert.notEqual(info.sha256, info.source.sha256);
    const t = await sharp(info.thumbnail).metadata();
    assert.deepEqual([t.format, t.width, t.height], ['webp', 480, 320]);
    assert.equal(t.exif, undefined);
  }
});

const noisy = (w, h, channels = 3) => sharp({ create: { width: w, height: h, channels, noise: { type: 'gaussian', mean: 128, sigma: 40 } } });

test('images: large uploads are stored at most 2048 px on the long side, much smaller, never enlarged', async () => {
  const big = await noisy(4000, 3000).png().toBuffer();
  const info = await inspectImage(big, C);
  assert.deepEqual([info.mime, info.width, info.height, info.optimized], ['image/jpeg', 2048, 1536, true]);
  const m = await sharp(info.body).metadata();
  assert.deepEqual([m.format, m.width, m.height], ['jpeg', 2048, 1536]);
  assert.ok(info.bytes < big.length / 5, `stored ${info.bytes} vs uploaded ${big.length}`);

  const small = await inspectImage(await noisy(300, 200).png().toBuffer(), C);
  assert.deepEqual([small.width, small.height], [300, 200]);

  const tuned = await inspectImage(big, { ...C, storeMaxSide: 1080, storeJpegQuality: 70 });
  assert.deepEqual([tuned.width, tuned.height], [1080, 810]);
});

test('images: real transparency stays PNG; an opaque alpha channel does not', async () => {
  const clear = await sharp({ create: { width: 3000, height: 1000, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } } }).png().toBuffer();
  const t = await inspectImage(clear, C);
  assert.deepEqual([t.mime, t.width, t.height], ['image/png', 2048, 683]);
  assert.equal((await sharp(t.body).metadata()).hasAlpha, true);

  const opaque = await sharp({ create: { width: 500, height: 500, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } }).png().toBuffer();
  assert.equal((await inspectImage(opaque, C)).mime, 'image/jpeg');
});

test('images: stored copy is upright and has no EXIF (GPS); a right-sized JPEG that cannot shrink is kept', async () => {
  const sideways = await noisy(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const up = await inspectImage(sideways, C);
  const m = await sharp(up.body).metadata();
  assert.deepEqual([m.width, m.height, m.orientation ?? 1, m.exif], [200, 400, 1, undefined]);

  const tight = await noisy(800, 600).jpeg({ quality: 40 }).toBuffer();
  const kept = await inspectImage(tight, C);
  assert.equal(kept.optimized, false);
  assert.equal(kept.body, tight);
  assert.equal(kept.sha256, kept.source.sha256);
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

/** A B2 storage whose S3 calls are answered by `answer(commandName, input)`; records every call. */
function fakeB2(answer, { conditionalWrites = false } = {}) {
  const s = createB2Storage({ b2: { endpoint: 'https://s3.us-west-004.backblazeb2.com', region: 'us-west-004', mediaBucket: 'm-bucket', quarantineBucket: 'q-bucket', mediaAccessKeyId: 'MEDIAKEY', mediaSecretAccessKey: 'ms', quarantineAccessKeyId: 'QUARKEY', quarantineSecretAccessKey: 'qs', conditionalWrites } });
  const calls = [];
  for (const b of [s.media, s.quarantine]) {
    b.client.send = async (cmd) => {
      const name = cmd.constructor.name.replace(/Command$/, '');
      calls.push({ bucket: b.name, name, input: cmd.input });
      return answer(name, cmd.input, calls);
    };
  }
  return { s, calls };
}

test('B2: upload URLs sign type and size with the quarantine key; no If-None-Match unless proven', async () => {
  const { s } = fakeB2(() => ({}));
  const up = await s.quarantine.signUpload({ key: 'tmp/1/b/s/source', contentType: 'image/jpeg', bytes: 4242, expiresIn: 300 });
  const url = new URL(up.url);
  assert.equal(url.host, 'q-bucket.s3.us-west-004.backblazeb2.com');
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host');
  assert.match(url.searchParams.get('X-Amz-Credential'), /^QUARKEY\/\d{8}\/us-west-004\/s3\/aws4_request$/);
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300');
  assert.ok(![...url.searchParams.keys()].some((k) => /checksum/i.test(k)));
  assert.deepEqual(up.headers, { 'Content-Type': 'image/jpeg' });
  const read = new URL(await s.media.signRead({ key: 'owners/1/x.jpg', expiresIn: 120 }));
  assert.match(read.searchParams.get('X-Amz-Credential'), /^MEDIAKEY\//); // each bucket its own restricted key

  const proven = fakeB2(() => ({}), { conditionalWrites: true }).s;
  const up2 = new URL((await proven.quarantine.signUpload({ key: 'k', contentType: 'image/png', bytes: 1, expiresIn: 60 })).url);
  assert.equal(up2.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host;if-none-match');
});

test('B2: delete removes every version and hide marker of exactly that key', async () => {
  let listed = 0;
  const { s, calls } = fakeB2((name, input) => {
    if (name === 'ListObjectVersions') {
      listed++;
      if (listed > 1) return { Versions: [], DeleteMarkers: [] }; // second look: all gone
      return {
        Versions: [{ Key: 'owners/1/a.jpg', VersionId: 'v2' }, { Key: 'owners/1/a.jpg', VersionId: 'v1' }, { Key: 'owners/1/a.jpg.bak', VersionId: 'x' }],
        DeleteMarkers: [{ Key: 'owners/1/a.jpg', VersionId: 'm1' }],
      };
    }
    if (name === 'DeleteObject') return {};
    throw new Error(`unexpected ${name}`);
  });
  await s.media.delete('owners/1/a.jpg');
  const deleted = calls.filter((c) => c.name === 'DeleteObject').map((c) => c.input);
  assert.deepEqual(deleted.map((d) => d.VersionId).sort(), ['m1', 'v1', 'v2']);
  assert.ok(deleted.every((d) => d.Key === 'owners/1/a.jpg' && d.Bucket === 'm-bucket'));
});

test('B2: without conditional writes an existing key is never overwritten; reads pin the checked version', async () => {
  const objects = new Map([['owners/1/taken.jpg', { ETag: '"e0"', VersionId: 'v0' }]]);
  const { s, calls } = fakeB2((name, input) => {
    if (name === 'HeadObject') {
      const o = objects.get(input.Key);
      if (!o) throw Object.assign(new Error('NotFound'), { name: 'NotFound', $metadata: { httpStatusCode: 404 } });
      return { ContentLength: 3, ...o, Metadata: {} };
    }
    if (name === 'PutObject') { objects.set(input.Key, { ETag: '"e1"', VersionId: 'v1' }); return { ETag: '"e1"', VersionId: 'v1' }; }
    if (name === 'GetObject') return { ETag: '"e0"', VersionId: input.VersionId, Body: (async function* () { yield Buffer.from('abc'); })() };
    throw new Error(`unexpected ${name}`);
  });
  assert.deepEqual(await s.media.putImmutable({ key: 'owners/1/taken.jpg', body: Buffer.from('new'), contentType: 'image/jpeg' }), { conflict: true });
  assert.equal(calls.filter((c) => c.name === 'PutObject').length, 0);
  const w = await s.media.putImmutable({ key: 'owners/1/free.jpg', body: Buffer.from('new'), contentType: 'image/jpeg', metadata: { sha256: 'x' } });
  assert.deepEqual(w, { etag: '"e1"', versionId: 'v1', conflict: false });
  assert.equal(calls.find((c) => c.name === 'PutObject').input.IfNoneMatch, undefined);

  const h = await s.quarantine.head('owners/1/taken.jpg');
  assert.equal(h.versionId, 'v0');
  const r = await s.quarantine.readBuffer('owners/1/taken.jpg', { maxBytes: 3, versionId: h.versionId, ifMatch: h.etag });
  assert.equal(r.buffer.toString(), 'abc');
  assert.equal(calls.find((c) => c.name === 'GetObject').input.VersionId, 'v0');
  assert.deepEqual(await s.quarantine.readBuffer('owners/1/taken.jpg', { ifMatch: '"other"' }), { changed: true }); // provider ignored If-Match: still caught
});

test('storage registry: existing objects are read from the provider and bucket they were stored in', () => {
  const { bucketFor, storageFor, setStorageForTests } = require('../src/services/media/providers');
  withEnv({ ...B2_ENV, R2_ACCOUNT_ID: undefined, R2_ACCESS_KEY_ID: undefined, R2_SECRET_ACCESS_KEY: undefined, R2_MEDIA_BUCKET: undefined }, () => {
    setStorageForTests(null);
    assert.equal(bucketFor(null, 'backblaze', 'plannity-media-test1').name, 'plannity-media-test1');
    assert.equal(bucketFor(null, 'backblaze', 'plannity-quarantine-test1').name, 'plannity-quarantine-test1');
    const unavailable = (e) => e instanceof MediaError && e.code === 'STORAGE_UNAVAILABLE';
    assert.throws(() => bucketFor(null, 'backblaze', 'some-other-bucket'), unavailable);
    assert.equal(bucketFor(null, 'backblaze', 'some-other-bucket', { optional: true }), null);
    assert.throws(() => storageFor(null, 'r2'), unavailable); // R2 not configured: no guessing
    assert.throws(() => storageFor(null, 'ftp'), unavailable);
  });
  setStorageForTests(null);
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
  assert.deepEqual(await writeOnce(bucket, { key: 'k', body, contentType: 'image/jpeg', sha256: 'aaa', sourceSha256: 'src1' }), { etag: '"e1"', bytes: 8, sha256: 'aaa' });
  assert.deepEqual(await writeOnce(bucket, { key: 'k', body, contentType: 'image/jpeg', sha256: 'aaa', sourceSha256: 'src1' }), { etag: '"e1"', bytes: 8, sha256: 'aaa' }); // crash + retry
  // Retry after an encoder change: other bytes, same upload → the stored copy is accepted and described as stored.
  assert.deepEqual(await writeOnce(bucket, { key: 'k', body: Buffer.from('re-encoded'), contentType: 'image/jpeg', sha256: 'ccc', sourceSha256: 'src1' }), { etag: '"e1"', bytes: 8, sha256: 'aaa' });
  assert.equal(await writeOnce(bucket, { key: 'k', body: Buffer.from('other'), contentType: 'image/jpeg', sha256: 'bbb', sourceSha256: 'src2' }), null); // conflicting
  assert.equal(await writeOnce(bucket, { key: 'k', body: Buffer.from('other'), contentType: 'image/jpeg', sha256: 'bbb' }), null);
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
    assert.equal(c.quotas.solo, 100_000_000);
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

test('App settings: Backblaze fields map to the media config, both application keys stored encrypted', () => {
  const settings = require('../src/services/app-settings');
  const row = {
    mediaUploadEnabled: true, mediaStorageProvider: 'backblaze', s3Endpoint: 'https://s3.us-west-004.backblazeb2.com', s3Region: 'us-west-004',
    s3MediaBucket: 'plannity-media-prod-x1', s3QuarantineBucket: 'plannity-quarantine-prod-x1',
    s3MediaAccessKeyId: 'K1', s3MediaSecretAccessKey: 'media-secret', s3QuarantineAccessKeyId: 'K2', s3QuarantineSecretAccessKey: 'quarantine-secret',
  };
  settings.sealSecrets(row);
  assert.match(row.s3MediaSecretAccessKey, /^v1\./);
  assert.match(row.s3QuarantineSecretAccessKey, /^v1\./);
  const env = settings.toEnv(row, {});
  assert.equal(env.S3_MEDIA_SECRET_ACCESS_KEY, 'media-secret');
  assert.equal(env.S3_QUARANTINE_SECRET_ACCESS_KEY, 'quarantine-secret');
  withEnv({ NODE_ENV: 'test', S3_CONDITIONAL_WRITES: undefined, ...Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined)) }, () => {
    const c = mediaConfig();
    assert.deepEqual(c.problems, []);
    assert.equal(c.canUpload, true);
    assert.equal(c.b2.quarantineAccessKeyId, 'K2');
  });
});

test('folders: names cleaned, same-name check ignores case, cycles and depth detected', () => {
  const folders = require('../src/services/media/folders');
  assert.equal(folders.cleanName('  สินค้า /  ใหม่\n '), 'สินค้า ใหม่');
  assert.throws(() => folders.cleanName(' / '), (e) => e.code === 'INVALID_INPUT');
  assert.equal(folders.siblingKey('b1', null, 'Menu'), folders.siblingKey('b1', null, 'MENU'));
  assert.notEqual(folders.siblingKey('b1', null, 'Menu'), folders.siblingKey('b1', 'f1', 'Menu'));

  // a > b > c ; d at top level
  const rows = [{ uuid: 'a', parentUuid: null }, { uuid: 'b', parentUuid: 'a' }, { uuid: 'c', parentUuid: 'b' }, { uuid: 'd', parentUuid: null }];
  const byId = new Map(rows.map((r) => [r.uuid, r]));
  assert.equal(folders.pathInfo(byId, 'c').depth, 3);
  assert.equal(folders.pathInfo(byId, 'c', 'a').hit, true); // moving a into c would be a cycle
  assert.equal(folders.pathInfo(byId, 'd', 'a').hit, false);
  assert.deepEqual(folders.subtreeOf(rows, 'a').sort(), ['a', 'b', 'c']);
  const looped = new Map([['x', { uuid: 'x', parentUuid: 'y' }], ['y', { uuid: 'y', parentUuid: 'x' }]]);
  assert.equal(folders.pathInfo(looped, 'x').depth, Infinity);

  const siblings = [{ uuid: 's1', siblingKey: folders.siblingKey('b1', null, 'Photos') }, { uuid: 's2', siblingKey: folders.siblingKey('b1', null, 'Photos (2)') }];
  assert.equal(folders.freeName(siblings, 'b1', null, 'Photos', 'x').name, 'Photos (3)');
  assert.equal(folders.freeName(siblings, 'b1', null, 'Logos', 'x').name, 'Logos');
});

test('quota policy: plan + grants, levels and available space (§4, §12)', () => {
  const capacity = require('../src/services/media/capacity');
  const c = { ownerWarnPercent: 80, ownerCriticalPercent: 95 };
  // Team uses 3.2 GB across three brands → 1.8 GB left before reservations.
  const team = capacity.summarize({ limitBytes: 5_000_000_000, usedBytes: 2_100_000_000 + 800_000_000 + 300_000_000, reservedBytes: 0 }, c);
  assert.equal(team.availableBytes, 1_800_000_000);
  assert.equal(team.level, 'ok');
  // Solo at 99 MB: a 2 MB upload (+ thumbnail budget) doesn't fit.
  const solo = capacity.summarize({ limitBytes: 100_000_000, usedBytes: 99_000_000, reservedBytes: 0 }, c);
  assert.ok(2_000_000 + 256_000 > solo.availableBytes);
  assert.equal(solo.level, 'critical');
  // Reservations count; over the limit after a downgrade → full, with how much to free.
  assert.equal(capacity.summarize({ limitBytes: 100, usedBytes: 70, reservedBytes: 15 }, c).level, 'warning');
  const over = capacity.summarize({ limitBytes: 100_000_000, usedBytes: 140_000_000, reservedBytes: 0 }, c);
  assert.deepEqual([over.overLimit, over.overByBytes, over.availableBytes, over.level], [true, 40_000_000, 0, 'full']);
});

test('platform guard: modes, free-tier cap and alert hysteresis (§7)', () => {
  const { globalCap, globalThresholds } = require('../src/services/media/config');
  const { nextLevel } = require('../src/services/media/monitor');
  assert.equal(globalCap({ globalMode: 'beta_free_guard', globalBudget: 50_000_000_000 }), 9_000_000_000); // free 10 GB minus 1 GB headroom
  assert.equal(globalCap({ globalMode: 'beta_free_guard', globalBudget: 5_000_000_000 }), 5_000_000_000);
  assert.equal(globalCap({ globalMode: 'paid_capacity', globalBudget: 50_000_000_000 }), 50_000_000_000);
  assert.equal(globalCap({ globalMode: 'uploads_paused', globalBudget: 50_000_000_000 }), null);
  withEnv({ ...R2_ENV, MEDIA_GLOBAL_MODE: 'paid_capacity', MEDIA_GLOBAL_BUDGET_BYTES: undefined, MEDIA_GLOBAL_BUDGET_GB: undefined }, () => {
    assert.ok(mediaConfig().problems.some((p) => p.includes('paid_capacity needs an explicit global cap')));
  });
  // Beta alerts at 7 GB and 8.5 GB of the 9 GB cap; paid capacity uses percentages.
  const t = { globalWarnBytes: 7_000_000_000, globalCriticalBytes: 8_500_000_000, globalWarnPercent: 70, globalCriticalPercent: 90 };
  assert.deepEqual(globalThresholds({ ...t, globalMode: 'beta_free_guard', globalBudget: 9_000_000_000 }), { warnPercent: 77.8, criticalPercent: 94.4 });
  assert.deepEqual(globalThresholds({ ...t, globalMode: 'beta_free_guard', globalBudget: 5_000_000_000 }), { warnPercent: 70, criticalPercent: 90 }); // sizes above a lowered cap
  assert.deepEqual(globalThresholds({ ...t, globalMode: 'paid_capacity', globalBudget: 50_000_000_000 }), { warnPercent: 70, criticalPercent: 90 });
  const c = { warnPercent: 70, criticalPercent: 90 };
  assert.equal(nextLevel('ok', 'warning', 72, c), 'warning'); // rises at once
  assert.equal(nextLevel('warning', 'ok', 68, c), 'warning'); // 68% is within 5 points: stays
  assert.equal(nextLevel('warning', 'ok', 64, c), 'ok'); // clearly below: back to ok
  assert.equal(nextLevel('critical', 'warning', 87, c), 'critical');
});

test('storage packs: priced from server config, only when enabled (§2)', () => {
  const P = require('../src/utils/pricing');
  withEnv({ MEDIA_STORAGE_ADDONS_ENABLED: undefined }, () => assert.equal(P.orderAmount({ kind: 'storage_addon', storagePack: '5gb' }), null));
  withEnv({ MEDIA_STORAGE_ADDONS_ENABLED: 'true', MEDIA_STORAGE_ADDON_PACKS: undefined }, () => {
    assert.equal(P.orderAmount({ kind: 'storage_addon', storagePack: '1gb' }), 1900);
    assert.equal(P.orderAmount({ kind: 'storage_addon', storagePack: '50gb' }), 19900);
    assert.equal(P.orderAmount({ kind: 'storage_addon', storagePack: '2tb' }), null);
  });
  withEnv({ MEDIA_STORAGE_ADDONS_ENABLED: 'true', MEDIA_STORAGE_ADDON_PACKS: '3gb:3000000000:2900' }, () => assert.equal(P.orderAmount({ kind: 'storage_addon', storagePack: '3gb' }), 2900));
});

test('storage control: changing mode/cap/upload switch is detected for the audit log', () => {
  const { changesOf } = require('../src/services/media/control');
  const before = { mediaGlobalMode: 'beta_free_guard', mediaGlobalBudgetGb: '10', mediaUploadEnabled: true, mailEnabled: true };
  assert.deepEqual(changesOf(before, { mediaGlobalMode: 'beta_free_guard', mediaGlobalBudgetGb: 10, mediaUploadEnabled: true, mailEnabled: false }), []);
  assert.deepEqual(changesOf(before, { mediaGlobalMode: 'paid_capacity', mediaGlobalBudgetGb: '50.0' }), [
    { field: 'mediaGlobalMode', from: 'beta_free_guard', to: 'paid_capacity' },
    { field: 'mediaGlobalBudgetGb', from: '10', to: '50' },
  ]);
});
