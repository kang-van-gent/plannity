'use strict';

/**
 * Canonicalize known social account URLs (spec v2 §6). Only known hosts over http(s); no
 * credentials, no custom ports; tracking params and fragments are dropped. Handles are NOT
 * stable identities: a `handle` key is only a review hint, a stable `id` key is preferred.
 * Never fetches anything (no SSRF surface).
 */

const HOSTS = Object.freeze({
  youtube: ['youtube.com', 'www.youtube.com', 'm.youtube.com'],
  tiktok: ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'],
  instagram: ['instagram.com', 'www.instagram.com'],
  facebook: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com'],
});
const IG_RESERVED = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv', 'about', 'developer', 'legal']);
const FB_RESERVED = new Set(['watch', 'groups', 'events', 'marketplace', 'share', 'sharer', 'login', 'help', 'story.php', 'photo.php', 'permalink.php', 'hashtag', 'reel']);
// \p{M}: Thai vowel/tone marks are combining marks (YouTube handles may be Thai).
const HANDLE = /^[\p{L}\p{M}\p{N}._-]{1,100}$/u;

const platformOf = (host) => Object.keys(HOSTS).find((p) => HOSTS[p].includes(host)) ?? null;
const result = (platform, kind, key, canonicalUrl) => ({ ok: true, platform, kind, key, namespace: `${platform}:${kind}:${key}`, canonicalUrl });
const fail = (reason) => ({ ok: false, reason });

function canonicalize(input) {
  const raw = String(input ?? '').trim();
  if (!raw || raw.length > 500) return fail('empty_or_too_long');
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`); } catch { return fail('invalid_url'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return fail('scheme_not_allowed');
  if (u.username || u.password) return fail('credentials_in_url');
  if (u.port) return fail('port_not_allowed');
  const host = u.hostname.toLowerCase();
  const platform = platformOf(host);
  if (!platform) return fail('unknown_host');
  const seg = u.pathname.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });

  if (platform === 'youtube') {
    if (seg[0] === 'channel' && /^UC[A-Za-z0-9_-]{22}$/.test(seg[1] ?? '')) return result('youtube', 'id', seg[1], `https://www.youtube.com/channel/${seg[1]}`);
    if (seg[0]?.startsWith('@') && HANDLE.test(seg[0].slice(1))) { const h = seg[0].slice(1).toLowerCase(); return result('youtube', 'handle', h, `https://www.youtube.com/@${h}`); }
    if ((seg[0] === 'c' || seg[0] === 'user') && HANDLE.test(seg[1] ?? '')) { const h = seg[1].toLowerCase(); return result('youtube', 'legacy', `${seg[0]}/${h}`, `https://www.youtube.com/${seg[0]}/${h}`); }
    return fail('not_a_channel_url');
  }
  if (platform === 'tiktok') {
    if (seg[0]?.startsWith('@') && HANDLE.test(seg[0].slice(1))) { const h = seg[0].slice(1).toLowerCase(); return result('tiktok', 'handle', h, `https://www.tiktok.com/@${h}`); }
    return fail('not_an_account_url');
  }
  if (platform === 'instagram') {
    if (seg[0] && !IG_RESERVED.has(seg[0].toLowerCase()) && HANDLE.test(seg[0])) { const h = seg[0].toLowerCase(); return result('instagram', 'handle', h, `https://www.instagram.com/${h}`); }
    return fail('not_an_account_url');
  }
  // facebook
  if (seg[0] === 'profile.php') {
    const id = u.searchParams.get('id');
    return /^\d{5,20}$/.test(id ?? '') ? result('facebook', 'id', id, `https://www.facebook.com/profile.php?id=${id}`) : fail('not_an_account_url');
  }
  if (seg[0] === 'pages' && /^\d{5,20}$/.test(seg[2] ?? '')) return result('facebook', 'id', seg[2], `https://www.facebook.com/${seg[2]}`);
  if (seg[0] && !FB_RESERVED.has(seg[0].toLowerCase()) && HANDLE.test(seg[0])) {
    if (/^\d{5,20}$/.test(seg[0])) return result('facebook', 'id', seg[0], `https://www.facebook.com/${seg[0]}`);
    const h = seg[0].toLowerCase();
    return result('facebook', 'handle', h, `https://www.facebook.com/${h}`);
  }
  return fail('not_an_account_url');
}

module.exports = { HOSTS, canonicalize };
