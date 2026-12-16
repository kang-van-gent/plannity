'use strict';
// Platform foundation (00-shared-integration-contract.md): catalog, outbox dispatch, staff permissions, flags.
const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../src/platform/catalog');
const { createEvent, createOutbox, registerConsumer, backoffSeconds, MAX_ATTEMPTS, _consumers } = require('../src/platform/outbox');
const perms = require('../src/platform/permissions');
const caps = require('../src/platform/capabilities');

/** Minimal in-memory documents service: equality, $lte/$lt filters; transactions roll back on throw. */
function fakeStrapi() {
  let tables = {};
  let seq = 0;
  const match = (row, filters = {}) => Object.entries(filters).every(([k, v]) => {
    if (v && typeof v === 'object') {
      if ('$lte' in v) return row[k] != null && row[k] <= v.$lte;
      if ('$lt' in v) return row[k] != null && row[k] < v.$lt;
    }
    return row[k] === v;
  });
  const docs = (uid) => {
    const t = (tables[uid] ??= []);
    return {
      async create({ data }) { const row = { id: ++seq, documentId: `d${seq}`, createdAt: new Date().toISOString(), ...data }; t.push(row); return { ...row }; },
      async findFirst({ filters }) { const r = t.find((x) => match(x, filters)); return r ? { ...r } : null; },
      async findMany({ filters, limit = 100 }) { return t.filter((x) => match(x, filters)).slice(0, limit).map((r) => ({ ...r })); },
      async update({ documentId, data }) { const r = t.find((x) => x.documentId === documentId); Object.assign(r, data); return { ...r }; },
      async count({ filters }) { return t.filter((x) => match(x, filters)).length; },
    };
  };
  return {
    tables: () => tables,
    documents: docs,
    log: { warn() {}, error() {}, info() {} },
    db: {
      config: { connection: { client: 'sqlite' } },
      async transaction(fn) {
        const snapshot = structuredClone(tables);
        try { return await fn({}); } catch (e) { tables = snapshot; throw e; }
      },
    },
  };
}

const feedbackEvent = (extra = {}) => ({ type: 'feedback.submitted', aggregateType: 'feedback', aggregateId: 'f1', actorUserId: 7, data: { feedbackId: 'f1', userId: '7' }, ...extra });

test('createEvent builds a v1 envelope and validates required data', () => {
  const e = createEvent(feedbackEvent());
  assert.equal(e.schemaVersion, 1);
  assert.equal(e.actorUserId, '7');
  assert.match(e.id, /^[0-9a-f-]{36}$/);
  assert.ok(e.correlationId);
  assert.throws(() => createEvent({ ...feedbackEvent(), data: { feedbackId: 'f1' } }), /missing:data.userId/);
  assert.throws(() => createEvent({ ...feedbackEvent(), type: 'feedback.deleted' }), /unknown_type/);
});

test('catalog rejects sensitive payload fields at any depth', () => {
  assert.throws(() => createEvent(feedbackEvent({ data: { feedbackId: 'f1', userId: '7', comment: 'hi' } })), /sensitive_field:data.comment/);
  assert.throws(() => createEvent(feedbackEvent({ data: { feedbackId: 'f1', userId: '7', meta: { accessToken: 'x' } } })), /sensitive_field:data.meta.accessToken/);
  assert.equal(catalog.validate({ ...createEvent(feedbackEvent()), schemaVersion: 2 }), 'unsupported_version:2');
});

test('backoff grows and is capped', () => {
  assert.deepEqual([1, 2, 3, 4].map(backoffSeconds), [2, 4, 8, 16]);
  assert.equal(backoffSeconds(30), 900);
});

test('outbox: append inside a rolled-back transaction leaves no event', async () => {
  const strapi = fakeStrapi();
  const ob = createOutbox(strapi);
  await assert.rejects(strapi.db.transaction(async () => { await ob.append(feedbackEvent()); throw new Error('source failed'); }));
  assert.equal((strapi.tables()['api::platform.domain-outbox'] ?? []).length, 0);
  await strapi.db.transaction(async () => { await ob.append(feedbackEvent()); });
  assert.equal(strapi.tables()['api::platform.domain-outbox'].length, 1);
});

test('outbox: each consumer runs once per event, failures retry independently, receipts dedupe', async () => {
  _consumers.clear();
  const strapi = fakeStrapi();
  const ob = createOutbox(strapi);
  const seen = { a: 0, b: 0 };
  let bFails = 1;
  registerConsumer({ key: 'test.a', types: ['feedback.submitted'], handle: async () => { seen.a += 1; } });
  registerConsumer({ key: 'test.b', types: ['feedback.submitted'], handle: async () => { seen.b += 1; if (bFails-- > 0) throw new Error('boom'); } });
  registerConsumer({ key: 'test.off', types: ['feedback.submitted'], enabled: () => false, handle: async () => { throw new Error('must not run'); } });
  const env = await ob.append(feedbackEvent());

  assert.equal(await ob.dispatch(), 1);
  let row = strapi.tables()['api::platform.domain-outbox'][0];
  assert.equal(row.status, 'PENDING');
  assert.equal(row.attempts, 1);
  assert.deepEqual(seen, { a: 1, b: 1 });

  row.availableAt = new Date(0).toISOString(); // skip the backoff wait
  await ob.dispatch();
  row = strapi.tables()['api::platform.domain-outbox'][0];
  assert.equal(row.status, 'DONE');
  assert.deepEqual(seen, { a: 1, b: 2 }, 'consumer A is not re-run on retry');
  const receipts = strapi.tables()['api::platform.consumer-receipt'];
  assert.deepEqual(receipts.map((r) => [r.receiptKey, r.status]).sort(), [[`test.a:${env.id}`, 'DONE'], [`test.b:${env.id}`, 'DONE']]);

  // Replay under the original id: receipts make it a no-op for consumers.
  await ob.replay(env.id);
  await ob.dispatch();
  assert.deepEqual(seen, { a: 1, b: 2 });
  _consumers.clear();
});

