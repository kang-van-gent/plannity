'use strict';

/**
 * External media links (plannity-hybrid-media-spec.md §6). Pure functions — no
 * database, no network. Mirrored for the in-browser demo by
 * app/app/utils/external-media.ts; keep the two in sync.
 *
 * A link is only text the server remembers. Plannity never downloads, previews,
 * resolves, proxies or checks it (no SSRF, no bandwidth, nothing disclosed to
 * the source), and it is never posted automatically.
 *
 * Accepted: HTTPS only, an exact host from the allowlist (no substring or
 * suffix matching, so lookalikes such as drive.google.com.evil.io or
 * xn--… homographs fail), no user:password, no port, no IP literal, and a path
 * that looks like a share link to one file (or one published post).
 */

/** Built-in providers: exact hosts, what kind of link it is, and the share-URL shapes we accept. */
const PROVIDERS = {
  google_drive: {
    label: 'Google Drive',
    purpose: 'source_file',
    hosts: ['drive.google.com', 'docs.google.com'],
    // /file/d/<id>[/view|/edit|/preview], /open?id=<id>, /uc?id=<id>; Docs/Slides/Drawings by id.
    shapes: [
      (u) => /^\/file\/d\/[\w-]{10,}(\/(view|edit|preview))?\/?$/.test(u.pathname),
      (u) => /^\/(open|uc)\/?$/.test(u.pathname) && /^[\w-]{10,}$/.test(u.searchParams.get('id') ?? ''),
      (u) => u.hostname === 'docs.google.com' && /^\/(document|presentation|drawings)\/d\/[\w-]{10,}(\/(view|edit|preview))?\/?$/.test(u.pathname),
    ],
    folder: (u) => /^\/drive\/(u\/\d+\/)?folders\//.test(u.pathname),
  },
  dropbox: {
    label: 'Dropbox',
    purpose: 'source_file',
    hosts: ['dropbox.com', 'www.dropbox.com'],
    // /s/<id>/<name>, /scl/fi/<id>/<name>  (folders are /sh/… and /scl/fo/…)
    shapes: [
      (u) => /^\/s\/[\w-]{6,}\/[^/]+$/.test(u.pathname),
      (u) => /^\/scl\/fi\/[\w-]{6,}\/[^/]+$/.test(u.pathname),
    ],
    folder: (u) => /^\/(sh|scl\/fo)\//.test(u.pathname),
  },
  facebook: {
    label: 'Facebook',
    purpose: 'published_post',
    hosts: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'],
    shapes: [
      (u) => u.hostname === 'fb.watch' && /^\/[\w-]{4,}\/?$/.test(u.pathname),
      (u) => /^\/[\w.-]+\/(posts|videos|photos)\/[\w.:-]+\/?/.test(u.pathname),
      (u) => /^\/(reel|reels)\/\d+\/?$/.test(u.pathname),
      (u) => /^\/share\/(p|v|r)\/[\w-]+\/?$/.test(u.pathname),
      (u) => /^\/watch\/?$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get('v') ?? ''),
      (u) => /^\/(permalink|story)\.php$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get('story_fbid') ?? ''),
      (u) => /^\/photo(\.php)?\/?$/.test(u.pathname) && /^\d+$/.test(u.searchParams.get('fbid') ?? ''),
    ],
  },
  instagram: {
    label: 'Instagram',
    purpose: 'published_post',
    hosts: ['instagram.com', 'www.instagram.com'],
    shapes: [(u) => /^\/([\w.]+\/)?(p|reel|reels|tv)\/[\w-]{5,}\/?$/.test(u.pathname)],
  },
  tiktok: {
    label: 'TikTok',
    purpose: 'published_post',
    hosts: ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    shapes: [
      (u) => /^\/@[\w.-]+\/(video|photo)\/\d+\/?$/.test(u.pathname),
      (u) => ['vm.tiktok.com', 'vt.tiktok.com'].includes(u.hostname) && /^\/[\w-]{5,}\/?$/.test(u.pathname),
    ],
  },
  youtube: {
    label: 'YouTube',
    purpose: 'published_post',
    hosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
    shapes: [
      (u) => u.hostname === 'youtu.be' && /^\/[\w-]{6,}\/?$/.test(u.pathname),
      (u) => /^\/shorts\/[\w-]{6,}\/?$/.test(u.pathname),
      (u) => /^\/watch\/?$/.test(u.pathname) && /^[\w-]{6,}$/.test(u.searchParams.get('v') ?? ''),
    ],
  },
};

