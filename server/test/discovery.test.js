'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const knex = require('knex');

const X = require('../src/campboard-discovery/rules');
const R = require('../src/utils/campboard-rules');
const { seedTemplates, TEMPLATES } = require('../src/campboard-discovery/seed-templates');
const { createDiscovery, clearTermCache } = require('../src/campboard-discovery/service');
const catalog = require('../src/platform/catalog');
const analytics = require('../src/analytics/catalog');
const { activityFor, UID } = require('../src/analytics/producers');
const perms = require('../src/platform/permissions');

// ---------------------------------------------------------------- taxonomy
test('taxonomy seeds: stable unique keys, every niche is a valid CampBoard category, parents exist', () => {
  const terms = X.seedTerms();
  const keys = terms.map((t) => t.termKey);
  assert.equal(new Set(keys).size, keys.length);
  for (const t of terms) {
    assert.match(t.slug, X.SLUG);
    assert.ok(t.labelTh && t.labelEn, t.slug);
    if (t.kind === 'NICHE') assert.ok(R.CATEGORIES.includes(t.slug), `${t.slug} must stay valid in briefs and profiles`);
    if (t.parentSlug) assert.ok(terms.some((p) => p.kind === t.kind && p.slug === t.parentSlug), t.slug);
  }
  // Existing categories all exist as niches (no data migration, nothing becomes unlabeled).
  for (const c of ['beauty', 'food', 'travel', 'lifestyle', 'fitness', 'tech', 'fashion', 'parenting', 'pets', 'gaming', 'education', 'home']) assert.ok(terms.some((t) => t.kind === 'NICHE' && t.slug === c), c);
  // Creator types are self-selected labels, never derived from follower counts.
  assert.ok(terms.filter((t) => t.kind === 'CREATOR_TYPE').every((t) => !/\d/.test(t.labelEn)));
});

test('niche hierarchy expands and Thai/English aliases match', () => {
  const terms = X.seedTerms();
  assert.deepEqual(X.expandNiches(['industrial'], terms).sort(), ['automotive', 'chemical', 'construction', 'industrial']);
  assert.deepEqual(X.expandNiches(['food'], terms), ['food']);
  assert.ok(X.nichesMatching('เคมี', terms).includes('chemical'));
  assert.ok(X.nichesMatching('Chemistry', terms).includes('chemical'));
  assert.deepEqual(X.nichesMatching('a', terms), [], 'one letter matches nothing');
});

test('extendCategories adds staff niches, never removes or accepts junk', () => {
  const before = R.CATEGORIES.length;
  R.extendCategories(['solar_energy', 'BAD SLUG', 'food']);
  assert.ok(R.CATEGORIES.includes('solar_energy'));
  assert.ok(!R.CATEGORIES.includes('BAD SLUG'));
  assert.equal(R.CATEGORIES.length, before + 1);
  assert.equal(R.sanitizeBrief({ category: 'solar_energy' }).category, 'solar_energy');
});

test('cleanTerm validates admin input', () => {
  assert.deepEqual(Object.keys(X.cleanTerm({ kind: 'NICHE', slug: 'Bad Slug', labelTh: '', labelEn: 'x' }, { creating: true }).fieldErrors).sort(), ['labelTh', 'slug']);
  const ok = X.cleanTerm({ kind: 'INDUSTRY', slug: 'solar', labelTh: 'พลังงาน', labelEn: 'Solar', aliases: [' PV ', 'pv', ''], meta: { suggestedNiches: ['industrial', 'x y'], claimsRequired: true } }, { creating: true });
  assert.deepEqual(ok.fieldErrors, {});
  assert.deepEqual(ok.data.aliases, ['pv']);
  assert.deepEqual(ok.data.meta, { suggestedNiches: ['industrial'], claimsRequired: true });
});

// ---------------------------------------------------------------- templates
test('template defaults can never carry budget, pay, follower minimums, claims or dates', () => {
  const d = X.sanitizeDefaults({
    type: 'SPONSORED', outline: 'x', budgetSatang: 999, cashPerCreatorSatang: 5, giftValueSatang: 5, permittedClaims: 'cures everything',
    eligibility: { categories: ['food'], minFollowers: 10000, creatorTypes: ['expert', 'BAD'] }, dates: { applicationClosesAt: '2027-01-01' },
    deliverables: [{ platform: 'tiktok', format: 'SHORT_VIDEO', quantity: 99, revisionLimit: 99 }],
  });
  const flat = JSON.stringify(d);
  for (const k of ['budget', 'cash', 'gift', 'permittedClaims', 'minFollowers', 'applicationClosesAt', 'cures']) assert.ok(!flat.includes(k), k);
  assert.equal(d.deliverables[0].quantity, 1, 'out-of-range quantity falls back to a safe default');
  assert.equal(d.deliverables[0].revisionLimit, 1);
  assert.deepEqual(d.eligibility.creatorTypes, ['expert']);
});

