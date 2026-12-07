'use strict';
// External media links & media references (plannity-hybrid-media-spec.md §6, §11, §14) — unit level.
const test = require('node:test');
const assert = require('node:assert/strict');

const { checkExternalUrl, redactUrl, userMetadata, parseHostList } = require('../src/utils/external-media');
const R = require('../src/utils/media-refs');
const { mediaConfig } = require('../src/services/media/config');
const { ALLOWED } = require('../src/services/media/image');

const ok = (url, opts) => { const r = checkExternalUrl(url, opts); assert.equal(r.ok, true, `${url} → ${r.reason}`); return r; };
const no = (url, code, reason, opts) => {
  const r = checkExternalUrl(url, opts);
  assert.equal(r.ok, false, `${url} should be refused`);
  if (code) assert.equal(r.code, code, url);
  if (reason) assert.equal(r.reason, reason, url);
};

test('links: Drive, Dropbox and published posts are accepted and classified', () => {
  const d = ok('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing');
  assert.equal(d.provider, 'google_drive');
  assert.equal(d.purpose, 'source_file');
  assert.equal(d.url, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing'); // query kept
  ok('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp');
  ok('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit');
  const db = ok('https://www.dropbox.com/scl/fi/abc123xyz/clip%20v1.mp4?rlkey=k3y&dl=0');
  assert.equal(db.provider, 'dropbox');
  assert.match(db.url, /rlkey=k3y/); // share key preserved
  ok('https://dropbox.com/s/abc123xyz/clip.mp4');
  assert.equal(ok('https://www.instagram.com/reel/Cxyz123abc/').purpose, 'published_post');
  assert.equal(ok('https://www.tiktok.com/@shop.th/video/7312345678901234567').provider, 'tiktok');
  ok('https://vm.tiktok.com/ZSabc123/');
  ok('https://www.youtube.com/shorts/abcDEF12345');
  ok('https://youtu.be/abcDEF12345');
  ok('https://www.facebook.com/reel/123456789012345');
  ok('https://www.facebook.com/myshop/posts/pfbid0abc123');
  // Fragment dropped, everything else as written.
  assert.equal(ok('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view#x').url, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view');
});

test('links: unsafe schemes, credentials, ports, IPs, localhost and malformed input are refused', () => {
  no('http://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', 'INVALID_EXTERNAL_URL', 'https_only');
  no('javascript:alert(1)', 'INVALID_EXTERNAL_URL', 'https_only');
  no('data:text/html,<script>alert(1)</script>', 'INVALID_EXTERNAL_URL', 'https_only');
  no('file:///etc/passwd', 'INVALID_EXTERNAL_URL', 'https_only');
  no('ftp://drive.google.com/file/d/1AbCdEfGhIjKlMnOp', 'INVALID_EXTERNAL_URL', 'https_only');
  no('https://user:pass@drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', 'INVALID_EXTERNAL_URL', 'credentials');
  no('https://drive.google.com@evil.example/file/d/1AbCdEfGhIjKlMnOp', 'INVALID_EXTERNAL_URL', 'credentials'); // the real host is evil.example
  no('https://drive.google.com:8443/file/d/1AbCdEfGhIjKlMnOp/view', 'INVALID_EXTERNAL_URL', 'port');
  no('https://127.0.0.1/file/d/1AbCdEfGhIjKlMnOp', 'INVALID_EXTERNAL_URL', 'host');
  no('https://169.254.169.254/latest/meta-data/', 'INVALID_EXTERNAL_URL', 'host');
  no('https://[::1]/x', 'INVALID_EXTERNAL_URL', 'host');
  no('https://localhost/file/d/1AbCdEfGhIjKlMnOp', 'INVALID_EXTERNAL_URL', 'host');
  no('https://0x7f000001/', 'INVALID_EXTERNAL_URL', 'host'); // WHATWG turns this into 127.0.0.1
  no('drive.google.com/file/d/1AbCdEfGhIjKlMnOp', 'INVALID_EXTERNAL_URL', 'malformed');
  no('https://drive.google.com/file/d/1Ab CdEf/view', 'INVALID_EXTERNAL_URL', 'malformed');
  no('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp\n/view', 'INVALID_EXTERNAL_URL', 'malformed');
  no('', 'INVALID_EXTERNAL_URL', 'required');
  no(null, 'INVALID_EXTERNAL_URL', 'required');
  no(`https://drive.google.com/file/d/${'a'.repeat(2100)}`, 'INVALID_EXTERNAL_URL', 'too_long');
});

test('links: lookalike and unknown hosts never pass (exact host match only)', () => {
  for (const host of ['drive.google.com.evil.example', 'evil-drive.google.com', 'drive-google.com', 'drive.google.co', 'googledrive.com',
    'dropbox.com.evil.example', 'www.dropbox.co', 'dropbox.evil.example', 'xn--drve-google-xyz.com', 'drive.google.com.', 'docs.google.com.evil.example']) {
    no(`https://${host}/file/d/1AbCdEfGhIjKlMnOp/view`, null);
  }
  // A Cyrillic "о" in google: the URL parser turns it into punycode, which isn't on the list.
  no('https://drive.gооgle.com/file/d/1AbCdEfGhIjKlMnOp/view', 'SOURCE_NOT_SUPPORTED', 'host');
  no('https://example.com/video.mp4', 'SOURCE_NOT_SUPPORTED', 'host');
  no('https://storage.googleapis.com/bucket/clip.mp4', 'SOURCE_NOT_SUPPORTED', 'host');
});

test('links: folders and non-share pages are refused', () => {
  no('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp', 'SOURCE_NOT_SUPPORTED', 'folder');
  no('https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOp', 'SOURCE_NOT_SUPPORTED', 'folder');
  no('https://www.dropbox.com/scl/fo/abc123xyz/hash?rlkey=k', 'SOURCE_NOT_SUPPORTED', 'folder');
  no('https://www.dropbox.com/sh/abc123xyz/hash', 'SOURCE_NOT_SUPPORTED', 'folder');
  no('https://drive.google.com/', 'SOURCE_NOT_SUPPORTED', 'shape');
  no('https://www.dropbox.com/login', 'SOURCE_NOT_SUPPORTED', 'shape');
  no('https://www.instagram.com/someone/', 'SOURCE_NOT_SUPPORTED', 'shape');
  no('https://www.tiktok.com/@someone', 'SOURCE_NOT_SUPPORTED', 'shape');
});

test('links: the host allowlist is configurable (subset of the built-in providers)', () => {
  const allowedHosts = parseHostList('drive.google.com, www.dropbox.com');
  ok('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view', { allowedHosts });
  no('https://dropbox.com/s/abc123xyz/clip.mp4', 'SOURCE_NOT_SUPPORTED', 'host', { allowedHosts });
  no('https://www.instagram.com/reel/Cxyz123abc/', 'SOURCE_NOT_SUPPORTED', 'host', { allowedHosts });
  // A host without a known share shape can't be added through config.
  no('https://example.com/file/d/1AbCdEfGhIjKlMnOp', 'SOURCE_NOT_SUPPORTED', 'host', { allowedHosts: ['example.com'] });
});

test('links: logs only ever see scheme and host', () => {
  const r = redactUrl('https://www.dropbox.com/scl/fi/abc123/secret.mp4?rlkey=TOKEN');
  assert.equal(r, 'https://www.dropbox.com/…');
  assert.ok(!r.includes('TOKEN'));
  assert.equal(redactUrl('not a url'), '[invalid url]');
});

test('metadata: unknown stays unknown, reported values are checked', () => {
  assert.deepEqual(userMetadata({}), { errors: {}, width: null, height: null, durationMs: null, metadataOrigin: 'unknown' });
  const m = userMetadata({ width: 1080, height: 1920, durationSeconds: 30.5 });
  assert.deepEqual([m.width, m.height, m.durationMs, m.metadataOrigin], [1080, 1920, 30500, 'user_reported']);
  assert.equal(userMetadata({ width: 1080 }).errors.height, 'required');
  assert.equal(userMetadata({ width: -1, height: 5 }).errors.width, 'invalid');
  assert.equal(userMetadata({ durationSeconds: 0 }).errors.durationSeconds, 'invalid');
  assert.equal(userMetadata({ durationSeconds: 'abc' }).errors.durationSeconds, 'invalid');
});

test('config: links on by default, native video off whatever the flag says, limits bounded', () => {
  const saved = { ...process.env };
  try {
    delete process.env.MEDIA_EXTERNAL_LINKS_ENABLED;
    process.env.MEDIA_NATIVE_VIDEO_ENABLED = 'true';
    process.env.MEDIA_EXTERNAL_CREATE_DAILY_LIMIT = '-5';
    const c = mediaConfig();
    assert.equal(c.externalLinksEnabled, true);
    assert.equal(c.nativeVideoRequested, true);
    assert.equal(c.nativeVideoEnabled, false);
    assert.equal(c.externalDailyLimit, 100);
    assert.equal(c.maxRefsPerDestination, 10);
    // A bad link setting never takes native uploads down with it.
    assert.ok(!c.problems.some((p) => /EXTERNAL|REFS/.test(p)));
    process.env.MEDIA_EXTERNAL_LINKS_ENABLED = 'false';
    assert.equal(mediaConfig().externalLinksEnabled, false);
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  // The upload path takes images only: no video upload credentials can be issued.
  assert.ok(ALLOWED.every((m) => m.startsWith('image/')));
});

test('references: review per destination; a new revision never inherits approval', () => {
  assert.equal(R.reviewError('approve'), null);
  assert.equal(R.reviewError('request_changes', { note: '  ' }), 'note_required');
  assert.equal(R.reviewError('request_changes', { note: 'Shorter intro' }), null);
  assert.equal(R.reviewError('publish'), 'invalid_action');
  assert.equal(R.reviewError('approve', { note: 'x'.repeat(1001) }), 'too_long');
  assert.equal(R.reviewOf([]), 'none');
  assert.equal(R.reviewOf([{ reviewStatus: 'approved' }, { reviewStatus: 'pending' }]), 'pending');
  assert.equal(R.reviewOf([{ reviewStatus: 'approved' }, { reviewStatus: 'changes_requested' }]), 'changes_requested');
  assert.equal(R.reviewOf([{ reviewStatus: 'approved' }]), 'approved');
});

test('references: attach rules (same brand, editable platform, limit, no duplicates)', () => {
  const base = { destStatus: 'draft', count: 0, max: 10, alreadyThere: false, asset: { status: 'ready' }, version: { status: 'ready' }, sameBrand: true };
  assert.equal(R.attachError(base), null);
  assert.equal(R.attachError({ ...base, sameBrand: false }), 'not_found');
  for (const s of ['scheduled', 'publishing', 'published']) assert.equal(R.attachError({ ...base, destStatus: s }), 'destination_locked');
  assert.equal(R.attachError({ ...base, asset: { status: 'trashed' } }), 'not_ready');
  assert.equal(R.attachError({ ...base, alreadyThere: true }), 'duplicate');
  assert.equal(R.attachError({ ...base, count: 10 }), 'too_many');
});

test('readiness: review, manual and API kept apart; external links never API-ready', () => {
  const draft = { status: 'draft', mode: 'manual' };
  assert.deepEqual(R.readiness([], draft), { review: 'none', manual: 'ready', api: 'none', publication: { status: 'draft', verification: null, url: null } });
  const ext = [{ reviewStatus: 'approved', source: 'external' }];
  const r = R.readiness(ext, draft);
  assert.equal(r.review, 'approved');
  assert.equal(r.manual, 'ready');
  assert.equal(r.api, 'external_unsupported');
  assert.equal(R.readiness([{ reviewStatus: 'pending', source: 'external' }], draft).manual, 'needs_review');
  assert.equal(R.readiness([{ reviewStatus: 'approved', source: 'native' }], draft).api, 'library_unsupported');
  // Publishing evidence: manual = reported by a person, auto = confirmed by the platform.
  assert.deepEqual(R.publicationOf({ status: 'published', mode: 'manual', externalPostUrl: 'https://www.tiktok.com/@a/video/1' }), { status: 'published', verification: 'user_reported', url: 'https://www.tiktok.com/@a/video/1' });
  assert.equal(R.publicationOf({ status: 'published', mode: 'auto' }).verification, 'api_confirmed');
  // Automatic posting is blocked whenever library media is attached; links on every platform.
  assert.equal(R.autoPublishBlock(ext), 'external_auto_publish_unsupported');
  assert.equal(R.autoPublishBlock([{ source: 'native' }]), 'library_media_manual_only');
  assert.equal(R.autoPublishBlock([]), null);
});

/* ---- Service: adding a link, against a small in-memory Strapi ------------------------ */

function fakeStrapi({ externalToday = 0, externalUserHour = 0 } = {}) {
  const assets = [];
  const versions = [];
  const activity = [];
  let seq = 0;
  const docs = (uid) => ({
    async create({ data }) {
      const row = { id: ++seq, documentId: `doc${seq}`, createdAt: new Date().toISOString(), ...data };
      if (uid === 'api::media.media-asset') assets.push(row);
      else if (uid === 'api::media.media-version') versions.push(row);
      else if (uid === 'api::activity-log.activity-log') activity.push(row);
      return row;
    },
    async findFirst({ filters }) {
      if (uid !== 'api::media.media-asset') return null;
      const a = assets.find((x) => x.uuid === filters.uuid);
      return a ? { ...a, brand: { documentId: a.brand }, uploadedBy: null, versions: versions.filter((v) => v.asset === a.documentId).map((v) => ({ ...v })) } : null;
    },
  });
  return {
    assets, versions, activity,
    documents: docs,
    log: { error() {}, warn() {}, info() {} },
    db: {
      transaction: async (fn) => fn({ trx: null }),
      query: (uid) => ({
        async count({ where }) {
          if (uid !== 'api::media.media-version') return 0;
          return where.uploadedBy ? externalUserHour : externalToday;
        },
        async findOne() { return null; },
      }),
    },
  };
}

function loadExternal() {
  // The brand's billing owner comes from entitlements; stub it before external.js captures it.
  const ent = require('../src/services/entitlements');
  ent.ownerOfBrand = async () => 7;
  delete require.cache[require.resolve('../src/services/media/external')];
  return require('../src/services/media/external');
}

const BRAND = { documentId: 'brandA', archivedAt: null };
const USER = { id: 3, name: 'Ploy' };

test('add link: stored as a link revision with no bytes and no object; no outbound request', async () => {
  const external = loadExternal();
  const strapi = fakeStrapi();
  const realFetch = global.fetch;
  let fetched = 0;
  global.fetch = async () => { fetched++; throw new Error('no network'); };
  try {
    const a = await external.create(strapi, { user: USER, brand: BRAND, input: {
      title: 'Product review V1', url: 'https://drive.google.com/file/d/EXAMPLE123456/view', purpose: 'SOURCE_FILE', mediaKind: 'VIDEO',
      platformTags: ['tiktok', 'instagram'], skuIds: [], folderId: null,
    } });
    assert.equal(fetched, 0);
    assert.equal(a.source, 'external');
    assert.equal(a.kind, 'video');
    assert.equal(a.bytes, null); // unknown, never guessed
    assert.equal(a.externalProvider, 'google_drive');
    assert.equal(a.revisionNumber, 1);
    assert.equal(a.metadataOrigin, 'unknown');
    const v = strapi.versions[0];
    assert.equal(v.bytes, '0');
    assert.equal(v.objectKey, undefined);
    assert.equal(v.revisionKey, `${a.id}:1`);
    assert.equal(strapi.assets[0].ownerId, 7); // billing owner from the server, not the client
    // The activity log never contains the link.
    assert.ok(!JSON.stringify(strapi.activity).includes('EXAMPLE123456'));
  } finally { global.fetch = realFetch; }
});

test('add link: bad link, wrong purpose, products and limits are refused before anything is written', async () => {
  const external = loadExternal();
  const input = { title: 'Clip', url: 'https://drive.google.com/file/d/EXAMPLE123456/view' };
  const err = async (strapi, extra, code) => {
    await assert.rejects(external.create(strapi, { user: USER, brand: BRAND, input: { ...input, ...extra } }), (e) => e.code === code);
    assert.equal(strapi.assets.length, 0);
  };
  await err(fakeStrapi(), { url: 'https://drive.google.com.evil.example/file/d/EXAMPLE123456/view' }, 'SOURCE_NOT_SUPPORTED');
  await err(fakeStrapi(), { url: 'http://drive.google.com/file/d/EXAMPLE123456/view' }, 'INVALID_EXTERNAL_URL');
  await err(fakeStrapi(), { purpose: 'published_post' }, 'SOURCE_NOT_SUPPORTED');
  await err(fakeStrapi(), { skuIds: ['sku1'] }, 'INVALID_INPUT');
  await err(fakeStrapi(), { title: '   ' }, 'INVALID_INPUT');
  await err(fakeStrapi(), { evil: true }, 'INVALID_INPUT');
  await err(fakeStrapi(), { mediaKind: 'archive' }, 'INVALID_INPUT');
  await err(fakeStrapi({ externalToday: 100 }), {}, 'RATE_LIMITED');
  await err(fakeStrapi({ externalUserHour: 30 }), {}, 'RATE_LIMITED');
  await assert.rejects(external.create(fakeStrapi(), { user: USER, brand: { ...BRAND, archivedAt: '2026-01-01' }, input }), (e) => e.code === 'FORBIDDEN');
  const saved = process.env.MEDIA_EXTERNAL_LINKS_ENABLED;
  process.env.MEDIA_EXTERNAL_LINKS_ENABLED = 'false';
  try { await err(fakeStrapi(), {}, 'EXTERNAL_LINKS_DISABLED'); } finally {
    if (saved === undefined) delete process.env.MEDIA_EXTERNAL_LINKS_ENABLED; else process.env.MEDIA_EXTERNAL_LINKS_ENABLED = saved;
  }
});
