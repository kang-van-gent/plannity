'use strict';

// Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md): pure rules,
// notification routing and event payload safety. Database flows are covered by the E2E run (docs).
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/campboard-growth/rules');

test('slug: stable shape, ASCII words + random suffix, Thai-only titles still get a valid slug', () => {
  const s = G.makeSlug('Summer Glow Serum — TikTok review!', () => 'abc1234');
  assert.equal(s, 'summer-glow-serum-tiktok-review-abc1234');
  assert.ok(G.isSlug(s));
  assert.equal(G.makeSlug('รีวิวเซรั่มหน้าร้อน', () => 'x9y8z7w'), 'c-x9y8z7w');
  assert.ok(G.isSlug(G.makeSlug('a'.repeat(200))));
  assert.ok(G.makeSlug('a'.repeat(200)).length <= 80);
  for (const bad of ['', 'A-B', '-ab', 'ab-', 'a', '../x', 'a b']) assert.equal(G.isSlug(bad), false, bad);
});

test('social handle: handle or same-platform https URL only; never another host, never http', () => {
  assert.deepEqual(G.parseSocial('tiktok', '@Ploy.Reviews'), { handle: 'ploy.reviews', profileUrl: 'https://www.tiktok.com/@ploy.reviews' });
  assert.deepEqual(G.parseSocial('tiktok', 'https://www.tiktok.com/@ploy_reviews/'), { handle: 'ploy_reviews', profileUrl: 'https://www.tiktok.com/@ploy_reviews' });
  assert.deepEqual(G.parseSocial('instagram', 'https://instagram.com/ploy.cafe'), { handle: 'ploy.cafe', profileUrl: 'https://www.instagram.com/ploy.cafe' });
  assert.equal(G.parseSocial('tiktok', 'http://www.tiktok.com/@ploy'), null, 'http');
  assert.equal(G.parseSocial('tiktok', 'https://evil.example/@ploy'), null, 'other host');
  assert.equal(G.parseSocial('tiktok', 'https://user:pw@www.tiktok.com/@ploy'), null, 'credentials');
  assert.equal(G.parseSocial('instagram', 'https://www.tiktok.com/@ploy'), null, 'other platform');
  assert.equal(G.parseSocial('tiktok', '<script>'), null);
  assert.equal(G.parseSocial('ugc', 'ploy'), null, 'no account for UGC');
  assert.equal(G.parseSocial('youtube', '@my-channel').handle, 'my-channel');
  assert.equal(G.parseSocial('tiktok', 'my-channel'), null, 'dash only on youtube');
});

test('secrets: 256-bit link/session secrets, only hashes stored; codes are keyed to their grant', () => {
  const s = G.newSecret();
  assert.ok(G.isSecretShape(s));
  assert.equal(Buffer.from(s, 'base64url').length, 32);
  assert.notEqual(G.newSecret(), s);
  assert.equal(G.hashSecret(s), G.hashSecret(s));
  assert.notEqual(G.hashSecret(s), s);
  assert.equal(G.isSecretShape('short'), false);
  const code = G.newOtp();
  assert.match(code, /^\d{6}$/);
  const env = { JWT_SECRET: 'k1' };
  const h = G.hashOtp('grantA', code, env);
  assert.ok(G.sameHash(h, G.hashOtp('grantA', ` ${code} `, env)), 'whitespace ignored');
  assert.equal(G.sameHash(h, G.hashOtp('grantB', code, env)), false, 'bound to the grant');
  assert.equal(G.sameHash(h, G.hashOtp('grantA', code, { JWT_SECRET: 'k2' })), false, 'keyed');
  assert.equal(G.sameHash('', ''), false);
});

test('email helpers and grant state', () => {
  assert.equal(G.normalizeEmail('  Agency@Example.COM '), 'agency@example.com');
  assert.equal(G.isEmail('agency@example.com'), true);
  assert.equal(G.isEmail('agency@'), false);
  assert.equal(G.maskEmail('agency@example.com'), 'ag••••@example.com');
  assert.equal(G.maskEmail('a@x.co'), 'a•@x.co');
  const now = Date.parse('2026-12-16T00:00:00Z');
  const future = '2026-12-20T00:00:00Z';
  assert.equal(G.grantState({ expiresAt: future }, now), 'PENDING');
  assert.equal(G.grantState({ expiresAt: future, redeemedAt: '2026-12-15' }, now), 'ACTIVE');
  assert.equal(G.grantState({ expiresAt: '2026-12-15T00:00:00Z', redeemedAt: 'x' }, now), 'EXPIRED');
  assert.equal(G.grantState({ expiresAt: future, revokedAt: 'x' }, now), 'REVOKED');
  assert.equal(G.grantState(null), 'MISSING');
  assert.deepEqual(G.cleanScopes(['decide', 'admin', 'note']), ['read', 'note', 'decide'], 'read always; unknown dropped');
});

