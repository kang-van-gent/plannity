'use strict';
// Run: npm test   (node:test, no extra dependencies)
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/utils/campboard-rules');

const TODAY = '2026-12-09';
const brief = (over = {}) => R.sanitizeBrief({
  title: 'Drip coffee review', type: 'KOC_REVIEW', objective: 'AWARENESS', category: 'food',
  description: 'Brew all three flavours and explain the difference simply.',
  deliverables: [{ key: 'tt', platform: 'tiktok', format: 'SHORT_VIDEO', quantity: 1, requiresDraft: true, revisionLimit: 2 }],
  eligibility: { categories: ['food'], region: null, minFollowers: null },
  cashPerCreatorSatang: 120_000, giftValueSatang: 0, paymentTermDays: 15, rights: { scope: 'ORGANIC', termDays: 90, channels: 'FB' },
  disclosure: '#ad', dates: { applicationClosesAt: '2026-12-15', draftDueDate: null, publishDueDate: '2026-12-20' }, ...over,
});
const draft = (b = brief(), over = {}) => ({ brandId: 'b', slotLimit: 5, budgetSatang: 600_000, brief: b, ...over });

test('sanitizeBrief drops unknown fields and coerces types', () => {
  const b = R.sanitizeBrief({ title: '  x  ', evil: 1, type: 'NOPE', deliverables: [{ platform: 'myspace', quantity: '2', key: '<script>' }], rights: { scope: 'NONE', termDays: 99 } });
  assert.equal(b.title, 'x');
  assert.equal(b.evil, undefined);
  assert.equal(b.type, 'KOC_REVIEW');
  assert.equal(b.deliverables[0].platform, 'tiktok');
  assert.equal(b.deliverables[0].key, 'd1');
  assert.equal(b.deliverables[0].quantity, 2);
  assert.equal(b.rights.termDays, 0, 'no rights → no term');
});

test('valid draft has no errors', () => {
  assert.deepEqual(R.validateCampaignDraft(draft(), TODAY), {});
});

test('draft validation: money, dates, compensation, budget', () => {
  assert.equal(R.validateCampaignDraft(draft(brief({ cashPerCreatorSatang: 0, giftValueSatang: 0 })), TODAY).cash, 'no_compensation');
  assert.equal(R.validateCampaignDraft(draft(brief({ cashPerCreatorSatang: 10.5 })), TODAY).cash, 'invalid_money');
  assert.equal(R.validateCampaignDraft(draft(brief({ cashPerCreatorSatang: -1 })), TODAY).cash, 'invalid_money');
  assert.equal(R.validateCampaignDraft(draft(brief(), { budgetSatang: 1000 }), TODAY).budget, 'budget_below_one');
  assert.equal(R.validateCampaignDraft(draft(brief({ giftValueSatang: 5000 })), TODAY).giftDescription, 'required');
  const past = brief({ dates: { applicationClosesAt: '2026-12-01', draftDueDate: null, publishDueDate: '2026-12-20' } });
  assert.equal(R.validateCampaignDraft(draft(past), TODAY).applicationClosesAt, 'future_date');
  assert.equal(R.validateCampaignDraft(draft(past), TODAY, { live: true }).applicationClosesAt, undefined, 'a live campaign may have closed');
  const order = brief({ dates: { applicationClosesAt: '2026-12-15', draftDueDate: '2026-12-25', publishDueDate: '2026-12-20' } });
  assert.equal(R.validateCampaignDraft(draft(order), TODAY).draftDueDate, 'between');
  assert.equal(R.validateCampaignDraft(draft(brief(), { slotLimit: 0 }), TODAY).slotLimit, 'slots');
  assert.equal(R.validateCampaignDraft(draft(brief({ rights: { scope: 'ORGANIC', termDays: 0 } })), TODAY).rightsTerm, 'rights_term');
});

test('gifting-only is allowed when it says so (cash 0, gift > 0)', () => {
  const e = R.validateCampaignDraft(draft(brief({ cashPerCreatorSatang: 0, giftValueSatang: 60_000, giftDescription: 'Croissants' }), { budgetSatang: 0 }), TODAY)
  assert.deepEqual(e, {});
});