test('prefill: money starts empty, dates come from offsets, examples and claims are flagged', () => {
  const p = X.prefill({ type: 'KOC_REVIEW', outline: 'o', deliverables: [{ platform: 'tiktok' }], timeline: { closeInDays: 5, draftInDays: 9, publishInDays: 12 }, checklist: ['a'] }, '2027-03-01', { industry: { slug: 'chemical', meta: { claimsRequired: true } } });
  assert.equal(p.brief.cashPerCreatorSatang, 0);
  assert.equal(p.brief.giftValueSatang, 0);
  assert.equal(p.budgetSatang, 0);
  assert.equal(p.brief.eligibility.minFollowers, null);
  assert.equal(p.brief.permittedClaims, '');
  assert.deepEqual(p.brief.dates, { applicationClosesAt: '2027-03-06', draftDueDate: '2027-03-10', publishDueDate: '2027-03-13' });
  assert.ok(p.exampleFields.includes('dates'));
  assert.equal(p.claimsRequired, true);
  assert.ok(p.checklist.includes('claims'));
  assert.equal(p.industryKey, 'chemical');
  // A prefilled draft cannot be saved as-is: the brand must state its own pay and budget.
  const e = R.validateCampaignDraft({ slotLimit: p.slotLimit, budgetSatang: p.budgetSatang, brief: R.sanitizeBrief({ ...p.brief, title: 'A campaign' }) }, '2027-03-01');
  assert.equal(e.cash, 'no_compensation');
});

test('seed templates: both languages, valid defaults, the seven starter types, nothing invented', () => {
  const rows = seedTemplates();
  assert.equal(rows.length, TEMPLATES.length * 2);
  assert.deepEqual(TEMPLATES.map((t) => t.slug), ['product_review', 'ugc_production', 'product_seeding', 'store_visit', 'affiliate', 'double_date_promo', 'technical_demo']);
  for (const r of rows) {
    const { data, fieldErrors } = X.cleanTemplate({ ...r, locale: r.language, defaults: r.defaults }, { creating: true });
    assert.deepEqual(fieldErrors, {}, r.templateKey);
    assert.ok(data.defaults.disclosure, `${r.templateKey} has a disclosure`);
    assert.ok(!/\d{3,}\s*(บาท|baht|฿|THB)/i.test(JSON.stringify(r)), `${r.templateKey} quotes no money`);
  }
  const seeding = X.sanitizeDefaults(rows.find((r) => r.templateKey === 'product_seeding:en').defaults);
  assert.equal(seeding.compensationKind, 'GIFTED');
  assert.ok(seeding.checklist.some((c) => /no positive opinion/i.test(c)), 'seeding states honest opinion');
  const tech = X.sanitizeDefaults(rows.find((r) => r.templateKey === 'technical_demo:th').defaults);
  assert.equal(tech.claimsRequired, true);
});

test('sanitizeBrief keeps template checklist / criteria and creator types, bounded', () => {
  const b = R.sanitizeBrief({ eligibility: { creatorTypes: ['expert', 'expert', 'NOPE!', 'ugc'] }, checklist: ['a', 7, ''], selectionCriteria: Array(20).fill('x') });
  assert.deepEqual(b.eligibility.creatorTypes, ['expert', 'ugc']);
  assert.deepEqual(b.checklist, ['a']);
  assert.equal(b.selectionCriteria.length, 8);
});

