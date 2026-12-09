'use strict';

/**
 * Staff session token: proves the user unlocked the console with MFA. It is separate from
 * (and in addition to) the normal user JWT. The Nuxt BFF keeps it in an HttpOnly cookie
 * and forwards it as `x-staff-session` on /admin/* calls only; the browser never reads it.
 *
 *   payload { uid, sid (staff documentId), ep (sessionEpoch), iat, exp, su (step-up time) }
 *
 * Revocation: bumping PlatformStaff.sessionEpoch (role change, revoke, MFA reset) kills
 * every outstanding token at the next request.
 */
const crypto = require('node:crypto');

const TTL_SECONDS = 30 * 60; // short: 30 minutes, renewed by unlocking again
const STEP_UP_SECONDS = 5 * 60; // high-risk actions need MFA within the last 5 minutes

function key() {
  const base = process.env.PLATFORM_STAFF_SESSION_SECRET || process.env.JWT_SECRET || process.env.ADMIN_JWT_SECRET;
  if (!base) throw new Error('No staff session secret (set PLATFORM_STAFF_SESSION_SECRET or JWT_SECRET)');
  return crypto.createHash('sha256').update(`plannity-staff-session:v1:${base}`).digest();
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');

function sign(payload, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const body = b64(JSON.stringify({ ...payload, iat, exp: iat + TTL_SECONDS }));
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

module.exports = { sign, verifyToken, steppedUp, TTL_SECONDS, STEP_UP_SECONDS };
