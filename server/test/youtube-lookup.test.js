'use strict';

/** Live YouTube lookup service (creator discovery v2). Provider traffic is mocked. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createYouTubeLookup, LookupError } = require('../src/creator-sources/youtube-lookup');
const { MAP } = require('../src/services/app-settings');

const CH = 'UC' + 'a'.repeat(22);
const CH2 = 'UC' + 'b'.repeat(22);
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: () => null } });
function fake(handler) {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url: new URL(url), opts }); return handler(new URL(url)); };
  f.calls = calls;
  return f;
}
const okYouTube = () => fake((u) => (u.pathname.endsWith('/search')
  ? res(200, { items: [{ id: { channelId: CH2 } }, { id: { channelId: CH } }], nextPageToken: 'NEXT1' })
  : res(200, { items: [
    { id: CH, snippet: { title: 'ช่างเชื่อม', customUrl: '@weld', description: 'bio', thumbnails: {} }, statistics: { subscriberCount: '12300', videoCount: '40', viewCount: '900000', likeCount: '5' } },
    { id: CH2, snippet: { title: 'Hidden' }, statistics: { hiddenSubscriberCount: true, videoCount: '3', viewCount: '10' } },
  ] })));
const ENV_ON = { CREATOR_YOUTUBE_LOOKUP_ENABLED: 'true', YOUTUBE_API_KEY: 'secret-key' };
const at = (iso) => () => new Date(iso);

test('app settings expose the YouTube key (as a secret) and switches', () => {
  assert.equal(MAP.youtubeApiKey, 'YOUTUBE_API_KEY');
  assert.equal(MAP.creatorYoutubeLookupEnabled, 'CREATOR_YOUTUBE_LOOKUP_ENABLED');
  assert.equal(MAP.creatorYoutubeSearchBudgetPerDay, 'CREATOR_YOUTUBE_SEARCH_BUDGET_PER_DAY');
  const schema = require('../src/api/app-setting/content-types/app-setting/schema.json');
  assert.equal(schema.attributes.youtubeApiKey.private, true);
});

test('off unless both the switch and the key are set', async () => {
  for (const env of [{}, { CREATOR_YOUTUBE_LOOKUP_ENABLED: 'true' }, { YOUTUBE_API_KEY: 'k' }, { CREATOR_YOUTUBE_LOOKUP_ENABLED: 'false', YOUTUBE_API_KEY: 'k' }]) {
    const f = okYouTube();
    const yt = createYouTubeLookup({ env, fetchImpl: f });
    assert.equal(yt.enabled(), false);
    await assert.rejects(yt.search(1, { q: 'welding' }), { code: 'MODULE_UNAVAILABLE' });
    assert.equal(f.calls.length, 0);
  }
});

test('returns external YouTube items in YouTube order, raw stats only, hidden count null', async () => {
  const f = okYouTube();
  const yt = createYouTubeLookup({ env: ENV_ON, fetchImpl: f, now: at('2026-12-17T03:00:00Z') });
  const r = await yt.search(1, { q: 'ช่างเชื่อม' });
  assert.deepEqual(r.items.map((i) => i.id), [CH2, CH], 'kept YouTube order');
  const [hidden, weld] = r.items;
  assert.equal(weld.kind, 'external');
  assert.equal(weld.source, 'youtube');
  assert.equal(weld.subscriberCount, 12300);
  assert.equal(weld.url, `https://www.youtube.com/channel/${CH}`);
  assert.equal(hidden.subscriberCount, null);
  assert.equal(hidden.hiddenSubscriberCount, true);
  for (const k of ['engagementRate', 'likeCount', 'description', 'thumbnails', 'avatarUrl']) assert.ok(!(k in weld), k);
  assert.equal(r.nextCursor, 'NEXT1');
  const search = f.calls[0].url;
  assert.equal(search.searchParams.get('type'), 'channel');
  assert.equal(search.searchParams.get('regionCode'), 'TH');
  assert.equal(search.searchParams.get('relevanceLanguage'), 'th');
  assert.ok(f.calls.every((c) => !c.url.toString().includes('secret-key')));
  assert.equal(f.calls[0].opts.headers['X-Goog-Api-Key'], 'secret-key');
});

test('validates the query and cursor before any call', async () => {
  const f = okYouTube();
  const yt = createYouTubeLookup({ env: ENV_ON, fetchImpl: f });
  await assert.rejects(yt.search(1, { q: 'a' }), { code: 'INVALID_INPUT' });
  await assert.rejects(yt.search(1, { q: 'x'.repeat(81) }), { code: 'INVALID_INPUT' });
  await assert.rejects(yt.search(1, { q: 'welding', cursor: '../etc' }), { code: 'INVALID_INPUT' });
  assert.equal(f.calls.length, 0);
});

test('cache answers repeats without spending quota; daily budget resets on the Pacific day', async () => {
  const f = okYouTube();
  let now = new Date('2026-12-17T03:00:00Z');
  const yt = createYouTubeLookup({ env: { ...ENV_ON, CREATOR_YOUTUBE_SEARCH_BUDGET_PER_DAY: '2' }, fetchImpl: f, now: () => now });
  await yt.search(1, { q: 'welding' });
  const again = await yt.search(2, { q: '  WELDING ' });
  assert.equal(again.cached, true);
  assert.equal(f.calls.filter((c) => c.url.pathname.endsWith('/search')).length, 1);
  await yt.search(1, { q: 'farm' });
  await assert.rejects(yt.search(1, { q: 'cafe' }), { code: 'YOUTUBE_QUOTA', status: 503 });
  now = new Date('2026-12-18T09:00:00Z'); // next Pacific day (01:00 PST)
  assert.equal(yt.searchesLeft(), 2);
});

test('per-user hourly cap', async () => {
  const yt = createYouTubeLookup({ env: { ...ENV_ON, CREATOR_YOUTUBE_SEARCHES_PER_USER_PER_HOUR: '2' }, fetchImpl: okYouTube() });
  await yt.search(7, { q: 'one' });
  await yt.search(7, { q: 'two' });
  await assert.rejects(yt.search(7, { q: 'three' }), { code: 'RATE_LIMITED', status: 429 });
  await yt.search(8, { q: 'three' }); // other people unaffected
});

test('provider errors become honest messages; quota error stops further calls today', async () => {
  const quota = fake(() => res(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }));
  const yt = createYouTubeLookup({ env: ENV_ON, fetchImpl: quota });
  await assert.rejects(yt.search(1, { q: 'welding' }), { code: 'YOUTUBE_QUOTA' });
  await assert.rejects(yt.search(1, { q: 'farm' }), { code: 'YOUTUBE_QUOTA' });
  assert.equal(quota.calls.length, 1);
  const badKey = createYouTubeLookup({ env: ENV_ON, fetchImpl: fake(() => res(400, { error: { errors: [{ reason: 'keyInvalid' }] } })) });
  await assert.rejects(badKey.search(1, { q: 'welding' }), { code: 'YOUTUBE_NOT_CONFIGURED' });
  const down = createYouTubeLookup({ env: ENV_ON, fetchImpl: fake(() => res(503, {})) });
  await assert.rejects(down.search(1, { q: 'welding' }), (e) => e instanceof LookupError && e.code === 'YOUTUBE_UNAVAILABLE');
});
