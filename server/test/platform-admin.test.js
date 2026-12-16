'use strict';
// Super admin console (01-super-admin-panel.md): MFA, staff session, guard, producers, feedback sanitizing, module slots.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.PLATFORM_STAFF_SESSION_SECRET = 'test-secret-for-unit-tests';
const totp = require('../src/platform/totp');
const session = require('../src/platform/staff-session');
const { eventFor } = require('../src/platform/producers');
const { cleanRoute, cleanContext } = require('../src/platform/feedback');
const { registry, registerAdminModule } = require('../src/platform/modules');
const { createEvent } = require('../src/platform/outbox');
const { EVENT_CASES, ADAPTERS, PERMISSION_FOR } = require('../src/platform/reviews');
const G = require('../src/platform/guard');

test('TOTP matches the RFC 6238 SHA-1 test vector', () => {
  const secret = totp.base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totp.codeAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(totp.codeAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(totp.codeAt(secret, Math.floor(20000000000 / 30)), '353130');
});

test('TOTP verify: ±1 step window, replay guard, format check', () => {
  const secret = totp.newSecret();
  const now = Date.now();
  const step = totp.stepAt(now);
  assert.equal(totp.verify(secret, totp.codeAt(secret, step), { now }), step);
  assert.equal(totp.verify(secret, totp.codeAt(secret, step - 1), { now }), step - 1);
  assert.equal(totp.verify(secret, totp.codeAt(secret, step - 3), { now }), null, 'too old');
  assert.equal(totp.verify(secret, totp.codeAt(secret, step), { now, lastStep: step }), null, 'same code twice is refused');
  assert.equal(totp.verify(secret, '12345', { now }), null);
  assert.equal(totp.verify(secret, 'abcdef', { now }), null);
});

test('recovery codes are single-use and stored hashed', () => {
  const { plain, hashed } = totp.newRecoveryCodes();
  assert.equal(plain.length, 10);
  assert.ok(hashed.every((h) => /^[0-9a-f]{64}$/.test(h)));
  assert.ok(!hashed.includes(plain[0]));
  const left = totp.useRecoveryCode(hashed, plain[0].toLowerCase().replace('-', ' '));
  assert.equal(left.length, 9, 'case/space-insensitive, consumed');
  assert.equal(totp.useRecoveryCode(left, plain[0]), null, 'cannot reuse');
});

test('staff session token: signature, expiry, step-up window', () => {
  const t = session.sign({ uid: 5, sid: 's1', ep: 2, su: Math.floor(Date.now() / 1000) });
  const p = session.verifyToken(t);
  assert.equal(p.uid, 5);
  assert.equal(p.ep, 2);
  assert.equal(session.steppedUp(p), true);
  assert.equal(session.steppedUp(p, Date.now() + 6 * 60_000), false, 'step-up lasts 5 minutes');
  assert.equal(session.verifyToken(t, Date.now() + (session.TTL_SECONDS + 1) * 1000), null, 'expired');
  const [body, mac] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ ...p, uid: 6 })).toString('base64url');
  assert.equal(session.verifyToken(`${forged}.${mac}`), null, 'tampered payload');
  const flipped = mac[0] === 'x' ? 'y' : 'x'; // always a real change (a mac starting with "x" made this flaky)
  assert.equal(session.verifyToken(`${body}.${flipped}${mac.slice(1)}`), null, 'tampered mac');
  assert.equal(session.verifyToken('garbage'), null);
});

/** Fake ctx + global strapi for the guard. */
function guardEnv({ staff, flag = 'true', token } = {}) {
  process.env.PLATFORM_ADMIN_ENABLED = flag;
  global.strapi = { documents: () => ({ findFirst: async ({ filters }) => (staff && filters.userKey === staff.userKey && staff.status === 'ACTIVE' ? staff : null) }) };
  return { state: { user: { id: 7 } }, request: { headers: token ? { 'x-staff-session': token } : {} }, status: 200, body: undefined };
}
const ACTIVE = { documentId: 'st1', userKey: '7', status: 'ACTIVE', roleKey: 'SUPPORT', mfaEnabledAt: '2026-01-01', sessionEpoch: 3 };