test('outbox: poison events are quarantined after MAX_ATTEMPTS; bad envelopes immediately', async () => {
  _consumers.clear();
  const strapi = fakeStrapi();
  const ob = createOutbox(strapi);
  registerConsumer({ key: 'test.poison', types: ['feedback.submitted'], handle: async () => { throw new Error('always'); } });
  await ob.append(feedbackEvent());
  // (The fake rolls back by swapping table objects, so re-read the row each time.)
  const row = () => strapi.tables()['api::platform.domain-outbox'][0];
  for (let i = 0; i < MAX_ATTEMPTS; i += 1) { row().availableAt = new Date(0).toISOString(); await ob.dispatch(); }
  assert.equal(row().status, 'QUARANTINED');
  assert.equal(row().attempts, MAX_ATTEMPTS);

  await strapi.documents('api::platform.domain-outbox').create({ data: { eventId: 'x', type: 'feedback.submitted', schemaVersion: 9, status: 'PENDING', attempts: 0, availableAt: new Date(0).toISOString(), envelope: { ...createEvent(feedbackEvent()), schemaVersion: 9 } } });
  await ob.dispatch();
  const bad = strapi.tables()['api::platform.domain-outbox'].find((r) => r.eventId === 'x');
  assert.equal(bad.status, 'QUARANTINED');
  assert.equal(bad.lastErrorCode, 'unsupported_version:9');
  const h = await ob.health();
  assert.equal(h.quarantined, 2);
  _consumers.clear();
});

test('platform roles: default deny and spec boundaries', () => {
  assert.equal(perms.roleHas('SUPER_ADMIN', 'platform.staff.manage'), true);
  assert.equal(perms.roleHas('SUPPORT', 'platform.feedback.manage'), true);
  assert.equal(perms.roleHas('SUPPORT', 'platform.billing.review'), false, 'support has no balance writes');
  assert.equal(perms.roleHas('FINANCE_REVIEWER', 'platform.billing.review'), true);
  assert.equal(perms.roleHas('GROWTH_MANAGER', 'platform.staff.manage'), false);
  assert.equal(perms.roleHas('GROWTH_MANAGER', 'platform.billing.review'), false);
  assert.equal(perms.roleHas('MODERATOR', 'platform.verification.review'), true);
  assert.equal(perms.roleHas('owner', 'platform.users.read'), false, 'brand roles are not platform roles');
  assert.equal(perms.roleHas('SUPER_ADMIN', 'platform.unknown'), false);
  assert.equal(perms.staffCan({ status: 'REVOKED', roleKey: 'SUPER_ADMIN' }, 'platform.users.read'), false);
  assert.equal(perms.staffCan(null, 'platform.users.read'), false);
  for (const p of perms.STEP_UP) assert.ok(perms.PLATFORM_PERMISSIONS.includes(p));
});

test('module capabilities are off unless their flag is exactly "true"', () => {
  assert.deepEqual(caps.getModuleCapabilities({}), { admin: false, rewards: false, notifications: false, realtime: false, chat: false, analytics: false, announcements: false, campboardTemplates: false, creatorDiscovery: false, campboardInvitations: false, campboardPublicApply: false, campboardExternalReview: false, campboardTransfer: false });
  assert.equal(caps.getModuleCapabilities({ ANALYTICS_ENABLED: 'true' }).analytics, false, 'analytics flag on but module not installed');
  caps.registerModule('analytics');
  assert.equal(caps.getModuleCapabilities({ ANALYTICS_ENABLED: 'true' }).analytics, true);
  assert.equal(caps.getModuleCapabilities({ ANALYTICS_ENABLED: 'yes' }).analytics, false);
  assert.equal(caps.getModuleCapabilities({ PLATFORM_ADMIN_ENABLED: 'true' }).admin, true);
  assert.equal(caps.getModuleCapabilities({ PLATFORM_ADMIN_ENABLED: '1' }).admin, false);
  assert.equal(caps.getModuleCapabilities({ REWARDS_ENABLED: 'true' }).rewards, false, 'flag on but module not installed');
  caps.registerModule('rewards');
  assert.equal(caps.getModuleCapabilities({ REWARDS_ENABLED: 'true' }).rewards, true);
  assert.throws(() => caps.flag('nope'), /Unknown feature flag/);
});
