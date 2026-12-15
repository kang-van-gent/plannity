<script setup lang="ts">
import { Info, Megaphone, SearchX, Store, UserRound } from '@lucide/vue'
import { CAMPAIGN_TYPES, CB_PLATFORMS, CREATOR_CATEGORIES, THAI_REGIONS, type BoardQuery, type CbPlatform, type CampaignType, type CreatorCategory, type MarketCampaign, type Region } from '~/types/campboard'

// CampBoard: open campaigns from verified brands (spec §3, §4.2). Browsing needs only
// a signed-in account; applying is gated on the server.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cb.board.title') })
const api = useApi()
const cb = useCampboard()
onMounted(() => cb.load())
onMounted(() => useTelemetry().track('campaign_list_viewed', { filter_type: 'board' }))

const route = useRoute()
const router = useRouter()
// Filters live in the URL (shareable, survive reload); the loaded list and scroll
// position live in a short-lived cache so "back" from a listing lands where you were.
const qs = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '')
const pick = <T extends string>(v: string, list: readonly T[]): T | 'all' => ((list as readonly string[]).includes(v) ? (v as T) : 'all')
const SORTS = ['newest', 'closing', 'cash'] as const

const search = ref(qs('q'))
const debounced = ref(search.value)
let timer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => { clearTimeout(timer); timer = setTimeout(() => { debounced.value = v.trim() }, 300) })
const platform = ref<CbPlatform | 'all'>(pick(qs('platform'), CB_PLATFORMS))
const type = ref<CampaignType | 'all'>(pick(qs('type'), CAMPAIGN_TYPES))
const category = ref<CreatorCategory | 'all'>(pick(qs('category'), CREATOR_CATEGORIES))
const region = ref<Region | 'all'>(pick(qs('region'), THAI_REGIONS))
const minCash = ref<number>(Math.max(0, Number(qs('min')) || 0))
const sort = ref<NonNullable<BoardQuery['sort']>>((SORTS as readonly string[]).includes(qs('sort')) ? (qs('sort') as typeof SORTS[number]) : 'newest')

const filterKey = computed(() => JSON.stringify([debounced.value, platform.value, type.value, category.value, region.value, minCash.value, sort.value]))
watch(filterKey, () => {
  const query: Record<string, string> = {}
  if (debounced.value) query.q = debounced.value
  if (platform.value !== 'all') query.platform = platform.value
  if (type.value !== 'all') query.type = type.value
  if (category.value !== 'all') query.category = category.value
  if (region.value !== 'all') query.region = region.value
  if (minCash.value) query.min = String(minCash.value)
  if (sort.value !== 'newest') query.sort = sort.value
  router.replace({ query })
})

type BoardCache = { key: string; at: number; items: MarketCampaign[]; page: number; total: number; pageCount: number; y: number }
const cache = useState<BoardCache | null>('cb-board-cache', () => null)
const fresh = cache.value && cache.value.key === filterKey.value && Date.now() - cache.value.at < 5 * 60_000 ? cache.value : null
const page = ref(fresh?.page ?? 1)
const items = ref<MarketCampaign[]>(fresh?.items ?? [])
const total = ref(fresh?.total ?? 0)
const pageCount = ref(fresh?.pageCount ?? 0)
const hasData = ref(!!fresh)

const query = computed<BoardQuery>(() => ({ search: debounced.value, platform: platform.value, type: type.value, category: category.value, region: region.value, minCashSatang: minCash.value || null, sort: sort.value, page: page.value, pageSize: 12 }))
const q = useQuery(() => api.campboard.board(query.value), { watch: [query], immediate: !fresh })
watch(() => q.data.value, (r) => {
  if (!r) return
  if (r.meta.page === 1) items.value = r.data
  else { const seen = new Set(items.value.map((x) => x.id)); items.value = [...items.value, ...r.data.filter((x) => !seen.has(x.id))] }
  total.value = r.meta.total
  pageCount.value = r.meta.pageCount
  hasData.value = true
})
// Any filter change starts again from page 1, with a skeleton instead of the old results.
watch(filterKey, () => { page.value = 1; hasData.value = false })
const loading = computed(() => !hasData.value)
// Restore once the notice above the list (profile status) has loaded too, or the page is
// still short and the browser clamps the position.
onMounted(() => {
  if (!fresh?.y) return
  let done = false
  watch(() => profile.loaded.value || !!profile.error.value, (ok) => {
    if (!ok || done) return
    done = true
    nextTick(() => requestAnimationFrame(() => window.scrollTo({ top: fresh.y, behavior: 'instant' })))
  }, { immediate: true })
})
onBeforeRouteLeave(() => {
  cache.value = hasData.value ? { key: filterKey.value, at: Date.now(), items: items.value, page: page.value, total: total.value, pageCount: pageCount.value, y: window.scrollY } : null
})
const filtered = computed(() => !!debounced.value || platform.value !== 'all' || type.value !== 'all' || category.value !== 'all' || region.value !== 'all' || !!minCash.value)
function clearFilters() { platform.value = 'all'; type.value = 'all'; category.value = 'all'; region.value = 'all'; minCash.value = 0 }
function clear() { search.value = ''; debounced.value = ''; clearFilters() }

