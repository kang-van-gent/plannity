// Applies the brand palette staff published in /admin/design: overrides the Tailwind colour variables
// (brand-50…900, ink, pink, sun, sky, lime, success, warning, danger) for the whole site and app.
// Server-rendered once, then reused in the browser. Nothing is injected while the built-in palette is in use.
import { fullPalette, paletteCss, type Palette } from '~/utils/palette'

export default defineNuxtPlugin(async () => {
  const palette = useState<Palette | null>('brand-palette', () => null)
  if (!palette.value) {
    const res = await $fetch<{ colors?: Record<string, string> } | null>('/api/theme').catch(() => null)
    palette.value = res?.colors ? fullPalette(res.colors) : null
  }
  useHead({ style: [{ key: 'brand-palette', id: 'brand-palette', innerHTML: computed(() => (palette.value ? paletteCss(palette.value) : '')) }] })
})
