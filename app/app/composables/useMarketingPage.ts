/**
 * SEO for an audience page. CampBoard pages (`campboard: true`) are not indexed while CampBoard is
 * in early access — they would only describe a feature that isn't open yet (spec §11).
 */
export function useMarketingPage(key: 'campboard' | 'brands' | 'agencies' | 'creators' | 'planner', opts: { campboard?: boolean } = {}) {
  const { t } = useLocale()
  const mk = useMarketing()
  const early = computed(() => !!opts.campboard && !mk.live.value)
  useSeoMeta({
    title: () => t(`mk.pages.${key}.seoTitle`),
    description: () => t(`mk.pages.${key}.seoDescription`),
    ogTitle: () => t(`mk.pages.${key}.seoTitle`),
    ogDescription: () => t(`mk.pages.${key}.seoDescription`),
    robots: () => (early.value ? 'noindex, follow' : undefined),
  })
  onMounted(() => mk.track('landing_view', { location: key }))
  // The landing page's scroll scenes (parallax, sticker cards, pinned track…) on every audience page.
  const root = ref<HTMLElement | null>(null)
  useScrollScenes(root)
  return { mk, early, root }
}
