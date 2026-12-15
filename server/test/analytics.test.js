'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/analytics/catalog');
const T = require('../src/analytics/time');
const P = require('../src/analytics/producers');
const ingest = require('../src/analytics/ingest');

// ---------------------------------------------------------------- catalog
test('catalog: known properties pass, unknown ones are refused', () => {
  assert.deepEqual(C.cleanProps('page_viewed', { route_key: 'app.calendar' }), { props: { route_key: 'app.calendar' } });
  assert.deepEqual(C.cleanProps('page_viewed', { route_key: 'app', email: 'a@b.c' }), { error: 'unexpected_property:email' });
  assert.deepEqual(C.cleanProps('nope_event', {}), { error: 'unknown_event' });
});

test('catalog: values must match their rule (no free text, enums enforced)', () => {
  assert.equal(C.cleanProps('page_viewed', { route_key: 'Hello World https://x.y' }).error, 'invalid_property:route_key');
  assert.equal(C.cleanProps('signup_started', { entry_point: 'register', auth_method: 'myspace' }).error, 'invalid_property:auth_method');
  assert.deepEqual(C.cleanProps('signup_started', { entry_point: 'register', auth_method: 'google' }).props, { entry_point: 'register', auth_method: 'google' });
  // empty values are dropped, not stored
  assert.deepEqual(C.cleanProps('page_viewed', { route_key: '' }), { props: {} });
  // arrays / non-objects are treated as "no properties"
  assert.deepEqual(C.cleanProps('page_viewed', ['x']), { props: {} });
});

test('catalog: no event allows a property that looks like personal data or content', () => {
  const banned = /(^|_)(email|name|phone|caption|body|text|message|url|address|ip|token|password|note|comment)($|_)/;
  for (const [event, def] of Object.entries(C.EVENTS)) {
    for (const k of Object.keys(def.props)) assert.ok(!banned.test(k), `${event}.${k} looks like personal data`);
  }
});

test('catalog: every event has a known source and feature; funnels use catalog events', () => {
  for (const [event, def] of Object.entries(C.EVENTS)) {
    assert.ok(['client', 'server'].includes(def.source), `${event} source`);
    assert.ok(C.FEATURES.includes(def.feature), `${event} feature ${def.feature}`);
  }
  for (const [name, f] of Object.entries(C.FUNNELS)) for (const s of f.steps) assert.ok(C.EVENTS[s], `${name}: ${s} not in catalog`);
  // passive events never count as "meaningful"
  for (const passive of ['page_viewed', 'session_heartbeat', 'login_succeeded', 'feature_opened']) assert.ok(!C.MEANINGFUL.includes(passive), passive);
  for (const v of C.ALL_VALUE) assert.ok(C.EVENTS[v], `value event ${v} not in catalog`);
});

test('catalog: normalizeKey makes a safe short key', () => {
  assert.equal(C.normalizeKey('TypeError: Cannot read  x'), 'typeerror:_cannot_read_x'); // ':' is allowed in keys
  assert.equal(C.normalizeKey('a'.repeat(100)).length, 60);
  assert.equal(C.normalizeKey(null), '');
});

// ---------------------------------------------------------------- time
test('time: Bangkok midnight is 17:00 UTC the day before', () => {
  assert.equal(T.midnight('2026-12-15', 'Asia/Bangkok').toISOString(), '2026-12-14T17:00:00.000Z');
  assert.equal(T.midnight('2026-12-15', 'UTC').toISOString(), '2026-12-15T00:00:00.000Z');
});

test('time: midnight handles a DST change (New York, spring forward)', () => {
  assert.equal(T.midnight('2026-03-08', 'America/New_York').toISOString(), '2026-03-08T05:00:00.000Z');
  assert.equal(T.midnight('2026-03-09', 'America/New_York').toISOString(), '2026-03-09T04:00:00.000Z');
});