// ---------------------------------------------------------------- metrics
test('engagement: follower- and views-based formulas, never mixed, unknown is null', () => {
  assert.deepEqual(X.engagement({ followers: 10000, avgViews: 50000, avgLikes: 300, avgComments: 50, avgShares: 50 }),
    { followerRate: 4, followerFormula: 'follower_lcs', viewsRate: 0.8, viewsFormula: 'views_lcs' });
  const noShares = X.engagement({ followers: 1000, avgLikes: 30, avgComments: 5, avgShares: null });
  assert.equal(noShares.followerFormula, 'follower_lc', 'shares unavailable → a distinct formula key');
  assert.equal(noShares.followerRate, 3.5);
  assert.equal(noShares.viewsRate, null);
  assert.deepEqual(X.engagement({ followers: 0, avgLikes: 1, avgComments: 1 }).followerRate, null, 'zero denominator → null');
  assert.equal(X.engagement({ followers: 100 }).followerRate, null, 'no interactions → null, not 0');
});

test('cleanMetrics rejects negatives, future periods and reversed ranges', () => {
  const { fieldErrors } = X.cleanMetrics({ followers: -1, avgViews: 1.5, sampleCount: 0, periodStart: '2027-05-01', periodEnd: '2027-04-01' }, '2027-04-15');
  assert.deepEqual(Object.keys(fieldErrors).sort(), ['avgViews', 'followers', 'periodStart', 'sampleCount'], 'a future start is invalid');
  assert.equal(X.cleanMetrics({ periodStart: '2027-04-10', periodEnd: '2027-04-01' }, '2027-04-15').fieldErrors.periodEnd, 'after_start');
  assert.deepEqual(X.cleanMetrics({ followers: '', avgLikes: '12' }, '2027-04-15').data, { followers: null, avgLikes: 12 });
});

test('freshness threshold is configurable', () => {
  const now = Date.parse('2027-01-31T00:00:00Z');
  assert.equal(X.isFresh('2027-01-05T00:00:00Z', now, 30), true);
  assert.equal(X.isFresh('2026-12-01T00:00:00Z', now, 30), false);
  assert.equal(X.isFresh(null, now, 30), false);
  assert.equal(X.freshDays({ CREATOR_METRICS_FRESH_DAYS: '14' }), 14);
  assert.equal(X.freshDays({ CREATOR_METRICS_FRESH_DAYS: 'x' }), 30);
});

// ---------------------------------------------------------------- rates
test('rate cards: validation and interval overlap for the same currency and unit only', () => {
  assert.deepEqual(Object.keys(X.cleanRateCard({ serviceType: 'NOPE', minAmount: 500, maxAmount: 100 }).fieldErrors).sort(), ['maxAmount', 'serviceType']);
  assert.ok(X.cleanRateCard({ serviceType: 'REVIEW', negotiable: false }).fieldErrors.minAmount, 'a fixed price needs an amount');
  const card = { visibility: 'BRANDS', currency: 'THB', unit: 'PER_DELIVERABLE', minAmount: 1000, maxAmount: 3000 };
  assert.equal(X.rateOverlaps(card, { currency: 'THB', unit: 'PER_DELIVERABLE', min: 2500, max: 5000 }), true);
  assert.equal(X.rateOverlaps(card, { currency: 'THB', unit: 'PER_DELIVERABLE', min: 3001, max: null }), false);
  assert.equal(X.rateOverlaps(card, { currency: 'USD', unit: 'PER_DELIVERABLE', min: 0, max: 99999 }), false, 'no currency conversion');
  assert.equal(X.rateOverlaps(card, { currency: 'THB', unit: 'PER_CAMPAIGN', min: 0, max: 99999 }), false, 'no unit mixing');
  assert.equal(X.rateOverlaps({ ...card, visibility: 'PRIVATE' }, { currency: 'THB', unit: 'PER_DELIVERABLE' }), false, 'private rates never match');
  assert.equal(X.rateOverlaps({ ...card, minAmount: null }, { currency: 'THB', unit: 'PER_DELIVERABLE' }), false);
});

test('completeness is a deterministic tie-breaker', () => {
  assert.equal(X.completeness({}), 0);
  assert.equal(X.completeness({ displayName: 'a', categories: ['food'], socials: [{ followers: 10 }], creatorTypes: ['ugc'], bio: 'x'.repeat(25), region: 'north', portfolioLinks: ['https://a'], rateCards: [{}], avatarUrl: 'u' }), 100);
  assert.equal(X.profileState({ status: 'ACTIVE' }), 'ready');
  assert.equal(X.profileState({ status: 'DRAFT' }), 'incomplete');
});

