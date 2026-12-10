'use strict';

/**
 * Staff operations behind /admin/rewards (02-rewards-events.md §4). Staff edit a draft built
 * from predefined templates; publishing validates server-side, shows the maximum face value,
 * and freezes an immutable version. Earned participants keep the version they claimed under;
 * a later change is a new version and can never lower a budget below what was already given.
 */
const R = require('./rules');
const { UID, fail, tx, n } = require('./db');
const P = require('../utils/pricing');

/** Face value above which publishing needs a fresh MFA step-up (satang). Unbounded quota always does. */
const STEP_UP_FACE_VALUE_SATANG = 2_000_000;
const KEY_RE = /^[a-z0-9][a-z0-9-]{2,59}$/;

const inDays = (d) => new Date(Date.now() + d * 864e5).toISOString();
/** Launch defaults from the spec (§1). Every number is a proposal staff can change before publishing. */
function templates() {
  const window = { startAt: inDays(0), endAt: inDays(90) };
  return [
    { key: 'welcome-trial', kind: 'CLAIMABLE', config: { ...window, title: { th: 'ทดลองแผน Team ฟรี 30 วัน', en: 'Try Team free for 30 days' }, description: { th: 'สำหรับบัญชีใหม่ที่ยืนยันอีเมลแล้ว รับครั้งเดียว แล้วกดเปิดใช้เมื่อพร้อม', en: 'For new, email-verified accounts. Claim once, then activate when you are ready.' }, recurrence: 'once', maxPerPeriod: 1, maxPerLifetime: 1, claimMode: 'manual', audience: { accountMode: 'any', scope: 'BILLING_OWNER' }, rule: { op: 'AND', items: [{ type: 'email_verified' }, { type: 'account_created_after_start' }, { type: 'plan_is_solo' }] }, reward: { kind: 'SUBSCRIPTION_TRIAL', planKey: 'team', trialDays: 30, activateWithinDays: 30 }, budget: { quotaTotal: 500, creditLimit: null }, termsVersion: '1' } },
    { key: 'invite-and-earn', kind: 'REFERRAL', config: { ...window, title: { th: 'ชวนเพื่อน รับเครดิต', en: 'Invite & Earn' }, description: { th: 'เพื่อนเริ่มใช้งานจริง คุณรับ 2 เครดิต เพื่อนรับ 1 เครดิต', en: 'When a friend really starts using Plannity, you get 2 credits and they get 1.' }, audience: { accountMode: 'any', scope: 'USER' }, referral: { referrerCredits: 2, inviteeCredits: 1, monthlyInviterCap: 20, windowDays: 30, creditExpiresInDays: 60 }, budget: { quotaTotal: 1000, creditLimit: 3000 }, termsVersion: '1' } },
    { key: 'studio-starter', kind: 'CLAIMABLE', config: { ...window, title: { th: 'ส่วนลด 10% ซื้อ Studio ครั้งแรก', en: '10% off your first Studio purchase' }, description: { th: 'ใช้ได้ครั้งเดียว ไม่รวมกับส่วนลดอื่น ภายใน 30 วันหลังรับ', en: 'Single use, no stacking, within 30 days of claiming.' }, recurrence: 'once', maxPerPeriod: 1, maxPerLifetime: 1, claimMode: 'manual', audience: { accountMode: 'any', scope: 'BILLING_OWNER' }, rule: { op: 'AND', items: [{ type: 'email_verified' }] }, reward: { kind: 'COUPON', coupon: { type: 'percent', percent: 10, maxDiscountSatang: 50000, minPurchaseSatang: 0, skus: ['plan:studio'], firstPurchaseOnly: true, redeemWithinDays: 30 } }, budget: { quotaTotal: 300, creditLimit: null }, termsVersion: '1' } },
    { key: 'credit-drop', kind: 'CLAIMABLE', config: { ...window, title: { th: 'รับเครดิตฟรี', en: 'Free credits' }, description: { th: 'เครดิตโปรโมชันสำหรับใช้บนแพลตฟอร์ม มีวันหมดอายุ', en: 'Promotional platform credits with an expiry date.' }, recurrence: 'once', maxPerPeriod: 1, maxPerLifetime: 1, claimMode: 'manual', audience: { accountMode: 'any', scope: 'USER' }, rule: { op: 'AND', items: [{ type: 'email_verified' }] }, reward: { kind: 'CREDIT', amount: 3, expiresInDays: 60, skus: [...R.CREDIT_SKUS] }, budget: { quotaTotal: 200, creditLimit: 600 }, termsVersion: '1' } },
  ];
}

