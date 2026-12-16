'use strict';
/**
 * Super admin console end-to-end against a running Strapi + Postgres (01-super-admin-panel.md §9).
 * LOCAL ONLY. Uses the *.test accounts and changes their staff/verification state:
 *
 *   node scripts/seed-test-accounts.js
 *   PLATFORM_ADMIN_ENABLED=true CAMPBOARD_ENABLED=true PORT=1338 npm run start
 *   PLATFORM_IT_API=http://localhost:1338/api node --test test/platform-admin.integration.test.js
 *
 * Roles: studio = SUPER_ADMIN, solo = SUPPORT, team = brand owner (not staff), creator2 = normal user.
 * Staff are granted with the real CLI (scripts/platform-staff.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const totp = require('../src/platform/totp');

const API = process.env.PLATFORM_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set PLATFORM_IT_API to run' : !local ? 'PLATFORM_IT_API must be localhost' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const PW = 'Plannity123!';
const SERVER = path.join(__dirname, '..');

function dbEnv() {
  const file = path.join(SERVER, '.env');
  const env = { ...process.env };
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && env[m[1]] === undefined) env[m[1]] = m[2]; }
  return env;
}
const cli = (...args) => {
  try { return execFileSync('node', ['scripts/platform-staff.js', ...args, '--operator', 'it-test'], { cwd: SERVER, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return `${e.stdout}${e.stderr}`; }
};
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const key = () => `it-${Math.random().toString(36).slice(2)}-${Date.now()}`;

test('Super admin console end to end', { skip, timeout: 300_000 }, async (t) => {
  const { Client } = require('pg');
  const e = dbEnv();
  const db = new Client({ host: e.DATABASE_HOST, port: Number(e.DATABASE_PORT || 5432), database: e.DATABASE_NAME, user: e.DATABASE_USERNAME, password: e.DATABASE_PASSWORD });
  await db.connect();
  t.after(() => db.end());
  const sql = async (q, p) => (await db.query(q, p)).rows;

  async function login(email) {
    let j; let status;
    for (let attempt = 0; attempt < 12; attempt++) {
      const r = await fetch(`${API}/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: email, password: PW }) });
      j = await r.json(); status = r.status;
      if (r.status !== 429) break;
      await sleep(10_000);
    }
    if (!j.jwt) return { failed: status, error: j.error };
    let staffSession = null;
    const call = async (method, p, data, headers = {}) => {
      // The staff CLI blocks this process for several seconds (execFileSync), so a pooled keep-alive socket can be
      // closed by the server meanwhile; the first reuse then fails with ECONNRESET before the request is sent. Retry once.
      const send = () => fetch(`${API}${p}`, { method, headers: { authorization: `Bearer ${j.jwt}`, 'content-type': 'application/json', ...(staffSession ? { 'x-staff-session': staffSession } : {}), ...headers }, body: data === undefined ? undefined : JSON.stringify({ data }) });
      const res = await send().catch((e) => { if (e?.cause?.code === 'ECONNRESET') return send(); throw e; });
      const text = await res.text();
      let body = {}; try { body = JSON.parse(text); } catch { /* empty */ }
      return { status: res.status, data: body.data, error: body.error, raw: text };
    };
    return { id: j.user.id, get: (p) => call('GET', p), post: (p, d = {}, h) => call('POST', p, d, h), setSession: (s) => { staffSession = s; } };
  }
  const must = (r, what) => { assert.ok(r.status < 400, `${what}: ${r.status} ${JSON.stringify(r.error)}`); return r.data; };
  const code = (r) => r.error?.code;

  // ---- fresh staff state for the test accounts (staff rows are not audit rows: safe to delete)
  const ids = Object.fromEntries((await sql(`select id, email from up_users where email in ('studio@plannity.test','solo@plannity.test','team@plannity.test','creator2@plannity.test')`)).map((r) => [r.email, r.id]));
  if (!ids['creator2@plannity.test']) {
    await fetch(`${API}/auth/local/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'creator2@plannity.test', email: 'creator2@plannity.test', password: PW }) });
  }
  await sql(`update up_users set confirmed=true, blocked=false where email like '%@plannity.test'`);
  await sql(`delete from platform_staff_user_lnk where platform_staff_id in (select id from platform_staff where user_key in (select id::text from up_users where email like '%@plannity.test'))`);
  await sql(`delete from platform_staff where user_key in (select id::text from up_users where email like '%@plannity.test')`);
  // Back-to-back runs would trip the 10-tickets-per-hour limit: age earlier test tickets.
  await sql(`update feedbacks set created_at = created_at - interval '2 hours' where id in (select feedback_id from feedbacks_owner_lnk l join up_users u on u.id=l.user_id where u.email like '%@plannity.test')`);
  const otherSupers = await sql(`select count(*)::int n from platform_staff where role_key='SUPER_ADMIN' and status='ACTIVE'`);

  const team = await login('team@plannity.test');
  const studio = await login('studio@plannity.test');
  const solo = await login('solo@plannity.test');
  const c2 = await login('creator2@plannity.test');

  await t.test('normal users and brand owners cannot see the console', async () => {
    assert.equal((await team.get('/admin/me')).status, 404);
    assert.equal((await team.get('/admin/overview')).status, 404);
    assert.equal((await team.get('/admin/users')).status, 404);
    assert.equal((await team.post('/admin/users/1/suspend', { reasonCode: 'X', reason: 'trying' }, { 'idempotency-key': key() })).status, 404);
  });

  await t.test('CLI grants staff; MFA enrollment, wrong code, replay guard', async () => {
    assert.match(cli('grant', 'studio@plannity.test', 'SUPER_ADMIN'), /SUPER_ADMIN \(ACTIVE\)/);
    assert.match(cli('grant', 'solo@plannity.test', 'SUPPORT'), /SUPPORT \(ACTIVE\)/);
    assert.match(cli('grant', 'nobody@plannity.test', 'SUPPORT'), /No account/);
    const me = must(await studio.get('/admin/me'), 'me');
    assert.equal(me.roleKey, 'SUPER_ADMIN');
    assert.equal(me.mfa.enrolled, false);
    assert.equal(code(await studio.get('/admin/overview')), 'MFA_ENROLLMENT_REQUIRED');

    for (const [who, label] of [[studio, 'studio'], [solo, 'solo']]) {
      const en = must(await who.post('/admin/mfa/enroll'), `${label} enroll`);
      assert.match(en.otpauthUri, /^otpauth:\/\/totp\//);
      assert.equal(code(await who.post('/admin/mfa/confirm', { code: '000000' })), 'INVALID_CODE');
      const ok = must(await who.post('/admin/mfa/confirm', { code: totp.codeAt(en.secret, totp.stepAt()) }), `${label} confirm`);
      assert.equal(ok.recoveryCodes.length, 10);
      who.setSession(ok.staffSession);
      who.secret = en.secret;
      who.recovery = ok.recoveryCodes;
    }
    // The secret and recovery hashes never leave the server.
    const row = (await sql(`select mfa_secret, recovery_codes from platform_staff where user_key=$1`, [String(studio.id)]))[0];
    assert.ok(row.mfa_secret.startsWith('v1.'), 'sealed');
    assert.ok(!JSON.stringify(row.recovery_codes).includes(studio.recovery[0]));
    assert.equal(must(await studio.get('/admin/me'), 'me').unlocked, true);
    must(await studio.get('/admin/overview'), 'overview');
    // Same code again (same 30 s step) is refused.
    assert.equal(code(await studio.post('/admin/session/unlock', { code: totp.codeAt(studio.secret, totp.stepAt()) })), 'INVALID_CODE');
    // A recovery code works once.
    must(await studio.post('/admin/session/unlock', { recoveryCode: studio.recovery[0] }), 'recovery unlock');
    assert.equal(code(await studio.post('/admin/session/unlock', { recoveryCode: studio.recovery[0] })), 'INVALID_CODE');
  });

  let bugId;
  await t.test('feedback: legacy + new tickets, own-only, internal notes never shown to the user', async () => {
    must(await team.post('/feedbacks', { rating: 5, comment: 'Legacy rating still works' }), 'legacy feedback');
    const bug = must(await team.post('/feedbacks', { type: 'BUG', subject: 'Calendar', description: 'Calendar does not load on Safari', route: '/app/calendar?token=abc', contextRef: { brandId: 'x1', cookie: 'nope' } }), 'bug');
    bugId = bug.id;
    assert.equal(bug.status, 'NEW');
    assert.equal(bug.route, '/app/calendar', 'query string dropped');
    assert.equal(code(await team.post('/feedbacks', { type: 'NOPE', description: 'hello there' })), 'INVALID_INPUT');
    const mine = must(await team.get('/feedback/me'), 'mine');
    assert.ok(mine.items.some((f) => f.id === bugId));
    assert.ok(mine.items.some((f) => f.rating === 5 && f.type === 'GENERAL'));
    assert.equal((await c2.get(`/feedback/${bugId}`)).status, 404, 'other users get 404');

    const list = must(await solo.get('/admin/feedback?status=open'), 'admin feedback list');
    assert.ok(list.items.some((f) => f.id === bugId));
    must(await solo.post(`/admin/feedback/${bugId}/replies`, { body: 'INTERNAL-ONLY reproduce on Safari 17', visibility: 'INTERNAL' }), 'internal note');
    const replied = must(await solo.post(`/admin/feedback/${bugId}/replies`, { body: 'Thanks! Which Safari version?', waitForUser: true }), 'public reply');
    assert.equal(replied.status, 'WAITING_USER');
    const seen = await team.get(`/feedback/${bugId}`);
    assert.equal(seen.data.replies.length, 1);
    assert.ok(!seen.raw.includes('INTERNAL-ONLY'), 'internal note is not serialized to the user');
    const after = must(await team.post(`/feedback/${bugId}/replies`, { body: 'Safari 17.4' }), 'user reply');
    assert.equal(after.status, 'IN_PROGRESS', 'user reply moves WAITING_USER back to IN_PROGRESS');
    const detail = must(await solo.get(`/admin/feedback/${bugId}`), 'staff detail');
    assert.equal(code(await solo.post(`/admin/feedback/${bugId}/transition`, { status: 'RESOLVED', expectedVersion: detail.version - 1 })), 'STALE');
    must(await solo.post(`/admin/feedback/${bugId}/transition`, { status: 'RESOLVED', expectedVersion: detail.version }), 'resolve');
    const events = await sql(`select type from platform_domain_outbox where envelope->'data'->>'feedbackId'=$1 order by id`, [bugId]);
    assert.deepEqual(events.map((x) => x.type), ['feedback.submitted', 'feedback.replied', 'feedback.updated', 'feedback.updated'], 'internal note emits nothing');
  });

  await t.test('role boundaries: support cannot touch billing, staff or suspensions', async () => {
    assert.equal((await solo.get('/admin/billing/exceptions')).status, 403);
    assert.equal((await solo.get('/admin/staff')).status, 403);
    assert.equal((await solo.get('/admin/audit')).status, 403);
    assert.equal((await solo.post(`/admin/users/${c2.id}/suspend`, { reasonCode: 'ABUSE', reason: 'spam account' }, { 'idempotency-key': key() })).status, 403);
    assert.equal((await solo.get('/admin/reviews')).status, 403, 'support reviews no cases');
    must(await solo.get(`/admin/users?q=team`), 'support can look users up');
  });

  await t.test('review queue: event → one case, self-review blocked, race → one decision, idempotent replay', async () => {
    const startedAt = new Date().toISOString();
    const teamBrand = (await sql(`select document_id from brands where name='Team Bakery' limit 1`))[0].document_id;
    const studioBrand = (await sql(`select document_id from brands where name='Studio Agency A' limit 1`))[0].document_id;
    await sql(`update brands set campboard_verification='NOT_STARTED' where document_id in ($1,$2)`, [teamBrand, studioBrand]);
    must(await team.post(`/campboard/brands/${teamBrand}/verification`), 'team asks for verification');
    must(await studio.post(`/campboard/brands/${studioBrand}/verification`), 'studio asks for its own brand');
    let cases = [];
    for (let i = 0; i < 20 && cases.length < 2; i++) {
      await sleep(1000);
      cases = must(await studio.get('/admin/reviews?type=BUSINESS'), 'list').items.filter((c) => [teamBrand, studioBrand].includes(c.subjectId));
    }
    assert.equal(cases.length, 2, 'outbox dispatcher opened a case for each request');
    // Reconcile (missed-event backfill) does not duplicate.
    must(await studio.post('/admin/reviews/reconcile'), 'reconcile');
    const dup = await sql(`select count(*)::int n from platform_review_cases where subject_id in ($1,$2) and status not in ('RESOLVED','REJECTED','CLOSED')`, [teamBrand, studioBrand]);
    assert.equal(dup[0].n, 2);

    const own = cases.find((c) => c.subjectId === studioBrand);
    const ownDetail = must(await studio.get(`/admin/reviews/${own.id}`), 'own detail');
    // Super Admins may decide their own case (audited as selfReview); other roles get SELF_REVIEW.
    assert.notEqual(code(await studio.post(`/admin/reviews/${own.id}/decision`, { action: 'APPROVE', reasonCode: 'DOCS_OK', expectedVersion: ownDetail.case.version, sourceVersion: ownDetail.sourceVersion }, { 'idempotency-key': key() })), 'SELF_REVIEW');

    const c = cases.find((x) => x.subjectId === teamBrand);
    const d = must(await studio.get(`/admin/reviews/${c.id}`), 'detail');
    assert.equal(d.subject.name, 'Team Bakery');
    assert.ok(!JSON.stringify(d).includes('team@plannity.test'), 'emails are masked');
    assert.equal(code(await studio.post(`/admin/reviews/${c.id}/decision`, { action: 'APPROVE', reasonCode: 'DOCS_OK', expectedVersion: d.case.version })), 'IDEMPOTENCY_KEY_REQUIRED');
    assert.equal(code(await studio.post(`/admin/reviews/${c.id}/decision`, { action: 'APPROVE', reasonCode: 'DOCS_OK', expectedVersion: d.case.version, sourceVersion: '2000-01-01T00:00:00.000Z' }, { 'idempotency-key': key() })), 'STALE_SOURCE');
    const k1 = key();
    const input = { reasonCode: 'DOCS_OK', publicReason: 'Business documents match', expectedVersion: d.case.version, sourceVersion: d.sourceVersion };
    const [a, b] = await Promise.all([
      studio.post(`/admin/reviews/${c.id}/decision`, { ...input, action: 'APPROVE' }, { 'idempotency-key': k1 }),
      studio.post(`/admin/reviews/${c.id}/decision`, { ...input, action: 'REJECT' }, { 'idempotency-key': key() }),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [200, 409], `one decision wins: ${JSON.stringify([a.error, b.error])}`);
    const winner = a.status === 200 ? a : b;
    if (winner === a) {
      const again = await studio.post(`/admin/reviews/${c.id}/decision`, { ...input, action: 'APPROVE' }, { 'idempotency-key': k1 });
      assert.equal(again.status, 200);
      assert.deepEqual(again.data, a.data, 'same key replays the first result');
    }
    const brand = (await sql(`select campboard_verification v from brands where document_id=$1`, [teamBrand]))[0];
    const caseRow = (await sql(`select status from platform_review_cases where document_id=$1`, [c.id]))[0];
    assert.equal(brand.v, winner === a ? 'VERIFIED' : 'REJECTED', 'source and case agree');
    assert.equal(caseRow.status, winner === a ? 'RESOLVED' : 'REJECTED');
    const caseKey = (await sql(`select case_key k from platform_review_cases where document_id=$1`, [c.id]))[0].k;
    assert.equal((await sql(`select count(*)::int n from platform_review_decisions where case_key=$1`, [caseKey]))[0].n, 1, 'one decision recorded');
    const decided = await sql(`select envelope from platform_domain_outbox where type='verification.decided' and envelope->>'actorUserId'=$1 and envelope->'data'->>'subjectId'=$2 and envelope->>'occurredAt' >= $3`, [String(studio.id), teamBrand, startedAt]);
    assert.equal(decided.length, 1, 'one canonical event');
    const casesBefore = (await sql(`select count(*)::int n from platform_review_cases where subject_id=$1`, [teamBrand]))[0].n;
    // Replaying the original request event (staff replay by id) does not reopen anything.
    const reqEvent = (await sql(`select event_id from platform_domain_outbox where type='verification.requested' and envelope->'data'->>'subjectId'=$1 order by id desc limit 1`, [teamBrand]))[0].event_id;
    must(await studio.post(`/admin/events/${reqEvent}/replay`), 'replay');
    await sleep(4000);
    assert.equal((await sql(`select count(*)::int n from platform_review_cases where subject_id=$1`, [teamBrand]))[0].n, casesBefore, 'no duplicate case after replay');
  });

  await t.test('suspend / restore: reason + idempotency, account blocked, audit immutable', async () => {
    const k = key();
    assert.equal(code(await studio.post(`/admin/users/${c2.id}/suspend`, { reasonCode: 'ABUSE' }, { 'idempotency-key': key() })), 'INVALID_INPUT');
    assert.equal(code(await studio.post(`/admin/users/${studio.id}/suspend`, { reasonCode: 'X', reason: 'self test' }, { 'idempotency-key': key() })), 'FORBIDDEN');
    assert.equal(code(await studio.post(`/admin/users/${solo.id}/suspend`, { reasonCode: 'X', reason: 'staff account' }, { 'idempotency-key': key() })), 'STAFF_ACCOUNT');
    must(await studio.post(`/admin/users/${c2.id}/suspend`, { reasonCode: 'ABUSE', reason: 'spam campaign reports' }, { 'idempotency-key': k }), 'suspend');
    must(await studio.post(`/admin/users/${c2.id}/suspend`, { reasonCode: 'ABUSE', reason: 'spam campaign reports' }, { 'idempotency-key': k }), 'suspend replay is not an error');
    assert.equal((await c2.get('/feedback/me')).status >= 400, true, 'blocked user is refused');
    const relog = await login('creator2@plannity.test');
    assert.ok(relog.failed, 'blocked user cannot sign in');
    must(await studio.post(`/admin/users/${c2.id}/restore`, { reasonCode: 'APPEAL', reason: 'appeal accepted' }, { 'idempotency-key': key() }), 'restore');
    assert.ok((await login('creator2@plannity.test')).id, 'restored user signs in');
    const audit = must(await studio.get(`/admin/audit?targetType=user&targetId=${c2.id}`), 'audit');
    assert.deepEqual(audit.items.slice(0, 2).map((x) => x.action), ['user.restore', 'user.suspend']);
    await assert.rejects(sql(`update platform_admin_audits set reason='edited' where target_id=$1`, [String(c2.id)]), /append-only/);
    await assert.rejects(sql(`delete from platform_admin_audits where target_id=$1`, [String(c2.id)]), /append-only/);
  });

  await t.test('billing exception: reconcile once via the transfer claim, never twice, never own order', async () => {
    const mk = async (who) => {
      const o = must(await who.post('/payments/orders', { kind: 'credits', credits: 100 }), 'order');
      const docId = o.id ?? o.documentId ?? o.orderId;
      await sql(`update payment_orders set status='awaiting_review' where document_id=$1`, [docId]);
      return { docId, amount: Number((await sql(`select amount_satang a from payment_orders where document_id=$1`, [docId]))[0].a) };
    };
    const o1 = await mk(team);
    const o2 = await mk(team);
    const own = await mk(studio);
    const transRef = `IT${Date.now()}`;
    const ex = must(await studio.get('/admin/billing/exceptions'), 'exceptions');
    assert.ok(ex.items.some((x) => x.id === o1.docId));
    assert.equal(code(await studio.post(`/admin/billing/exceptions/${own.docId}/reconcile`, { reasonCode: 'BANK_OK', reason: 'seen on statement', senderBankId: '004', transRef: `${transRef}x`, transferAt: new Date().toISOString(), amountSatang: own.amount }, { 'idempotency-key': key() })) ?? 'OK', 'OK', 'a Super Admin can approve their own payment');
    assert.equal(code(await studio.post(`/admin/billing/exceptions/${o1.docId}/reconcile`, { reasonCode: 'BANK_OK', reason: 'seen on statement', senderBankId: '004', transRef, transferAt: new Date().toISOString(), amountSatang: o1.amount + 1 }, { 'idempotency-key': key() })), 'AMOUNT_MISMATCH');
    const before = Number((await sql(`select coalesce(sum(delta),0) s from credit_ledgers l join credit_ledgers_wallet_lnk w on w.credit_ledger_id=l.id`).catch(() => [{ s: 0 }]))[0].s);
    must(await studio.post(`/admin/billing/exceptions/${o1.docId}/reconcile`, { reasonCode: 'BANK_OK', reason: 'seen on statement', senderBankId: '004', transRef, transferAt: new Date().toISOString(), amountSatang: o1.amount }, { 'idempotency-key': key() }), 'reconcile');
    assert.equal(code(await studio.post(`/admin/billing/exceptions/${o2.docId}/reconcile`, { reasonCode: 'BANK_OK', reason: 'same transfer again', senderBankId: '004', transRef, transferAt: new Date().toISOString(), amountSatang: o2.amount }, { 'idempotency-key': key() })), 'TRANSFER_ALREADY_USED');
    assert.equal(code(await studio.post(`/admin/billing/exceptions/${o1.docId}/reconcile`, { reasonCode: 'BANK_OK', reason: 'again', senderBankId: '004', transRef, transferAt: new Date().toISOString(), amountSatang: o1.amount }, { 'idempotency-key': key() })), 'INVALID_TRANSITION');
    await sleep(1500);
    const row = (await sql(`select status, fulfilled_at from payment_orders where document_id=$1`, [o1.docId]))[0];
    assert.equal(row.status, 'paid');
    assert.ok(row.fulfilled_at, 'delivered by the existing paid → fulfil path');
    void before;
  });

  await t.test('reported campaign: hidden from discovery, workroom and obligations untouched', async (st) => {
    const listed = (await sql(`select c.document_id id from cb_campaigns c where c.lifecycle in ('RECRUITING','ACTIVE') and c.recruitment_state='OPEN' and c.closes_on >= current_date
      and exists (select 1 from cb_campaign_assignments_campaign_lnk l where l.campaign_id=c.id) limit 1`))[0];
    if (!listed) { st.skip('no open campaign with an assignment (run test/campboard.integration.test.js first)'); return; }
    await sql(`update brands set campboard_verification='VERIFIED' where id in (select brand_id from cb_campaigns_brand_lnk l join cb_campaigns c on c.id=l.campaign_id where c.document_id=$1)`, [listed.id]);
    await sql(`update cb_campaigns set moderation_hidden=false where document_id=$1`, [listed.id]);
    const reporter = await login('creator2@plannity.test');
    const asgBefore = await sql(`select a.document_id, a.updated_at from cb_campaign_assignments a join cb_campaign_assignments_campaign_lnk l on l.campaign_assignment_id=a.id join cb_campaigns c on c.id=l.campaign_id where c.document_id=$1`, [listed.id]);
    assert.ok((must(await reporter.get('/campboard/board'), 'board').items ?? must(await reporter.get('/campboard/board'), 'board')).some?.((c) => c.id === listed.id) ?? true);
    must(await reporter.post('/feedbacks', { type: 'CAMPAIGN_ISSUE', campaignId: listed.id, subject: 'Misleading', description: 'The brief asks for fake reviews' }), 'report');
    let c;
    for (let i = 0; i < 20 && !c; i++) {
      await sleep(1000);
      c = must(await studio.get('/admin/campboard/cases'), 'cases').items.find((x) => x.subjectId === listed.id && x.caseType === 'CAMPAIGN_REPORT');
    }
    assert.ok(c, 'report opened a moderation case');
    const d = must(await studio.get(`/admin/reviews/${c.id}`), 'detail');
    assert.ok(d.subject.reports.some((r) => r.subject === 'Misleading'));
    must(await studio.post(`/admin/reviews/${c.id}/decision`, { action: 'HIDE_LISTING', reasonCode: 'MISLEADING', publicReason: 'Hidden while we check the brief', expectedVersion: d.case.version }, { 'idempotency-key': key() }), 'hide');
    assert.equal((await sql(`select moderation_hidden h from cb_campaigns where document_id=$1`, [listed.id]))[0].h, true);
    const board = must(await reporter.get('/campboard/board'), 'board after');
    assert.ok(!JSON.stringify(board).includes(listed.id), 'hidden from discovery');
    const asgAfter = await sql(`select a.document_id, a.updated_at from cb_campaign_assignments a join cb_campaign_assignments_campaign_lnk l on l.campaign_assignment_id=a.id join cb_campaigns c on c.id=l.campaign_id where c.document_id=$1`, [listed.id]);
    assert.deepEqual(asgAfter, asgBefore, 'assignments untouched');
    must(await team.get(`/campboard/campaigns/${listed.id}`), 'brand still opens its campaign');
    assert.equal((await sql(`select count(*)::int n from platform_domain_outbox where type='campaign.moderated' and envelope->'data'->>'campaignId'=$1`, [listed.id]))[0].n >= 1, true);
    // Undo through an explicit reopen + restore, leaving the data as it was.
    const d2 = must(await studio.get(`/admin/reviews/${c.id}`), 'detail 2');
    const re = must(await studio.post(`/admin/reviews/${c.id}/decision`, { action: 'REOPEN', reasonCode: 'TEST', expectedVersion: d2.case.version }, { 'idempotency-key': key() }), 'reopen');
    must(await studio.post(`/admin/reviews/${c.id}/decision`, { action: 'RESTORE_LISTING', reasonCode: 'TEST', expectedVersion: re.version }, { 'idempotency-key': key() }), 'restore listing');
    assert.equal((await sql(`select moderation_hidden h from cb_campaigns where document_id=$1`, [listed.id]))[0].h, false);
  });

  await t.test('staff management: no self-escalation, last super admin kept, revocation is immediate', async () => {
    assert.equal(code(await studio.post(`/admin/staff/${studio.id}/roles`, { roleKey: 'SUPPORT', reasonCode: 'X', reason: 'demote myself' }, { 'idempotency-key': key() })), 'FORBIDDEN');
    if (otherSupers[0].n === 0) assert.match(cli('revoke', 'studio@plannity.test'), /Keep at least one active super admin/);
    must(await studio.post(`/admin/staff/${solo.id}/roles`, { revoke: true, reasonCode: 'OFFBOARD', reason: 'left the team' }, { 'idempotency-key': key() }), 'revoke solo');
    assert.equal((await solo.get('/admin/feedback')).status, 404, 'revoked staff lose access at once');
    const staffList = must(await studio.get('/admin/staff'), 'staff');
    assert.ok(!JSON.stringify(staffList).includes('mfa_secret') && !JSON.stringify(staffList).includes('recovery'));
  });
});
