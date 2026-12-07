// External media links — mirror of server/src/utils/external-media.js (the
// server's copy is authoritative; this one gives instant feedback in the form
// and runs the in-browser demo). Keep the two in sync.
//
// A link is only text: Plannity never downloads, previews, resolves or checks it.
import type { ExternalProvider, ExternalPurpose, MediaSourceFilter } from '~/types'

type Shape = (u: URL) => boolean
interface Provider { label: string; purpose: ExternalPurpose; hosts: string[]; shapes: Shape[]; folder?: Shape }

export const EXTERNAL_PROVIDERS: Record<ExternalProvider, Provider> = {
  google_drive: {
    label: 'Google Drive', purpose: 'source_file', hosts: ['drive.google.com', 'docs.google.com'],
    shapes: [
      (u) => /^\/file\/d\/[\w-]{10,}(\/(view|edit|preview))?\/?$/.test(u.pathname),
      (u) => /^\/(open|uc)\/?$/.test(u.pathname) && /^[\w-]{10,}$/.test(u.searchParams.get('id') ?? ''),
      (u) => u.hostname === 'docs.google.com' && /^\/(document|presentation|drawings)\/d\/[\w-]{10,}(\/(view|edit|preview))?\/?$/.test(u.pathname),
    ],
    folder: (u) => /^\/drive\/(u\/\d+\/)?folders\//.test(u.pathname),
  },
  dropbox: {
    label: 'Dropbox', purpose: 'source_file', hosts: ['dropbox.com', 'www.dropbox.com'],
    shapes: [(u) => /^\/s\/[\w-]{6,}\/[^/]+$/.test(u.pathname), (u) => /^\/scl\/fi\/[\w-]{6,}\/[^/]+$/.test(u.pathname)],
    folder: (u) => /^\/(sh|scl\/fo)\//.test(u.pathname),
  },
  facebook: {
    label: 'Facebook', purpose: 'published_post', hosts: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch'],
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
    label: 'Instagram', purpose: 'published_post', hosts: ['instagram.com', 'www.instagram.com'],
    shapes: [(u) => /^\/([\w.]+\/)?(p|reel|reels|tv)\/[\w-]{5,}\/?$/.test(u.pathname)],
  },
  tiktok: {
    label: 'TikTok', purpose: 'published_post', hosts: ['tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'],
    shapes: [
      (u) => /^\/@[\w.-]+\/(video|photo)\/\d+\/?$/.test(u.pathname),
      (u) => ['vm.tiktok.com', 'vt.tiktok.com'].includes(u.hostname) && /^\/[\w-]{5,}\/?$/.test(u.pathname),
    ],
  },
  youtube: {
    label: 'YouTube', purpose: 'published_post', hosts: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'],
    shapes: [
      (u) => u.hostname === 'youtu.be' && /^\/[\w-]{6,}\/?$/.test(u.pathname),
      (u) => /^\/shorts\/[\w-]{6,}\/?$/.test(u.pathname),
      (u) => /^\/watch\/?$/.test(u.pathname) && /^[\w-]{6,}$/.test(u.searchParams.get('v') ?? ''),
    ],
  },
}

export const SOURCE_GROUPS: Record<Exclude<MediaSourceFilter, 'native'>, ExternalProvider[]> = {
  drive: ['google_drive'], dropbox: ['dropbox'], published: ['facebook', 'instagram', 'tiktok', 'youtube'],
}

export type ExternalUrlReason = 'required' | 'too_long' | 'malformed' | 'https_only' | 'credentials' | 'port' | 'host' | 'folder' | 'shape'
export type ExternalUrlCheck =
  | { ok: true; url: string; provider: ExternalProvider; purpose: ExternalPurpose; host: string }
  | { ok: false; code: 'INVALID_EXTERNAL_URL' | 'SOURCE_NOT_SUPPORTED'; reason: ExternalUrlReason }

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

/** Exact-host allowlist check of a pasted share link (no network). */
export function checkExternalUrl(raw: unknown): ExternalUrlCheck {
  const bad = (reason: ExternalUrlReason): ExternalUrlCheck => ({ ok: false, code: 'INVALID_EXTERNAL_URL', reason })
  const unsupported = (reason: ExternalUrlReason): ExternalUrlCheck => ({ ok: false, code: 'SOURCE_NOT_SUPPORTED', reason })
  if (typeof raw !== 'string' || !raw.trim()) return bad('required')
  const text = raw.trim()
  if (text.length > 2048) return bad('too_long')
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(text)) return bad('malformed')
  let u: URL
  try { u = new URL(text) } catch { return bad('malformed') }
  if (u.protocol !== 'https:') return bad('https_only')
  if (u.username || u.password) return bad('credentials')
  if (u.port) return bad('port')
  const host = u.hostname.toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.startsWith('[') || IPV4.test(host)) return bad('host')
  const entry = (Object.entries(EXTERNAL_PROVIDERS) as [ExternalProvider, Provider][]).find(([, p]) => p.hosts.includes(host))
  if (!entry) return unsupported('host')
  const [provider, p] = entry
  if (p.folder?.(u)) return unsupported('folder')
  if (!p.shapes.some((s) => s(u))) return unsupported('shape')
  u.hash = ''
  return { ok: true, url: u.href, provider, purpose: p.purpose, host }
}

export const providerLabel = (p: ExternalProvider | null | undefined) => (p ? EXTERNAL_PROVIDERS[p]?.label ?? p : '')

/** "0:42" / "1:05:00" — duration for display; null stays null (shown as Unknown). */
export function formatDuration(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return null
  const total = Math.round(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}
