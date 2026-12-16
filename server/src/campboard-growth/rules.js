'use strict';

/**
 * Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md):
 * pure rules — no database. Exported for tests.
 */
const crypto = require('node:crypto');

const clampInt = (v, def, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : def; };

const CONFIG = (env = process.env) => ({
  grantDays: clampInt(env.CAMPBOARD_REVIEW_INVITE_DAYS, 7, 1, 30),
  sessionHours: clampInt(env.CAMPBOARD_REVIEW_SESSION_HOURS, 12, 1, 72),
  otpMinutes: 10,
  otpMaxAttempts: 5,
  otpSendsPerHour: 5,
  transferDays: clampInt(env.CAMPBOARD_TRANSFER_PROPOSAL_DAYS, 7, 1, 30),
  grantsPerCampaign: 10,
  reviewPageSize: 20,
});

/** Shown on the apply form; stored on every application (who receives the data, and why). */
const NOTICE_VERSION = '2026-12-apply-v1';

// ------------------------------------------------------------------ slugs
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,78}[a-z0-9])$/;
/** Stable public slug: readable ASCII words from the title (if any) + a random suffix. */
function makeSlug(title, rand = () => crypto.randomBytes(5).toString('hex').slice(0, 7)) {
  const words = String(title ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 6).join('-').slice(0, 50).replace(/-+$/, '');
  return `${words ? `${words}-` : 'c-'}${rand()}`;
}
const isSlug = (s) => typeof s === 'string' && SLUG.test(s);

