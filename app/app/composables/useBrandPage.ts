import type { InjectionKey } from 'vue'
import type { Brand } from '~/types'

/**
 * The brand that pages/app/brands/[id].vue loaded, shared with its tabs (profile, media, team,
 * channels, activity). The parent keeps the header and tabs mounted while only the tab content
 * changes, so every tab reads and updates this one query instead of loading the brand again.
 */
export type BrandPageQuery = ReturnType<typeof useQuery<Brand>>
const KEY: InjectionKey<BrandPageQuery> = Symbol('brand-page')

export const provideBrandPage = (q: BrandPageQuery) => provide(KEY, q)
export function useBrandPage(): BrandPageQuery {
  const q = inject(KEY, null)
  if (!q) throw new Error('useBrandPage() is only available inside /app/brands/[id] tabs')
  return q
}