test('eligibility: every gate, and UGC needs no posting account', () => {
  const profile = { status: 'ACTIVE', ageConfirmed: true, identityStatus: 'VERIFIED', termsAcceptedAt: '2026-11-01' };
  const socials = [{ id: 's1', platform: 'tiktok', ownership: 'VERIFIED' }, { id: 's2', platform: 'instagram', ownership: 'UNVERIFIED' }];
  const base = { emailVerified: true, profile, socials, brief: brief(), open: true, ownBrand: false, alreadyApplied: false, today: TODAY };
  const ok = R.eligibilityChecks(base);
  assert.ok(ok.checks.every((c) => c.ok));
  assert.deepEqual(ok.usableSocialIds, ['s1']);
  const fail = (over, key) => assert.equal(R.eligibilityChecks({ ...base, ...over }).checks.find((c) => c.key === key).ok, false, key);
  fail({ emailVerified: false }, 'email');
  fail({ profile: { ...profile, identityStatus: 'PENDING' } }, 'identity');
  fail({ profile: { ...profile, identityStatus: 'VERIFIED', identityExpiresAt: '2020-01-01T00:00:00Z' } }, 'identity');
  fail({ profile: { ...profile, termsAcceptedAt: null } }, 'terms');
  fail({ profile: { ...profile, status: 'SUSPENDED' } }, 'suspended');
  fail({ ownBrand: true }, 'ownBrand');
  fail({ alreadyApplied: true }, 'applied');
  fail({ open: false }, 'open');
  fail({ brief: brief({ deliverables: [{ platform: 'youtube', quantity: 1, revisionLimit: 1 }] }) }, 'socials');
  // Bio-code ownership check is off: an added (unproven) channel counts, a rejected or revoked one doesn't.
  assert.equal(R.CONFIG.socialOwnershipCheck, false);
  const ig = brief({ deliverables: [{ platform: 'instagram', quantity: 1, revisionLimit: 1 }] });
  const igOk = R.eligibilityChecks({ ...base, brief: ig });
  assert.equal(igOk.checks.find((c) => c.key === 'socials').ok, true);
  assert.deepEqual(igOk.usableSocialIds, ['s2']);
  for (const ownership of ['REJECTED', 'REVOKED']) {
    fail({ brief: ig, socials: [{ id: 's2', platform: 'instagram', ownership }] }, 'socials');
  }
  const ugc = R.eligibilityChecks({ ...base, socials: [], brief: brief({ deliverables: [{ platform: 'ugc', quantity: 1, revisionLimit: 1 }] }) });
  assert.equal(ugc.checks.find((c) => c.key === 'socials').ok, true);
});

test('work state is derived, in priority order', () => {
  const w = (over) => R.deriveWorkState({ cancelledAt: null, completedAt: null, shippingState: 'NOT_REQUIRED', deliverables: [{ state: 'NOT_STARTED' }], ...over });
  assert.equal(w({}), 'IN_PROGRESS');
  assert.equal(w({ shippingState: 'SHIPPED' }), 'AWAITING_PRODUCT');
  assert.equal(w({ deliverables: [{ state: 'DRAFT_SUBMITTED' }, { state: 'REVISION_REQUESTED' }] }), 'IN_REVIEW');
  assert.equal(w({ deliverables: [{ state: 'REVISION_REQUESTED' }] }), 'REVISION_REQUESTED');
  assert.equal(w({ deliverables: [{ state: 'APPROVED' }, { state: 'ACCEPTED' }] }), 'APPROVED');
  assert.equal(w({ deliverables: [{ state: 'ACCEPTED' }], shippingState: 'SHIPPED' }), 'DELIVERED');
  assert.equal(w({ completedAt: 'x' }), 'COMPLETED');
  assert.equal(w({ cancelledAt: 'x', completedAt: 'x' }), 'CANCELLED');
});

test('payment state and headroom: partial, pending, dispute, full, no cash', () => {
  const p = (amountSatang, status) => ({ amountSatang, status });
  const s = (payments, over = {}) => R.derivePaymentState({ netDueSatang: 120_000, payments, deliveryAccepted: true, openPaymentDispute: false, ...over });
  assert.equal(s([], { deliveryAccepted: false }), 'NOT_DUE');
  assert.equal(s([]), 'AWAITING_PAYMENT');
  assert.equal(s([p(50_000, 'CONFIRMED')]), 'PARTIAL');
  assert.equal(s([p(50_000, 'CONFIRMED'), p(70_000, 'SUBMITTED')]), 'PAYMENT_SUBMITTED');
  assert.equal(s([p(50_000, 'CONFIRMED'), p(70_000, 'CONFIRMED')]), 'CONFIRMED');
  assert.equal(s([p(50_000, 'DISPUTED')]), 'DISPUTED');
  assert.equal(s([], { netDueSatang: 0 }), 'NOT_REQUIRED');
  assert.equal(R.paymentHeadroom(120_000, [p(50_000, 'CONFIRMED'), p(20_000, 'SUBMITTED'), p(99_999, 'DISPUTED')]), 50_000, 'disputed records do not count');
  assert.equal(R.paymentHeadroom(120_000, [p(120_000, 'CONFIRMED')]), 0);
});

test('masked reference refuses full account numbers', () => {
  assert.ok(R.MASKED_REF.test('xxx-x-x1234'));
  assert.ok(!R.MASKED_REF.test('123-4-56789-0123456789012345'));
  assert.ok(!R.MASKED_REF.test('<b>'));
});

test('bangkok dates', () => {
  assert.equal(R.todayBangkok(Date.parse('2026-12-08T18:30:00Z')), '2026-12-09', 'after 17:00 UTC it is tomorrow in Bangkok');
  assert.equal(R.addDays('2026-12-30', 3), '2027-01-02');
});
