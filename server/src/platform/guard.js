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
const { flag, devBypass } = require('./capabilities');
const session = require('./staff-session');

const STAFF = 'api::platform.platform-staff';
const AUDIT = 'api::platform.admin-audit';

function fail(ctx, status, code, message, extra = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, code, message, fieldErrors: {}, requestId: ctx.state?.requestId ?? null, ...extra } };
  return null;
}

const staffFor = (strapi, userId) => strapi.documents(STAFF).findFirst({ filters: { userKey: String(userId), status: 'ACTIVE' } });

/**
 * LOCAL TESTING ONLY (PLATFORM_ADMIN_DEV_BYPASS=true, never in production): any signed-in user
 * is staff (their real staff row if they have one, else SUPER_ADMIN), with MFA treated as done
 * and an unlocked, stepped-up session. Everything is still audited under their user id.
 */
const devStaff = (userId) => ({ documentId: `dev-bypass-${userId}`, userKey: String(userId), roleKey: 'SUPER_ADMIN', status: 'ACTIVE', mfaEnabledAt: new Date(0).toISOString(), sessionEpoch: 1, devBypass: true });
function devToken(user, staff) {
  const now = Math.floor(Date.now() / 1000);
  return { uid: user.id, sid: staff.documentId, ep: Number(staff.sessionEpoch ?? 1), iat: now, exp: now + session.TTL_SECONDS, su: now, dev: true };
}

/** Steps 1–3 only: for MFA enrollment / unlock, which happen before a staff session exists. */
async function requireStaffAccount(ctx) {
  if (!flag('platform_admin_enabled')) return fail(ctx, 404, 'NOT_FOUND', 'Not found');
  const user = ctx.state.user;
  if (!user) return fail(ctx, 401, 'UNAUTHORIZED', 'Sign in first');
  if (user.blocked) return fail(ctx, 403, 'FORBIDDEN', 'Account suspended');
  const real = await staffFor(strapi, user.id);
  if (devBypass()) {
    const staff = real ? { ...real, mfaEnabledAt: real.mfaEnabledAt ?? new Date(0).toISOString(), devBypass: true } : devStaff(user.id);
    return { user, staff, token: devToken(user, staff), dev: true };
  }
  if (!real) return fail(ctx, 404, 'NOT_FOUND', 'Not found');
  return { user, staff: real };
}

async function requireStaff(ctx, permission, { stepUp } = {}) {
  const base = await requireStaffAccount(ctx);
  if (!base) return null;
  const { user, staff } = base;
  if (base.dev) {
    if (permission && !perms.staffCan(staff, permission)) return fail(ctx, 403, 'FORBIDDEN', 'Your staff role does not allow this');
    return { user, staff, token: base.token };
  }
  if (!staff.mfaEnabledAt) return fail(ctx, 401, 'MFA_ENROLLMENT_REQUIRED', 'Set up your authenticator app first');
  const token = session.verifyToken(ctx.request.headers['x-staff-session']);
  if (!token || token.uid !== user.id || token.sid !== staff.documentId || token.ep !== Number(staff.sessionEpoch ?? 1)) {
    return fail(ctx, 401, 'STAFF_LOCKED', 'Unlock the staff console with your authenticator code');
  }
  // Activity keeps the session alive (sliding idle window, hard maximum since unlock).
  renewSession(ctx, token);
  if (permission && !perms.staffCan(staff, permission)) return fail(ctx, 403, 'FORBIDDEN', 'Your staff role does not allow this');
  const needStepUp = stepUp ?? perms.STEP_UP.has(permission);
  if (needStepUp && !session.steppedUp(token)) return fail(ctx, 401, 'STEP_UP_REQUIRED', 'Confirm with a fresh authenticator code');
  return { user, staff, token };
}

/** Hands a re-signed staff token to the BFF (response headers; it updates its HttpOnly cookie). */
function renewSession(ctx, token) {
  if (ctx.request?.headers?.['x-staff-background'] === '1') return null; // a poll, not the person
  const r = session.renew(token);
  if (r && typeof ctx.set === 'function') {
    ctx.set('x-staff-session-renew', r.token);
    ctx.set('x-staff-session-expires-in', String(r.expiresIn));
  }
  return r;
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

module.exports = { renewSession, fail, requireStaff, requireStaffAccount, staffFor, audit, idempotencyKey, priorResult, mfaLimited, mfaFailed, mfaReset, STAFF, AUDIT };
