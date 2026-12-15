'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const A = require('../src/platform/staff-alerts');
const perms = require('../src/platform/permissions');
const { validate, SCHEMA_VERSION } = require('../src/platform/catalog');
const C = require('../src/notifications/catalog');
const { PERMISSION_FOR } = require('../src/platform/reviews');

const env = (type, data) => ({ id: 'e1', type, schemaVersion: SCHEMA_VERSION, occurredAt: new Date().toISOString(), aggregateType: 'x', aggregateId: '1', correlationId: 'c', data });

test('every review case type and staff work kind maps to a real permission', () => {
  for (const [kind, k] of Object.entries(A.KINDS)) assert.ok(perms.PLATFORM_PERMISSIONS.includes(k.permission), kind);
  for (const [caseType, p] of Object.entries(PERMISSION_FOR)) {
    assert.ok(A.KINDS[caseType], `case type ${caseType} has no staff alert`);
    assert.equal(A.KINDS[caseType].permission, p, `${caseType} alerts the same people who can decide it`);
  }
  assert.ok(perms.roleHas('SUPER_ADMIN', A.KINDS.PAYMENT_EXCEPTION.permission));
  assert.ok(perms.roleHas('FINANCE_REVIEWER', A.KINDS.PAYMENT_EXCEPTION.permission));
  assert.ok(!perms.roleHas('SUPPORT', A.KINDS.PAYMENT_EXCEPTION.permission));
});

test('new event types are in the catalog and carry ids only', () => {
  assert.equal(validate(env('admin.case.opened', { caseId: 'c1', caseType: 'IDENTITY', subjectId: 's1' })), null);
  assert.equal(validate(env('reward.referral.review_requested', { referralId: 'r1' })), null);
  assert.match(validate(env('admin.case.opened', { caseId: 'c1', caseType: 'IDENTITY' })), /missing:data.subjectId/);
});

test('STAFF category: in-app and email on by default, can be switched off', () => {
  assert.ok(C.CATEGORIES.includes('STAFF'));
  const d = C.effective(null);
  assert.deepEqual([d.categories.STAFF.in_app, d.categories.STAFF.email], [true, true]);
  assert.equal(d.categories.NEWS.email, false, 'other categories still do not email');
  assert.equal(C.effective({ categories: { STAFF: { email: false } } }).categories.STAFF.email, false);
  assert.equal(C.safeParams({ username: 'abc', title: 'x' }).username, 'abc');
});

test('STAFF_ALERT_EMAILS parsing', () => {
  assert.deepEqual(A.extraEmails({ STAFF_ALERT_EMAILS: ' Ops@plannity.test , nope, b@plannity.test,' }), ['ops@plannity.test', 'b@plannity.test']);
  assert.deepEqual(A.extraEmails({}), []);
});

/** Minimal fake Strapi: staff rows, users, a case, preferences; records mail + notices. */
function fakeStrapi({ staff, users, kase, prefs = [], notifications = true }) {
  const sent = [];
  const notices = [];
  const docs = {
    'api::platform.platform-staff': { findMany: async () => staff, findFirst: async ({ filters }) => staff.find((x) => x.userKey === filters.userKey && x.status === 'ACTIVE') ?? null },
    'api::platform.review-case': { findOne: async () => kase },
    'api::notification.notification-preference': { findMany: async () => prefs },
  };
  const strapi = {
    documents: (uid) => docs[uid],
    db: { connection: () => {
      let ids = [];
      const q = { whereIn: (_c, v) => { ids = v; return q; }, where: () => q, select: async () => users.filter((u) => ids.includes(u.id)) };
      return q;
    } },
    log: { info() {}, warn() {}, error() {} },
  };
  return { strapi, sent, notices, notifications };
}