const profile = useQuery(() => api.campboard.creator.me(), { immediate: true })
const verified = computed(() => profile.data.value?.identity.status === 'VERIFIED')

const all = computed(() => t('cb.common.all'))
// The phone panel labels each field, so its "all" option drops the "Platform: " prefix.
const plain = <T,>(o: { value: T; label: string }[]) => [{ ...o[0]!, label: all.value }, ...o.slice(1)]
// Active filters: counted on the button and listed as removable chips on phones.
const chips = computed(() => [
  platform.value !== 'all' && { key: 'platform', label: platformOpts.value.find((o) => o.value === platform.value)?.label ?? '' },
  type.value !== 'all' && { key: 'type', label: t(`cb.type.${type.value}`) },
  category.value !== 'all' && { key: 'category', label: t(`cb.category.${category.value}`) },
  region.value !== 'all' && { key: 'region', label: t(`cb.region.${region.value}`) },
  !!minCash.value && { key: 'minCash', label: `≥ ${formatTHB(minCash.value, locale.value)}` },
].filter(Boolean) as { key: string; label: string }[])
const activeCount = computed(() => chips.value.length)
function removeChip(k: string) {
  if (k === 'platform') platform.value = 'all'
  if (k === 'type') type.value = 'all'
  if (k === 'category') category.value = 'all'
  if (k === 'region') region.value = 'all'
  if (k === 'minCash') minCash.value = 0
}
const platformOpts = computed(() => [{ value: 'all' as const, label: `${t('cb.board.platform')}: ${all.value}` }, ...CB_PLATFORMS.map((p) => ({ value: p, label: p === 'ugc' ? t('cb.platformUgc') : CB_PLATFORM_META[p].label }))])
const typeOpts = computed(() => [{ value: 'all' as const, label: `${t('cb.board.type')}: ${all.value}` }, ...CAMPAIGN_TYPES.map((x) => ({ value: x, label: t(`cb.type.${x}`) }))])
const categoryOpts = computed(() => [{ value: 'all' as const, label: `${t('cb.board.category')}: ${all.value}` }, ...CREATOR_CATEGORIES.map((x) => ({ value: x, label: t(`cb.category.${x}`) }))])
const regionOpts = computed(() => [{ value: 'all' as const, label: `${t('cb.board.region')}: ${all.value}` }, ...THAI_REGIONS.map((x) => ({ value: x, label: t(`cb.region.${x}`) }))])
const cashOpts = computed(() => [0, 100_000, 200_000, 500_000].map((v) => ({ value: v, label: v ? `≥ ${formatTHB(v, locale.value)}` : t('cb.board.anyCash') })))
const sortOpts = computed(() => (['newest', 'closing', 'cash'] as const).map((v) => ({ value: v, label: t(`cb.board.sort${v[0]!.toUpperCase()}${v.slice(1)}`) })))
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cb.board.title')" :subtitle="t('cb.board.subtitle')">
      <NuxtLink v-if="cb.isCreator.value" to="/app/creator/profile" class="btn-secondary max-sm:hidden"><UserRound class="size-4" />{{ t('cb.nav.profile') }}</NuxtLink>
      <NuxtLink to="/app/campaigns" class="btn-secondary max-sm:hidden"><Store class="size-4" />{{ t('cb.nav.campaigns') }}</NuxtLink>
    </UiPageHeader>

    <div v-if="profile.loaded.value && !verified" v-anim class="card mb-4 flex flex-col gap-3 border-brand-300/60 bg-brand-500/5 p-4 sm:flex-row sm:items-center">
      <Megaphone class="size-5 shrink-0 text-brand-500" />
      <p class="flex-1 text-sm">{{ profile.data.value ? t('cb.eligibility.browseNote') : t('cb.campaigns.noCreatorProfileBody') }}</p>
      <NuxtLink to="/app/creator/profile" class="btn-primary btn-sm">{{ profile.data.value ? t('cb.eligibility.fix') : t('cb.campaigns.createProfile') }}</NuxtLink>
    </div>

    <UiFilterBar v-model:search="search" :search-placeholder="t('cb.board.search')" :active-count="activeCount" :chips="chips" :result-count="hasData ? total : null" @clear="clearFilters" @remove="removeChip">
      <template #filters="{ mobile }">
        <UiFilterField :label="t('cb.board.platform')" :mobile="mobile"><UiSelect v-model="platform" :size="mobile ? 'md' : 'pill'" :active="platform !== 'all'" :options="mobile ? plain(platformOpts) : platformOpts" :aria-label="t('cb.board.platform')" /></UiFilterField>
        <UiFilterField :label="t('cb.board.type')" :mobile="mobile"><UiSelect v-model="type" :size="mobile ? 'md' : 'pill'" :active="type !== 'all'" :options="mobile ? plain(typeOpts) : typeOpts" :aria-label="t('cb.board.type')" /></UiFilterField>
        <UiFilterField :label="t('cb.board.category')" :mobile="mobile"><UiSelect v-model="category" :size="mobile ? 'md' : 'pill'" :active="category !== 'all'" :options="mobile ? plain(categoryOpts) : categoryOpts" :aria-label="t('cb.board.category')" /></UiFilterField>
        <UiFilterField :label="t('cb.board.region')" :mobile="mobile"><UiSelect v-model="region" :size="mobile ? 'md' : 'pill'" :active="region !== 'all'" :options="mobile ? plain(regionOpts) : regionOpts" :aria-label="t('cb.board.region')" /></UiFilterField>
        <UiFilterField :label="t('cb.board.minCash')" :mobile="mobile"><UiSelect v-model="minCash" :size="mobile ? 'md' : 'pill'" :active="!!minCash" :options="cashOpts" :aria-label="t('cb.board.minCash')" /></UiFilterField>
        <UiFilterField :label="t('cb.board.sort')" :mobile="mobile"><UiSelect v-model="sort" :size="mobile ? 'md' : 'pill'" :options="sortOpts" :aria-label="t('cb.board.sort')" /></UiFilterField>
      </template>
    </UiFilterBar>

    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <div v-else-if="loading" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      <div v-for="i in 6" :key="i" class="skeleton h-64" />
    </div>
    <UiEmptyState v-else-if="!items.length && filtered" :icon="SearchX" :title="t('cb.board.empty')" :message="t('cb.board.emptyBody')">
      <button type="button" class="btn-secondary" @click="clear">{{ t('cb.board.clear') }}</button>
    </UiEmptyState>
    <UiEmptyState v-else-if="!items.length" :icon="Store" :title="t('cb.board.boardEmpty')" :message="t('cb.board.boardEmptyBody')">
      <NuxtLink v-if="cb.isCreator.value" to="/app/creator/profile" class="btn-secondary max-sm:hidden"><UserRound class="size-4" />{{ t('cb.board.boardEmptyCta') }}</NuxtLink>
    </UiEmptyState>
    <template v-else>
      <p v-anim class="mb-2 text-xs text-muted">{{ t('cb.board.results', { n: total || items.length }) }}</p>
      <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        <li v-for="(c, i) in items" :key="c.id" v-anim="i % 12"><CbCampaignCard :c="c" /></li>
      </ul>
      <div v-if="page < pageCount" class="mt-4 flex justify-center">
        <button type="button" class="btn-secondary" :disabled="q.pending.value" @click="page++">{{ t('common.showMore') }}</button>
      </div>
    </template>
    <p v-anim class="mt-6 flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('cb.board.disclaimer') }}</p>
  </div>
</template>