test('guard: flag off → 404; non-staff (e.g. brand owner) → 404; staff without session → 401', async () => {
  let ctx = guardEnv({ staff: ACTIVE, flag: 'false' });
  assert.equal(await G.requireStaff(ctx, 'platform.feedback.manage'), null);
  assert.equal(ctx.status, 404);
  ctx = guardEnv({ staff: null });
  assert.equal(await G.requireStaff(ctx, 'platform.feedback.manage'), null);
  assert.equal(ctx.status, 404);
  ctx = guardEnv({ staff: ACTIVE });
  await G.requireStaff(ctx, 'platform.feedback.manage');
  assert.equal(ctx.status, 401);
  assert.equal(ctx.body.error.code, 'STAFF_LOCKED');
  ctx = guardEnv({ staff: { ...ACTIVE, mfaEnabledAt: null } });
  await G.requireStaff(ctx, 'platform.feedback.manage');
  assert.equal(ctx.body.error.code, 'MFA_ENROLLMENT_REQUIRED');
});

test('guard: valid session passes; wrong epoch (revoked) / other user fail; role and step-up enforced', async () => {
  const fresh = session.sign({ uid: 7, sid: 'st1', ep: 3, su: Math.floor(Date.now() / 1000) });
  const noStepUp = session.sign({ uid: 7, sid: 'st1', ep: 3 });
  let ctx = guardEnv({ staff: ACTIVE, token: fresh });
  assert.ok(await G.requireStaff(ctx, 'platform.feedback.manage'));
  ctx = guardEnv({ staff: { ...ACTIVE, sessionEpoch: 4 }, token: fresh });
  assert.equal(await G.requireStaff(ctx, 'platform.feedback.manage'), null);
  assert.equal(ctx.body.error.code, 'STAFF_LOCKED', 'bumped epoch kills old sessions');
  ctx = guardEnv({ staff: ACTIVE, token: session.sign({ uid: 8, sid: 'st1', ep: 3 }) });
  assert.equal(await G.requireStaff(ctx, 'platform.feedback.manage'), null);
  ctx = guardEnv({ staff: ACTIVE, token: fresh });
  assert.equal(await G.requireStaff(ctx, 'platform.billing.review'), null);
  assert.equal(ctx.status, 403, 'support cannot review billing');
  ctx = guardEnv({ staff: { ...ACTIVE, roleKey: 'SUPER_ADMIN' }, token: noStepUp });
  assert.equal(await G.requireStaff(ctx, 'platform.users.suspend'), null);
  assert.equal(ctx.body.error.code, 'STEP_UP_REQUIRED');
  ctx = guardEnv({ staff: { ...ACTIVE, roleKey: 'SUPER_ADMIN' }, token: fresh });
  assert.ok(await G.requireStaff(ctx, 'platform.users.suspend'));
  ctx = guardEnv({ staff: { ...ACTIVE, status: 'REVOKED' }, token: fresh });
  assert.equal(await G.requireStaff(ctx, null), null);
  assert.equal(ctx.status, 404, 'revoked staff are not staff');
  delete global.strapi;
});

test('producers emit valid "needs review" events only on the review transition', () => {
  const p = eventFor('api::campboard.creator-profile', 'afterUpdate', { identityStatus: 'PENDING' }, { documentId: 'p1' });
  assert.equal(p.type, 'verification.requested');
  assert.equal(p.data.subjectType, 'creator_identity');
  assert.ok(createEvent(p));
  assert.equal(eventFor('api::campboard.creator-profile', 'afterUpdate', { bio: 'x' }, { documentId: 'p1' }), null);
  assert.equal(eventFor('api::campboard.creator-social-account', 'afterUpdate', { ownership: 'PENDING_REVIEW' }, { documentId: 's1' }).data.subjectType, 'social_account');
  assert.equal(eventFor('api::brand.brand', 'afterUpdate', { campboardVerification: 'PENDING' }, { documentId: 'b1' }).brandId, 'b1');
  const o = eventFor('api::payment-order.payment-order', 'afterUpdate', { status: 'awaiting_review' }, { documentId: 'o1', user: { id: 3 } });
  assert.deepEqual(o.data, { orderId: 'o1', billingOwnerId: '3' });
  assert.ok(createEvent(o));
  const d = eventFor('api::campboard.campaign-dispute', 'afterCreate', { assignment: 'a1' }, { documentId: 'd1' });
  assert.deepEqual(d.data, { assignmentId: 'a1', disputeId: 'd1' });
  // Every event the queue consumes maps to a case type with an adapter and a permission.
  for (const [type, fn] of Object.entries(EVENT_CASES)) {
    const sample = { type, data: { subjectType: 'creator_identity', subjectId: 'x', campaignId: 'c', disputeId: 'd', orderId: 'o' } };
    const t = fn(sample);
    assert.ok(ADAPTERS[t.caseType] && PERMISSION_FOR[t.caseType], type);
  }
});

