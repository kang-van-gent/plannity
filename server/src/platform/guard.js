'use strict';

/**
 * Every /admin/* handler starts with `requireStaff(ctx, permission)`. Default deny, in order:
 *   1. console flag on (else 404 — the console does not exist for anyone)
 *   2. signed-in user (Strapi JWT)            → 401
 *   3. ACTIVE PlatformStaff row for that user  → 404 (normal users learn nothing)
 *   4. MFA enrolled + valid staff session token for this user and sessionEpoch → 401 STAFF_LOCKED
 *   5. role template grants the permission     → 403
 *   6. step-up within 5 min for high-risk permissions → 401 STEP_UP_REQUIRED
 */
const perms = require('./permissions');
const { flag } = require('./capabilities');
const session = require('./staff-session');

const STAFF = 'api::platform.platform-staff';
const AUDIT = 'api::platform.admin-audit';

function fail(ctx, status, code, message, extra = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, code, message, fieldErrors: {}, requestId: ctx.state?.requestId ?? null, ...extra } };
  return null;
}

const staffFor = (strapi, userId) => strapi.documents(STAFF).findFirst({ filters: { userKey: String(userId), status: 'ACTIVE' } });

/** Steps 1–3 only: for MFA enrollment / unlock, which happen before a staff session exists. */
async function requireStaffAccount(ctx) {
  if (!flag('platform_admin_enabled')) return fail(ctx, 404, 'NOT_FOUND', 'Not found');
  const user = ctx.state.user;
  if (!user) return fail(ctx, 401, 'UNAUTHORIZED', 'Sign in first');
  if (user.blocked) return fail(ctx, 403, 'FORBIDDEN', 'Account suspended');
  const staff = await staffFor(strapi, user.id);
  if (!staff) return fail(ctx, 404, 'NOT_FOUND', 'Not found');
  return { user, staff };
}

async function requireStaff(ctx, permission, { stepUp } = {}) {
  const base = await requireStaffAccount(ctx);
  if (!base) return null;
  const { user, staff } = base;
  if (!staff.mfaEnabledAt) return fail(ctx, 401, 'MFA_ENROLLMENT_REQUIRED', 'Set up your authenticator app first');
  const token = session.verifyToken(ctx.request.headers['x-staff-session']);
  if (!token || token.uid !== user.id || token.sid !== staff.documentId || token.ep !== Number(staff.sessionEpoch ?? 1)) {
    return fail(ctx, 401, 'STAFF_LOCKED', 'Unlock the staff console with your authenticator code');
  }
  if (permission && !perms.staffCan(staff, permission)) return fail(ctx, 403, 'FORBIDDEN', 'Your staff role does not allow this');
  const needStepUp = stepUp ?? perms.STEP_UP.has(permission);
  if (needStepUp && !session.steppedUp(token)) return fail(ctx, 401, 'STEP_UP_REQUIRED', 'Confirm with a fresh authenticator code');
  return { user, staff, token };
}

/** Appends an audit row (inside the caller's transaction when there is one). */
function audit(strapi, ctx, who, entry) {
  return strapi.documents(AUDIT).create({
    data: {
      actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, occurredAt: new Date().toISOString(),
      requestId: ctx?.state?.requestId ?? null, ...entry,
    },
  });
}

/** Commands that move state need an Idempotency-Key; the same key replays the first result. */
function idempotencyKey(ctx) {
  const k = ctx.request.headers['idempotency-key'];
  return typeof k === 'string' && /^[\w.:-]{8,100}$/.test(k) ? k : null;
}
/** `action` is the audit action or its prefix ending in '.' (e.g. 'case.' covers every decision). */
async function priorResult(strapi, who, key, action) {
  const row = await strapi.documents(AUDIT).findFirst({ filters: { actorUserId: String(who.user.id), idempotencyKey: key } });
  if (!row) return null;
  const same = action.endsWith('.') ? row.action.startsWith(action) : row.action === action;
  return same ? { replay: true, result: row.result } : { conflict: true };
}

// MFA attempt limiter: 5 wrong codes per user per 5 minutes (per process; Strapi's own auth limiter covers login).
const attempts = new Map();
function mfaLimited(userId) {
  const now = Date.now();
  const a = (attempts.get(userId) ?? []).filter((t) => now - t < 5 * 60_000);
  attempts.set(userId, a);
  return a.length >= 5;
}
const mfaFailed = (userId) => attempts.set(userId, [...(attempts.get(userId) ?? []), Date.now()]);
const mfaReset = (userId) => attempts.delete(userId);

module.exports = { fail, requireStaff, requireStaffAccount, staffFor, audit, idempotencyKey, priorResult, mfaLimited, mfaFailed, mfaReset, STAFF, AUDIT };