// ---------------------------------------------------------------- directory SQL
function fakeStrapi() {
  const terms = X.seedTerms().map((t, i) => ({ ...t, documentId: `t${i}` }));
  return {
    db: { connection: knex({ client: 'pg' }), config: { connection: { client: 'postgres' } } },
    documents: () => ({ findMany: async () => terms }),
    log: { info() {}, warn() {}, error() {} },
  };
}

test('directory query: listed-only base, same-account predicates, private rates excluded, all parameterised', async () => {
  clearTermCache();
  const d = createDiscovery(fakeStrapi());
  const f = await d.parseQuery({ search: "50%_o'reilly", platforms: 'tiktok,myspace', followers: 'micro', minEngagement: '3', niches: 'industrial', types: 'expert', rateMin: '1000', rateMax: '5000', verified: 'true', pageSize: '999' });
  assert.deepEqual(f.platforms, ['tiktok'], 'unknown platforms dropped');
  assert.equal(f.pageSize, 100, 'page size capped');
  assert.ok(f.nichesExpanded.includes('chemical'));
  const { qb } = d.directoryQuery(f);
  const { sql, bindings } = qb.toSQL().toNative();
  assert.match(sql, /"p"\."directory_visibility" = \$\d/);
  assert.ok(bindings.includes('DISCOVERABLE'));
  assert.ok(bindings.includes(X.DIRECTORY_CONSENT_VERSION), 'only on the current consent version');
  assert.match(sql, /"directory_hidden" = \$\d or "p"\."directory_hidden" is null/);
  assert.match(sql, /"u"\."blocked" = \$\d/);
  // Platform, follower band and engagement sit inside ONE exists() on one social account.
  const exists = sql.split('exists').find((x) => x.includes('"s"."platform" in'));
  assert.ok(exists && exists.includes('"s"."followers" >=') && exists.includes('"s"."engagement_rate" >='), 'same-account predicates');
  assert.ok(bindings.includes('follower_lcs'), 'engagement compared within one formula');
  assert.match(sql, /"r"\."visibility" = \$\d/);
  assert.ok(bindings.includes('BRANDS'), 'rate filter only reads brand-visible cards');
  assert.ok(!sql.includes("o'reilly") && !sql.includes('50%'), 'search text is a binding, never SQL');
  assert.ok(bindings.some((b) => typeof b === 'string' && b.includes('50\\%\\_o')), 'LIKE wildcards escaped');
  assert.match(sql, /p\.categories \?\| \$\d+::text\[\]/);
});

test('directory query: unknown metrics are excluded only by an explicit numeric filter', async () => {
  clearTermCache();
  const d = createDiscovery(fakeStrapi());
  const plain = d.directoryQuery(await d.parseQuery({})).qb.toSQL().sql;
  assert.ok(!plain.includes('followers'), 'no numeric filter → no metric predicate');
  const strict = d.directoryQuery(await d.parseQuery({ followers: 'mid' })).qb.toSQL().sql;
  assert.ok(!strict.includes('"s"."followers" is null'));
  const loose = d.directoryQuery(await d.parseQuery({ followers: 'mid', includeUnknown: 'true' })).qb.toSQL().sql;
  assert.ok(loose.includes('"s"."followers" is null'));
});

// ---------------------------------------------------------------- contracts
test('events, analytics and permissions are registered', () => {
  assert.equal(catalog.validate({ id: 'x', type: 'campaign.invitation.created', schemaVersion: 1, occurredAt: 'now', aggregateType: 'a', aggregateId: '1', correlationId: 'c', data: { invitationId: 'i', campaignId: 'c' } }), null);
  assert.match(catalog.validate({ id: 'x', type: 'campaign.invitation.created', schemaVersion: 1, occurredAt: 'now', aggregateType: 'a', aggregateId: '1', correlationId: 'c', data: { invitationId: 'i', campaignId: 'c', message: 'hi' } }), /sensitive_field/, 'no message text in events');
  for (const n of ['campaign_template_viewed', 'campaign_template_selected', 'creator_directory_viewed', 'creator_search_performed', 'creator_search_no_results', 'creator_profile_viewed', 'creator_onboarding_started']) assert.equal(analytics.EVENTS[n].source, 'client', n);
  for (const n of ['creator_directory_opted_in', 'creator_shortlisted', 'creator_invitation_sent', 'creator_invitation_accepted', 'creator_invitation_declined']) assert.equal(analytics.EVENTS[n].source, 'server', n);
  assert.ok(analytics.cleanProps('creator_search_performed', { filter_keys: 'platforms.niches', result_bucket: '6_20', sort: 'relevance' }).props);
  assert.equal(analytics.cleanProps('creator_search_performed', { filter_keys: 'chemical tiktok creators!!' }).error, 'invalid_property:filter_keys', 'no raw search text');
  assert.ok(perms.roleHas('SUPER_ADMIN', 'platform.campboard.catalog'));
  assert.ok(!perms.roleHas('MODERATOR', 'platform.campboard.catalog'));
});

