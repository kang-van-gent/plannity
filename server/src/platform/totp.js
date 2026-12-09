'use strict';

/**
 * RFC 6238 TOTP (SHA-1, 30 s, 6 digits) for authenticator apps, plus recovery codes.
 * Secrets are stored sealed (secret-box); recovery codes only as SHA-256 hashes.
 */
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30;

function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/=+$|\s+/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error('invalid base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const newSecret = () => base32Encode(crypto.randomBytes(20));
const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / STEP);

function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const n = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

/**
 * Verifies a 6-digit code within ±1 step. Returns the matched step, or null.
 * `lastStep` (the last accepted step) blocks replaying the same or an older code.
 */
function verify(secret, code, { lastStep = -1, now = Date.now() } = {}) {
  if (!/^\d{6}$/.test(String(code ?? ''))) return null;
  const cur = stepAt(now);
  for (const s of [cur - 1, cur, cur + 1]) {
    if (s <= Number(lastStep)) continue;
    const a = Buffer.from(codeAt(secret, s)); const b = Buffer.from(String(code));
    if (crypto.timingSafeEqual(a, b)) return s;
  }
  return null;
}

const otpauthUri = (secret, account, issuer = 'Plannity Staff') =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

const hashCode = (code) => crypto.createHash('sha256').update(String(code).replace(/[\s-]/g, '').toUpperCase()).digest('hex');

/** Ten one-time recovery codes: shown once, stored hashed. */
function newRecoveryCodes(count = 10) {
  const plain = Array.from({ length: count }, () => {
    const raw = base32Encode(crypto.randomBytes(7)).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  return { plain, hashed: plain.map(hashCode) };
}

/** Consumes a recovery code. Returns the remaining hashes, or null when it doesn't match. */
function useRecoveryCode(hashes, code) {
  const h = hashCode(code ?? '');
  const list = Array.isArray(hashes) ? hashes : [];
  return list.includes(h) ? list.filter((x) => x !== h) : null;
}

module.exports = { newSecret, verify, codeAt, stepAt, otpauthUri, newRecoveryCodes, useRecoveryCode, base32Encode, base32Decode };
