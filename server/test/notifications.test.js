'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/notifications/catalog');
const { schedule, endOfBangkokDay, templateFor } = require('../src/notifications/reminders');
const { resolve, RULES, TYPES } = require('../src/notifications/recipients');
const { CATALOG } = require('../src/platform/catalog');

test('preferences: defaults, locked categories, validation', () => {
  const p = C.effective(null);
  assert.equal(p.categories.TEAM.in_app, true);
  assert.equal(p.categories.ACCOUNT.locked, true);
  assert.equal(p.digestMode, 'OFF');
  // A stored "off" on a locked category is ignored.
  assert.equal(C.effective({ categories: { BILLING: { in_app: false } } }).categories.BILLING.in_app, true);

  const ok = C.normalizePatch({ categories: { TEAM: { in_app: false } }, quietStart: '22:00', quietEnd: '07:00', digestMode: 'WEEKLY', timezone: 'Asia/Bangkok' }, null);
  assert.deepEqual(ok.fieldErrors, {});
  assert.equal(ok.data.categories.TEAM.in_app, false);
  assert.equal(ok.data.categories.CONTENT.in_app, true, 'untouched categories keep their value');

  assert.equal(C.normalizePatch({ categories: { ACCOUNT: { in_app: false } } }).fieldErrors['categories.ACCOUNT.in_app'], 'essential');
  assert.equal(C.normalizePatch({ categories: { NOPE: { in_app: false } } }).fieldErrors['categories.NOPE'], 'invalid');
  assert.equal(C.normalizePatch({ quietStart: '25:00', quietEnd: '07:00' }).fieldErrors.quietStart, 'invalid');
  assert.equal(C.normalizePatch({ quietStart: '22:00' }).fieldErrors.quietEnd, 'pair');
  assert.equal(C.normalizePatch({ timezone: 'Mars/Olympus' }).fieldErrors.timezone, 'invalid');
  assert.equal(C.normalizePatch({ digestMode: 'HOURLY' }).fieldErrors.digestMode, 'invalid');
});

test('preferences: muting skips non-essential notices only', () => {
  const muted = C.effective({ categories: { CAMPBOARD: { in_app: false } } });
  assert.equal(C.wantsInApp(muted, 'CAMPBOARD', false), false);
  assert.equal(C.wantsInApp(muted, 'CAMPBOARD', true), true, 'contractual notices still arrive');
  assert.equal(C.wantsInApp(muted, 'TEAM', false), true);
});

test('safe params: allowlisted keys, plain short text, no objects', () => {
  const out = C.safeParams({ brand: '  Café <b>x</b>\u0007 ', campaign: 'x'.repeat(300), n: 3, email: 'a@b.c', body: 'secret', nested: { a: 1 }, credits: Infinity });
  assert.deepEqual(Object.keys(out).sort(), ['brand', 'campaign', 'n']);
  assert.equal(out.brand, 'Café <b>x</b>', 'kept as text; the app never renders it as HTML');
  assert.equal(out.campaign.length, 120);
});

test('reminders: schedules and Bangkok end-of-day deadlines', () => {
  const d = endOfBangkokDay('2026-12-10');
  assert.equal(d.toISOString(), '2026-12-10T16:59:59.000Z');
  const offer = schedule('OFFER', new Date('2026-12-10T12:00:00Z')).map(([k, at]) => [k, new Date(at).toISOString()]);
  assert.deepEqual(offer, [['due_24h', '2026-12-09T12:00:00.000Z'], ['due_2h', '2026-12-10T10:00:00.000Z']]);
  const del = schedule('DELIVERABLE', d).map(([k]) => k);
  assert.deepEqual(del, ['due_24h', 'overdue_1', 'overdue_2', 'overdue_3'], 'max one overdue reminder a day for three days');
  assert.deepEqual(schedule('CREDIT_LOT', d).map(([k]) => k), ['expiry_7d', 'expiry_1d']);
  assert.equal(templateFor('DELIVERABLE', 'overdue_2'), 'reminder.deliverable_overdue');
  assert.equal(templateFor('PAYMENT', 'due_24h'), 'reminder.payment_due');
  assert.equal(templateFor('CREDIT_LOT', 'expiry_1d'), 'reminder.credits_expiring');
});

