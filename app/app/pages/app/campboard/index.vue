<script setup lang="ts">
import { Info, Megaphone, Store, UserRound } from '@lucide/vue'
import { CAMPAIGN_TYPES, CB_PLATFORMS, CREATOR_CATEGORIES, THAI_REGIONS, type BoardQuery, type CbPlatform, type CampaignType, type CreatorCategory, type MarketCampaign, type Region } from '~/types/campboard'

// CampBoard: open campaigns from verified brands (spec §3, §4.2). Browsing needs only
// a signed-in account; applying is gated on the server.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cb.board.title') })
const api = useApi()
const cb = useCampboard()
onMounted(() => cb.load())

const search = ref('')
const debounced = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => { clearTimeout(timer); timer = setTimeout(() => { debounced.value = v }, 300) })
const platform = ref<CbPlatform | 'all'>('all')
const type = ref<CampaignType | 'all'>('all')
const category = ref<CreatorCategory | 'all'>('all')
const region = ref<Region | 'all'>('all')
const minCash = ref<number>(0)
const sort = ref<NonNullable<BoardQuery['sort']>>('newest')
const page = ref(1)
const items = ref<MarketCampaign[]>([])

const query = computed<BoardQuery>(() => ({ search: debounced.value, platform: platform.value, type: type.value, category: category.value, region: region.value, minCashSatang: minCash.value || null, sort: sort.value, page: page.value, pageSize: 12 }))
const q = useQuery(() => api.campboard.board(query.value), { watch: [query] })
watch(() => q.data.value, (r) => { if (!r) return; items.value = r.meta.page === 1 ? r.data : [...items.value, ...r.data] })
// Any filter change starts again from page 1.
watch([debounced, platform, type, category, region, minCash, sort], () => { page.value = 1 })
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
      <NuxtLink v-if="cb.isCreator.value" to="/app/creator/profile" class="btn-secondary"><UserRound class="size-4" />{{ t('cb.nav.profile') }}</NuxtLink>
      <NuxtLink to="/app/campaigns" class="btn-secondary"><Store class="size-4" />{{ t('cb.nav.campaigns') }}</NuxtLink>
    </UiPageHeader>

    <div v-if="profile.loaded.value && !verified" v-anim class="card mb-4 flex flex-col gap-3 border-brand-300/60 bg-brand-500/5 p-4 sm:flex-row sm:items-center">
      <Megaphone class="size-5 shrink-0 text-brand-500" />
      <p class="flex-1 text-sm">{{ profile.data.value ? t('cb.eligibility.browseNote') : t('cb.campaigns.noCreatorProfileBody') }}</p>
      <NuxtLink to="/app/creator/profile" class="btn-primary btn-sm">{{ profile.data.value ? t('cb.eligibility.fix') : t('cb.campaigns.createProfile') }}</NuxtLink>
    </div>

    <UiFilterBar v-model:search="search" :search-placeholder="t('cb.board.search')" :active-count="activeCount" :chips="chips" :result-count="q.data.value?.meta.total ?? null" @clear="clearFilters" @remove="removeChip">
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
    <div v-else-if="!q.ready.value && page === 1" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      <div v-for="i in 6" :key="i" class="skeleton h-64" />
    </div>
    <UiEmptyState v-else-if="!items.length" :icon="Store" :title="t('cb.board.empty')" :message="t('cb.board.emptyBody')">
      <button v-if="filtered" type="button" class="btn-secondary" @click="clear">{{ t('cb.board.clear') }}</button>
    </UiEmptyState>
    <template v-else>
      <p v-anim class="mb-2 text-xs text-muted">{{ t('cb.board.results', { n: q.data.value?.meta.total ?? items.length }) }}</p>
      <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        <li v-for="(c, i) in items" :key="c.id" v-anim="i % 12"><CbCampaignCard :c="c" /></li>
      </ul>
      <div v-if="q.data.value && q.data.value.meta.page < q.data.value.meta.pageCount" class="mt-4 flex justify-center">
        <button type="button" class="btn-secondary" :disabled="q.pending.value" @click="page++">{{ t('common.showMore') }}</button>
      </div>
    </template>
    <p v-anim class="mt-6 flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('cb.board.disclaimer') }}</p>
  </div>
</template>