test('screening questions and answers: max 5, stable ids, required enforced, control chars removed', () => {
  const qs = G.cleanQuestions([{ id: 'q1', label: 'Why you?', required: true }, { label: '  ' }, { id: 'q1', label: 'Dup id' }, { label: 'x'.repeat(300) }, { label: 'a' }, { label: 'b' }, { label: 'c' }]);
  assert.equal(qs.length, 5);
  assert.equal(new Set(qs.map((q) => q.id)).size, 5, 'unique ids');
  assert.equal(qs[0].required, true);
  assert.equal(qs[2].label.length, 200);
  const { answers, errors } = G.cleanAnswers(qs.slice(0, 2), { q1: '', [qs[1].id]: 'ok\u0007', extra: 'ignored' });
  assert.deepEqual(errors, { answer_q1: 'required' });
  assert.deepEqual(answers, { [qs[1].id]: 'ok' });
  assert.deepEqual(G.cleanAnswers([{ id: 'q1', label: 'x', required: false }], { q1: 'y'.repeat(1001) }).errors, { answer_q1: 'too_long' });
  // Briefs carry questions through the shared sanitizer.
  const R = require('../src/utils/campboard-rules');
  assert.deepEqual(R.sanitizeBrief({ questions: [{ label: 'Portfolio link?', required: true }] }).questions, [{ id: 'q1', label: 'Portfolio link?', required: true }]);
  assert.deepEqual(R.sanitizeBrief({}).questions, []);
});

test('criteria: pass / fail / unknown per requirement — self-reported numbers count, missing numbers are unknown', () => {
  const brief = { deliverables: [{ platform: 'tiktok' }, { platform: 'ugc' }], eligibility: { minFollowers: 5000, region: 'bangkok' } };
  const c1 = G.criteriaChecks(brief, { socials: [{ platform: 'tiktok', followers: 8000 }] }, { region: 'bangkok' });
  assert.deepEqual(c1.map((c) => [c.key, c.state]), [['platform:tiktok', 'pass'], ['minFollowers', 'pass'], ['region', 'pass']]);
  const c2 = G.criteriaChecks(brief, { socials: [{ platform: 'instagram', followers: null }] }, {});
  assert.deepEqual(c2.map((c) => [c.key, c.state]), [['platform:tiktok', 'fail'], ['minFollowers', 'unknown'], ['region', 'unknown']]);
  assert.deepEqual(G.criteriaChecks({ deliverables: [] }, { socials: [] }), []);
});

test('review state machine maps onto existing statuses; selection is not hiring; reviewers cannot reverse', () => {
  assert.deepEqual(G.reviewAction({ status: 'APPLIED' }, 'shortlist').data, { status: 'SHORTLISTED' });
  assert.deepEqual(G.reviewAction({ status: 'APPLIED' }, 'select').data, { status: 'SHORTLISTED', outcome: 'SELECTED' });
  assert.deepEqual(G.reviewAction({ status: 'SHORTLISTED' }, 'reject').data, { status: 'REJECTED', outcome: 'NOT_SELECTED' });
  for (const s of ['OFFERED', 'ACCEPTED', 'WITHDRAWN', 'OFFER_EXPIRED']) assert.equal(G.reviewAction({ status: s }, 'select').error, 'INVALID_TRANSITION', s);
  assert.equal(G.reviewAction({ status: 'SHORTLISTED', outcome: 'SELECTED' }, 'select').error, 'INVALID_TRANSITION', 'no double select');
  assert.equal(G.reviewAction({ status: 'REJECTED' }, 'reopen').error, 'FORBIDDEN', 'reviewer cannot reopen');
  assert.deepEqual(G.reviewAction({ status: 'REJECTED' }, 'reopen', { actorType: 'BRAND' }).data, { status: 'APPLIED', outcome: null });
  assert.equal(G.reviewAction({ status: 'APPLIED' }, 'reopen', { actorType: 'BRAND' }).error, 'INVALID_TRANSITION');
  assert.equal(G.reviewAction({ status: 'APPLIED' }, 'hire').error, 'INVALID_ACTION');
});

test('logical state: overdue without a result is "unconfirmed", never a rejection', () => {
  const c = { resultDueOn: '2026-12-10' };
  assert.equal(G.logicalState({ status: 'APPLIED' }, c, '2026-12-09'), 'submitted');
  assert.equal(G.logicalState({ status: 'APPLIED' }, c, '2026-12-11'), 'result_unconfirmed');
  assert.equal(G.logicalState({ status: 'SHORTLISTED' }, c, '2026-12-11'), 'result_unconfirmed');
  assert.equal(G.logicalState({ status: 'SHORTLISTED', outcome: 'SELECTED' }, c, '2026-12-11'), 'selected');
  assert.equal(G.logicalState({ status: 'REJECTED' }, c, '2026-12-11'), 'rejected');
  assert.equal(G.logicalState({ status: 'WITHDRAWN' }, c, '2026-12-11'), 'withdrawn');
  assert.equal(G.logicalState({ status: 'ACCEPTED' }, c, '2026-12-11'), 'hired');
  assert.equal(G.logicalState({ status: 'APPLIED' }, {}, '2030-01-01'), 'submitted', 'no promised date');
});