test('a new case emails only the staff who can decide it, minus the subject', async (t) => {
  const mail = require('../src/services/mail');
  const svc = require('../src/notifications/service');
  const caps = require('../src/platform/capabilities');
  const f = fakeStrapi({
    staff: [
      { userKey: '1', roleKey: 'SUPER_ADMIN', status: 'ACTIVE' },
      { userKey: '2', roleKey: 'FINANCE_REVIEWER', status: 'ACTIVE' },
      { userKey: '3', roleKey: 'SUPPORT', status: 'ACTIVE' },
      { userKey: '4', roleKey: 'SUPER_ADMIN', status: 'ACTIVE' },
    ],
    users: [{ id: 1, email: 'boss@plannity.test', name: 'Boss' }, { id: 2, email: 'fin@plannity.test' }, { id: 3, email: 'sup@plannity.test' }, { id: 4, email: 'payer@plannity.test' }],
    kase: { status: 'OPEN', title: 'Order 42', subjectUserId: '4' },
    prefs: [{ userId: '2', categories: { STAFF: { email: false } } }],
  });
  t.mock.method(mail, 'sendTemplate', async (_s, name, to, data) => { f.sent.push({ name, to, data }); return true; });
  t.mock.method(svc, 'createNotifications', () => ({ create: async (n) => { f.notices.push(...n); return n.map((x) => x.userId); }, hint() {} }));
  t.mock.method(caps, 'flag', () => true);
  const before = process.env.STAFF_ALERT_EMAILS;
  process.env.STAFF_ALERT_EMAILS = 'ops@plannity.test';
  try {
    await A.consumer().handle(env('admin.case.opened', { caseId: 'case1', caseType: 'PAYMENT_EXCEPTION', subjectId: 'o1' }), { strapi: f.strapi });
  } finally { process.env.STAFF_ALERT_EMAILS = before ?? ''; if (before === undefined) delete process.env.STAFF_ALERT_EMAILS; }
  // Bell: super admin 1 + finance 2 (support can't, 4 is the payer).
  assert.deepEqual(f.notices.map((n) => n.userId).sort(), ['1', '2']);
  assert.equal(f.notices[0].category, 'STAFF');
  assert.equal(f.notices[0].templateKey, 'staff.payment_exception');
  assert.deepEqual(f.notices[0].resource, { type: 'staff_work', id: 'PAYMENT_EXCEPTION:case1' });
  // Email: 1 (2 switched email off) + the ops inbox.
  assert.deepEqual(f.sent.map((m) => m.to).sort(), ['boss@plannity.test', 'ops@plannity.test']);
  assert.equal(f.sent[0].name, 'staffWorkWaiting');
  assert.equal(f.sent[0].data.path, '/admin/billing');
  assert.equal(f.sent[0].data.priority, 'HIGH');
});

test('a case that was already closed is not announced', async (t) => {
  const mail = require('../src/services/mail');
  const f = fakeStrapi({ staff: [{ userKey: '1', roleKey: 'SUPER_ADMIN', status: 'ACTIVE' }], users: [{ id: 1, email: 'boss@plannity.test' }], kase: { status: 'CLOSED' } });
  t.mock.method(mail, 'sendTemplate', async () => { f.sent.push(1); return true; });
  await A.consumer().handle(env('admin.case.opened', { caseId: 'c', caseType: 'IDENTITY', subjectId: 's' }), { strapi: f.strapi });
  assert.equal(f.sent.length, 0);
});

test('staff_work links open only for staff who may do that work', async () => {
  const f = fakeStrapi({ staff: [{ userKey: '1', roleKey: 'SUPPORT', status: 'ACTIVE' }, { userKey: '2', roleKey: 'FINANCE_REVIEWER', status: 'ACTIVE' }], users: [] });
  const before = process.env.PLATFORM_ADMIN_DEV_BYPASS;
  process.env.PLATFORM_ADMIN_DEV_BYPASS = 'false';
  try {
    assert.equal(await A.resolveLink(f.strapi, { id: 1 }, 'PAYMENT_EXCEPTION:c1'), null);
    assert.equal(await A.resolveLink(f.strapi, { id: 2 }, 'PAYMENT_EXCEPTION:c1'), '/admin/billing');
    assert.equal(await A.resolveLink(f.strapi, { id: 1 }, 'FEEDBACK:f9'), '/admin/feedback/f9');
    assert.equal(await A.resolveLink(f.strapi, { id: 3 }, 'FEEDBACK:f9'), null, 'not staff');
    assert.equal(await A.resolveLink(f.strapi, { id: 1 }, 'NOPE:x'), null);
  } finally { if (before === undefined) delete process.env.PLATFORM_ADMIN_DEV_BYPASS; else process.env.PLATFORM_ADMIN_DEV_BYPASS = before; }
});