function createRewardsAdmin(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const svc = () => require('./service').createRewards(strapi);
  const referrals = () => require('./referrals').createReferrals(strapi);

  function exposureOf(config, kind) {
    const cfg = P.pricing();
    return R.maxExposure(config, kind, { creditPriceSatang: cfg.aiContentCreditSatang, planPrices: Object.fromEntries(Object.values(cfg.plans).map((p) => [p.key, p.listMonthlySatang ?? p.monthlySatang])) });
  }
  const needsStepUp = (exposure) => exposure.faceValueSatang === null || exposure.faceValueSatang > STEP_UP_FACE_VALUE_SATANG;

  async function summary(e, at = Date.now()) {
    const budget = await docs(UID.BUDGET).findFirst({ filters: { eventId: e.documentId } });
    const claims = await docs(UID.CLAIM).count({ filters: { eventId: e.documentId } });
    const title = e.draft?.title ?? {};
    return {
      id: e.documentId, key: e.key, kind: e.kind, status: e.status, phase: R.phase(e, at), currentVersion: e.currentVersion, revision: e.revision,
      title, startAt: e.startAt ?? e.draft?.startAt ?? null, endAt: e.endAt ?? e.draft?.endAt ?? null, priority: e.priority,
      rewardKind: e.kind === 'REFERRAL' ? 'REFERRAL' : e.draft?.reward?.kind ?? null, updatedAt: e.updatedAt,
      budget: budget ? { quotaTotal: budget.quotaTotal, granted: n(budget.granted), creditLimit: budget.creditLimit, creditsGranted: n(budget.creditsGranted) } : null, claims,
    };
  }

  async function list({ status } = {}) {
    const filters = status ? { status } : { status: { $ne: 'ARCHIVED' } };
    const rows = await docs(UID.EVENT).findMany({ filters, sort: ['priority:asc', 'updatedAt:desc'], limit: 200 });
    return Promise.all(rows.map((e) => summary(e)));
  }

  async function load(id) {
    const e = await docs(UID.EVENT).findOne({ documentId: String(id) });
    if (!e) fail(404, 'NOT_FOUND', 'Event not found');
    return e;
  }

  async function detail(id) {
    const e = await load(id);
    const versions = await docs(UID.VERSION).findMany({ filters: { eventId: e.documentId }, sort: 'version:desc', fields: ['version', 'publishedAt', 'publishedBy', 'termsVersion'], limit: 50 });
    const config = R.normalizeConfig(e.draft, e.kind);
    return { ...(await summary(e)), draft: config, versions, preview: preview(config, e.kind) };
  }

  function preview(config, kind) {
    const errors = R.validateConfig(config, { kind });
    const exposure = exposureOf(config, kind);
    return { errors, exposure, stepUpRequired: needsStepUp(exposure), cashCostNote: 'Face value is what users could receive at list price. It is not cash Plannity pays out.' };
  }

  async function create({ key, kind = 'CLAIMABLE', template }, staffUserId) {
    const tpl = template ? templates().find((t) => t.key === template) : null;
    if (template && !tpl) fail(400, 'INVALID_INPUT', 'Unknown template', { fieldErrors: { template: 'invalid' } });
    const k = String(key ?? tpl?.key ?? '').trim().toLowerCase();
    const kd = tpl?.kind ?? kind;
    if (!KEY_RE.test(k)) fail(400, 'INVALID_INPUT', 'Use 3–60 lowercase letters, numbers and dashes', { fieldErrors: { key: 'invalid' } });
    if (!['CLAIMABLE', 'REFERRAL'].includes(kd)) fail(400, 'INVALID_INPUT', 'Invalid kind', { fieldErrors: { kind: 'invalid' } });
    if (await docs(UID.EVENT).findFirst({ filters: { key: k } })) fail(409, 'CONFLICT', 'An event with this key already exists', { fieldErrors: { key: 'taken' } });
    const draft = R.normalizeConfig(tpl?.config ?? { startAt: inDays(1), endAt: inDays(31) }, kd);
    const e = await docs(UID.EVENT).create({ data: { key: k, kind: kd, status: 'DRAFT', currentVersion: 0, draft, timezone: 'Asia/Bangkok', priority: 100, ownerStaffId: String(staffUserId), revision: 1 } });
    return detail(e.documentId);
  }

  /** Saves the draft (the live version is untouched until the next publish). */
  async function saveDraft(id, { config, priority, expectedRevision }) {
    return tx(strapi, [`scope:event-edit:${id}`], async () => {
      const e = await load(id);
      if (e.status === 'ARCHIVED') fail(409, 'CONFLICT', 'Archived events can’t be edited');
      if (Number(expectedRevision) !== n(e.revision)) fail(409, 'VERSION_CONFLICT', 'Someone else changed this event. Reload.');
      const draft = R.normalizeConfig(config, e.kind);
      const errors = R.validateConfig(draft, { kind: e.kind, draftOnly: true });
      const structural = Object.keys(errors).filter((k) => !['title', 'startAt', 'endAt', 'budget.quotaTotal'].includes(k));
      if (structural.length) fail(400, 'INVALID_INPUT', 'Some fields are invalid', { fieldErrors: errors });
      const p = priority === undefined ? e.priority : Number(priority);
      if (!Number.isSafeInteger(p) || p < 0 || p > 1000) fail(400, 'INVALID_INPUT', 'Invalid priority', { fieldErrors: { priority: 'invalid' } });
      await docs(UID.EVENT).update({ documentId: e.documentId, data: { draft, priority: p, revision: n(e.revision) + 1 } });
      return detail(e.documentId);
    });
  }

  /** Freezes the draft as version N+1 and makes it live. `steppedUp` comes from the staff session. */
  async function publish(id, { expectedRevision, confirm }, { staffUserId, steppedUp }) {
    if (confirm !== true) fail(400, 'INVALID_INPUT', 'Confirm the preview before publishing', { fieldErrors: { confirm: 'required' } });
    return tx(strapi, [`scope:event-edit:${id}`], async () => {
      const e = await load(id);
      if (e.status === 'ARCHIVED') fail(409, 'CONFLICT', 'Archived events can’t be published');
      if (Number(expectedRevision) !== n(e.revision)) fail(409, 'VERSION_CONFLICT', 'Someone else changed this event. Reload.');
      const config = R.normalizeConfig(e.draft, e.kind);
      const errors = R.validateConfig(config, { kind: e.kind });
      if (Object.keys(errors).length) fail(400, 'INVALID_INPUT', 'Fix the highlighted fields before publishing', { fieldErrors: errors });
      const exposure = exposureOf(config, e.kind);
      if (needsStepUp(exposure) && !steppedUp) fail(401, 'STEP_UP_REQUIRED', 'Confirm with a fresh authenticator code (large budget)');
      if (e.kind === 'REFERRAL') {
        const other = await docs(UID.EVENT).findFirst({ filters: { kind: 'REFERRAL', status: { $in: ['PUBLISHED', 'PAUSED'] }, documentId: { $ne: e.documentId }, endAt: { $gt: config.startAt } } });
        if (other) fail(409, 'CONFLICT', `Another referral program (${other.key}) is live in this period. End or archive it first.`);
      }
      const budget = await docs(UID.BUDGET).findFirst({ filters: { eventId: e.documentId } });
      const q = config.budget.quotaTotal ?? null;
      const cl = config.budget.creditLimit ?? null;
      if (budget && q !== null && q < n(budget.granted)) fail(409, 'CONFLICT', `Quota can’t go below the ${budget.granted} already given`, { fieldErrors: { 'budget.quotaTotal': 'below_granted' } });
      if (budget && cl !== null && cl < n(budget.creditsGranted)) fail(409, 'CONFLICT', `Credit budget can’t go below the ${budget.creditsGranted} already given`, { fieldErrors: { 'budget.creditLimit': 'below_granted' } });
      const version = n(e.currentVersion) + 1;
      const now = new Date().toISOString();
      await docs(UID.VERSION).create({ data: { eventId: e.documentId, version, versionKey: `${e.documentId}:${version}`, config, termsVersion: config.termsVersion, publishedBy: String(staffUserId), publishedAt: now } });
      if (budget) await docs(UID.BUDGET).update({ documentId: budget.documentId, data: { quotaTotal: q, creditLimit: cl } });
      else await docs(UID.BUDGET).create({ data: { eventId: e.documentId, quotaTotal: q, creditLimit: cl, granted: 0, reserved: 0, creditsGranted: 0 } });
      await docs(UID.EVENT).update({ documentId: e.documentId, data: { status: e.status === 'PAUSED' ? 'PAUSED' : 'PUBLISHED', currentVersion: version, startAt: config.startAt, endAt: config.endAt, revision: n(e.revision) + 1 } });
      return { ...(await detail(e.documentId)), publishedVersion: version, exposure };
    });
  }

  /** pause / resume / archive. Pause stops new claims; earned rewards stay redeemable. */
  async function setStatus(id, action) {
    const e = await load(id);
    const ph = R.phase(e);
    let status;
    if (action === 'pause') { if (e.status !== 'PUBLISHED') fail(409, 'CONFLICT', 'Only a published event can be paused'); status = 'PAUSED'; }
    else if (action === 'resume') { if (e.status !== 'PAUSED') fail(409, 'CONFLICT', 'Only a paused event can be resumed'); status = 'PUBLISHED'; }
    else if (action === 'archive') { if (!['DRAFT', 'PAUSED', 'ENDED'].includes(ph)) fail(409, 'CONFLICT', 'Pause or end the event before archiving it'); status = 'ARCHIVED'; }
    else fail(400, 'INVALID_INPUT', 'Unknown action');
    await docs(UID.EVENT).update({ documentId: e.documentId, data: { status } });
    return detail(e.documentId);
  }

  /** Participants, claims and grants with liability: outstanding cards and promotional credits still unspent. */
  async function stats(id) {
    const e = await load(id);
    const grants = await docs(UID.GRANT).findMany({ filters: { eventId: e.documentId }, fields: ['status', 'kind', 'definitionSnapshot', 'beneficiaryId', 'createdAt', 'canonicalRef', 'source'], sort: 'createdAt:desc', limit: 5000 });
    const byStatus = {};
    for (const g of grants) byStatus[g.status] = (byStatus[g.status] ?? 0) + 1;
    const lotRefs = grants.filter((g) => g.canonicalRef?.startsWith('lot:')).map((g) => g.canonicalRef.slice(4));
    const lots = lotRefs.length ? await docs('api::reward.credit-lot').findMany({ filters: { documentId: { $in: lotRefs } }, fields: ['original', 'available', 'status'], limit: 5000 }) : [];
    const uses = lotRefs.length ? await docs('api::reward.credit-lot-use').findMany({ filters: { lotId: { $in: lotRefs } }, fields: ['amount'], limit: 20000 }) : [];
    const claims = await docs(UID.CLAIM).findMany({ filters: { eventId: e.documentId }, sort: 'claimedAt:desc', fields: ['scopeId', 'periodKey', 'version', 'mode', 'claimedAt', 'state'], limit: 50 });
    const users = await strapi.db.query(UID.USER).findMany({ where: { id: { $in: [...new Set([...claims.map((c) => c.scopeId), ...grants.slice(0, 50).map((g) => g.beneficiaryId)])].map(Number) } }, select: ['id', 'username', 'name'] });
    const nameOf = (uid) => { const u = users.find((x) => String(x.id) === String(uid)); return u ? u.name || u.username : `#${uid}`; };
    const budget = await docs(UID.BUDGET).findFirst({ filters: { eventId: e.documentId } });
    const refs = e.kind === 'REFERRAL' ? await docs(UID.REFERRAL).findMany({ filters: { eventId: e.documentId }, fields: ['status'], limit: 10000 }) : [];
    const refCounts = {};
    for (const r of refs) refCounts[r.status] = (refCounts[r.status] ?? 0) + 1;
    return {
      event: await summary(e),
      grants: { total: grants.length, byStatus, outstandingCards: grants.filter((g) => g.status === 'AVAILABLE' || g.status === 'RESERVED').length },
      // Liability = promotional credits still unspent and not expired; spent comes from the per-lot use records.
      credits: { granted: lots.reduce((a, l) => a + n(l.original), 0), unspent: lots.filter((l) => l.status === 'ACTIVE').reduce((a, l) => a + n(l.available), 0), spent: uses.reduce((a, u) => a + n(u.amount), 0) },
      budget: budget ? { quotaTotal: budget.quotaTotal, granted: n(budget.granted), creditLimit: budget.creditLimit, creditsGranted: n(budget.creditsGranted) } : null,
      referrals: e.kind === 'REFERRAL' ? refCounts : null,
      recentClaims: claims.map((c) => ({ user: nameOf(c.scopeId), userId: c.scopeId, periodKey: c.periodKey, version: c.version, mode: c.mode, claimedAt: c.claimedAt })),
      recentGrants: grants.slice(0, 50).map((g) => ({ user: nameOf(g.beneficiaryId), userId: g.beneficiaryId, kind: g.kind, status: g.status, amount: g.definitionSnapshot?.amount ?? null, role: g.definitionSnapshot?.role ?? null, createdAt: g.createdAt })),
    };
  }

  /** Referrals waiting for a human. Shows signals to staff only. */
  async function reviewQueue() {
    const rows = await docs(UID.REFERRAL).findMany({ filters: { status: 'UNDER_REVIEW' }, sort: 'attributedAt:asc', limit: 200 });
    const ids = [...new Set(rows.flatMap((r) => [r.inviterId, r.inviteeId]))].map(Number);
    const users = ids.length ? await strapi.db.query(UID.USER).findMany({ where: { id: { $in: ids } }, select: ['id', 'username', 'name', 'createdAt'] }) : [];
    const who = (id) => { const u = users.find((x) => String(x.id) === String(id)); return { id: String(id), name: u ? u.name || u.username : `#${id}`, createdAt: u?.createdAt ?? null }; };
    return rows.map((r) => ({ id: r.documentId, inviter: who(r.inviterId), invitee: who(r.inviteeId), path: r.qualifiedPath, signals: r.reviewSignals ?? [], attributedAt: r.attributedAt, expiresAt: r.expiresAt, policyVersion: r.policyVersion }));
  }

  const decide = (id, input, staffUserId) => referrals().decide(id, { ...input, staffUserId });

  return { templates, list, detail, preview, create, saveDraft, publish, setStatus, stats, reviewQueue, decide, svc };
}

module.exports = { createRewardsAdmin, templates, STEP_UP_FACE_VALUE_SATANG };
