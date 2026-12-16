'use strict';

/**
 * Staff console operations that are not review cases: users/brands lookup, suspend/restore,
 * billing exceptions, staff management, MFA, audit and overview. Every state change commits
 * with its audit row (and outbox event) in one transaction.
 */
const crypto = require('node:crypto');
const { createEvent } = require('./outbox');
const perms = require('./permissions');
const totp = require('./totp');
const session = require('./staff-session');
const box = require('../utils/secret-box');
const D = require('../utils/slip-decision');

const USER = 'plugin::users-permissions.user';
const STAFF = 'api::platform.platform-staff';
const AUDIT = 'api::platform.admin-audit';
const BRAND = 'api::brand.brand';
const MEMBERSHIP = 'api::brand-membership.brand-membership';
const PROFILE = 'api::campboard.creator-profile';
const ORDER = 'api::payment-order.payment-order';
const CONTENT = 'api::content.content';
const FEEDBACK = 'api::feedback.feedback';
const CAMPAIGN = 'api::campboard.campaign';

class AdminError extends Error {
  constructor(status, code, message, fieldErrors = {}) { super(message); Object.assign(this, { status, code, fieldErrors }); }
}
const err = (status, code, message, fieldErrors) => { throw new AdminError(status, code, message, fieldErrors); };

const mask = (email) => {
  if (!email || !email.includes('@')) return null;
  const [a, d] = email.split('@');
  return `${a.slice(0, 2)}${'•'.repeat(Math.max(1, a.length - 2))}@${d}`;
};
/** Some accounts use their email as username: never show it raw. */
const safeName = (v) => (v && String(v).includes('@') ? mask(String(v)) : v ?? null);
const nowISO = () => new Date().toISOString();
const reasonOf = (input) => {
  const reasonCode = String(input?.reasonCode ?? '').trim().slice(0, 60);
  const reason = String(input?.reason ?? '').trim().slice(0, 500);
  if (!reasonCode || reason.length < 5) err(400, 'INVALID_INPUT', 'Give a reason code and a short reason', { reason: 'required' });
  return { reasonCode, reason };
};

