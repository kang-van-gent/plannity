'use strict';
/**
 * CampBoard end-to-end against a running Strapi + Postgres (plannity-campboard-spec.md §17).
 * LOCAL ONLY — it wipes every CampBoard table and uses the *.test accounts:
 *
 *   node scripts/seed-test-accounts.js
 *   CAMPBOARD_ENABLED=true npm run develop            # or any port, then point CAMPBOARD_IT_API at it
 *   CAMPBOARD_IT_API=http://localhost:1337/api node --test test/campboard.integration.test.js
 *
 * Staff steps (identity / social / brand verification) are done in SQL, exactly as staff do them
 * in the admin. Concurrency checks fire requests in parallel: publish once, one slot for two
 * offers, one application, one payment per idempotency key, no overpayment.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const API = process.env.CAMPBOARD_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set CAMPBOARD_IT_API to run' : !local ? 'CAMPBOARD_IT_API must be localhost (this test wipes data)' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const PW = 'Plannity123!';

function dbEnv() {
  const file = path.join(__dirname, '..', '.env');
  const env = { ...process.env };
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && env[m[1]] === undefined) env[m[1]] = m[2]; }
  return env;
}

test('CampBoard end to end', { skip, timeout: 300_000 }, async (t) => {
  const { Client } = require('pg');
  const e = dbEnv();
  const db = new Client({ host: e.DATABASE_HOST, port: Number(e.DATABASE_PORT || 5432), database: e.DATABASE_NAME, user: e.DATABASE_USERNAME, password: e.DATABASE_PASSWORD });
  await db.connect();
  t.after(() => db.end());
  const sql = async (q, p) => (await db.query(q, p)).rows;
  const uid = () => Math.random().toString(36).slice(2);

  async function login(email) {
    let j;
    // Strapi's sign-in rate limiter trips on back-to-back runs: wait it out instead of failing.
    for (let attempt = 0; attempt < 12; attempt++) {
      const r = await fetch(`${API}/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: email, password: PW }) });
      j = await r.json();
      if (r.status !== 429) break;
      await new Promise((ok) => setTimeout(ok, 10_000));
    }
    assert.ok(j.jwt, `login ${email}: ${JSON.stringify(j).slice(0, 160)}`);
    const call = async (method, p, data, headers = {}) => {
      const res = await fetch(`${API}${p}`, { method, headers: { authorization: `Bearer ${j.jwt}`, 'content-type': 'application/json', ...headers }, body: data === undefined ? undefined : JSON.stringify({ data }) });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, data: body.data, error: body.error };
    };
    return { id: j.user.id, get: (p) => call('GET', p), post: (p, d = {}, h) => call('POST', p, d, h), put: (p, d) => call('PUT', p, d), patch: (p, d) => call('PATCH', p, d) };
  }
  const must = (r, what) => { assert.ok(r.status < 400, `${what}: ${r.status} ${JSON.stringify(r.error)}`); return r.data; };
  const code = (r) => r.error?.code;

  // ---- fresh state
  await fetch(`${API}/auth/local/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'creator2@plannity.test', email: 'creator2@plannity.test', password: PW }) });
  // Workroom chat rooms belong to assignments: wipe them too (the tables exist once chat is installed).
  await sql(`delete from chat_messages; delete from chat_read_cursors; delete from chat_mutes; delete from chat_reports; delete from chat_restrictions; delete from chat_conversations;`).catch(() => {});
  await sql(`delete from cb_campaign_payments; delete from cb_campaign_disputes; delete from cb_campaign_assignments; delete from cb_campaign_applications; delete from cb_campaigns;
    delete from cb_creator_social_accounts; delete from cb_creator_profiles; delete from cb_creator_external_jobs;
    update up_users set campboard_prefs = null, confirmed = true where email like '%plannity.test';
    update brands set campboard_verification = 'NOT_STARTED', campboard_verification_requested_at = null;
    delete from credit_ledgers where operation_key like 'campaign_publish:%';`);
  const team = await login('team@plannity.test'); // brand owner (Team Bakery)
  const studio = await login('studio@plannity.test'); // outside creator
  const solo = await login('solo@plannity.test'); // editor in Team Bakery → own-brand rules
  const c2 = await login('creator2@plannity.test'); // second outside creator
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const add = (n) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const s = {};

  await t.test('account preferences live on the user', async () => {
    assert.equal((await team.get('/campboard/prefs')).data.accountTypes.length, 0);
    const pr = must(await team.patch('/campboard/prefs', { accountTypes: ['brand', 'creator', 'nope'], activeView: 'creator' }), 'prefs');
    assert.deepEqual(pr.accountTypes, ['brand', 'creator']);
    assert.equal((await team.patch('/campboard/prefs', { accountTypes: ['brand'] })).data.activeView, 'hiring', 'creator view needs creator mode');
    const anon = await fetch(`${API}/campboard/board`);
    assert.ok([401, 403].includes(anon.status), 'anonymous is refused');
  });

  await t.test('creator onboarding and staff verification', async () => {
    const bad = await studio.put('/campboard/creator', { displayName: '', categories: [] });
    assert.equal(bad.status, 400);
    assert.ok(bad.error.fieldErrors.displayName && bad.error.fieldErrors.categories);
    for (const [u, name] of [[studio, 'Studio Creator'], [solo, 'Solo Creator'], [c2, 'Creator Two']]) {
      must(await u.put('/campboard/creator', { displayName: name, bio: 'hi', categories: ['food'], languages: ['th'], region: 'bangkok', portfolioLinks: ['https://example.com/a'], rateFromSatang: 100000, visibility: 'MARKETPLACE', availability: 'AVAILABLE', ageConfirmed: true }), 'profile');
      assert.equal(must(await u.post('/campboard/creator/terms'), 'terms').status, 'ACTIVE');
      must(await u.post('/campboard/creator/socials', { platform: 'tiktok', handle: `@${name.toLowerCase().replace(/\s/g, '')}`, followers: 12000 }), 'social');
      const sid = (await u.get('/campboard/creator')).data.socials[0].id;
      assert.match(must(await u.post(`/campboard/creator/socials/${sid}/challenge`), 'challenge').socials[0].challengeCode, /^PLN-[A-F0-9]{6}$/);
      assert.equal(must(await u.post(`/campboard/creator/socials/${sid}/challenge/submit`), 'submit').socials[0].ownership, 'PENDING_REVIEW');
      assert.equal(must(await u.post('/campboard/creator/identity'), 'identity').identity.status, 'PENDING');
    }
    // A second, unverified claim on someone's handle is allowed until review…
    assert.equal((await solo.post('/campboard/creator/socials', { platform: 'tiktok', handle: 'studiocreator' })).status, 200);
    // …staff verify (what the admin hooks do)…
    await sql(`update cb_creator_profiles set identity_status='VERIFIED', identity_verified_at=now(), identity_expires_at=now()+interval '1 year';
      update cb_creator_social_accounts set ownership='VERIFIED', verified_at=now(), verified_key=platform||':'||handle where ownership='PENDING_REVIEW';`);
    // …and the database refuses a second verified owner of the same account.
    await assert.rejects(sql(`update cb_creator_social_accounts set ownership='VERIFIED', verified_key='tiktok:studiocreator' where handle='studiocreator' and verified_key is null`), /duplicate key/);
    assert.equal((await c2.post('/campboard/creator/socials', { platform: 'tiktok', handle: 'studiocreator' })).status, 409);
  });

  await t.test('draft, brand verification and publish exactly once', async () => {
    const brands = must(await team.get('/brands'), 'brands');
    s.brandId = brands.find((b) => b.name === 'Team Bakery').documentId;
    s.brief = { title: 'Integration drip coffee', type: 'KOC_REVIEW', objective: 'AWARENESS', category: 'food', description: 'Brew all three flavours and explain the difference simply please.',
      deliverables: [{ key: 'tt', platform: 'tiktok', format: 'SHORT_VIDEO', quantity: 1, requiresDraft: true, revisionLimit: 1, guidance: '' }],
      eligibility: { categories: ['food'], region: null, minFollowers: null }, cashPerCreatorSatang: 120000, giftValueSatang: 0, giftDescription: '', paymentTermDays: 7, withholdingNote: '',
      shippingRequired: false, rights: { scope: 'ORGANIC', termDays: 90, channels: 'FB' }, disclosure: '#ad', permittedClaims: '', dates: { applicationClosesAt: add(5), draftDueDate: null, publishDueDate: add(10) }, evil: '<script>' };
    const bad = await team.post('/campboard/campaigns', { brandId: s.brandId, slotLimit: 1, budgetSatang: 100, brief: { ...s.brief, cashPerCreatorSatang: 0 } });
    assert.equal(bad.error?.fieldErrors?.cash, 'no_compensation');
    assert.equal((await studio.post('/campboard/campaigns', { brandId: s.brandId, slotLimit: 1, budgetSatang: 200000, brief: s.brief })).status, 404, 'no probing other brands');
    let camp = must(await team.post('/campboard/campaigns', { brandId: s.brandId, slotLimit: 1, budgetSatang: 150000, brief: s.brief }), 'draft');
    assert.equal(camp.lifecycle, 'DRAFT');
    assert.equal(camp.brief.evil, undefined, 'unknown brief fields are stripped');
    const soloView = must(await solo.get(`/campboard/campaigns/${camp.id}`), 'solo view');
    assert.equal(soloView.caps.finance, false); assert.equal(soloView.money.budgetSatang, 0);
    assert.equal((await studio.get(`/campboard/board/${camp.id}`)).status, 404, 'drafts are not listed');
    await team.get(`/campboard/campaigns/${camp.id}/publish-quote`); // creates the wallet
    await sql(`update credit_wallets set available=25 where id in (select credit_wallet_id from credit_wallets_user_lnk where user_id=$1)`, [team.id]);
    assert.equal(code(await team.post(`/campboard/campaigns/${camp.id}/publish`, { expectedVersion: camp.version, acknowledgedFeeCredits: 10, idempotencyKey: 'k1' })), 'VERIFICATION_REQUIRED');
    assert.equal((await solo.post(`/campboard/brands/${s.brandId}/verification`)).status, 403, 'editors cannot request brand verification');
    assert.equal(must(await team.post(`/campboard/brands/${s.brandId}/verification`), 'request').status, 'PENDING');
    await sql(`update brands set campboard_verification='VERIFIED', campboard_verification_reviewed_at=now() where campboard_verification='PENDING'`);
    assert.equal(code(await solo.post(`/campboard/campaigns/${camp.id}/publish`, { expectedVersion: camp.version, acknowledgedFeeCredits: 10, idempotencyKey: 'k0' })), 'FORBIDDEN', 'only the billing owner spends credits');
    assert.equal(code(await team.post(`/campboard/campaigns/${camp.id}/publish`, { expectedVersion: camp.version, acknowledgedFeeCredits: 5, idempotencyKey: 'k1' })), 'CONFLICT', 'never charge a fee the user did not see');
    const results = await Promise.all(['k1', 'k1', 'k2'].map((k) => team.post(`/campboard/campaigns/${camp.id}/publish`, { expectedVersion: camp.version, acknowledgedFeeCredits: 10, idempotencyKey: k })));
    assert.ok(results.every((r) => r.status === 200 || ['INVALID_TRANSITION', 'VERSION_CONFLICT'].includes(code(r))));
    const [{ available }] = await sql(`select w.available from credit_wallets w join credit_wallets_user_lnk l on l.credit_wallet_id=w.id where l.user_id=$1`, [team.id]);
    const [{ count }] = await sql(`select count(*)::int as count from credit_ledgers where operation_key=$1`, [`campaign_publish:${camp.id}`]);
    assert.equal(count, 1); assert.equal(available, 15, '3 concurrent publishes → charged once');
    camp = must(await team.get(`/campboard/campaigns/${camp.id}`), 'camp');
    assert.equal(camp.lifecycle, 'RECRUITING');
    s.camp = camp;
  });

  await t.test('board, eligibility and applications', async () => {
    const board = must(await studio.get('/campboard/board?platform=tiktok&search=drip'), 'board');
    assert.ok(board.data.some((c) => c.id === s.camp.id));
    assert.ok(!JSON.stringify(board).includes('budgetSatang'), 'the board never shows budgets');
    await sql(`update up_users set confirmed=false where email='creator2@plannity.test'`);
    const el0 = must(await c2.get(`/campboard/board/${s.camp.id}/eligibility`), 'el0');
    assert.equal(el0.checks.find((x) => x.key === 'email').ok, false, 'unconfirmed email blocks applying');
    await sql(`update up_users set confirmed=true where email='creator2@plannity.test'`);
    assert.equal((await solo.post(`/campboard/campaigns/${s.camp.id}/applications`, { briefRevision: 1, selectedSocialIds: [], pitch: '', acknowledgedFeeCredits: 0 })).status, 403, 'members cannot apply to their own brand');
    const el = must(await studio.get(`/campboard/board/${s.camp.id}/eligibility`), 'el');
    assert.ok(el.eligible);
    assert.equal(code(await studio.post(`/campboard/campaigns/${s.camp.id}/applications`, { briefRevision: 9, selectedSocialIds: el.usableSocialIds, pitch: 'x', acknowledgedFeeCredits: 0 })), 'VERSION_CONFLICT');
    const both = await Promise.all([0, 1].map(() => studio.post(`/campboard/campaigns/${s.camp.id}/applications`, { briefRevision: 1, selectedSocialIds: el.usableSocialIds, pitch: 'Love coffee', acknowledgedFeeCredits: 0 })));
    assert.equal(both.filter((r) => r.status === 200).length, 1, 'two simultaneous applications → one');
    s.appStudio = both.find((r) => r.status === 200).data;
    const el2 = must(await c2.get(`/campboard/board/${s.camp.id}/eligibility`), 'el2');
    s.appC2 = must(await c2.post(`/campboard/campaigns/${s.camp.id}/applications`, { briefRevision: 1, selectedSocialIds: el2.usableSocialIds, pitch: 'Me too', acknowledgedFeeCredits: 0 }), 'apply c2');
    assert.equal((await c2.get(`/campboard/campaigns/${s.camp.id}/applications`)).status, 404, 'creators cannot list applicants');
    const apps = must(await team.get(`/campboard/campaigns/${s.camp.id}/applications`), 'apps');
    assert.equal(apps.length, 2); assert.ok(!JSON.stringify(apps).includes('email'), 'no contact details');
  });

  await t.test('offers: one slot, expiry, acceptance', async () => {
    const offers = await Promise.all([s.appStudio, s.appC2].map((a) => team.post(`/campboard/applications/${a.id}/offer`, { grossSatang: 120000, withholdingSatang: 3600, expiresInHours: 48, message: 'Welcome', version: a.version })));
    assert.equal(offers.filter((r) => r.status === 200).length, 1, 'slot limit 1 → one offer');
    assert.ok(offers.some((r) => code(r) === 'CAPACITY_REACHED'));
    const winIdx = offers.findIndex((r) => r.status === 200);
    s.winner = winIdx === 0 ? studio : c2; s.loser = winIdx === 0 ? c2 : studio;
    const won = offers[winIdx].data; const lost = winIdx === 0 ? s.appC2 : s.appStudio;
    assert.equal(won.offer.netSatang, 116400);
    assert.equal(code(await s.loser.post(`/campboard/applications/${won.id}/offer/accept`)), 'NOT_FOUND');
    await sql(`update cb_campaign_applications set offer_expires_at=now()-interval '1 minute' where offer_status='PENDING'`);
    assert.equal(code(await s.winner.post(`/campboard/applications/${won.id}/offer/accept`)), 'OFFER_EXPIRED', 'expired offers are never accepted');
    const again = must(await team.get(`/campboard/campaigns/${s.camp.id}/applications`), 'apps').find((a) => a.id === won.id);
    assert.equal(again.status, 'OFFER_EXPIRED', 'expiry releases the slot');
    const re = must(await team.post(`/campboard/applications/${won.id}/offer`, { grossSatang: 120000, withholdingSatang: 0, expiresInHours: 24, message: '', version: again.version }), 're-offer');
    assert.equal(re.offer.id.endsWith('.o2'), true, 'second offer on the same application');
    assert.equal(code(await team.post(`/campboard/applications/${lost.id}/offer`, { grossSatang: 200000, withholdingSatang: 0, expiresInHours: 24, message: '', version: lost.version })), 'CAPACITY_REACHED');
    const acc = must(await s.winner.post(`/campboard/applications/${re.id}/offer/accept`), 'accept');
    assert.equal(acc.status, 'ACCEPTED'); assert.ok(acc.assignmentId);
    assert.equal(code(await s.winner.post(`/campboard/applications/${re.id}/offer/accept`)), 'INVALID_TRANSITION');
    const [{ n }] = await sql(`select count(*)::int as n from cb_campaign_assignments`);
    assert.equal(n, 1);
    s.asgId = acc.assignmentId;
  });

  await t.test('workroom: links, revisions, posting, delivery', async () => {
    assert.equal((await s.loser.get(`/campboard/assignments/${s.asgId}`)).status, 404);
    assert.equal((await solo.get(`/campboard/assignments/${s.asgId}`)).status, 200);
    const asg = must(await s.winner.get(`/campboard/assignments/${s.asgId}`), 'asg');
    const dl = asg.deliverables[0];
    assert.equal(code(await s.winner.post(`/campboard/deliverables/${dl.id}/revisions`, { url: 'http://evil.example/x' })), 'INVALID_EXTERNAL_URL');
    assert.equal(code(await s.winner.post(`/campboard/deliverables/${dl.id}/revisions`, { url: 'https://evil.example/x' })), 'SOURCE_NOT_SUPPORTED');
    must(await s.winner.post(`/campboard/deliverables/${dl.id}/revisions`, { url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', notes: 'v1' }), 'v1');
    assert.equal(code(await solo.post(`/campboard/deliverables/${dl.id}/review`, { action: 'request_revision', notes: 'x' })), 'INVALID_INPUT');
    must(await solo.post(`/campboard/deliverables/${dl.id}/review`, { action: 'request_revision', notes: 'Show the sachet earlier' }), 'rev');
    must(await s.winner.post(`/campboard/deliverables/${dl.id}/revisions`, { url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012346/view', notes: 'v2' }), 'v2');
    assert.equal(code(await team.post(`/campboard/deliverables/${dl.id}/review`, { action: 'request_revision', notes: 'One more change' })), 'INVALID_TRANSITION', 'revision limit');
    must(await team.post(`/campboard/deliverables/${dl.id}/review`, { action: 'approve', notes: '' }), 'approve');
    assert.equal(code(await s.winner.post(`/campboard/deliverables/${dl.id}/evidence`, { url: 'https://www.tiktok.com/@x/video/123', publishedAt: today, disclosureAcknowledged: false })), 'INVALID_INPUT');
    must(await s.winner.post(`/campboard/deliverables/${dl.id}/evidence`, { url: 'https://www.tiktok.com/@studiocreator/video/7311111111111111111', publishedAt: today, disclosureAcknowledged: true }), 'evidence');
    const done = must(await team.post(`/campboard/deliverables/${dl.id}/accept`), 'accept');
    assert.equal(done.workState, 'DELIVERED'); assert.equal(done.paymentState, 'AWAITING_PAYMENT'); assert.equal(done.paymentDueDate, add(7));
    assert.equal(done.deliverables[0].revisions.length, 2, 'every submission is kept');
    assert.equal(done.deliverables[0].evidence.verificationState, 'USER_REPORTED');
    assert.ok(done.events.length >= 8, 'timeline recorded every step');
  });

  await t.test('direct payments', async () => {
    const pay = (u, amountSatang, extra = {}) => u.post(`/campboard/assignments/${s.asgId}/payments`, { amountSatang, transferDate: today, maskedReference: '', note: '', idempotencyKey: uid(), ...extra });
    assert.equal(code(await pay(s.winner, 1)), 'FORBIDDEN');
    assert.equal(code(await pay(solo, 1)), 'FORBIDDEN', 'editors cannot report payments');
    assert.equal(code(await pay(team, 50000, { maskedReference: '123-4-56789-0123456789012345' })), 'INVALID_INPUT', 'no full account numbers');
    const k = uid();
    await Promise.all([0, 1, 2].map(() => pay(team, 50000, { idempotencyKey: k, maskedReference: 'x1234' })));
    const [{ n }] = await sql(`select count(*)::int as n from cb_campaign_payments where idempotency_key=$1`, [k]);
    assert.equal(n, 1, 'same payment ×3 → one record');
    assert.equal(code(await pay(team, 70001)), 'PAYMENT_AMOUNT_EXCEEDED');
    const rest = await Promise.all([0, 1].map(() => pay(team, 70000)));
    assert.equal(rest.filter((r) => r.status === 200).length, 1, 'two "pay the rest" at once → one fits');
    const asg = must(await s.winner.get(`/campboard/assignments/${s.asgId}`), 'asg');
    assert.equal(asg.paymentState, 'PAYMENT_SUBMITTED');
    must(await s.winner.post(`/campboard/payments/${asg.payments[0].id}/confirm`, { note: '' }), 'confirm 1');
    assert.equal(code(await team.post(`/campboard/payments/${asg.payments[1].id}/confirm`, { note: '' })), 'FORBIDDEN', 'only the creator confirms');
    const fin = must(await s.winner.post(`/campboard/payments/${asg.payments[1].id}/confirm`, { note: '' }), 'confirm 2');
    assert.equal(fin.paymentState, 'CONFIRMED'); assert.equal(fin.workState, 'COMPLETED'); assert.ok(fin.completedAt);
  });

  await t.test('dashboards, privacy, comments, disputes, external jobs', async () => {
    const ov = must(await team.get('/campboard/overview'), 'overview');
    assert.equal(ov.money.paidNetSatang, 120000); assert.equal(ov.creditsConsumed, 10); assert.equal(ov.recruiting.fillRate, 1);
    assert.equal(must(await solo.get('/campboard/overview'), 'solo ov').money.paidNetSatang, 0, 'editors do not see money');
    const ex = must(await s.winner.post('/campboard/external-jobs', { clientName: 'LINE client', title: 'Review', platform: 'tiktok', source: 'LINE', grossSatang: 300000, status: 'DELIVERED' }), 'job');
    must(await s.winner.post(`/campboard/external-jobs/${ex.id}/payments`, { amountSatang: 300000, receivedAt: today, note: '' }), 'job pay');
    assert.equal((await team.get(`/campboard/external-jobs/${ex.id}`)).status, 404, 'external jobs are private');
    const earn = must(await s.winner.get(`/campboard/earnings?from=${today.slice(0, 8)}01&to=${add(1)}&source=all`), 'earnings');
    assert.equal(earn.received.marketplaceSatang, 120000); assert.equal(earn.received.externalSatang, 300000);
    const xss = must(await s.winner.post(`/campboard/assignments/${s.asgId}/comments`, { text: '<img src=x onerror=alert(1)>hi' }), 'comment');
    assert.ok(!xss.events[0].comment.includes('<'));
    assert.equal(code(await team.post(`/campboard/assignments/${s.asgId}/disputes`, { reason: 'OTHER', details: 'too short' })), 'INVALID_INPUT');
    const dsp = must(await s.winner.post(`/campboard/assignments/${s.asgId}/disputes`, { reason: 'UNAUTHORIZED_CHANGE', details: 'The brand is running my video as a paid ad, which we did not agree.' }), 'dispute');
    assert.equal(dsp.disputes.length, 1); assert.equal(dsp.workState, 'COMPLETED', 'a rights dispute after completion keeps the job completed');
    assert.equal(code(await team.post(`/campboard/assignments/${s.asgId}/disputes`, { reason: 'OTHER', details: 'A second case at the same time.' })), 'INVALID_TRANSITION');
  });

  await t.test('change requests need the other side', async () => {
    // A second campaign + assignment to exercise amendments on open work.
    let camp = must(await team.post('/campboard/campaigns', { brandId: s.brandId, slotLimit: 2, budgetSatang: 400000, brief: { ...s.brief, title: 'Second campaign' } }), 'draft2');
    camp = must(await team.post(`/campboard/campaigns/${camp.id}/publish`, { expectedVersion: camp.version, acknowledgedFeeCredits: 10, idempotencyKey: uid() }), 'publish2');
    const el = must(await studio.get(`/campboard/board/${camp.id}/eligibility`), 'el');
    const app = must(await studio.post(`/campboard/campaigns/${camp.id}/applications`, { briefRevision: 1, selectedSocialIds: el.usableSocialIds, pitch: '', acknowledgedFeeCredits: 0 }), 'apply');
    const off = must(await team.post(`/campboard/applications/${app.id}/offer`, { grossSatang: 120000, withholdingSatang: 0, expiresInHours: 24, message: '', version: app.version }), 'offer');
    const acc = must(await studio.post(`/campboard/applications/${off.id}/offer/accept`), 'accept');
    // Editing a live campaign creates a new brief revision; the accepted terms do not change.
    const upd = must(await team.put(`/campboard/campaigns/${camp.id}`, { slotLimit: 2, budgetSatang: 400000, brief: { ...s.brief, title: 'Second campaign (edited)' }, version: (await team.get(`/campboard/campaigns/${camp.id}`)).data.version }), 'edit live');
    assert.equal(upd.brief.revisionNumber, 2);
    let asg = must(await studio.get(`/campboard/assignments/${acc.assignmentId}`), 'asg2');
    assert.equal(asg.terms.title, 'Second campaign', 'accepted terms are frozen');
    asg = must(await studio.post(`/campboard/assignments/${asg.id}/amendments`, { kind: 'DEADLINE', reason: 'Shipping was late', publishDueDate: add(20) }), 'propose');
    const m = asg.amendments[0];
    assert.equal(asg.terms.dates.publishDueDate, add(10), 'old terms stay until agreed');
    assert.equal(code(await studio.post(`/campboard/amendments/${m.id}/accept`)), 'FORBIDDEN', 'the proposer cannot accept their own request');
    asg = must(await team.post(`/campboard/amendments/${m.id}/accept`), 'accept change');
    assert.equal(asg.terms.dates.publishDueDate, add(20)); assert.equal(asg.deliverables[0].dueDate, add(20));
    asg = must(await team.post(`/campboard/assignments/${asg.id}/amendments`, { kind: 'CANCELLATION', reason: 'Product recalled', settlementSatang: 30000 }), 'cancel req');
    asg = must(await studio.post(`/campboard/amendments/${asg.amendments[1].id}/accept`), 'agree cancel');
    assert.ok(asg.cancelledAt); assert.equal(asg.netDueSatang, 30000, 'settlement replaces the net pay');
  });

  await t.test('campaign completes once everything is settled', async () => {
    const fin = must(await team.get(`/campboard/campaigns/${s.camp.id}`), 'final');
    assert.equal(fin.recruitmentState, 'CLOSED'); assert.equal(fin.lifecycle, 'COMPLETED');
    assert.equal(code(await team.post(`/campboard/campaigns/${s.camp.id}/recruitment`, { action: 'resume' })), 'INVALID_TRANSITION');
  });
});
