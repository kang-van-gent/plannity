// Content plan import: the columns, how sheet headers map to them, and the
// downloadable template. The server (services/content-import.js) validates
// every row; this file only reads the sheet and explains the format.
import { safeCell } from './csv'
import { buildXlsx } from './sheet'

export type ImportKey = 'title' | 'platforms' | 'format' | 'date' | 'time' | 'status' | 'objective' | 'pillar'
  | 'concept' | 'hook' | 'caption' | 'cta' | 'hashtags' | 'visualBrief' | 'videoScript'
export type ImportRow = Partial<Record<ImportKey, string>>

export interface ImportColumn {
  key: ImportKey
  /** Header written in the template. */
  header: string
  required?: boolean
  /** Other headers people use (any case; also the CSV export's own headers). */
  aliases: string[]
  example: [string, string]
}

export const IMPORT_COLUMNS: ImportColumn[] = [
  { key: 'title', header: 'title', required: true, aliases: ['หัวข้อ', 'ชื่อโพสต์', 'ชื่อ', 'post title', 'topic'], example: ['โปรสงกรานต์ ลด 20%', 'How to choose a massage oil'] },
  { key: 'platforms', header: 'platforms', required: true, aliases: ['platform', 'แพลตฟอร์ม', 'ช่องทาง', 'channel', 'channels'], example: ['facebook + instagram', 'tiktok'] },
  { key: 'format', header: 'format', required: true, aliases: ['รูปแบบ', 'ประเภท', 'type', 'post type'], example: ['carousel', 'short_video'] },
  { key: 'date', header: 'date', aliases: ['วันที่', 'วันโพสต์', 'scheduled date', 'post date', 'publish date'], example: ['2027-04-10', '2027-04-14'] },
  { key: 'time', header: 'time', aliases: ['เวลา', 'scheduled time', 'post time'], example: ['09:30', ''] },
  { key: 'status', header: 'status', aliases: ['สถานะ'], example: ['draft', 'approved'] },
  { key: 'objective', header: 'objective', aliases: ['เป้าหมาย', 'goal'], example: ['conversion', 'engagement'] },
  { key: 'pillar', header: 'pillar', aliases: ['content pillar', 'หมวด', 'หมวดเนื้อหา'], example: ['Promotion', 'Education'] },
  { key: 'concept', header: 'concept', aliases: ['idea', 'ไอเดีย', 'คอนเซ็ปต์'], example: ['ภาพก่อน–หลังนวด + ราคาโปร', 'Short tips from our therapist'] },
  { key: 'hook', header: 'hook', aliases: ['ฮุก', 'headline'], example: ['สงกรานต์นี้ ให้ตัวเองได้พัก', '3 oils, 3 moods'] },
  { key: 'caption', header: 'caption', aliases: ['แคปชัน', 'แคปชั่น', 'ข้อความโพสต์', 'copy', 'text'], example: ['จองวันนี้รับส่วนลด 20% ถึง 16 เม.ย.', 'Which one is yours?'] },
  { key: 'cta', header: 'cta', aliases: ['call to action', 'ปุ่ม'], example: ['จองเลย', 'Follow for more'] },
  { key: 'hashtags', header: 'hashtags', aliases: ['hashtag', 'แฮชแท็ก', 'tags'], example: ['#สงกรานต์ #สปา', '#massage #selfcare'] },
  { key: 'visualBrief', header: 'visual brief', aliases: ['brief', 'visualbrief', 'บรีฟ', 'บรีฟภาพ', 'design brief'], example: ['โทนแดง-ทอง ภาพห้องนวด', ''] },
  { key: 'videoScript', header: 'video script', aliases: ['script', 'videoscript', 'สคริปต์', 'สคริปต์วิดีโอ'], example: ['', '0–3s: hook, 3–15s: 3 oils'] },
]

export const IMPORT_MAX_ROWS = 500

const norm = (h: string) => h.toLowerCase().replace(/\(.*?\)|\*/g, '').replace(/[\s_\-.:]+/g, ' ').trim()
const BY_HEADER = new Map<string, ImportKey>()
for (const c of IMPORT_COLUMNS) for (const h of [c.key, c.header, ...c.aliases]) BY_HEADER.set(norm(h), c.key)

export interface MappedSheet {
  rows: ImportRow[]
  /** Sheet row number (1-based, header = 1) for each entry of `rows`. */
  sheetRows: number[]
  /** Headers recognised, in sheet order. */
  columns: ImportKey[]
  /** Headers that were ignored. */
  ignored: string[]
  /** Required columns the sheet doesn't have. */
  missing: ImportKey[]
  /** More data rows than one import takes. */
  truncated: boolean
}

/** First non-empty row = headers; every later non-empty row = one post. */
export function mapSheet(cells: string[][]): MappedSheet {
  const headerAt = cells.findIndex((r) => r.some((c) => c.trim()))
  const headers = headerAt >= 0 ? cells[headerAt]! : []
  const keys = headers.map((h) => BY_HEADER.get(norm(h)) ?? null)
  const used = new Set<ImportKey>()
  const index: (ImportKey | null)[] = keys.map((k) => (k && !used.has(k) ? (used.add(k), k) : null)) // first column wins
  const rows: ImportRow[] = []
  const sheetRows: number[] = []
  let truncated = false
  for (let i = headerAt + 1; headerAt >= 0 && i < cells.length; i++) {
    const r = cells[i]!
    if (!r.some((c) => c.trim())) continue
    if (rows.length >= IMPORT_MAX_ROWS) { truncated = true; break }
    const row: ImportRow = {}
    index.forEach((k, ci) => { if (k && r[ci]?.trim()) row[k] = r[ci]!.trim() })
    rows.push(row)
    sheetRows.push(i + 1)
  }
  return {
    rows, sheetRows, truncated,
    columns: index.filter((k): k is ImportKey => !!k),
    ignored: headers.filter((h, i) => h.trim() && !index[i]),
    missing: IMPORT_COLUMNS.filter((c) => c.required && !used.has(c.key)).map((c) => c.key),
  }
}

/** The template as CSV (UTF-8 with BOM so Excel shows Thai). */
export function templateCsv(): string {
  const lines = [IMPORT_COLUMNS.map((c) => safeCell(c.header)).join(',')]
  for (const i of [0, 1] as const) lines.push(IMPORT_COLUMNS.map((c) => safeCell(c.example[i])).join(','))
  return `﻿${lines.join('\r\n')}`
}

/** The template as .xlsx: the sheet to fill, plus a guide sheet (column, required, accepted values). */
export function templateXlsx(guide: { title: string; headers: [string, string, string]; rows: [string, string, string][] }): Promise<Blob> {
  return buildXlsx([
    { name: 'Content plan', rows: [IMPORT_COLUMNS.map((c) => c.header), ...[0, 1].map((i) => IMPORT_COLUMNS.map((c) => c.example[i as 0 | 1]))], widths: IMPORT_COLUMNS.map((c) => (['caption', 'concept', 'visualBrief', 'videoScript'].includes(c.key) ? 40 : c.key === 'title' ? 32 : 16)) },
    { name: guide.title, rows: [guide.headers, ...guide.rows], widths: [18, 12, 70] },
  ])
}
