// Brand palette helpers: the built-in colours, the 50–900 brand scale generated from one colour, a
// contrast check, and the CSS that overrides the Tailwind theme variables. Used by
// plugins/brand-palette.ts (site-wide) and pages/admin/design.vue (live preview).

export const PALETTE_KEYS = ['brand', 'ink', 'pink', 'sun', 'sky', 'lime', 'success', 'warning', 'danger'] as const
export type PaletteKey = (typeof PALETTE_KEYS)[number]
export type Palette = Record<PaletteKey, string>

export const DEFAULT_PALETTE: Palette = { brand: '#6C4CF5', ink: '#211C3A', pink: '#FF6FAE', sun: '#FFB23F', sky: '#62C5F4', lime: '#A7E66B', success: '#2FA86A', warning: '#F08C00', danger: '#E5484D' }
/** The hand-tuned scale for the built-in brand colour (kept exactly when the brand isn't changed). */
const DEFAULT_SCALE: Record<number, string> = { 50: '#F3F0FF', 100: '#E9E3FF', 200: '#D4C9FF', 300: '#B6A3FC', 400: '#9277F8', 500: '#6C4CF5', 600: '#5835E0', 700: '#4827BD', 800: '#3A2196', 900: '#2E1C72' }
export const SCALE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const

const HEX = /^#[0-9a-fA-F]{6}$/
export const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
/** `w` of `b` mixed into `a`. */
const mix = (a: string, b: string, w: number) => { const x = rgb(a); const y = rgb(b); return toHex(x.map((v, i) => v + (y[i]! - v) * w)) }

/** brand-50 … brand-900 from the 500 colour: tints toward white, shades toward a deep ink. */
export function brandScale(base: string): Record<number, string> {
  if (!isHex(base)) return { ...DEFAULT_SCALE }
  if (base.toUpperCase() === DEFAULT_PALETTE.brand) return { ...DEFAULT_SCALE }
  const tint = { 50: 0.92, 100: 0.86, 200: 0.72, 300: 0.52, 400: 0.28 } as Record<number, number>
  const shade = { 600: 0.14, 700: 0.3, 800: 0.45, 900: 0.58 } as Record<number, number>
  return Object.fromEntries(SCALE_STEPS.map((s) => [s, s === 500 ? base.toUpperCase() : s < 500 ? mix(base, '#FFFFFF', tint[s]!) : mix(base, '#0B0820', shade[s]!)]))
}

/** WCAG contrast ratio between two colours (1–21). */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => { const [r, g, bl] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl! }
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return Math.round(((x! + 0.05) / (y! + 0.05)) * 100) / 100
}

/** Fills empty colours with the built-in ones. */
export const fullPalette = (p: Partial<Record<PaletteKey, string | null>> | null | undefined): Palette =>
  Object.fromEntries(PALETTE_KEYS.map((k) => [k, isHex(p?.[k]) ? p![k]!.toUpperCase() : DEFAULT_PALETTE[k]])) as Palette

/** CSS custom properties for a palette (only the ones that differ from the built-in theme). */
export function paletteVars(p: Palette): Record<string, string> {
  const out: Record<string, string> = {}
  if (p.brand !== DEFAULT_PALETTE.brand) for (const [s, c] of Object.entries(brandScale(p.brand))) out[`--color-brand-${s}`] = c
  for (const k of PALETTE_KEYS) if (k !== 'brand' && p[k] !== DEFAULT_PALETTE[k]) out[`--color-${k}`] = p[k]
  return out
}

export const paletteCss = (p: Palette, selector = 'html:root') => {
  const vars = Object.entries(paletteVars(p))
  return vars.length ? `${selector}{${vars.map(([k, v]) => `${k}:${v}`).join(';')}}` : ''
}
