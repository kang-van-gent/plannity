'use strict';

/**
 * Staff session token: proves the user unlocked the console with MFA. It is separate from
 * (and in addition to) the normal user JWT. The Nuxt BFF keeps it in an HttpOnly cookie
 * and forwards it as `x-staff-session` on /admin/* calls only; the browser never reads it.
 *
 *   payload { uid, sid (staff documentId), ep (sessionEpoch), st (unlocked at), iat, exp, su (step-up time) }
 *
 * Sliding session: a token lives IDLE_SECONDS past the last staff request (renew() re-signs it
 * while the console is in use), but never longer than MAX_SECONDS after the MFA unlock (`st`).
 * Both are configurable: PLATFORM_STAFF_SESSION_IDLE_MINUTES (default 120, 5–720) and
 * PLATFORM_STAFF_SESSION_MAX_HOURS (default 12, 1–72).
 *
 * Revocation: bumping PlatformStaff.sessionEpoch (role change, revoke, MFA reset) kills
 * every outstanding token at the next request.
 */
const crypto = require('node:crypto');

const clampNum = (v, def, min, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(max, Math.max(min, n)) : def; };
const idleSeconds = (env = process.env) => Math.round(clampNum(env.PLATFORM_STAFF_SESSION_IDLE_MINUTES, 120, 5, 720) * 60);
const maxSeconds = (env = process.env) => Math.round(clampNum(env.PLATFORM_STAFF_SESSION_MAX_HOURS, 12, 1, 72) * 3600);
/** Idle window (kept as TTL_SECONDS for callers that report "expiresIn"). */
const TTL_SECONDS = idleSeconds();
/** Re-sign at most once a minute, so ordinary page loads don't mint a token per request. */
const RENEW_AFTER_SECONDS = 60;
const STEP_UP_SECONDS = 5 * 60; // high-risk actions need MFA within the last 5 minutes

function key() {
  const base = process.env.PLATFORM_STAFF_SESSION_SECRET || process.env.JWT_SECRET || process.env.ADMIN_JWT_SECRET;
  if (!base) throw new Error('No staff session secret (set PLATFORM_STAFF_SESSION_SECRET or JWT_SECRET)');
  return crypto.createHash('sha256').update(`plannity-staff-session:v1:${base}`).digest();
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const st = Number.isInteger(payload.st) ? payload.st : iat;
  const exp = Math.min(iat + idleSeconds(), st + maxSeconds());
  const body = b64(JSON.stringify({ ...payload, st, iat, exp }));
  const mac = b64(crypto.createHmac('sha256', key()).update(body).digest());
  return `${body}.${mac}`;
}

/** Returns the payload when the signature is valid and the token has not expired, else null. */
function verifyToken(token, now = Date.now()) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const want = b64(crypto.createHmac('sha256', key()).update(body).digest());
  const a = Buffer.from(mac || ''); const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > now / 1000 ? p : null;
  } catch { return null; }
}

const steppedUp = (payload, now = Date.now()) => Boolean(payload?.su && now / 1000 - payload.su <= STEP_UP_SECONDS);

/**
 * Activity renewal: a fresh token with the same identity, unlock time and step-up time, or null
 * when it is too soon to bother or the hard maximum is already reached (MFA is needed again then).
 * Returns { token, expiresIn, expiresAt }.
 */
function renew(payload, now = Date.now()) {
  if (!payload || payload.dev) return null;
  const t = Math.floor(now / 1000);
  const st = Number.isInteger(payload.st) ? payload.st : payload.iat;
  if (t - payload.iat < RENEW_AFTER_SECONDS) return null;
  if (st + maxSeconds() <= payload.exp) return null; // already at the cap: nothing to extend
  const { iat: _i, exp: _e, ...keep } = payload;
  const token = sign({ ...keep, st }, now);
  const exp = Math.min(t + idleSeconds(), st + maxSeconds());
  return { token, expiresIn: exp - t, expiresAt: new Date(exp * 1000).toISOString() };
}

module.exports = { sign, verifyToken, steppedUp, renew, idleSeconds, maxSeconds, TTL_SECONDS, STEP_UP_SECONDS, RENEW_AFTER_SECONDS };
