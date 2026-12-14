import type { CatalogPlan, PlanCatalog, PlanKey, PricingConfig } from '~/types'

/**
 * Plan tiers as platform staff configured them (/admin/pricing): names, taglines, features and
 * prices in the current language. Listed tiers are the ones for sale; `name()` also knows hidden
 * and archived tiers so past orders and running periods keep their label.
 */
export function usePlans() {
  const { locale, t } = useLocale()
  const state = useState<PlanCatalog | null>('plan-catalog', () => null)
  const catalog = computed<PlanCatalog>(() => state.value ?? DEFAULT_CATALOG)
  const lang = computed<'th' | 'en'>(() => (locale.value === 'th' ? 'th' : 'en'))
  const listed = computed<CatalogPlan[]>(() => [...catalog.value.plans].sort((a, b) => a.sortOrder - b.sortOrder))
  const byKey = computed(() => new Map(listed.value.map((p) => [p.key, p])))
  const pricing = computed<PricingConfig>(() => catalogPricing(catalog.value))
  const base = computed(() => catalog.value.basePlan)

  const titleCase = (k: string) => k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  const name = (k: PlanKey | null | undefined) => (k ? catalog.value.names[k]?.[lang.value] || byKey.value.get(k)?.name[lang.value] || titleCase(k) : '')
  const tagline = (k: PlanKey) => byKey.value.get(k)?.tagline[lang.value] ?? ''
  const cta = (k: PlanKey) => byKey.value.get(k)?.cta[lang.value] || t('plan.choose', { plan: name(k) })

  /** Card bullet points: brand and seat lines generated from the numbers, then the staff-written ones. */
  function features(p: Pick<CatalogPlan, 'key' | 'includedBrands' | 'maxMembers' | 'collaboration'>, cfg: PricingConfig = pricing.value) {
    const addon = formatTHB(cfg.additionalBrandMonthlySatang, locale.value)
    const lines = [
      p.includedBrands === null ? t('plan.f.brandsUnlimited') : t('plan.f.brands', { n: p.includedBrands, addon }),
      p.collaboration ? t('plan.f.seats', { n: p.maxMembers }) : t('plan.f.solo'),
    ]
    return [...lines, ...(byKey.value.get(p.key)?.features[lang.value] ?? [])]
  }

  /** Re-read the catalog (after a staff price change), so pages in this tab show the new prices. */
  async function refresh() {
    // no-store: /api/plans is browser-cacheable for a few seconds, and this must see the change just made.
    const next = await $fetch<PlanCatalog | null>('/api/plans', { cache: 'no-store' }).catch(() => undefined)
    if (next !== undefined) state.value = next
  }

  return { catalog, listed, pricing, base, name, tagline, cta, features, refresh, highlight: (k: PlanKey) => !!byKey.value.get(k)?.highlight }
}
