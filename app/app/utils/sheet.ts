// Spreadsheet files in the browser, without a dependency:
//  - readSheetFile: .csv / .tsv / .txt and Excel .xlsx → rows of strings (first sheet)
//  - buildXlsx: a small .xlsx (inline strings, bold header row) for templates
// Old Excel 97–2003 .xls (binary) is not supported: save it as .xlsx or CSV.
import { unzipEntries, zipFiles } from './zip'

export class SheetError extends Error {
  constructor(public code: 'too_large' | 'unsupported' | 'xls_legacy' | 'unreadable' | 'empty') { super(code) }
}

export const MAX_SHEET_BYTES = 5_000_000

/** Rows of cell text from the file's first sheet. Empty trailing rows are dropped. */
export async function readSheetFile(file: File): Promise<string[][]> {
  if (file.size > MAX_SHEET_BYTES) throw new SheetError('too_large')
  const name = file.name.toLowerCase()
  const buf = await file.arrayBuffer()
  const head = new Uint8Array(buf.slice(0, 8))
  const isZip = head[0] === 0x50 && head[1] === 0x4b
  const isOle = head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0
  let rows: string[][]
  if (isOle || (name.endsWith('.xls') && !isZip)) throw new SheetError('xls_legacy')
  if (isZip) {
    try { rows = await readXlsx(buf) } catch { throw new SheetError('unreadable') }
  } else if (/\.(csv|tsv|txt)$/.test(name) || file.type.startsWith('text/') || !name.includes('.')) {
    rows = parseCsv(decodeText(buf))
  } else {
    throw new SheetError('unsupported')
  }
  while (rows.length && rows[rows.length - 1]!.every((c) => !c.trim())) rows.pop()
  if (!rows.length) throw new SheetError('empty')
  return rows
}

/** UTF-8 (with or without BOM); falls back to Thai Windows encoding (Excel's "CSV" on Thai Windows). */
function decodeText(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-874').decode(buf)
  }
}

/** RFC 4180 CSV (quotes, doubled quotes, newlines in cells). Delimiter: comma, semicolon or tab, from the first line. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.slice(0, text.search(/\r?\n|$/))
  const count = (ch: string) => firstLine.split(ch).length - 1
  const delim = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

// ---- .xlsx -------------------------------------------------------------------

const NS_ANY = '*'
const xml = (bytes: Uint8Array | undefined) => (bytes ? new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml') : null)
const all = (doc: Document | Element | null, tag: string) => (doc ? Array.from(doc.getElementsByTagNameNS(NS_ANY, tag)) : [])
const textOf = (el: Element | null | undefined) => (el ? all(el, 't').map((t) => t.textContent ?? '').join('') : '')

/** Built-in number formats that are dates/times (ECMA-376 §18.8.30). */
const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const files = await unzipEntries(buf, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(n))
  const wb = xml(files.get('xl/workbook.xml'))
  const rels = xml(files.get('xl/_rels/workbook.xml.rels'))
  const firstSheet = all(wb, 'sheet')[0]
  const relId = firstSheet?.getAttribute('r:id') ?? firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
  const target = all(rels, 'Relationship').find((r) => r.getAttribute('Id') === relId)?.getAttribute('Target') ?? 'worksheets/sheet1.xml'
  const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
  const sheet = xml(files.get(sheetPath) ?? files.get('xl/worksheets/sheet1.xml'))
  if (!sheet) throw new Error('no sheet')

  const shared = all(xml(files.get('xl/sharedStrings.xml')), 'si').map((si) => textOf(si))
  const dateStyles = dateStyleIndexes(xml(files.get('xl/styles.xml')))

  const rows: string[][] = []
  for (const r of all(sheet, 'row')) {
    const rowIndex = Number(r.getAttribute('r') ?? rows.length + 1) - 1
    if (rowIndex > 5000) break
    const cells: string[] = []
    let col = 0
    for (const c of all(r, 'c')) {
      const ref = c.getAttribute('r')
      if (ref) col = colIndex(ref)
      const type = c.getAttribute('t')
      const v = all(c, 'v')[0]?.textContent ?? ''
      let value: string
      if (type === 's') value = shared[Number(v)] ?? ''
      else if (type === 'inlineStr') value = textOf(all(c, 'is')[0])
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE'
      else if ((type === null || type === 'n') && v !== '' && dateStyles.has(Number(c.getAttribute('s') ?? -1))) value = serialToText(Number(v))
      else value = v
      cells[col] = value
      col++
    }
    rows[rowIndex] = Array.from(cells, (x) => x ?? '')
  }
  return Array.from(rows, (x) => x ?? [])
}

function colIndex(ref: string): number {
  let n = 0
  for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** Indexes into cellXfs whose number format shows a date or time. */
function dateStyleIndexes(styles: Document | null): Set<number> {
  const custom = new Map(all(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']))
  const isDate = (id: number) => BUILTIN_DATE.has(id) || (custom.has(id) && /[dmyhs]/i.test(custom.get(id)!.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')))
  const xfs = all(all(styles, 'cellXfs')[0] ?? null, 'xf')
  return new Set(xfs.flatMap((xf, i) => (isDate(Number(xf.getAttribute('numFmtId') ?? 0)) ? [i] : [])))
}

/** Excel serial (1900 system) → "YYYY-MM-DD", "HH:MM" or "YYYY-MM-DD HH:MM". */
function serialToText(serial: number): string {
  const ms = Math.round((serial - 25569) * 86400000)
  const d = new Date(ms)
  const date = d.toISOString().slice(0, 10)
  const time = d.toISOString().slice(11, 16)
  if (serial < 1) return time
  return Number.isInteger(serial) ? date : `${date} ${time}`
}

// ---- writing a template -----------------------------------------------------------

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const colName = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }

export interface SheetSpec { name: string; rows: string[][]; widths?: number[] }

/** A minimal .xlsx: inline strings, first row bold and frozen, optional column widths. */
export async function buildXlsx(sheets: SheetSpec[]): Promise<Blob> {
  const blob = (s: string) => new Blob([s], { type: 'application/xml' })
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const files: { name: string; blob: Blob }[] = [
    { name: '[Content_Types].xml', blob: blob(`${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { name: '_rels/.rels', blob: blob(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { name: 'xl/workbook.xml', blob: blob(`${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', blob: blob(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { name: 'xl/styles.xml', blob: blob(`${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`) },
  ]
  sheets.forEach((s, i) => {
    const cols = s.widths?.length ? `<cols>${s.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1" style="2"/>`).join('')}</cols>` : ''
    const rows = s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => `<c r="${colName(ci)}${ri + 1}" t="inlineStr" s="${ri === 0 ? 1 : 2}"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('')}</row>`).join('')
    const pane = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, blob: blob(`${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}${cols}<sheetData>${rows}</sheetData></worksheet>`) })
  })
  const zip = await zipFiles(files)
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