function createAdmin(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const users = () => strapi.db.query(USER);
  const outbox = () => require('./index').events(strapi);
  const audit = (who, entry) => docs(AUDIT).create({ data: { actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, occurredAt: nowISO(), ...entry } });

  // ------------------------------------------------------------------ MFA + session
  const mfa = {
    status(staff) { return { enrolled: Boolean(staff.mfaEnabledAt), recoveryCodesLeft: Array.isArray(staff.recoveryCodes) ? staff.recoveryCodes.length : 0 }; },

    /** Starts (or restarts) enrollment. Only possible while MFA is not yet active. */
    async enroll(user, staff) {
      if (staff.mfaEnabledAt) err(409, 'ALREADY_ENROLLED', 'Your authenticator is already set up. Ask a super admin to reset it.');
      if (!box.configured()) err(503, 'NOT_CONFIGURED', 'SOCIAL_TOKEN_KEY is required to store MFA secrets');
      const secret = totp.newSecret();
      await docs(STAFF).update({ documentId: staff.documentId, data: { mfaPendingSecret: box.seal(secret) } });
      return { secret, otpauthUri: totp.otpauthUri(secret, user.email || user.username) };
    },

    /** Confirms enrollment with a first code; returns recovery codes once and a staff session. */
    async confirm(user, staff, code) {
      if (staff.mfaEnabledAt) err(409, 'ALREADY_ENROLLED', 'Already set up');
      if (!staff.mfaPendingSecret) err(409, 'INVALID_TRANSITION', 'Start the setup first');
      const secret = box.open(staff.mfaPendingSecret);
      const step = totp.verify(secret, code);
      if (step === null) return null;
      const codes = totp.newRecoveryCodes();
      const epoch = Number(staff.sessionEpoch ?? 1);
      await strapi.db.transaction(async () => {
        await docs(STAFF).update({ documentId: staff.documentId, data: { mfaSecret: staff.mfaPendingSecret, mfaPendingSecret: null, mfaEnabledAt: nowISO(), mfaLastStep: String(step), recoveryCodes: codes.hashed } });
        await audit({ user, staff }, { permission: null, action: 'staff.mfa.enrolled', targetType: 'staff', targetId: String(user.id) });
      });
      return { recoveryCodes: codes.plain, token: session.sign({ uid: user.id, sid: staff.documentId, ep: epoch, su: Math.floor(Date.now() / 1000) }) };
    },

    /** Unlock (or step up): verifies a TOTP or recovery code and issues a fresh staff session. */
    async unlock(user, staff, { code, recoveryCode }) {
      if (!staff.mfaEnabledAt || !staff.mfaSecret) err(401, 'MFA_ENROLLMENT_REQUIRED', 'Set up your authenticator app first');
      const epoch = Number(staff.sessionEpoch ?? 1);
      if (recoveryCode) {
        const left = totp.useRecoveryCode(staff.recoveryCodes, recoveryCode);
        if (!left) return null;
        await strapi.db.transaction(async () => {
          await docs(STAFF).update({ documentId: staff.documentId, data: { recoveryCodes: left } });
          await audit({ user, staff }, { action: 'staff.mfa.recovery_code_used', targetType: 'staff', targetId: String(user.id), sanitizedDiff: { left: left.length } });
        });
      } else {
        // Replay guard: a step is accepted once; the row update is conditional on the old value.
        const step = totp.verify(box.open(staff.mfaSecret), code, { lastStep: Number(staff.mfaLastStep ?? -1) });
        if (step === null) return null;
        const updated = await strapi.db.query(STAFF).updateMany({ where: { documentId: staff.documentId, $or: [{ mfaLastStep: { $null: true } }, { mfaLastStep: { $lt: String(step) } }] }, data: { mfaLastStep: String(step) } });
        if (!updated?.count) return null;
      }
      return { token: session.sign({ uid: user.id, sid: staff.documentId, ep: epoch, su: Math.floor(Date.now() / 1000) }) };
    },
  };

  // ------------------------------------------------------------------ users
  const userSafe = (u) => ({ id: u.id, username: safeName(u.username), name: u.name ?? null, emailMasked: mask(u.email), avatarUrl: u.avatarUrl ?? null, confirmed: Boolean(u.confirmed), blocked: Boolean(u.blocked), createdAt: u.createdAt });

  async function searchUsers({ q, status, cursor } = {}) {
    const where = {};
    const s = String(q ?? '').trim().slice(0, 100);
    if (s) where.$or = s.includes('@') ? [{ email: { $eqi: s } }] : [{ username: { $containsi: s } }, { name: { $containsi: s } }, ...(/^\d+$/.test(s) ? [{ id: Number(s) }] : [])];
    if (status === 'suspended') where.blocked = true;
    if (status === 'active') where.blocked = { $ne: true };
    if (cursor) where.id = { $lt: Number(cursor) };
    const rows = await users().findMany({ where, orderBy: { id: 'desc' }, limit: 26, select: ['id', 'username', 'name', 'email', 'avatarUrl', 'confirmed', 'blocked', 'createdAt'] });
    const page = rows.slice(0, 25);
    return { items: page.map(userSafe), nextCursor: rows.length > 25 ? String(page[page.length - 1].id) : null };
  }

  async function userDetail(id) {
    const u = await users().findOne({ where: { id: Number(id) }, select: ['id', 'username', 'name', 'email', 'avatarUrl', 'confirmed', 'blocked', 'createdAt'] });
    if (!u) err(404, 'NOT_FOUND', 'User not found');
    const memberships = await docs(MEMBERSHIP).findMany({ filters: { user: { id: u.id }, status: 'active' }, fields: ['role'], populate: { brand: { fields: ['documentId', 'name', 'campboardVerification', 'archivedAt'] } }, limit: 100 });
    const profile = await docs(PROFILE).findFirst({ filters: { userKey: String(u.id) }, fields: ['documentId', 'displayName', 'status', 'identityStatus'] });
    const staff = await docs(STAFF).findFirst({ filters: { userKey: String(u.id) }, fields: ['roleKey', 'status'] });
    const history = await docs(AUDIT).findMany({ filters: { targetType: 'user', targetId: String(u.id) }, sort: 'occurredAt:desc', limit: 20 });
    return {
      user: userSafe(u),
      memberships: memberships.filter((m) => m.brand).map((m) => ({ brandId: m.brand.documentId, brandName: m.brand.name, role: m.role, verification: m.brand.campboardVerification ?? 'NOT_STARTED', archived: Boolean(m.brand.archivedAt) })),
      creatorProfile: profile ? { id: profile.documentId, displayName: profile.displayName, status: profile.status, identityStatus: profile.identityStatus } : null,
      staff: staff ? { roleKey: staff.roleKey, status: staff.status } : null,
      counts: {
        contents: await docs(CONTENT).count({ filters: { owner: { id: u.id } } }),
        orders: await docs(ORDER).count({ filters: { user: { id: u.id } } }),
        feedback: await docs(FEEDBACK).count({ filters: { owner: { id: u.id } } }),
      },
      history: history.map((a) => ({ action: a.action, reasonCode: a.reasonCode, reason: a.reason, actorUserId: a.actorUserId, occurredAt: a.occurredAt })),
    };
  }

  async function setSuspended(who, id, suspend, input, { requestId, idempotencyKey, caseId } = {}) {
    const { reasonCode, reason } = reasonOf(input);
    const targetId = Number(id);
    if (targetId === who.user.id) err(403, 'FORBIDDEN', 'You cannot suspend or restore yourself');
    const result = await strapi.db.transaction(async () => {
      const u = await users().findOne({ where: { id: targetId }, select: ['id', 'blocked'] });
      if (!u) err(404, 'NOT_FOUND', 'User not found');
      if (suspend) {
        const staffRow = await docs(STAFF).findFirst({ filters: { userKey: String(targetId), status: 'ACTIVE' } });
        if (staffRow) err(409, 'STAFF_ACCOUNT', 'Revoke this person’s staff access before suspending the account');
      }
      if (Boolean(u.blocked) === suspend) err(409, 'INVALID_TRANSITION', suspend ? 'Already suspended' : 'Not suspended');
      await users().update({ where: { id: targetId }, data: { blocked: suspend } });
      const profile = await docs(PROFILE).findFirst({ filters: { userKey: String(targetId) } });
      let profileChange = null;
      if (profile && suspend && profile.status === 'ACTIVE') { await docs(PROFILE).update({ documentId: profile.documentId, data: { status: 'SUSPENDED' } }); profileChange = 'ACTIVE→SUSPENDED'; }
      if (profile && !suspend && profile.status === 'SUSPENDED') {
        // Only undo a suspension this console made.
        const last = await docs(AUDIT).findMany({ filters: { targetType: 'user', targetId: String(targetId), action: 'user.suspend' }, sort: 'occurredAt:desc', limit: 1 });
        if (last[0]?.sanitizedDiff?.profile === 'ACTIVE→SUSPENDED') { await docs(PROFILE).update({ documentId: profile.documentId, data: { status: 'ACTIVE' } }); profileChange = 'SUSPENDED→ACTIVE'; }
      }
      const res = { userId: targetId, blocked: suspend };
      const row = await audit(who, { permission: 'platform.users.suspend', action: suspend ? 'user.suspend' : 'user.restore', targetType: 'user', targetId: String(targetId), caseId: caseId ?? null, reasonCode, reason, sanitizedDiff: { blocked: suspend, profile: profileChange }, result: res, requestId: requestId ?? null, idempotencyKey: idempotencyKey ?? null });
      await outbox().append(createEvent({ type: suspend ? 'user.account.suspended' : 'user.account.restored', aggregateType: 'user', aggregateId: targetId, actorUserId: who.user.id, correlationId: requestId || crypto.randomUUID(), data: { userId: String(targetId), caseId: caseId ?? `audit:${row.documentId}`, reasonCode } }));
      return res;
    });
    // Sign the person out everywhere (refresh tokens); blocked accounts are also refused on every request.
    if (suspend) await strapi.sessionManager?.('users-permissions')?.invalidateRefreshToken(String(targetId)).catch?.(() => {});
    return result;
  }

  // ------------------------------------------------------------------ brands
  async function searchBrands({ q, verification, cursor } = {}) {
    const filters = {};
    if (q) filters.name = { $containsi: String(q).slice(0, 80) };
    if (verification) filters.campboardVerification = verification;
    if (cursor) filters.id = { $lt: Number(cursor) };
    const rows = await docs(BRAND).findMany({ filters, sort: 'id:desc', limit: 26, fields: ['id', 'documentId', 'name', 'color', 'logoUrl', 'campboardVerification', 'archivedAt', 'createdAt', 'maxSeats'], populate: { owner: { fields: ['id', 'username', 'name', 'avatarUrl'] } } });
    const page = rows.slice(0, 25);
    const items = [];
    for (const b of page) {
      items.push({
        id: b.documentId, name: b.name, color: b.color, logoUrl: b.logoUrl ?? null, verification: b.campboardVerification ?? 'NOT_STARTED', archived: Boolean(b.archivedAt), createdAt: b.createdAt,
        owner: b.owner ? { id: b.owner.id, name: b.owner.name || safeName(b.owner.username), avatarUrl: b.owner.avatarUrl ?? null } : null,
        members: await docs(MEMBERSHIP).count({ filters: { brand: { documentId: b.documentId }, status: 'active' } }),
        campaigns: await docs(CAMPAIGN).count({ filters: { brand: { documentId: b.documentId } } }),
      });
    }
    return { items, nextCursor: rows.length > 25 ? String(page[page.length - 1].id) : null };
  }

  // ------------------------------------------------------------------ billing exceptions
  async function billingExceptions({ status = 'awaiting_review', cursor } = {}) {
    const filters = { status: ['awaiting_review', 'verifying', 'paid', 'rejected'].includes(status) ? status : 'awaiting_review' };
    if (cursor) filters.id = { $lt: Number(cursor) };
    const rows = await docs(ORDER).findMany({ filters, sort: 'id:desc', limit: 26, populate: { user: { fields: ['id', 'username', 'name', 'avatarUrl'] } } });
    const page = rows.slice(0, 25);
    return {
      items: page.map((o) => ({
        id: o.documentId, reference: o.reference, kind: o.kind, credits: o.credits, amountSatang: Number(o.amountSatang), status: o.status, resultCode: o.resultCode ?? null,
        hasSlip: Boolean(o.slipUploadedAt), hasBankFacts: Boolean(o.verification?.claim), createdAt: o.createdAt, paidAt: o.paidAt ?? null,
        user: o.user ? { id: o.user.id, name: o.user.name || safeName(o.user.username), avatarUrl: o.user.avatarUrl ?? null } : null,
      })),
      nextCursor: rows.length > 25 ? String(page[page.length - 1].id) : null,
    };
  }

  /**
   * Reconciles an order the slip checker could not settle. Staff supply the bank transfer they
   * found on the statement (or confirm the Slip2Go facts already attached). The transfer is
   * claimed through the canonical one-transfer-one-order table first; only then is the order
   * marked paid, and the existing paid → fulfil hook delivers it once.
   */
  async function reconcile(who, orderId, input = {}, { requestId, idempotencyKey } = {}) {
    const { reasonCode, reason } = reasonOf(input);
    const payments = require('../services/payments')({ strapi });
    const order = await docs(ORDER).findOne({ documentId: orderId, populate: { user: { fields: ['id'] } } });
    if (!order) err(404, 'NOT_FOUND', 'Order not found');
    const selfReview = order.user?.id === who.user.id;
    if (selfReview && who.staff?.roleKey !== 'SUPER_ADMIN') err(403, 'SELF_REVIEW', 'You cannot approve your own payment. Ask another reviewer.');
    if (order.status !== 'awaiting_review') err(409, 'INVALID_TRANSITION', `This order is ${order.status}, not waiting for review`);
    if (input.expectedStatus && input.expectedStatus !== order.status) err(409, 'STALE', 'This order changed. Reload it.');
    const facts = order.verification?.claim ?? null;
    const claim = facts ?? {
      senderBankId: String(input.senderBankId ?? '').trim().slice(0, 10), transRef: String(input.transRef ?? '').trim().slice(0, 64),
      amountSatang: Number(input.amountSatang), transferAt: input.transferAt ? new Date(input.transferAt).toISOString() : null,
    };
    if (!claim.senderBankId || !claim.transRef) err(400, 'INVALID_INPUT', 'Enter the bank code and transaction reference from the statement', { transRef: 'required' });
    if (!claim.transferAt || Number.isNaN(new Date(claim.transferAt).getTime())) err(400, 'INVALID_INPUT', 'Enter the transfer date and time from the statement', { transferAt: 'required' });
    if (Number(claim.amountSatang) !== Number(order.amountSatang)) err(409, 'AMOUNT_MISMATCH', 'The transfer amount does not match the order');
    const claimed = await payments.claimTransfer(order, claim, 'staff');
    if (claimed !== true) err(409, 'TRANSFER_ALREADY_USED', `This transfer cannot pay this order (${claimed})`);
    const result = await strapi.db.transaction(async () => {
      const fresh = await docs(ORDER).findOne({ documentId: orderId });
      if (fresh.status !== 'awaiting_review') err(409, 'STALE', 'This order changed. Reload it.');
      await docs(ORDER).update({ documentId: orderId, data: { status: 'paid', paidAt: nowISO(), verifiedBy: 'staff', reviewNote: null, verification: { ...(fresh.verification ?? {}), claim: { ...claim, qrDigest: claim.qrDigest ?? null }, staffReconciled: { by: String(who.user.id), at: nowISO(), reasonCode } } } });
      const res = { orderId, status: 'paid', claimKey: D.claimKey(claim) };
      await audit(who, { permission: 'platform.billing.review', action: 'billing.reconcile', targetType: 'payment_order', targetId: orderId, reasonCode, reason, sanitizedDiff: { status: ['awaiting_review', 'paid'], amountSatang: Number(order.amountSatang), ...(selfReview ? { selfReview: true } : {}) }, result: res, requestId: requestId ?? null, idempotencyKey: idempotencyKey ?? null });
      return res;
    });
    // Close the matching review case, if any.
    const cases = await docs('api::platform.review-case').findMany({ filters: { caseType: 'PAYMENT_EXCEPTION', subjectId: orderId, status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFORMATION', 'ESCALATED', 'PENDING_ACTION'] } }, limit: 5 });
    for (const c of cases) await docs('api::platform.review-case').update({ documentId: c.documentId, data: { status: 'RESOLVED', resolvedAt: nowISO(), version: Number(c.version) + 1, assignedStaffId: null, assignedUntil: null } });
    return result;
  }

  // ------------------------------------------------------------------ staff
  async function listStaff() {
    const rows = await docs(STAFF).findMany({ sort: 'id:asc', limit: 200, populate: { user: { fields: ['id', 'username', 'name', 'email', 'avatarUrl'] } } });
    return rows.map((s) => ({ id: s.documentId, userId: Number(s.userKey), name: s.user?.name || safeName(s.user?.username) || `#${s.userKey}`, emailMasked: mask(s.user?.email), avatarUrl: s.user?.avatarUrl ?? null, roleKey: s.roleKey, status: s.status, mfa: Boolean(s.mfaEnabledAt), provisionedBy: s.provisionedBy, version: s.version, createdAt: s.createdAt, revokedAt: s.revokedAt ?? null }));
  }

  const activeSuperAdmins = () => docs(STAFF).count({ filters: { roleKey: 'SUPER_ADMIN', status: 'ACTIVE' } });

  /**
   * Grants, changes or revokes staff access. Used by the console (super admin) and the CLI
   * (who = { user: { id: 0 }, staff: null, cli: 'operator' }). Any change bumps sessionEpoch,
   * which signs the person out of the console immediately.
   */
  async function setStaffRole(who, targetUserId, { roleKey, revoke = false, resetMfa = false, expectedVersion, reasonCode, reason } = {}, { requestId, idempotencyKey } = {}) {
    if (!who.cli) {
      if (Number(targetUserId) === who.user.id && !resetMfa) err(403, 'FORBIDDEN', 'You cannot change your own staff role');
      reasonOf({ reasonCode, reason });
    }
    if (!revoke && !resetMfa && !perms.ROLE_KEYS.includes(roleKey)) err(400, 'INVALID_INPUT', 'Unknown role', { roleKey: 'invalid' });
    return strapi.db.transaction(async ({ trx }) => {
      if (trx && strapi.db.config.connection.client === 'postgres') await trx.raw('select pg_advisory_xact_lock(?)', [0x5a11]);
      const u = await users().findOne({ where: { id: Number(targetUserId) }, select: ['id', 'blocked', 'confirmed'] });
      if (!u) err(404, 'NOT_FOUND', 'User not found');
      const row = await docs(STAFF).findFirst({ filters: { userKey: String(u.id) } });
      if (row && expectedVersion !== undefined && Number(expectedVersion) !== Number(row.version)) err(409, 'STALE', 'Staff record changed. Reload.');
      const wasSuper = row?.status === 'ACTIVE' && row.roleKey === 'SUPER_ADMIN';
      const losesSuper = wasSuper && (revoke || (roleKey && roleKey !== 'SUPER_ADMIN'));
      if (losesSuper && (await activeSuperAdmins()) <= 1) err(409, 'LAST_SUPER_ADMIN', 'Keep at least one active super admin');
      let next;
      const epoch = Number(row?.sessionEpoch ?? 0) + 1;
      if (revoke) {
        if (!row || row.status !== 'ACTIVE') err(409, 'INVALID_TRANSITION', 'Not active staff');
        next = await docs(STAFF).update({ documentId: row.documentId, data: { status: 'REVOKED', revokedAt: nowISO(), sessionEpoch: epoch, version: Number(row.version) + 1 } });
      } else if (resetMfa) {
        if (!row) err(404, 'NOT_FOUND', 'Not staff');
        next = await docs(STAFF).update({ documentId: row.documentId, data: { mfaSecret: null, mfaPendingSecret: null, mfaEnabledAt: null, mfaLastStep: null, recoveryCodes: null, sessionEpoch: epoch, version: Number(row.version) + 1 } });
      } else if (row) {
        if (u.blocked) err(409, 'INVALID_TRANSITION', 'This account is suspended');
        next = await docs(STAFF).update({ documentId: row.documentId, data: { roleKey, status: 'ACTIVE', revokedAt: null, sessionEpoch: epoch, version: Number(row.version) + 1, provisionedBy: who.cli ? `cli:${who.cli}` : `staff:${who.user.id}` } });
      } else {
        if (u.blocked) err(409, 'INVALID_TRANSITION', 'This account is suspended');
        if (!u.confirmed) err(409, 'INVALID_TRANSITION', 'The account must have a confirmed email');
        next = await docs(STAFF).create({ data: { user: u.id, userKey: String(u.id), roleKey, status: 'ACTIVE', version: 1, sessionEpoch: 1, provisionedBy: who.cli ? `cli:${who.cli}` : `staff:${who.user.id}` } });
      }
      await docs(AUDIT).create({ data: {
        actorUserId: who.cli ? `cli:${who.cli}` : String(who.user.id), staffRole: who.staff?.roleKey ?? null, permission: 'platform.staff.manage',
        action: revoke ? 'staff.revoke' : resetMfa ? 'staff.mfa.reset' : row ? 'staff.role' : 'staff.grant', targetType: 'staff', targetId: String(u.id),
        reasonCode: reasonCode ?? (who.cli ? 'CLI' : null), reason: reason ?? null, sanitizedDiff: { roleKey: [row?.roleKey ?? null, next.roleKey], status: [row?.status ?? null, next.status] }, occurredAt: nowISO(), requestId: requestId ?? null,
        idempotencyKey: idempotencyKey ?? null, result: { id: next.documentId, userId: u.id, roleKey: next.roleKey, status: next.status, version: next.version },
      } });
      return { id: next.documentId, userId: u.id, roleKey: next.roleKey, status: next.status, version: next.version };
    });
  }

  // ------------------------------------------------------------------ audit + overview
  async function listAudit({ action, actor, targetType, targetId, cursor } = {}) {
    const filters = {};
    if (action) filters.action = { $startsWith: String(action).slice(0, 40) };
    if (actor) filters.actorUserId = String(actor);
    if (targetType) filters.targetType = String(targetType);
    if (targetId) filters.targetId = String(targetId);
    if (cursor) filters.id = { $lt: Number(cursor) };
    const rows = await docs(AUDIT).findMany({ filters, sort: 'id:desc', limit: 51 });
    const page = rows.slice(0, 50);
    return { items: page.map((a) => ({ id: a.documentId, actorUserId: a.actorUserId, staffRole: a.staffRole, permission: a.permission, action: a.action, targetType: a.targetType, targetId: a.targetId, caseId: a.caseId, reasonCode: a.reasonCode, reason: a.reason, diff: a.sanitizedDiff ?? null, requestId: a.requestId, occurredAt: a.occurredAt })), nextCursor: rows.length > 50 ? String(page[page.length - 1].id) : null };
  }

  return { mfa, searchUsers, userDetail, setSuspended, searchBrands, billingExceptions, reconcile, listStaff, setStaffRole, listAudit, activeSuperAdmins };
}

module.exports = { createAdmin, AdminError };