test('time: dateIn, addDays, daysBetween and validTz', () => {
  assert.equal(T.dateIn(Date.parse('2026-12-14T17:30:00Z'), 'Asia/Bangkok'), '2026-12-15');
  assert.equal(T.dateIn(Date.parse('2026-12-14T17:30:00Z'), 'UTC'), '2026-12-14');
  assert.equal(T.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(T.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(T.daysBetween('2026-12-01', '2026-12-31'), 30);
  assert.ok(T.validTz('Asia/Bangkok'));
  assert.ok(!T.validTz('Mars/Olympus'));
  assert.ok(!T.validTz(''));
});

// ---------------------------------------------------------------- producers
test('producers: stableId is a deterministic UUID', () => {
  const a = P.stableId('announcement_read', 'doc1', 7);
  assert.equal(a, P.stableId('announcement_read', 'doc1', 7));
  assert.notEqual(a, P.stableId('announcement_read', 'doc1', 8));
  assert.match(a, ingest.UUID);
});

test('producers: content lifecycle maps to the right activity', () => {
  const row = { id: 5, documentId: 'abc123', platform: 'facebook' };
  assert.deepEqual(P.activityFor(P.UID.CONTENT, 'afterCreate', {}, row).map((x) => x.name), ['content_created']);
  // status change wins over field edits
  const st = P.activityFor(P.UID.CONTENT, 'afterUpdate', { status: 'in_review', caption: 'x' }, row, { status: 'draft', platform: 'facebook' });
  assert.deepEqual(st.map((x) => x.name), ['content_status_changed']);
  assert.deepEqual(st[0].props, { old_status: 'draft', new_status: 'in_review' });
  // same status again: just an edit
  assert.deepEqual(P.activityFor(P.UID.CONTENT, 'afterUpdate', { status: 'draft', caption: 'x' }, row, { status: 'draft' }).map((x) => x.name), ['content_updated']);
  // archiving counts as deletion
  assert.deepEqual(P.activityFor(P.UID.CONTENT, 'afterUpdate', { archivedAt: '2026-12-15T00:00:00Z' }, row, { archived_at: null }).map((x) => x.name), ['content_deleted']);
  // no row id → nothing (failed write)
  assert.deepEqual(P.activityFor(P.UID.CONTENT, 'afterCreate', {}, {}), []);
});

test('producers: sign-up and brand creation; only design tasks are briefs', () => {
  const s = P.activityFor(P.UID.USER, 'afterCreate', {}, { id: 9, provider: 'local' });
  assert.equal(s[0].name, 'signup_completed');
  assert.deepEqual(s[0].props, { auth_method: 'email' });
  assert.equal(P.activityFor(P.UID.BRAND, 'afterCreate', {}, { id: 1, documentId: 'brand01' })[0].name, 'brand_created');
  assert.deepEqual(P.activityFor(P.UID.TASK, 'afterCreate', {}, { id: 2, type: 'design' }).map((x) => x.name), ['brief_created']);
  assert.deepEqual(P.activityFor(P.UID.TASK, 'afterCreate', {}, { id: 3, type: 'copy' }), []);
});

test('producers: every activity name is a server event in the catalog', () => {
  const samples = [
    P.activityFor(P.UID.USER, 'afterCreate', {}, { id: 1 }),
    P.activityFor(P.UID.BRAND, 'afterCreate', {}, { id: 1, documentId: 'b' }),
    P.activityFor(P.UID.CONTENT, 'afterCreate', {}, { id: 1 }),
    P.activityFor(P.UID.TASK, 'afterCreate', {}, { id: 1, type: 'design' }),
  ].flat();
  for (const a of samples) assert.equal(C.EVENTS[a.name]?.source, 'server', a.name);
});

// ---------------------------------------------------------------- ingest helpers
test('ingest: actorRef is stable, opaque and keyed', () => {
  const r = ingest.actorRef(42);
  assert.match(r, /^u_[0-9a-f]{10}$/);
  assert.equal(r, ingest.actorRef('42'));
  assert.notEqual(r, ingest.actorRef(43));
  assert.equal(ingest.actorRef(null), null);
});

test('ingest: device category from the user agent', () => {
  assert.equal(ingest.deviceCategory('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile'), 'mobile');
  assert.equal(ingest.deviceCategory('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'tablet');
  assert.equal(ingest.deviceCategory('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)'), 'desktop');
  assert.equal(ingest.deviceCategory(''), 'other');
});

// ---------------------------------------------------------------- staff permissions (spec §3)
test('permissions: only Super Admin opens a person\'s journey or exports; Growth reads aggregates', () => {
  const perms = require('../src/platform/permissions');
  assert.ok(perms.roleHas('SUPER_ADMIN', 'platform.analytics.user_detail'));
  assert.ok(perms.roleHas('SUPER_ADMIN', 'platform.analytics.export'));
  assert.ok(perms.roleHas('GROWTH_MANAGER', 'platform.analytics.read'));
  assert.ok(!perms.roleHas('GROWTH_MANAGER', 'platform.analytics.user_detail'));
  assert.ok(!perms.roleHas('GROWTH_MANAGER', 'platform.analytics.export'));
  assert.ok(perms.roleHas('GROWTH_MANAGER', 'platform.announcements.publish'));
  for (const role of ['MODERATOR', 'SUPPORT', 'FINANCE_REVIEWER']) {
    for (const p of perms.PLATFORM_PERMISSIONS.filter((x) => /analytics|announcements/.test(x))) assert.ok(!perms.roleHas(role, p), `${role} must not have ${p}`);
  }
  assert.equal(perms.staffCan({ status: 'REVOKED', roleKey: 'SUPER_ADMIN' }, 'platform.analytics.read'), false);
});