test('sourcing brands come from configuration, not names', () => {
  const env = { CAMPBOARD_SOURCING_BRAND_IDS: ' brandAgent01, upstify0002 ,bad id,x' };
  assert.deepEqual(G.sourcingBrandIds(env), ['brandAgent01', 'upstify0002']);
  assert.equal(G.isSourcingBrand('brandAgent01', env), true);
  assert.equal(G.isSourcingBrand('Plannity Agent', env), false);
  assert.deepEqual(G.sourcingBrandIds({}), []);
});

test('transfer policy: recruitment stage, confirmed permission, no money/offers/hires, legitimate destination', () => {
  const base = { campaign: { brandId: 'agent1', lifecycle: 'RECRUITING', moderationHidden: false }, source: { permissionStatus: 'CONFIRMED' }, sourcing: ['agent1'], counts: {} };
  const dest = { documentId: 'agency1', archivedAt: null, campboardVerification: 'VERIFIED', ownerId: 9 };
  assert.deepEqual(G.transferBlockers({ ...base, dest }), []);
  assert.deepEqual(G.transferBlockers({ ...base }), [], 'no destination given: campaign-only check');
  assert.deepEqual(G.transferBlockers({ ...base, sourcing: [], dest }), ['NOT_SOURCING_BRAND']);
  assert.deepEqual(G.transferBlockers({ ...base, source: { permissionStatus: 'PENDING' }, dest }), ['PERMISSION_NOT_CONFIRMED']);
  assert.deepEqual(G.transferBlockers({ ...base, source: null, dest }), ['PERMISSION_NOT_CONFIRMED']);
  assert.deepEqual(G.transferBlockers({ ...base, campaign: { ...base.campaign, lifecycle: 'ACTIVE' }, dest }), ['NOT_RECRUITMENT_STAGE']);
  assert.deepEqual(G.transferBlockers({ ...base, counts: { offers: 1, hired: 1, assignments: 1, payments: 2, disputes: 1 }, dest }), ['OPEN_OFFERS', 'HAS_HIRES', 'HAS_ASSIGNMENTS', 'HAS_PAYMENTS', 'HAS_DISPUTES']);
  assert.deepEqual(G.transferBlockers({ ...base, pendingTransfer: true, dest }), ['TRANSFER_IN_PROGRESS']);
  assert.deepEqual(G.transferBlockers({ ...base, dest: null }), ['DESTINATION_NOT_FOUND']);
  assert.deepEqual(G.transferBlockers({ ...base, dest: { ...dest, documentId: 'agent1' } }), ['SAME_BRAND', 'DESTINATION_IS_SOURCING_BRAND']);
  assert.deepEqual(G.transferBlockers({ ...base, dest: { ...dest, campboardVerification: 'PENDING', ownerId: null, archivedAt: 'x' } }), ['DESTINATION_ARCHIVED', 'DESTINATION_UNVERIFIED', 'DESTINATION_NO_OWNER']);
  assert.deepEqual(G.transferBlockers({ campaign: null }), ['CAMPAIGN_NOT_FOUND']);
});

test('transfer state: open proposals expire; answered ones keep their status', () => {
  const now = Date.parse('2026-12-16T00:00:00Z');
  assert.equal(G.transferState({ status: 'PROPOSED', expiresAt: '2026-12-15T00:00:00Z' }, now), 'EXPIRED');
  assert.equal(G.transferState({ status: 'ACCEPTED', expiresAt: '2026-12-15T00:00:00Z' }, now), 'EXPIRED');
  assert.equal(G.transferState({ status: 'COMPLETED', expiresAt: '2026-12-15T00:00:00Z' }, now), 'COMPLETED');
  assert.equal(G.transferState({ status: 'PROPOSED', expiresAt: '2026-12-20T00:00:00Z' }, now), 'PROPOSED');
});