const PURPOSES = ['source_file', 'published_post'];
const KINDS = ['image', 'video', 'link'];
/** Library source filter → providers. */
const SOURCE_GROUPS = { drive: ['google_drive'], dropbox: ['dropbox'], published: ['facebook', 'instagram', 'tiktok', 'youtube'] };
const MAX_URL = 2048;

/** host → provider key, limited to `allowedHosts` when given (an exact-host allowlist; unknown hosts are ignored). */
function hostTable(allowedHosts) {
  const allow = allowedHosts && allowedHosts.length ? new Set(allowedHosts.map((h) => String(h).trim().toLowerCase()).filter(Boolean)) : null;
  const out = new Map();
  for (const [key, p] of Object.entries(PROVIDERS)) {
    for (const h of p.hosts) if (!allow || allow.has(h)) out.set(h, key);
  }
  return out;
}

/** "a.com, b.com" → ['a.com', 'b.com'] (empty = every built-in host). */
const parseHostList = (raw) => String(raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/**
 * Checks a pasted link.
 * @param {unknown} raw
 * @param {{ allowedHosts?: string[] }} [opts]
 * @returns {{ ok: true, url: string, provider: string, purpose: string, host: string }
 *         | { ok: false, code: 'INVALID_EXTERNAL_URL' | 'SOURCE_NOT_SUPPORTED', reason: string }}
 */
function checkExternalUrl(raw, opts = {}) {
  const bad = (reason) => ({ ok: false, code: 'INVALID_EXTERNAL_URL', reason });
  const unsupported = (reason) => ({ ok: false, code: 'SOURCE_NOT_SUPPORTED', reason });
  if (typeof raw !== 'string') return bad('required');
  const text = raw.trim();
  if (!text) return bad('required');
  if (text.length > MAX_URL) return bad('too_long');
  // Whitespace or control characters inside a URL are a paste error or an attack — never "fixed".
  if (/[\s\u0000-\u001f\u007f]/.test(text)) return bad('malformed');
  let u;
  try { u = new URL(text); } catch { return bad('malformed'); }
  if (u.protocol !== 'https:') return bad('https_only');
  if (u.username || u.password) return bad('credentials');
  if (u.port) return bad('port');
  const host = u.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.startsWith('[') || IPV4.test(host)) return bad('host');
  const provider = hostTable(opts.allowedHosts).get(host);
  if (!provider) return unsupported('host');
  const p = PROVIDERS[provider];
  if (p.folder?.(u)) return unsupported('folder');
  if (!p.shapes.some((shape) => shape(u))) return unsupported('shape');
  // Kept as written (share links need their query, e.g. Dropbox rlkey); only the fragment goes.
  u.hash = '';
  return { ok: true, url: u.href, provider, purpose: p.purpose, host };
}

/** For logs and errors: never the full link (it may carry an access key) — only scheme and host. */
function redactUrl(raw) {
  try { const u = new URL(String(raw)); return `${u.protocol}//${u.hostname}/…`; } catch { return '[invalid url]'; }
}

/** Optional metadata the person reports. Unknown stays null — never guessed. */
function userMetadata(input) {
  const body = input && typeof input === 'object' ? input : {};
  const errors = {};
  const int = (name, min, max) => {
    const v = body[name];
    if (v === undefined || v === null || v === '') return null;
    const num = Number(v);
    if (!Number.isFinite(num) || num < min || num > max) { errors[name] = 'invalid'; return null; }
    return Math.round(num);
  };
  const width = int('width', 1, 20_000);
  const height = int('height', 1, 20_000);
  const durationSeconds = body.durationSeconds ?? (body.durationMs != null ? Number(body.durationMs) / 1000 : undefined);
  let durationMs = null;
  if (durationSeconds !== undefined && durationSeconds !== null && durationSeconds !== '') {
    const s = Number(durationSeconds);
    if (!Number.isFinite(s) || s <= 0 || s > 24 * 3600) errors.durationSeconds = 'invalid';
    else durationMs = Math.round(s * 1000);
  }
  if ((width === null) !== (height === null) && !errors.width && !errors.height) errors[width === null ? 'width' : 'height'] = 'required';
  const known = width !== null || durationMs !== null;
  return { errors, width, height, durationMs, metadataOrigin: known ? 'user_reported' : 'unknown' };
}

module.exports = { PROVIDERS, PURPOSES, KINDS, SOURCE_GROUPS, MAX_URL, checkExternalUrl, redactUrl, userMetadata, parseHostList, hostTable };