test('feedback context is reduced to a path and known ids', () => {
  assert.equal(cleanRoute('/app/content/abc?token=secret#x'), '/app/content/abc');
  assert.equal(cleanRoute('https://evil.example/x'), null);
  assert.equal(cleanRoute('/app/<script>'), null);
  assert.deepEqual(cleanContext({ brandId: 'b1', cookie: 'sid=1', html: '<p>', campaignId: 'c-2' }), { brandId: 'b1', campaignId: 'c-2' });
  assert.equal(cleanContext({ brandId: 'x y' }), null);
});

test('module slots: role-filtered, unavailable until the module is on', () => {
  const support = { status: 'ACTIVE', roleKey: 'SUPPORT' };
  const keys = registry({ admin: true }, support).map((s) => s.key);
  assert.ok(keys.includes('feedback') && keys.includes('users'));
  assert.ok(!keys.includes('billing') && !keys.includes('staff') && !keys.includes('rewards'));
  assert.ok(!keys.includes('reviews'), 'support reviews no cases');
  assert.ok(registry({ admin: true }, { status: 'ACTIVE', roleKey: 'FINANCE_REVIEWER' }).some((s) => s.key === 'reviews'), 'finance sees payment cases');
  const sa = registry({ admin: true, rewards: false }, { status: 'ACTIVE', roleKey: 'SUPER_ADMIN' });
  assert.equal(sa.find((s) => s.key === 'rewards').available, false);
  registerAdminModule({ key: 'rewards', label: 'Rewards', path: '/admin/rewards', permission: 'platform.rewards.manage', capability: 'rewards', order: 70 });
  assert.equal(registry({ admin: true, rewards: true }, { status: 'ACTIVE', roleKey: 'GROWTH_MANAGER' }).find((s) => s.key === 'rewards').available, true);
});

test('staff session slides with activity and stops at the hard limit', () => {
  const H = 3600 * 1000; const t0 = Date.UTC(2026, 0, 1, 8);
  const idle = session.idleSeconds() * 1000;
  assert.equal(session.idleSeconds({ PLATFORM_STAFF_SESSION_IDLE_MINUTES: '1' }), 300, 'idle clamps to 5 min');
  assert.equal(session.maxSeconds({ PLATFORM_STAFF_SESSION_MAX_HOURS: '999' }), 72 * 3600, 'max clamps to 72 h');
  assert.equal(session.idleSeconds({}), 7200, 'default idle 2 h');
  const tok = session.sign({ uid: 5, sid: 's1', ep: 2 }, t0);
  const p0 = session.verifyToken(tok, t0);
  assert.equal(p0.st, Math.floor(t0 / 1000), 'unlock time kept');
  assert.equal(session.renew(p0, t0 + 10 * 1000), null, 'no renewal in the first minute');
  assert.equal(session.verifyToken(tok, t0 + idle + 1000), null, 'idle past the window ends it');
  // Active every hour: renewed up to 10 h (that renewal already reaches the 12 h cap).
  let p = p0; let last = tok;
  for (let h = 1; h <= 10; h++) {
    const r = session.renew(p, t0 + h * H);
    assert.ok(r, `renewed at ${h}h`);
    last = r.token; p = session.verifyToken(r.token, t0 + h * H);
    assert.equal(p.st, p0.st, 'renewal keeps the unlock time');
  }
  assert.equal(p.exp, p0.st + session.maxSeconds(), 'capped at the hard limit');
  assert.ok(session.verifyToken(last, t0 + 11.9 * H), 'still alive just before the limit');
  assert.equal(session.verifyToken(last, t0 + session.maxSeconds() * 1000 + 1000), null, 'dead after the hard limit');
  const atCap = session.renew(p, t0 + 11 * H);
  assert.equal(atCap, null, 'nothing to renew once the token already reaches the cap');
  assert.equal(session.renew({ ...p0, dev: true }, t0 + H), null, 'dev bypass is never renewed');
});

test('background polls do not renew the staff session', () => {
  const t = session.sign({ uid: 5, sid: 's1', ep: 2 }, Date.now() - 5 * 60 * 1000);
  const p = session.verifyToken(t);
  const headers = {}; const ctx = (bg) => ({ request: { headers: bg ? { 'x-staff-background': '1' } : {} }, set: (k, v) => { headers[k] = v; } });
  assert.equal(G.renewSession(ctx(true), p), null);
  assert.equal(headers['x-staff-session-renew'], undefined);
  assert.ok(G.renewSession(ctx(false), p));
  assert.ok(headers['x-staff-session-renew'] && Number(headers['x-staff-session-expires-in']) > 0);
});