test('events: growth payloads validate and never carry tokens, emails or notes', () => {
  const { validate } = require('../src/platform/catalog');
  const env = (type, data) => ({ id: 'e1', type, schemaVersion: 1, occurredAt: new Date().toISOString(), aggregateType: 'x', aggregateId: 'a1', correlationId: 'c1', data });
  assert.equal(validate(env('campaign.review.opened', { campaignId: 'c', grantId: 'g' })), null);
  assert.equal(validate(env('campaign.application.reviewed', { campaignId: 'c', applicationId: 'a', action: 'select' })), null);
  assert.equal(validate(env('campaign.transfer.failed', { transferId: 't', campaignId: 'c', reasonCode: 'TRANSFER_BLOCKED' })), null);
  assert.match(validate(env('campaign.review.opened', { campaignId: 'c', grantId: 'g', token: 'secret' })), /sensitive_field/);
  assert.match(validate(env('campaign.transfer.proposed', { transferId: 't', campaignId: 'c', email: 'a@b.co' })), /sensitive_field/);
  const C = require('../src/analytics/catalog');
  assert.deepEqual(C.cleanProps('campaign_application_submitted', { quick_apply: true, new_creator: false }).props, { quick_apply: true, new_creator: false });
  assert.match(C.cleanProps('campaign_public_viewed', { token: 'x' }).error, /unexpected_property/);
  assert.equal(C.cleanProps('campaign_public_viewed', { source_channel: 'line', utm_source: 'line_oa' }).error, undefined);
  assert.ok(C.FUNNELS.campboard_public_apply);
});

test('notices: selection → one creator notice; overdue → "unconfirmed"; transfer goes to the destination owner', async () => {
  const { RULES } = require('../src/notifications/recipients');
  const app = { documentId: 'a1', status: 'SHORTLISTED', profile: { user: { id: 7 } }, campaign: { documentId: 'c1', title: 'Launch', brand: { name: 'Acme' } } };
  const L = {
    application: async () => app, campaign: async () => ({ documentId: 'c1', title: 'Launch' }),
    campaignTransfer: async () => ({ documentId: 't1', destinationBrandId: 'b2', requestedBy: '42' }),
    brand: async (id) => ({ documentId: id, name: id === 'b2' ? 'Agency' : 'Agent', owner: { id: id === 'b2' ? 9 : 3 } }),
    members: async () => [], applicantsOf: async () => ['7', '8'],
  };
  const [sel] = await RULES['campaign.application.decided']({ data: { applicationId: 'a1', status: 'SELECTED' } }, L);
  assert.equal(sel.templateKey, 'cb.application_selected');
  assert.equal(sel.userId, '7');
  assert.equal(sel.params.note, undefined, 'no internal note');
  const [over] = await RULES['campaign.result.overdue']({ data: { applicationId: 'a1', campaignId: 'c1' } }, L);
  assert.equal(over.templateKey, 'cb.result_overdue');
  const [prop] = await RULES['campaign.transfer.proposed']({ data: { transferId: 't1', campaignId: 'c1' } }, L);
  assert.equal(prop.userId, '9');
  assert.deepEqual(prop.resource, { type: 'campaign_transfer', id: 't1' });
  const [ans] = await RULES['campaign.transfer.answered']({ data: { transferId: 't1', campaignId: 'c1', status: 'ACCEPTED' } }, L);
  assert.equal(ans.userId, '42');
  assert.equal(ans.category, 'STAFF');
  const done = await RULES['campaign.transfer.completed']({ data: { transferId: 't1', campaignId: 'c1', fromBrandId: 'b1', toBrandId: 'b2' } }, L);
  assert.deepEqual(done.map((n) => [n.userId, n.templateKey]), [['9', 'cb.transfer_received'], ['3', 'cb.transfer_sent'], ['7', 'cb.campaign_owner_changed'], ['8', 'cb.campaign_owner_changed']]);
  assert.equal(done[1].resource, undefined, 'old owner gets no link (access ended)');
});

test('capabilities and staff permission: transfer module is Super Admin only', () => {
  const perms = require('../src/platform/permissions');
  assert.equal(perms.roleHas('SUPER_ADMIN', 'platform.campaign.transfer'), true);
  for (const r of ['MODERATOR', 'SUPPORT', 'FINANCE_REVIEWER', 'GROWTH_MANAGER']) assert.equal(perms.roleHas(r, 'platform.campaign.transfer'), false, r);
  const caps = require('../src/platform/capabilities');
  assert.equal(caps.flag('campboard_transfer', { CAMPBOARD_TRANSFER_ENABLED: 'true' }), true);
  assert.equal(caps.flag('campboard_public_apply', { CAMPBOARD_PUBLIC_APPLY_ENABLED: '1' }), false);
  // C09: the transfer console slot has no create/edit campaign route.
  const routes = require('../src/api/platform/routes/admin').routes ?? require('../src/api/platform/routes/admin').default?.routes;
  const transfer = routes.filter((r) => r.path.includes('/campboard/transfers'));
  assert.ok(transfer.length >= 5);
  assert.ok(!routes.some((r) => /\/campboard\/campaigns?(\/|$)/.test(r.path) && ['POST', 'PUT', 'PATCH'].includes(r.method)), 'no staff campaign CRUD');
});