// ------------------------------------------------------------------ social handles
const HOSTS = {
  tiktok: { hosts: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'], re: /^\/@([a-z0-9._]{2,30})\/?$/i, base: 'https://www.tiktok.com/@' },
  instagram: { hosts: ['instagram.com', 'www.instagram.com'], re: /^\/([a-z0-9._]{2,30})\/?$/i, base: 'https://www.instagram.com/' },
  facebook: { hosts: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com'], re: /^\/([a-z0-9.]{2,50})\/?$/i, base: 'https://www.facebook.com/' },
  youtube: { hosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com'], re: /^\/@([a-z0-9._-]{2,30})\/?$/i, base: 'https://www.youtube.com/@' },
};
const HANDLE = /^[a-z0-9._-]{2,50}$/;
/**
 * A handle or an https profile URL on the platform's own domain → { handle, profileUrl }.
 * Never fetched by the server (no SSRF); anything else is null.
 */
function parseSocial(platform, input) {
  const h = HOSTS[platform];
  if (!h) return null;
  const raw = String(input ?? '').trim();
  if (!raw || raw.length > 300) return null;
  let handle = null;
  if (/^https?:\/\//i.test(raw)) {
    let u;
    try { u = new URL(raw); } catch { return null; }
    if (u.protocol !== 'https:' || !h.hosts.includes(u.hostname.toLowerCase()) || u.username || u.password) return null;
    const m = u.pathname.match(h.re);
    if (!m) return null;
    handle = m[1];
  } else {
    handle = raw.replace(/^@/, '');
  }
  handle = handle.toLowerCase();
  if (!HANDLE.test(handle) || (platform !== 'youtube' && handle.includes('-'))) return null;
  return { handle, profileUrl: `${h.base}${handle}` };
}

// ------------------------------------------------------------------ secrets & codes
const b64 = (buf) => Buffer.from(buf).toString('base64url');
/** 256-bit random secret for review links and sessions (only its hash is stored). */
const newSecret = () => b64(crypto.randomBytes(32));
const hashSecret = (s) => crypto.createHash('sha256').update(`plannity-review:v1:${String(s)}`).digest('hex');
const isSecretShape = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
const pepper = (env = process.env) => env.PLATFORM_STAFF_SESSION_SECRET || env.JWT_SECRET || env.ADMIN_JWT_SECRET || 'plannity-dev-pepper';
/** 6-digit email code; stored as a keyed hash bound to its grant (a database leak can't be brute-forced offline). */
const newOtp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const hashOtp = (grantId, code, env) => crypto.createHmac('sha256', pepper(env)).update(`review-otp:${grantId}:${String(code).trim()}`).digest('hex');
function sameHash(a, b) {
  const x = Buffer.from(String(a ?? '')); const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

const normalizeEmail = (e) => String(e ?? '').trim().toLowerCase();
const isEmail = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e) && e.length <= 254;
function maskEmail(e) {
  const [u, d] = normalizeEmail(e).split('@');
  if (!u || !d) return '';
  return `${u.slice(0, Math.min(2, u.length))}${'•'.repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`;
}

// ------------------------------------------------------------------ review grants
const SCOPES = ['read', 'note', 'overlap', 'decide'];
const cleanScopes = (v) => { const s = new Set(['read', ...(Array.isArray(v) ? v : []).filter((x) => SCOPES.includes(x))]); return SCOPES.filter((x) => s.has(x)); };
/** PENDING (never verified) / ACTIVE / EXPIRED / REVOKED. */
function grantState(g, now = Date.now()) {
  if (!g) return 'MISSING';
  if (g.revokedAt) return 'REVOKED';
  if (g.expiresAt && new Date(g.expiresAt).getTime() <= now) return 'EXPIRED';
  return g.redeemedAt ? 'ACTIVE' : 'PENDING';
}

// ------------------------------------------------------------------ screening questions & answers
/** Brand-defined questions on the brief (max 5). `id` is stable so answers survive label edits. */
function cleanQuestions(raw) {
  const out = [];
  const seen = new Set();
  for (const q of (Array.isArray(raw) ? raw : []).slice(0, 20)) {
    if (out.length >= 5) break;
    const label = String(q?.label ?? '').trim().slice(0, 200);
    if (!label) continue;
    let id = /^q[a-z0-9]{1,12}$/.test(q?.id) ? q.id : `q${out.length + 1}`;
    while (seen.has(id)) id = `q${crypto.randomBytes(3).toString('hex')}`;
    seen.add(id);
    out.push({ id, label, required: q?.required === true });
  }
  return out;
}
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
function cleanAnswers(questions, input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const answers = {};
  const errors = {};
  for (const q of questions) {
    const v = String(src[q.id] ?? '').replace(CONTROL, '').trim();
    if (v.length > 1000) errors[`answer_${q.id}`] = 'too_long';
    else if (!v && q.required) errors[`answer_${q.id}`] = 'required';
    else if (v) answers[q.id] = v;
  }
  return { answers, errors };
}

// ------------------------------------------------------------------ screening criteria (never a hiring decision)
/** pass / fail / unknown per requirement, from what the applicant submitted. Self-reported numbers are labelled by the UI. */
function criteriaChecks(brief, snapshot, profile = {}) {
  const out = [];
  const el = brief?.eligibility ?? {};
  const socials = Array.isArray(snapshot?.socials) ? snapshot.socials : [];
  const needed = [...new Set((brief?.deliverables ?? []).map((d) => d.platform).filter((p) => p && p !== 'ugc'))];
  for (const p of needed) out.push({ key: `platform:${p}`, state: socials.some((s) => s.platform === p) ? 'pass' : 'fail' });
  if (el.minFollowers !== null && el.minFollowers !== undefined) {
    const known = socials.filter((s) => Number.isInteger(s.followers));
    const best = known.length ? Math.max(...known.map((s) => s.followers)) : null;
    out.push({ key: 'minFollowers', state: best === null ? 'unknown' : best >= Number(el.minFollowers) ? 'pass' : 'fail', value: best, required: Number(el.minFollowers) });
  }
  if (el.region && el.region !== 'nationwide') out.push({ key: 'region', state: !profile.region ? 'unknown' : profile.region === el.region ? 'pass' : 'fail' });
  return out;
}

// ------------------------------------------------------------------ review state machine (maps onto the existing application statuses)
const OPEN = ['APPLIED', 'SHORTLISTED'];
/**
 * Reviewer / brand screening actions. Selection is not hiring: SELECTED keeps the application
 * SHORTLISTED (an offer still goes through the normal, verified offer flow).
 * Returns { data, toState } or { error: code }.
 */
function reviewAction(app, action, { actorType = 'REVIEWER' } = {}) {
  const s = app.status;
  const out = (data, toState) => ({ data, toState });
  switch (action) {
    case 'shortlist':
      if (s !== 'APPLIED') return { error: 'INVALID_TRANSITION' };
      return out({ status: 'SHORTLISTED' }, 'shortlisted');
    case 'select':
      if (!OPEN.includes(s) || app.outcome === 'SELECTED') return { error: 'INVALID_TRANSITION' };
      return out({ status: 'SHORTLISTED', outcome: 'SELECTED' }, 'selected');
    case 'reject':
      if (!OPEN.includes(s)) return { error: 'INVALID_TRANSITION' };
      return out({ status: 'REJECTED', outcome: 'NOT_SELECTED' }, 'rejected');
    // Terminal reversal: only the owning brand (audited), never the external reviewer.
    case 'reopen':
      if (actorType !== 'BRAND' && actorType !== 'STAFF') return { error: 'FORBIDDEN' };
      if (!(s === 'REJECTED' || (s === 'SHORTLISTED' && app.outcome === 'SELECTED'))) return { error: 'INVALID_TRANSITION' };
      return out({ status: 'APPLIED', outcome: null }, 'submitted');
    default:
      return { error: 'INVALID_ACTION' };
  }
}
/** The spec's logical state (§6), derived — never stored. */
function logicalState(app, campaign, today) {
  const s = app.status;
  if (s === 'WITHDRAWN') return 'withdrawn';
  if (s === 'REJECTED') return 'rejected';
  if (s === 'ACCEPTED') return 'hired';
  if (s === 'OFFERED') return 'offered';
  if (app.outcome === 'SELECTED') return 'selected';
  if (campaign?.resultDueOn && today > campaign.resultDueOn && OPEN.includes(s)) return 'result_unconfirmed';
  return s === 'SHORTLISTED' ? 'shortlisted' : 'submitted';
}

// ------------------------------------------------------------------ sourcing & transfer
const sourcingBrandIds = (env = process.env) => String(env.CAMPBOARD_SOURCING_BRAND_IDS ?? '').split(/[\s,]+/).map((s) => s.trim()).filter((s) => /^[\w-]{6,64}$/.test(s));
const isSourcingBrand = (brandId, env) => !!brandId && sourcingBrandIds(env).includes(String(brandId));

/**
 * Why a campaign can't move to `dest` now (spec §7 policy). Empty = eligible.
 * P0: recruitment stage only; any money, offer, hire or dispute blocks (never moved implicitly).
 */
function transferBlockers({ campaign, source, dest, counts = {}, sourcing = [], pendingTransfer = false }) {
  const b = [];
  if (!campaign) return ['CAMPAIGN_NOT_FOUND'];
  const from = campaign.brandId;
  if (!sourcing.includes(from)) b.push('NOT_SOURCING_BRAND');
  if (!source || source.permissionStatus !== 'CONFIRMED') b.push('PERMISSION_NOT_CONFIRMED');
  if (!['RECRUITING', 'PAUSED'].includes(campaign.lifecycle)) b.push('NOT_RECRUITMENT_STAGE');
  if (campaign.moderationHidden) b.push('MODERATION_HOLD');
  if (counts.offers) b.push('OPEN_OFFERS');
  if (counts.hired) b.push('HAS_HIRES');
  if (counts.assignments) b.push('HAS_ASSIGNMENTS');
  if (counts.payments) b.push('HAS_PAYMENTS');
  if (counts.disputes) b.push('HAS_DISPUTES');
  if (pendingTransfer) b.push('TRANSFER_IN_PROGRESS');
  if (dest !== undefined) {
    if (!dest) b.push('DESTINATION_NOT_FOUND');
    else {
      if (dest.documentId === from) b.push('SAME_BRAND');
      if (dest.archivedAt) b.push('DESTINATION_ARCHIVED');
      if (dest.campboardVerification !== 'VERIFIED') b.push('DESTINATION_UNVERIFIED');
      if (!dest.ownerId) b.push('DESTINATION_NO_OWNER');
      if (sourcing.includes(dest.documentId)) b.push('DESTINATION_IS_SOURCING_BRAND');
    }
  }
  return b;
}
/** Proposal state at `now` (EXPIRED is derived for PROPOSED/ACCEPTED past expiry). */
function transferState(t, now = Date.now()) {
  if (!t) return 'MISSING';
  if (['PROPOSED', 'ACCEPTED'].includes(t.status) && t.expiresAt && new Date(t.expiresAt).getTime() <= now) return 'EXPIRED';
  return t.status;
}

module.exports = {
  CONFIG, NOTICE_VERSION, makeSlug, isSlug, parseSocial, HOSTS,
  newSecret, hashSecret, isSecretShape, newOtp, hashOtp, sameHash, normalizeEmail, isEmail, maskEmail,
  SCOPES, cleanScopes, grantState, cleanQuestions, cleanAnswers, criteriaChecks,
  reviewAction, logicalState, sourcingBrandIds, isSourcingBrand, transferBlockers, transferState,
};
