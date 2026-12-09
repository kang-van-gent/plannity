'use strict';
/**
 * Rewards, referral & marketing events end-to-end against a running Strapi + Postgres
 * (02-rewards-events.md §8). LOCAL ONLY — it wipes every reward table and resets the
 * *.test accounts' wallets:
 *
 *   node scripts/seed-test-accounts.js
 *   REWARDS_ENABLED=true REWARD_REFERRALS_ENABLED=true PLATFORM_ADMIN_ENABLED=true PORT=1338 npm run develop
 *   REWARDS_IT_API=http://localhost:1338/api node --test test/rewards.integration.test.js
 *
 * studio@ becomes SUPER_ADMIN (staff console), the others are normal users.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const totp = require('../src/platform/totp');

const API = process.env.REWARDS_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set REWARDS_IT_API to run' : !local ? 'REWARDS_IT_API must be localhost (this test wipes data)' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const PW = 'Plannity123!';
const SERVER = path.join(__dirname, '..');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const key = () => `it-${Math.random().toString(36).slice(2)}-${Date.now()}`;

function dbEnv() {
  const file = path.join(SERVER, '.env');
  const env = { ...process.env };
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && env[m[1]] === undefined) env[m[1]] = m[2]; }
  return env;
}

test('Rewards end to end', { skip, timeout: 300_000 }, async (t) => {
  const { Client } = require('pg');
  const e = dbEnv();
  const db = new Client({ host: e.DATABASE_HOST, port: Number(e.DATABASE_PORT || 5432), database: e.DATABASE_NAME, user: e.DATABASE_USERNAME, password: e.DATABASE_PASSWORD });
  await db.connect();
  t.after(() => db.end());
  const sql = async (q, p) => (await db.query(q, p)).rows;

  async function login(email) {
    let j;
    for (let attempt = 0; attempt < 12; attempt++) {
      const r = await fetch(`${API}/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: email, password: PW }) });
      j = await r.json();
      if (r.status !== 429) break;
      await sleep(10_000);
    }
    assert.ok(j.jwt, `login ${email}: ${JSON.stringify(j).slice(0, 160)}`);
    let staffSession = null;
    const call = async (method, p, data, headers = {}) => {
      const res = await fetch(`${API}${p}`, { method, headers: { authorization: `Bearer ${j.jwt}`, 'content-type': 'application/json', ...(staffSession ? { 'x-staff-session': staffSession } : {}), ...headers }, body: data === undefined ? undefined : JSON.stringify({ data }) });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, data: body.data, error: body.error };
    };
    return { id: j.user.id, get: (p) => call('GET', p), post: (p, d = {}, h) => call('POST', p, d, h), patch: (p, d, h) => call('PATCH', p, d, h), setSession: (s) => { staffSession = s; } };
  }
  const must = (r, what) => { assert.ok(r.status < 400, `${what}: ${r.status} ${JSON.stringify(r.error)}`); return r.data; };
  const code = (r) => r.error?.code;
  const idem = () => ({ 'idempotency-key': key() });

  // ---- fresh state: reward tables, test wallets, staff
  for (const tbl of ['reward_credit_lot_uses', 'reward_credit_lots', 'reward_coupon_redemptions', 'reward_coupons', 'reward_grants', 'reward_claims', 'reward_budgets', 'reward_referral_milestones', 'reward_referrals', 'reward_referral_codes', 'reward_events']) await sql(`delete from ${tbl}`);
  await sql('alter table reward_event_versions disable trigger reward_event_versions_immutable');
  await sql('delete from reward_event_versions');
  await sql('alter table reward_event_versions enable trigger reward_event_versions_immutable');
  await sql(`update up_users set confirmed=true, blocked=false where email like '%@plannity.test'`);
  await sql(`update credit_wallets set available=0, reserved=0 where id in (select credit_wallet_id from credit_wallets_user_lnk l join up_users u on u.id=l.user_id where u.email like '%@plannity.test')`);
  await sql(`delete from subscriptions where order_key like 'reward-trial:%'`);
  await sql(`delete from up_users where email like 'invitee-%@plannity.test'`);
  if (!(await sql(`select 1 from up_users where email='creator2@plannity.test'`)).length) {
    await fetch(`${API}/auth/local/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'creator2@plannity.test', email: 'creator2@plannity.test', password: PW }) });
    await sql(`update up_users set confirmed=true where email='creator2@plannity.test'`);
  }
  await sql(`delete from platform_staff_user_lnk where platform_staff_id in (select id from platform_staff where user_key in (select id::text from up_users where email='studio@plannity.test'))`);
  await sql(`delete from platform_staff where user_key in (select id::text from up_users where email='studio@plannity.test')`);
  execFileSync('node', ['scripts/platform-staff.js', 'grant', 'studio@plannity.test', 'SUPER_ADMIN', '--operator', 'it-test'], { cwd: SERVER, stdio: 'ignore' });

  const staff = await login('studio@plannity.test');
  const team = await login('team@plannity.test');
  const solo = await login('solo@plannity.test');
  const c2 = await login('creator2@plannity.test');
  const en = must(await staff.post('/admin/mfa/enroll'), 'enroll');
  staff.setSession(must(await staff.post('/admin/mfa/confirm', { code: totp.codeAt(en.secret, totp.stepAt()) }), 'confirm').staffSession);

  const startNow = new Date(Date.now() - 60_000).toISOString();
  const endLater = new Date(Date.now() + 7 * 864e5).toISOString();
  async function makeEvent(template, edit) {
    const ev = must(await staff.post('/admin/rewards/events', { template, key: `${template}-${Math.random().toString(36).slice(2, 7)}` }, idem()), `create ${template}`);
    const config = { ...ev.draft, startAt: startNow, endAt: endLater, ...edit(ev.draft) };
    const saved = must(await staff.patch(`/admin/rewards/events/${ev.id}/draft`, { config, expectedRevision: ev.revision }, idem()), `draft ${template}`);
    return must(await staff.post(`/admin/rewards/events/${ev.id}/publish`, { expectedRevision: saved.revision, confirm: true }, idem()), `publish ${template}`);
  }

  await t.test('rewards admin is staff-only and validates before publishing', async () => {
    assert.equal((await team.get('/admin/rewards/events')).status, 404);
    assert.equal(must(await staff.get('/admin/rewards/templates'), 'templates').length, 4);
    const ev = must(await staff.post('/admin/rewards/events', { template: 'credit-drop', key: 'it-invalid' }, idem()), 'create');
    assert.equal(code(await staff.post(`/admin/rewards/events/${ev.id}/publish`, { expectedRevision: ev.revision }, idem())), 'INVALID_INPUT'); // no confirmation
    const bad = await staff.patch(`/admin/rewards/events/${ev.id}/draft`, { config: { ...ev.draft, reward: { kind: 'CREDIT', amount: -5 } }, expectedRevision: ev.revision }, idem());
    assert.equal(code(bad), 'INVALID_INPUT');
    assert.equal(bad.error.fieldErrors['reward.amount'], 'invalid');
    const sql2 = await staff.patch(`/admin/rewards/events/${ev.id}/draft`, { config: { ...ev.draft, rule: { op: 'AND', items: [{ type: 'raw_sql', params: { q: '1=1' } }] } }, expectedRevision: ev.revision }, idem());
    assert.equal(sql2.error.fieldErrors.rule, 'unknown_predicate');
    assert.equal(code(await staff.patch(`/admin/rewards/events/${ev.id}/draft`, { config: ev.draft, expectedRevision: 999 }, idem())), 'VERSION_CONFLICT');
    // Idempotent command: same key replays, no second event.
    const k = idem();
    const a = must(await staff.post('/admin/rewards/events', { template: 'credit-drop', key: 'it-idem' }, k), 'idem 1');
    const b = must(await staff.post('/admin/rewards/events', { template: 'credit-drop', key: 'it-idem' }, k), 'idem 2');
    assert.equal(a.id, b.id);
  });

  let credit;
  await t.test('credit event: claim once, promotional lot, same grant on retry', async () => {
    credit = await makeEvent('credit-drop', () => ({ budget: { quotaTotal: 2, creditLimit: 6 }, reward: { kind: 'CREDIT', amount: 3, expiresInDays: 60, skus: ['campaign_publish'] } }));
    assert.equal(credit.publishedVersion, 1);
    const cards = must(await team.get('/rewards/events'), 'events');
    const card = cards.find((c) => c.id === credit.id);
    assert.equal(card.status, 'AVAILABLE');
    assert.equal(card.reward.amount, 3);
    const k = idem();
    const g1 = must(await team.post(`/rewards/events/${credit.id}/claim`, {}, k), 'claim');
    assert.equal(g1.kind, 'CREDIT');
    assert.equal(g1.status, 'REDEEMED');
    const g2 = must(await team.post(`/rewards/events/${credit.id}/claim`, {}, k), 'retry same key');
    assert.equal(g2.id, g1.id, 'retry returns the same grant');
    assert.equal(code(await team.post(`/rewards/events/${credit.id}/claim`, {}, idem())), 'ALREADY_CLAIMED');
    const mine = must(await team.get('/rewards/me/grants'), 'grants');
    assert.equal(mine.wallet.promoAvailable, 3);
    assert.equal(mine.wallet.purchasedAvailable, 0);
    assert.equal(mine.wallet.available, 3);
    assert.equal((await sql(`select count(*)::int n from credit_ledgers where operation_key like 'promo:event:%'`))[0].n, 1);
  });

  await t.test('last slot: 30 simultaneous claims from 3 users → exactly one wins', async () => {
    const tries = [];
    for (const u of [solo, c2, staff]) for (let i = 0; i < 10; i++) tries.push(u.post(`/rewards/events/${credit.id}/claim`, {}, idem()));
    const res = await Promise.all(tries);
    const won = res.filter((r) => r.status === 200);
    assert.equal(won.length, 1, `winners: ${won.length}; codes ${[...new Set(res.map(code))]}`);
    assert.ok(res.filter((r) => r.status !== 200).every((r) => ['ALREADY_CLAIMED', 'REWARD_QUOTA_EXHAUSTED'].includes(code(r))));
    const [b] = await sql('select granted, credits_granted from reward_budgets where event_id=$1', [credit.id]);
    assert.deepEqual([b.granted, b.credits_granted], [2, 6]);
    const stats = must(await staff.get(`/admin/rewards/events/${credit.id}/stats`), 'stats');
    assert.equal(stats.grants.total, 2);
    assert.equal(stats.credits.unspent, 6);
  });

  await t.test('pause stops new claims; earned rewards stay', async () => {
    must(await staff.post(`/admin/rewards/events/${credit.id}/pause`, {}, idem()), 'pause');
    assert.equal(code(await solo.post(`/rewards/events/${credit.id}/claim`, {}, idem())), 'NOT_ELIGIBLE');
    assert.equal(must(await team.get('/rewards/me/grants'), 'grants').wallet.promoAvailable, 3);
    must(await staff.post(`/admin/rewards/events/${credit.id}/resume`, {}, idem()), 'resume');
    // Published versions are immutable in the database itself.
    await assert.rejects(sql(`update reward_event_versions set config='{}' where event_id=$1`, [credit.id]), /immutable/);
  });

  await t.test('welcome trial: no retroactive reward for old accounts; activation once, no paid-plan overwrite', async () => {
    const welcome = await makeEvent('welcome-trial', () => ({}));
    const card = must(await solo.get('/rewards/events'), 'events').find((c) => c.id === welcome.id);
    assert.equal(card.status, 'NOT_ELIGIBLE');
    assert.ok(card.unmet.includes('account_created_after_start'), 'accounts older than the event are not rewarded');
    // A version 2 for everyone on Solo (old participants unaffected; a new version, not an edit).
    const d = must(await staff.get(`/admin/rewards/events/${welcome.id}`), 'detail');
    const saved = must(await staff.patch(`/admin/rewards/events/${welcome.id}/draft`, { config: { ...d.draft, rule: { op: 'AND', items: [{ type: 'email_verified' }, { type: 'plan_is_solo' }] } }, expectedRevision: d.revision }, idem()), 'draft v2');
    assert.equal(must(await staff.post(`/admin/rewards/events/${welcome.id}/publish`, { expectedRevision: saved.revision, confirm: true }, idem()), 'publish v2').publishedVersion, 2);
    const g = must(await solo.post(`/rewards/events/${welcome.id}/claim`, {}, idem()), 'claim trial');
    assert.equal(g.status, 'AVAILABLE', 'claim and activate are separate');
    const done = must(await solo.post(`/rewards/grants/${g.id}/redeem`, {}, idem()), 'activate');
    assert.equal(done.status, 'REDEEMED');
    assert.equal(must(await solo.post(`/rewards/grants/${g.id}/redeem`, {}, idem()), 'activate again').status, 'REDEEMED', 'retry is harmless');
    const subs = await sql(`select plan_key, period_start, period_end from subscriptions where order_key=$1`, [`reward-trial:${solo.id}`]);
    assert.equal(subs.length, 1);
    assert.equal(subs[0].plan_key, 'team');
    assert.equal(Math.round((new Date(subs[0].period_end) - new Date(subs[0].period_start)) / 864e5), 30);
    await sql(`delete from subscriptions where order_key like 'reward-trial:%'`);
  });

  await t.test('coupon: discount bound to the order, reserved, released on expiry, single use', async () => {
    const starter = await makeEvent('studio-starter', () => ({}));
    const g = must(await c2.post(`/rewards/events/${starter.id}/claim`, {}, idem()), 'claim coupon');
    assert.ok(g.couponId);
    const quotes = must(await c2.post('/rewards/coupons/quote', { kind: 'plan', planKey: 'studio' }), 'quote');
    const q = quotes.find((x) => x.couponId === g.couponId);
    assert.equal(q.applicable, true);
    assert.equal(q.discountSatang, 9990);
    assert.equal(must(await c2.post('/rewards/coupons/quote', { kind: 'plan', planKey: 'team' }), 'quote team').find((x) => x.couponId === g.couponId).applicable, false);
    const order = must(await c2.post('/payments/orders', { kind: 'plan', planKey: 'studio', couponId: g.couponId }), 'order with coupon');
    assert.equal(order.amountSatang, 89910, 'the transfer amount is the discounted one');
    assert.equal(order.discountSatang, 9990);
    assert.equal(code(await c2.post('/payments/orders', { kind: 'plan', planKey: 'studio', couponId: g.couponId })), 'COUPON_NOT_APPLICABLE', 'reserved by the first order');
    assert.equal(code(await team.post('/payments/orders', { kind: 'plan', planKey: 'studio', couponId: g.couponId })), 'COUPON_NOT_APPLICABLE', 'not your coupon');
    // The checkout window passes: the order expires and the coupon comes back.
    await sql(`update payment_orders set expires_at = now() - interval '1 minute' where document_id=$1`, [order.id]);
    must(await c2.get('/payments/orders'), 'orders (expires stale)');
    const [c] = await sql('select state from reward_coupons where document_id=$1', [g.couponId]);
    assert.equal(c.state, 'AVAILABLE');
    const again = must(await c2.post('/payments/orders', { kind: 'plan', planKey: 'studio', couponId: g.couponId }), 'second order');
    assert.equal(again.discountSatang, 9990);
    await sql(`update payment_orders set expires_at = now() - interval '1 minute' where document_id=$1`, [again.id]);
    must(await c2.get('/payments/orders'), 'cleanup');
  });

  await t.test('referral: code, attribution at sign-up only, paired grant on approval, minimal inviter view', async () => {
    await makeEvent('invite-and-earn', () => ({}));
    const me = must(await team.get('/rewards/referral/me'), 'referral me');
    assert.match(me.code, /^PLAN-[2-9B-Z]{6}$/);
    assert.ok(me.link.endsWith(`/register?ref=${me.code}`));
    assert.equal(must(await team.get('/rewards/referral/me'), 'again').code, me.code, 'stable code');
    assert.equal(must(await team.post('/rewards/referral/validate', { code: me.code.toLowerCase() }), 'validate').valid, true);
    assert.equal(must(await team.post('/rewards/referral/validate', { code: 'PLAN-ZZZZZZ' }), 'validate bad').valid, false);
    // Existing accounts can't be attached later.
    assert.equal(must(await solo.post('/rewards/referral/attach', { code: me.code }), 'late attach').attached, false);
    // A brand-new account with the code.
    const email = `invitee-${Date.now()}@plannity.test`;
    const reg = await fetch(`${API}/auth/local/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: email, email, password: PW, referralCode: me.code, referralSource: 'LINK' }) });
    assert.ok(reg.status < 400, `register: ${reg.status}`);
    const [inv] = await sql('select id from up_users where email=$1', [email]);
    const [ref] = await sql('select document_id, status, inviter_id, source from reward_referrals where invitee_id=$1', [String(inv.id)]);
    assert.equal(ref.status, 'PENDING');
    assert.equal(ref.inviter_id, String(team.id));
    assert.equal(ref.source, 'LINK');
    // Self-referral is impossible: the inviter registering their own code is a different (existing) account.
    // Qualified but flagged → staff review → approve → both sides credited once, in one transaction.
    await sql(`update reward_referrals set status='UNDER_REVIEW', qualified_path='general', review_signals='["velocity"]' where document_id=$1`, [ref.document_id]);
    const queue = must(await staff.get('/admin/rewards/referrals/review'), 'review queue');
    assert.ok(queue.some((r) => r.id === ref.document_id && r.signals.includes('velocity')));
    assert.equal(code(await staff.post(`/admin/rewards/referrals/${ref.document_id}/decision`, { decision: 'reject' }, idem())), 'INVALID_INPUT', 'reject needs a reason');
    assert.equal(must(await staff.post(`/admin/rewards/referrals/${ref.document_id}/decision`, { decision: 'approve' }, idem()), 'approve').status, 'REWARDED');
    assert.equal(code(await staff.post(`/admin/rewards/referrals/${ref.document_id}/decision`, { decision: 'approve' }, idem())), 'CONFLICT', 'only once');
    const grants = await sql('select beneficiary_id, definition_snapshot from reward_grants where referral_id=$1 order by beneficiary_id', [ref.document_id]);
    assert.equal(grants.length, 2);
    const amount = (id) => grants.find((x) => x.beneficiary_id === String(id)).definition_snapshot.amount;
    assert.equal(amount(team.id), 2);
    assert.equal(amount(inv.id), 1);
    const view = must(await team.get('/rewards/referral/me'), 'inviter view');
    assert.equal(view.counts.rewarded, 1);
    assert.equal(view.earnedThisMonth, 2);
    assert.ok(!JSON.stringify(view).includes(email), 'no invitee email');
    assert.ok(!JSON.stringify(view).includes(String(inv.id)), 'no invitee id');
    await sql('delete from up_users where id=$1', [inv.id]);
  });
});