test('recipients: every routed type is a catalog type', () => {
  for (const t of TYPES) assert.ok(CATALOG[t], `${t} is not in the shared event catalog`);
});

test('recipients: actor excluded, duplicates removed, own receipts kept', async () => {
  const L = {
    members: async () => [{ userId: '1', role: 'owner' }, { userId: '2', role: 'admin' }, { userId: '3', role: 'editor' }, { userId: '4', role: 'viewer' }],
    assignment: async () => ({ documentId: 'asg1', terms: { title: 'Launch' }, brand: { documentId: 'b1', name: 'Brand' }, campaign: { author: { id: 3 } }, profile: { displayName: 'Kim', user: { id: 9 } } }),
    order: async () => ({ documentId: 'o1', kind: 'credits', credits: 10, user: { id: 9 } }),
  };
  // Creator submits a draft → hiring team: owner + admin + author (editor); never the viewer, never the creator.
  const sub = await resolve(null, { id: 'e1', type: 'campaign.deliverable.submitted', actorUserId: '9', data: { assignmentId: 'asg1', deliverableId: 'asg1.1', revisionId: 'asg1.1.r1', ordinal: 1 } }, L);
  assert.deepEqual(sub.map((x) => x.userId).sort(), ['1', '2', '3']);
  // The owner (also on the team) approves → only the creator; the actor never gets their own notice.
  const appr = await resolve(null, { id: 'e2', type: 'campaign.deliverable.approved', actorUserId: '1', data: { assignmentId: 'asg1', deliverableId: 'asg1.1', revisionId: 'asg1.1.r1', ordinal: 1 } }, L);
  assert.deepEqual(appr.map((x) => x.userId), ['9']);
  // Payment confirmed by the creator → finance (owner/admin) only.
  const conf = await resolve(null, { id: 'e3', type: 'campaign.payment.confirmed', actorUserId: '9', data: { assignmentId: 'asg1', paymentId: 'p1' } }, L);
  assert.deepEqual(conf.map((x) => x.userId).sort(), ['1', '2']);
  assert.equal(conf[0].params.amount, undefined, 'no amounts in payment notices');
  // Own purchase receipt: the payer is notified even if they are the actor.
  const paid = await resolve(null, { id: 'e4', type: 'billing.purchase.fulfilled', actorUserId: '9', data: { orderId: 'o1', billingOwnerId: '9' } }, L);
  assert.deepEqual(paid.map((x) => x.userId), ['9']);
  assert.equal(paid[0].essential, true);
  // Same fact, same semantic key (replays dedupe in the database).
  const again = await resolve(null, { id: 'e5-different-event-id', type: 'campaign.deliverable.approved', actorUserId: '1', data: { assignmentId: 'asg1', deliverableId: 'asg1.1', revisionId: 'asg1.1.r1', ordinal: 1 } }, L);
  assert.equal(again[0].semanticKey, appr[0].semanticKey);
});

test('recipients: unknown invitee email gets no in-app notice (email path only)', async () => {
  const out = await RULES['brand.invitation.created']({ id: 'e', data: { invitationId: 'i1', brandId: 'b1' } }, {});
  assert.deepEqual(out, []);
});

test('realtime tickets: signed, short-lived, single use', () => {
  process.env.JWT_SECRET ||= 'test-secret';
  const g = require('../src/notifications/gateway');
  const t = g.issueTicket(42);
  assert.equal(g.redeemTicket(t).uid, 42);
  assert.equal(g.redeemTicket(t), null, 'second use rejected');
  const [body] = g.issueTicket(42).split('.');
  assert.equal(g.redeemTicket(`${body}.forged`), null);
  const old = g.issueTicket(42, Date.now() - 120_000);
  assert.equal(g.redeemTicket(old), null, 'expired');
});