test('analytics producers: invitation and opt-in outcomes fire once on the real transition', () => {
  const sent = activityFor(UID.INVITATION, 'afterCreate', {}, { id: 7, documentId: 'i7', brandId: 'b1' });
  assert.equal(sent[0].name, 'creator_invitation_sent');
  assert.equal(sent[0].brandId, 'b1');
  assert.equal(activityFor(UID.INVITATION, 'afterUpdate', { status: 'ACCEPTED' }, { id: 7 }, { status: 'PENDING' })[0].name, 'creator_invitation_accepted');
  assert.deepEqual(activityFor(UID.INVITATION, 'afterUpdate', { status: 'ACCEPTED' }, { id: 7 }, { status: 'ACCEPTED' }), [], 'no double count on replay');
  assert.deepEqual(activityFor(UID.INVITATION, 'afterUpdate', { status: 'EXPIRED' }, { id: 7 }, { status: 'PENDING' }), [], 'expiry is not a creator action');
  assert.equal(activityFor(UID.PROFILE, 'afterUpdate', { directoryVisibility: 'DISCOVERABLE' }, { id: 3 }, { status: 'ACTIVE', directory_visibility: 'PRIVATE' })[0].name, 'creator_directory_opted_in');
  assert.deepEqual(activityFor(UID.PROFILE, 'afterUpdate', { directoryVisibility: 'DISCOVERABLE' }, { id: 3 }, { status: 'ACTIVE', directory_visibility: 'DISCOVERABLE' }), []);
  assert.deepEqual(activityFor(UID.CAMPAIGN, 'afterCreate', {}, { id: 1, templateId: 'tpl' })[0].props, { from_template: true });
});

test('invitation transitions and limits', () => {
  assert.deepEqual(Object.keys(X.INVITE_TRANSITIONS).sort(), ['accept', 'decline', 'expire', 'withdraw']);
  for (const t of Object.values(X.INVITE_TRANSITIONS)) assert.deepEqual(t.from, ['PENDING'], 'only pending invitations change');
  assert.deepEqual(X.invitationLimits({}), { perUserPerDay: 20, perBrandPerDay: 50 });
  assert.deepEqual(X.invitationLimits({ CAMPBOARD_INVITES_PER_USER_PER_DAY: '5', CAMPBOARD_INVITES_PER_BRAND_PER_DAY: '0' }), { perUserPerDay: 5, perBrandPerDay: 50 });
});

test('invitation notices: creator gets the invite, inviter gets the answer (lookup is not shadowed)', async () => {
  const { RULES, createLookups } = require('../src/notifications/recipients');
  // The team-invitation lookup is also called "invitation": the campaign one must have its own name.
  const real = createLookups({ documents: () => ({}) });
  assert.equal(typeof real.campaignInvitation, 'function');
  const ctx = { invitation: { documentId: 'inv1', status: 'PENDING', creatorUserId: 7, invitedBy: '3', brandId: 'b1', campaignId: 'c1' }, campaignTitle: 'Launch', brandName: 'Acme', creatorName: 'Ploy' };
  const L = { campaignInvitation: async () => ctx };
  const [created] = await RULES['campaign.invitation.created']({ data: { invitationId: 'inv1', campaignId: 'c1' } }, L);
  assert.equal(created.userId, '7');
  assert.equal(created.templateKey, 'cb.invited');
  assert.deepEqual(created.params, { brand: 'Acme', campaign: 'Launch' });
  const [answered] = await RULES['campaign.invitation.responded']({ data: { invitationId: 'inv1', campaignId: 'c1', status: 'DECLINED' } }, L);
  assert.equal(answered.userId, '3');
  assert.equal(answered.templateKey, 'cb.invite_declined');
  assert.deepEqual(await RULES['campaign.invitation.responded']({ data: { invitationId: 'inv1', status: 'EXPIRED' } }, L), []);
});
