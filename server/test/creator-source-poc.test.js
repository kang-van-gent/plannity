'use strict';

/**
 * Contract tests for the creator data-source PoC (spec v2 §3, §4, §6). All provider traffic is
 * MOCKED: these tests prove the adapter/gate/import contracts, not live provider behaviour.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { gate, project } = require('../src/creator-sources/policy');
const { canonicalize } = require('../src/creator-sources/urls');
const C = require('../src/creator-sources/csv');
const { createClient } = require('../src/creator-sources/http');
const { createYouTubeAdapter } = require('../src/creator-sources/youtube');
const { youtubePlan } = require('../scripts/creator-source-poc/lib/cost');
const registry = require('../scripts/creator-source-poc/sources.json');

const NOW = new Date('2026-12-17T00:00:00Z');
const yt = registry.sources.find((s) => s.id === 'youtube-data-api-v3');
const approved = (s, purposes, extra = {}) => ({ ...s, approval_status: 'APPROVED', approved_by: 'founder', reviewed_at: '2026-12-01', expires_at: '2027-06-01', approved_purposes: purposes, ...extra });
const CH = 'UC' + 'a'.repeat(22);
const CH2 = 'UC' + 'b'.repeat(22);

// ---------------------------------------------------------------- policy gate
test('every shipped source fails closed for every operation', () => {
  for (const s of registry.sources) for (const op of ['search', 'lookup', 'store', 'display', 'refresh', 'combine', 'import']) assert.equal(gate(s, op, NOW).ok, false, `${s.id}/${op}`);
});

test('gate: approval needs recorder, expiry, the exact purpose and a mode that allows it', () => {
  const s = approved(yt, ['search', 'lookup']);
  assert.equal(gate(s, 'search', NOW).ok, true);
  assert.equal(gate(s, 'store', NOW).reason, 'operation_outside_mode'); // live_lookup_only never stores
  assert.equal(gate(s, 'display', NOW).reason, 'operation_not_approved');
  assert.equal(gate({ ...s, expires_at: '2026-12-01' }, 'search', NOW).reason, 'approval_expired');
  assert.equal(gate({ ...s, expires_at: null }, 'search', NOW).reason, 'approval_without_expiry');
  assert.equal(gate({ ...s, approved_by: null }, 'search', NOW).reason, 'approval_unrecorded');
  assert.equal(gate({ ...s, mode: 'disabled' }, 'search', NOW).reason, 'source_disabled');
  assert.equal(gate({ ...s, mode: 'approved_cache', approved_purposes: ['combine'] }, 'combine', NOW).ok, false);
  assert.equal(gate(null, 'search', NOW).reason, 'unknown_source');
});

test('project keeps only allowlisted fields and nulls unknowns', () => {
  const out = project({ allowed_fields: ['a', 'b'] }, { a: 1, c: 'secret' });
  assert.deepEqual(out, { a: 1, b: null });
});

// ---------------------------------------------------------------- URLs
test('URL variants of one channel share a namespace; tracking and case dropped', () => {
  const a = canonicalize(`https://www.youtube.com/channel/${CH}?si=abc&utm_source=x`);
  const b = canonicalize(`m.youtube.com/channel/${CH}/videos#top`);
  assert.equal(a.namespace, b.namespace);
  assert.equal(a.canonicalUrl, `https://www.youtube.com/channel/${CH}`);
  assert.equal(canonicalize('https://www.youtube.com/@WeldingTH').key, 'weldingth');
  assert.equal(canonicalize('https://www.youtube.com/@ช่างเชื่อม?si=1').key, 'ช่างเชื่อม');
  assert.equal(canonicalize(`https://www.youtube.com/@${encodeURIComponent('ช่างเชื่อม')}`).key, 'ช่างเชื่อม');
  assert.equal(canonicalize('https://www.tiktok.com/@Farm.Life_TH?lang=th').key, 'farm.life_th');
  assert.equal(canonicalize('https://www.facebook.com/profile.php?id=1000123456789').kind, 'id');
});

test('unknown hosts, unsafe schemes, credentials, ports and non-account paths are rejected', () => {
  for (const [u, reason] of [
    ['javascript:alert(1)', 'scheme_not_allowed'],
    ['https://evil.example/@x', 'unknown_host'],
    ['https://youtube.com.evil.example/@x', 'unknown_host'],
    ['https://user:pw@www.youtube.com/@x', 'credentials_in_url'],
    ['https://www.youtube.com:8443/@x', 'port_not_allowed'],
    ['https://www.instagram.com/p/abc123', 'not_an_account_url'],
    ['https://www.youtube.com/watch?v=xyz', 'not_a_channel_url'],
    ['http://169.254.169.254/latest', 'unknown_host'],
  ]) assert.equal(canonicalize(u).reason, reason, u);
});

// ---------------------------------------------------------------- CSV intake
const HEAD = 'platform,account_url,provider_account_id,display_name,category_slugs,followers,observed_at,source_id,permission_ref';
const ctx = (extra = {}) => ({ sourceId: 'consented-csv', taxonomySlugs: new Set(['industrial', 'agriculture', 'construction']), existing: new Map(), existingNames: new Map(), now: NOW, maxAgeDays: 180, ...extra });
const row = (o = {}) => {
  const r = { platform: 'youtube', account_url: `https://www.youtube.com/channel/${CH}`, provider_account_id: CH, display_name: 'ช่างเชื่อมบ้านนา', category_slugs: 'industrial;construction', followers: '12300', observed_at: '2026-12-01', source_id: 'consented-csv', permission_ref: 'CONSENT-2026-001', ...o };
  return HEAD.split(',').map((k) => C.safeCell(r[k])).join(',');
};

test('a private contact column blocks the whole file', () => {
  const r = C.preview(`${HEAD},email\n${row()},a@b.c`, ctx());
  assert.equal(r.status, 'blocked');
  assert.equal(r.reason, 'private_contact_columns');
  assert.deepEqual(r.rows, []);
});

test('unknown columns are reported as skipped; Thai text preserved; BOM tolerated', () => {
  const r = C.preview(`﻿${HEAD},note\n${row()},x`, ctx());
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.skippedColumns, ['note']);
  assert.equal(r.rows[0].outcome, 'new');
  assert.equal(r.rows[0].record.displayName, 'ช่างเชื่อมบ้านนา');
  assert.deepEqual(r.rows[0].record.categorySlugs, ['industrial', 'construction']);
});

test('invalid rows are isolated; counts reconcile with row count', () => {
  const csv = [HEAD, row(), row({ account_url: 'https://evil.example/x', provider_account_id: '' }), row({ provider_account_id: CH2, account_url: `https://www.youtube.com/channel/${CH2}`, followers: '-5' }), row({ provider_account_id: '', account_url: 'https://www.tiktok.com/@farm', platform: 'tiktok', observed_at: '2027-01-01' }), row({ source_id: 'other' })].join('\n');
  const r = C.preview(csv, ctx());
  assert.equal(r.totals.rows, 5);
  assert.equal(r.totals.new, 1);
  assert.equal(r.totals.invalid, 4);
  const sum = ['new', 'update', 'possible_duplicate', 'invalid', 'blocked'].reduce((s, k) => s + r.totals[k], 0);
  assert.equal(sum, r.totals.rows);
  assert.ok(r.rows[3].errors.includes('observed_at:future'));
  assert.ok(r.rows[4].errors.includes('source_id'));
});

test('same stable ID via different URL forms is a duplicate inside one file', () => {
  const r = C.preview([HEAD, row(), row({ account_url: `https://m.youtube.com/channel/${CH}?si=1` })].join('\n'), ctx());
  assert.equal(r.totals.new, 1);
  assert.match(r.rows[1].errors[0], /^duplicate_in_file:line_2$/);
});

test('re-importing a known stable ID updates; a renamed handle with the same ID still updates by ID', () => {
  const existing = new Map([[`youtube:id:${CH}`, 'ref_1']]);
  const r = C.preview([HEAD, row({ account_url: 'https://www.youtube.com/@newname' })].join('\n'), ctx({ existing }));
  assert.equal(r.rows[0].outcome, 'update');
  assert.equal(r.rows[0].matchRef, 'ref_1');
});

test('handle or name resemblance is only a review candidate, never a merge', () => {
  const existing = new Map([['tiktok:handle:farmlife', 'ref_2']]);
  const existingNames = new Map([[C.normName('ช่างเชื่อมบ้านนา'), 'ref_3']]);
  const r = C.preview([HEAD,
    row({ platform: 'tiktok', account_url: 'https://www.tiktok.com/@FarmLife', provider_account_id: '', display_name: 'Someone' }),
    row({ provider_account_id: CH2, account_url: `https://www.youtube.com/channel/${CH2}` }),
  ].join('\n'), ctx({ existing, existingNames }));
  assert.deepEqual(r.rows.map((x) => x.outcome), ['possible_duplicate', 'possible_duplicate']);
});

test('suppressed identifiers cannot be silently re-imported', () => {
  const key = 'test-suppression-key';
  const suppressed = new Set([C.suppressionDigest(`youtube:id:${CH}`, key)]);
  const r = C.preview([HEAD, row()].join('\n'), ctx({ suppressed, suppressionKey: key }));
  assert.equal(r.rows[0].outcome, 'blocked');
});

test('idempotency key is stable for the same file and source, different otherwise', () => {
  const csv = [HEAD, row()].join('\n');
  assert.equal(C.preview(csv, ctx()).idempotencyKey, C.preview(csv, ctx()).idempotencyKey);
  assert.notEqual(C.preview(csv, ctx()).idempotencyKey, C.preview(`${csv}\n`, ctx()).idempotencyKey);
});

test('formula injection is neutralised on export; quotes and newlines escaped', () => {
  assert.equal(C.safeCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(C.safeCell('+1'), "'+1");
  assert.equal(C.safeCell('ปกติ'), 'ปกติ');
  assert.deepEqual(C.parse('a,"b ""q""\nc",d\r\n1,2,3'), [['a', 'b "q"\nc', 'd'], ['1', '2', '3']]);
});

// ---------------------------------------------------------------- bounded HTTP
const res = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });
const fakeFetch = (seq) => { const calls = []; const f = async (url, opts) => { calls.push({ url, opts }); const next = seq.shift(); if (next instanceof Error) throw next; return next; }; f.calls = calls; return f; };
const noSleep = async () => {};

test('http: host allowlist, https only, no redirects', async () => {
  const f = fakeFetch([res(200, {})]);
  const c = createClient({ allowedHosts: ['www.googleapis.com'], fetchImpl: f, sleep: noSleep });
  await assert.rejects(c.get('https://evil.example/x'), { kind: 'host_not_allowed' });
  await assert.rejects(c.get('http://www.googleapis.com/x'), { kind: 'host_not_allowed' });
  await c.get('https://www.googleapis.com/x');
  assert.equal(f.calls[0].opts.redirect, 'error');
});

test('http: 429 honours Retry-After and recovers; retries are bounded', async () => {
  const waits = [];
  const f = fakeFetch([res(429, {}, { 'retry-after': '2' }), res(200, { ok: 1 })]);
  const c = createClient({ allowedHosts: ['h.test'], fetchImpl: f, sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(await c.get('https://h.test/a'), { ok: 1 });
  assert.deepEqual(waits, [2000]);
  const g = fakeFetch([res(503, {}), res(503, {}), res(503, {}), res(503, {})]);
  const c2 = createClient({ allowedHosts: ['h.test'], fetchImpl: g, sleep: noSleep, maxRetries: 3 });
  await assert.rejects(c2.get('https://h.test/a'), { kind: 'transient' });
  assert.equal(g.calls.length, 4);
});

test('http: quota / permission / auth errors stop the run; budget is enforced', async () => {
  const f = fakeFetch([res(403, { error: { errors: [{ reason: 'quotaExceeded' }] } })]);
  const c = createClient({ allowedHosts: ['h.test'], fetchImpl: f, sleep: noSleep });
  await assert.rejects(c.get('https://h.test/a'), { kind: 'quota' });
  await assert.rejects(c.get('https://h.test/b'), { kind: 'quota' });
  assert.equal(f.calls.length, 1, 'no further network after a stop error');
  const p = createClient({ allowedHosts: ['h.test'], fetchImpl: fakeFetch([res(403, { error: { errors: [{ reason: 'forbidden' }] } })]), sleep: noSleep });
  await assert.rejects(p.get('https://h.test/a'), { kind: 'permission' });
  const b = createClient({ allowedHosts: ['h.test'], fetchImpl: fakeFetch([res(200, {}), res(200, {})]), sleep: noSleep, maxCalls: 1 });
  await b.get('https://h.test/a');
  await assert.rejects(b.get('https://h.test/a'), { kind: 'budget_exhausted' });
});

// ---------------------------------------------------------------- YouTube adapter (mocked)
test('youtube: dry-run makes no network calls and records the planned request', async () => {
  const f = fakeFetch([]);
  const a = createYouTubeAdapter({ source: yt, client: createClient({ allowedHosts: yt.allowed_hosts, fetchImpl: f }), dryRun: true, now: () => NOW });
  await a.search('ช่างเชื่อม', { relevanceLanguage: 'th' });
  assert.equal(f.calls.length, 0);
  assert.equal(a.planned[0].params.regionCode, 'TH');
  assert.equal(a.planned[0].gate, 'denied:not_approved');
});

test('youtube: live mode refuses when the source is not approved (fails closed)', async () => {
  const f = fakeFetch([res(200, {})]);
  const a = createYouTubeAdapter({ source: yt, client: createClient({ allowedHosts: yt.allowed_hosts, fetchImpl: f }), apiKey: 'k', dryRun: false, now: () => NOW });
  await assert.rejects(a.search('x'), { kind: 'policy', reason: 'not_approved' });
  assert.equal(f.calls.length, 0);
});

test('youtube: approved live lookup sends key in header, keeps allowlisted fields, hidden count is null', async () => {
  const items = [
    { id: CH, snippet: { title: 'ช่างเชื่อม', customUrl: '@weld', description: 'bio text', thumbnails: { default: {} }, country: 'TH' }, statistics: { subscriberCount: '12300', videoCount: '40', viewCount: '900000', hiddenSubscriberCount: false } },
    { id: CH2, snippet: { title: 'B' }, statistics: { hiddenSubscriberCount: true, videoCount: '3' } },
  ];
  const f = fakeFetch([res(200, { items: [{ id: { channelId: CH } }, { id: { channelId: CH } }, { id: { channelId: CH2 } }], nextPageToken: 'p2' }), res(200, { items })]);
  const src = approved(yt, ['search', 'lookup']);
  const a = createYouTubeAdapter({ source: src, client: createClient({ allowedHosts: src.allowed_hosts, fetchImpl: f, sleep: noSleep }), apiKey: 'secret-key', dryRun: false, now: () => NOW });
  const s = await a.search('welding Thailand');
  assert.deepEqual(s, { ids: [CH, CH2], nextCursor: 'p2', totalResultsHint: null });
  const recs = await a.fetchAccounts(s.ids);
  assert.ok(!f.calls.some((c) => c.url.includes('secret-key')), 'key never in URL');
  assert.equal(f.calls[0].opts.headers['X-Goog-Api-Key'], 'secret-key');
  assert.deepEqual(Object.keys(recs[0]).sort(), [...src.allowed_fields].sort());
  assert.equal(recs[0].subscriberCount, 12300);
  assert.equal(recs[1].subscriberCount, null, 'hidden count is unknown, never 0');
  assert.equal(recs[1].viewCount, null);
  for (const r of recs) for (const k of ['engagementRate', 'description', 'thumbnails', 'country']) assert.ok(!(k in r), k);
  assert.equal(a.capabilities().derivedMetrics, false);
});

test('youtube: lookups batch 50 IDs per call and ignore malformed IDs', async () => {
  const ids = Array.from({ length: 120 }, (_, i) => 'UC' + String(i).padStart(22, '0'));
  const f = fakeFetch([res(200, { items: [] }), res(200, { items: [] }), res(200, { items: [] })]);
  const src = approved(yt, ['lookup']);
  const a = createYouTubeAdapter({ source: src, client: createClient({ allowedHosts: src.allowed_hosts, fetchImpl: f }), apiKey: 'k', dryRun: false, now: () => NOW });
  await a.fetchAccounts([...ids, 'not-an-id', ids[0]]);
  assert.equal(f.calls.length, 3);
  assert.equal(new URL(f.calls[0].url).searchParams.get('id').split(',').length, 50);
});

test('youtube: records reach expiry at the 30-day TTL', () => {
  const a = createYouTubeAdapter({ source: yt, client: null, dryRun: true, now: () => NOW });
  const expired = a.deleteOrExpire([
    { providerAccountId: 'fresh', observedAt: '2026-12-10T00:00:00Z' },
    { providerAccountId: 'old', observedAt: '2026-11-17T00:00:00Z' },
    { providerAccountId: 'unknown', observedAt: null },
  ]);
  assert.deepEqual(expired, ['old', 'unknown']);
});

// ---------------------------------------------------------------- cost model
test('cost model: formula components add up and refresh beyond 30 days is refused', () => {
  const p = youtubePlan(500, { eligibleYield: 0.1, retryRate: 0 });
  assert.equal(p.candidatesToReview, 5000);
  assert.equal(p.calls.searchPages, 100);
  assert.equal(p.calls.lookupBatches, 100);
  assert.equal(p.calls.refreshCalls, 10);
  assert.equal(p.calls.total, 210);
  assert.throws(() => youtubePlan(100, { refreshDays: 45 }), /30-day/);
});
