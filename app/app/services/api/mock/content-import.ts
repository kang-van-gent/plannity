// Demo-mode copy of the server's content import rules (server/src/services/content-import.js).
// Keep the two in step; the server is the one that counts.
import type { ContentFormat, ContentStatus, Objective, Platform } from '~/types'

const PLATFORM: Record<string, Platform> = {
  fb: 'facebook', facebook: 'facebook', ig: 'instagram', insta: 'instagram', instagram: 'instagram', tt: 'tiktok', tiktok: 'tiktok', 'tik tok': 'tiktok',
  yt: 'youtube', youtube: 'youtube', line: 'line', 'line oa': 'line', x: 'x', twitter: 'x', linkedin: 'linkedin', li: 'linkedin',
}
const FORMAT: Record<string, ContentFormat> = {
  static: 'static', image: 'static', photo: 'static', single: 'static', post: 'static', 'single image': 'static', รูป: 'static', รูปเดี่ยว: 'static',
  carousel: 'carousel', album: 'carousel', อัลบั้ม: 'carousel', หลายรูป: 'carousel',
  'short video': 'short_video', video: 'short_video', reel: 'short_video', reels: 'short_video', short: 'short_video', shorts: 'short_video', วิดีโอ: 'short_video', คลิป: 'short_video',
  text: 'text', status: 'text', ข้อความ: 'text',
}
const STATUS: Record<string, ContentStatus> = {
  draft: 'draft', ร่าง: 'draft', 'in review': 'in_review', review: 'in_review', รอตรวจ: 'in_review', approved: 'approved', approve: 'approved', อนุมัติ: 'approved', อนุมัติแล้ว: 'approved',
  scheduled: 'scheduled', schedule: 'scheduled', ตั้งเวลา: 'scheduled', published: 'published', posted: 'published', โพสต์แล้ว: 'published',
}
const OBJECTIVES = ['awareness', 'engagement', 'consideration', 'conversion']
const LIMITS: Record<string, number> = { title: 200, pillar: 80, cta: 300, caption: 5000, concept: 5000, hook: 2000, visualBrief: 5000, videoScript: 10000 }
const TEXT = ['concept', 'hook', 'caption', 'cta', 'pillar', 'visualBrief', 'videoScript'] as const

const str = (v: unknown) => (v == null ? '' : String(v)).replace(/\r\n?/g, '\n').trim()
const key = (v: unknown) => str(v).toLowerCase().replace(/[\s_-]+/g, ' ').trim()

export function parseImportDate(v: unknown): string | null {
  const s = str(v)
  let y: number, m: number, d: number
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s)
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])]
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])]
  else return null
  if (y > 2400) y -= 543
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 2000 || y > 2100) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
function parseTime(v: unknown): string | null {
  const r = /^(\d{1,2})[:.]?(\d{2})(?::\d{2})?$/.exec(str(v))
  if (!r) return null
  const h = Number(r[1]), m = Number(r[2])
  return h < 24 && m < 60 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null
}

export interface NormalizedImport {
  data: { title: string; platform?: Platform; format?: ContentFormat; scheduledDate?: string; scheduledTime?: string; status?: ContentStatus; objective?: Objective; hashtags?: string[] } & Partial<Record<(typeof TEXT)[number], string>>
  platforms: Platform[]
  errors: Record<string, string>
}

export function normalizeImportRow(raw: Record<string, string>): NormalizedImport {
  const errors: Record<string, string> = {}
  const title = str(raw.title)
  if (!title) errors.title = 'required'
  else if (title.length > LIMITS.title!) errors.title = 'too_long'
  const data: NormalizedImport['data'] = { title }

  const words = str(raw.platforms ?? raw.platform).split(/\s*(?:\+|,|，|\/|;|&|\band\b)\s*/i).map(key).filter(Boolean)
  const platforms: Platform[] = []
  for (const w of words) {
    const p = PLATFORM[w]
    if (!p) { errors.platforms = 'invalid'; break }
    if (!platforms.includes(p)) platforms.push(p)
  }
  if (!words.length) errors.platforms = 'required'
  if (platforms.length) data.platform = platforms[0]

  const fmt = key(raw.format)
  if (!fmt) errors.format = 'required'
  else if (!FORMAT[fmt] && fmt !== 'short video') errors.format = 'invalid'
  else data.format = FORMAT[fmt] ?? 'short_video'

  if (str(raw.date)) {
    const d = parseImportDate(raw.date)
    if (!d) errors.date = 'invalid'
    else data.scheduledDate = d
  }
  if (str(raw.time)) {
    const t = parseTime(raw.time)
    if (!t) errors.time = 'invalid'
    else if (!str(raw.date)) errors.time = 'needs_date'
    else data.scheduledTime = t
  }
  const st = key(raw.status)
  if (!st) data.status = 'draft'
  else if (!STATUS[st]) errors.status = 'invalid'
  else if (STATUS[st] === 'published') errors.status = 'not_allowed'
  else data.status = STATUS[st]
  if (data.status === 'scheduled' && !data.scheduledDate && !errors.date) errors.date = 'needs_date'

  const obj = key(raw.objective)
  if (obj) { if (OBJECTIVES.includes(obj)) data.objective = obj as Objective; else errors.objective = 'invalid' }
  for (const f of TEXT) {
    const v = str(raw[f])
    if (!v) continue
    if (v.length > LIMITS[f]!) errors[f] = 'too_long'
    else data[f] = v
  }
  if (str(raw.hashtags)) {
    const tags = str(raw.hashtags).split(/[\s,，]+/).map((x) => x.replace(/^#+/, '')).filter(Boolean).map((x) => `#${x}`)
    if (tags.length > 30) errors.hashtags = 'too_many'
    else data.hashtags = tags
  }
  return { data, platforms, errors }
}
