<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { Bookmark, Info, SearchX, UserRoundSearch, Users } from '@lucide/vue'
import { THAI_REGIONS } from '~/types/campboard'
import { FOLLOWER_BANDS, SERVICE_TYPES, type DirectoryCard, type DirectoryQuery, type DirectorySort, type ShortlistEntry, type Taxonomy } from '~/types/discovery'

// Discover Creators (plannity-campboard-discovery-spec.md §8): listed creators only, transparent
// metrics (source, freshness, formula), unknown shown as N/A and kept out of numeric filters
// unless "include unknown" is on. Filters live in the URL. Hiring side only.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cbd.directory.title') })
const d = useDiscovery()
const brands = useBrands()
const notify = useNotify()
const telemetry = useTelemetry()
const route = useRoute()
const router = useRouter()

const qs = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '')
const oneOf = <T extends string>(v: string, list: readonly T[], def: T | '' = ''): T | '' => ((list as readonly string[]).includes(v) ? (v as T) : def)
const PLATFORMS = ['tiktok', 'instagram', 'facebook', 'youtube'] as const
const SORTS = ['relevance', 'followers', 'engagement', 'newest'] as const
const ER_STEPS = ['1', '2', '3', '5', '8'] as const
const RATE_STEPS = [100_000, 300_000, 500_000, 1_000_000, 3_000_000] as const

const tab = ref<'all' | 'saved' | 'youtube'>(qs('tab') === 'saved' ? 'saved' : qs('tab') === 'youtube' && d.youtubeOn.value ? 'youtube' : 'all')
const search = ref(qs('q'))
const debounced = ref(search.value)
let timer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => { clearTimeout(timer); timer = setTimeout(() => { debounced.value = v.trim() }, 350) })
const platform = ref(oneOf(qs('platform'), PLATFORMS))
const type = ref(qs('type'))
const niche = ref(qs('niche'))
const band = ref(oneOf(qs('followers'), FOLLOWER_BANDS))
const minEr = ref(oneOf(qs('er'), ER_STEPS))
const rateMax = ref(Number(qs('rateMax')) || 0)
const service = ref(oneOf(qs('service'), SERVICE_TYPES))
const region = ref(oneOf(qs('region'), THAI_REGIONS))
const verified = ref(qs('verified') === '1')
const includeUnknown = ref(qs('unknown') === '1')
const sort = ref<DirectorySort>(oneOf(qs('sort'), SORTS, 'relevance') as DirectorySort)
const page = ref(1)

const tax = ref<Taxonomy | null>(null)
onMounted(async () => {
  await brands.load().catch(() => null)
  tax.value = await d.taxonomy().catch(() => null)
  telemetry.track('creator_directory_viewed', { entry_point: typeof route.query.from === 'string' && /^[a-z_]{1,30}$/.test(route.query.from) ? route.query.from : 'direct' })
})

// The brand the shortlist and invitations belong to (the one in the switcher when the person can hire for it).
const hiring = computed(() => brands.active.value.filter((b) => !b.locked))
const manage = computed(() => hiring.value.filter((b) => ['owner', 'admin', 'editor'].includes(b.myRole)))
const brandId = computed(() => (manage.value.find((b) => b.id === brands.currentBrandId.value) ?? manage.value[0])?.id ?? null)
const canSave = computed(() => d.invitationsOn.value && !!brandId.value)

const filters = computed<DirectoryQuery>(() => ({
  search: debounced.value || undefined, platforms: platform.value ? [platform.value] : [], types: type.value ? [type.value] : [], niches: niche.value ? [niche.value] : [],
  followers: band.value ? [band.value] : [], minEngagement: minEr.value ? Number(minEr.value) : null, includeUnknown: includeUnknown.value,
  rateMax: rateMax.value || null, rateService: service.value || null, rateCurrency: 'THB', rateUnit: 'PER_DELIVERABLE',
  verified: verified.value, regions: region.value ? [region.value] : [], sort: sort.value,
}))
const filterKey = computed(() => JSON.stringify(filters.value))
watch([filterKey, tab], () => {
  const query: Record<string, string> = {}
  if (tab.value !== 'all') query.tab = tab.value
  // The YouTube tab keeps its own submitted search in `yq`.
  if (tab.value === 'youtube' && typeof route.query.yq === 'string') query.yq = route.query.yq
  if (debounced.value) query.q = debounced.value
  if (platform.value) query.platform = platform.value
  if (type.value) query.type = type.value
  if (niche.value) query.niche = niche.value
  if (band.value) query.followers = band.value
  if (minEr.value) query.er = minEr.value
  if (rateMax.value) query.rateMax = String(rateMax.value)
  if (service.value) query.service = service.value
  if (region.value) query.region = region.value
  if (verified.value) query.verified = '1'
  if (includeUnknown.value) query.unknown = '1'
  if (sort.value !== 'relevance') query.sort = sort.value
  router.replace({ query })
})
watch(filterKey, () => { page.value = 1 })

const items = ref<DirectoryCard[]>([])
const total = ref(0)
const pageCount = ref(0)
const loading = ref(true)
const error = ref<ApiError | null>(null)
let seq = 0
async function load() {
  if (!d.discoveryOn.value) return
  const mine = ++seq
  error.value = null
  if (page.value === 1) loading.value = true
  try {
    const r = await d.search({ ...filters.value, page: page.value, pageSize: 24, brandId: brandId.value })
    if (mine !== seq) return
    items.value = page.value === 1 ? r.data : [...items.value, ...r.data.filter((x) => !items.value.some((y) => y.id === x.id))]
    total.value = r.meta.total
    pageCount.value = r.meta.pageCount
    if (page.value === 1) track(r.meta.total)
  } catch (e) { if (mine === seq) error.value = asApiError(e) } finally { if (mine === seq) loading.value = false }
}
// Only which filters were used and a size bucket — never the search text or ids.
function track(n: number) {
  const keys = activeKeys.value.join('.') || 'none'
  const bucket = n === 0 ? '0' : n <= 5 ? '1_5' : n <= 20 ? '6_20' : n <= 100 ? '21_100' : '101_plus'
  telemetry.track('creator_search_performed', { filter_keys: keys.slice(0, 60), result_bucket: bucket, sort: sort.value })
  if (!n) telemetry.track('creator_search_no_results', { filter_keys: keys.slice(0, 60) })
}
watch([filterKey, page, brandId], load, { immediate: true })

// ---- shortlist (saved tab + bookmark toggles)
const saved = ref<ShortlistEntry[]>([])
const savedLoading = ref(false)
async function loadSaved() {
  if (!canSave.value || !brandId.value) return
  savedLoading.value = true
  try { saved.value = await d.shortlist(brandId.value) } catch (e) { notify.fromError(e) } finally { savedLoading.value = false }
}
watch([tab, brandId], () => { if (tab.value === 'saved') loadSaved() }, { immediate: true })
const savingId = ref<string | null>(null)
async function toggleSave(c: DirectoryCard) {
  if (!brandId.value) return
  savingId.value = c.id
  try {
    const r = c.shortlisted ? await d.unsave(brandId.value, c.id) : await d.save(brandId.value, c.id)
    for (const x of items.value) if (x.id === c.id) x.shortlisted = r.shortlisted
    for (const s of saved.value) if (s.creator?.id === c.id) s.creator.shortlisted = r.shortlisted
    if (!r.shortlisted) saved.value = saved.value.filter((s) => s.profileId !== c.id)
    notify.success(r.shortlisted ? t('cbd.shortlist.saved') : t('cbd.shortlist.removed'))
  } catch (e) { notify.fromError(e) } finally { savingId.value = null }
}
async function removeGone(profileId: string) {
  if (!brandId.value) return
  try { await d.unsave(brandId.value, profileId); saved.value = saved.value.filter((s) => s.profileId !== profileId) } catch (e) { notify.fromError(e) }
}

// ---- filter UI
const all = computed(() => t('cb.common.all'))
const opts = <T extends string>(label: string, list: { value: T; label: string }[], mobile: boolean) => [{ value: '' as T | '', label: mobile ? all.value : `${label}: ${all.value}` }, ...list]
const platformList = computed(() => PLATFORMS.map((p) => ({ value: p, label: CB_PLATFORM_META[p].label })))
const typeList = computed(() => (tax.value?.creatorTypes ?? []).map((x) => ({ value: x.slug, label: d.label(x) })))
const nicheList = computed(() => (tax.value?.niches ?? []).map((x) => ({ value: x.slug, label: x.parentSlug ? `— ${d.label(x)}` : d.label(x) })))
const bandList = computed(() => FOLLOWER_BANDS.map((b) => ({ value: b, label: t(`cbd.bands.${b}`) })))
const erList = computed(() => ER_STEPS.map((v) => ({ value: v, label: `≥ ${v}%` })))
const regionList = computed(() => THAI_REGIONS.map((r) => ({ value: r, label: t(`cb.region.${r}`) })))
const serviceList = computed(() => SERVICE_TYPES.map((s) => ({ value: s, label: t(`cbd.service.${s}`) })))
const rateOpts = computed(() => [{ value: 0, label: t('cbd.directory.anyRate') }, ...RATE_STEPS.map((v) => ({ value: v, label: `≤ ${formatTHB(v, locale.value)}` }))])
const sortOpts = computed(() => SORTS.map((s) => ({ value: s, label: t(`cbd.directory.sort.${s}`) })))

const chips = computed(() => [
  platform.value && { key: 'platform', label: CB_PLATFORM_META[platform.value].label },
  type.value && { key: 'type', label: d.termLabel('creatorTypes', type.value) },
  niche.value && { key: 'niche', label: d.termLabel('niches', niche.value) },
  band.value && { key: 'followers', label: t(`cbd.bands.${band.value}`) },
  minEr.value && { key: 'er', label: `${t('cbd.metric.erShort')} ≥ ${minEr.value}%` },
  rateMax.value && { key: 'rateMax', label: `≤ ${formatTHB(rateMax.value, locale.value)}` },
  service.value && { key: 'service', label: t(`cbd.service.${service.value}`) },
  region.value && { key: 'region', label: t(`cb.region.${region.value}`) },
  verified.value && { key: 'verified', label: t('cbd.metric.idVerified') },
  includeUnknown.value && { key: 'unknown', label: t('cbd.directory.includeUnknown') },
].filter(Boolean) as { key: string; label: string }[])
const activeKeys = computed(() => [debounced.value ? 'search' : '', ...chips.value.map((c) => c.key)].filter(Boolean))
function removeChip(k: string) {
  if (k === 'platform') platform.value = ''
  if (k === 'type') type.value = ''
  if (k === 'niche') niche.value = ''
  if (k === 'followers') band.value = ''
  if (k === 'er') minEr.value = ''
  if (k === 'rateMax') rateMax.value = 0
  if (k === 'service') service.value = ''
  if (k === 'region') region.value = ''
  if (k === 'verified') verified.value = false
  if (k === 'unknown') includeUnknown.value = false
}
function clearFilters() { for (const c of chips.value) removeChip(c.key) }
function clearAll() { search.value = ''; debounced.value = ''; clearFilters() }
const numericFilter = computed(() => !!band.value || !!minEr.value)
const profileLink = (id: string) => `/app/creators/${id}`
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cbd.directory.title')" :subtitle="t('cbd.directory.subtitle')" />

    <UiEmptyState v-if="!d.discoveryOn.value" :icon="UserRoundSearch" :title="t('cbd.directory.off')" :message="t('cbd.directory.offBody')" />
    <UiEmptyState v-else-if="brands.loaded.value && !hiring.length" :icon="Users" :title="t('cbd.directory.hiringOnly')" :message="t('cbd.directory.hiringOnlyBody')" />
    <template v-else>
      <div v-if="canSave || d.youtubeOn.value" v-anim class="mb-4 flex flex-wrap gap-2" role="tablist">
        <button type="button" role="tab" class="chip-toggle min-h-10 px-4" :aria-selected="tab === 'all'" :aria-pressed="tab === 'all'" @click="tab = 'all'">{{ t('cbd.directory.tabAll') }}</button>
        <button v-if="d.youtubeOn.value" type="button" role="tab" class="chip-toggle min-h-10 px-4" :aria-selected="tab === 'youtube'" :aria-pressed="tab === 'youtube'" @click="tab = 'youtube'"><UiPlatformBadge platform="youtube" size="xs" />{{ t('cbd.youtube.tab') }}</button>
        <button v-if="canSave" type="button" role="tab" class="chip-toggle min-h-10 px-4" :aria-selected="tab === 'saved'" :aria-pressed="tab === 'saved'" @click="tab = 'saved'"><Bookmark class="size-4" />{{ t('cbd.directory.tabSaved') }}</button>
      </div>

      <template v-if="tab === 'all'">
        <UiFilterBar v-model:search="search" :search-placeholder="t('cbd.directory.search')" :active-count="chips.length" :chips="chips" :result-count="loading ? null : total" @clear="clearFilters" @remove="removeChip">
          <template #filters="{ mobile }">
            <UiFilterField :label="t('cbd.directory.platform')" :mobile="mobile"><UiSelect v-model="platform" :size="mobile ? 'md' : 'pill'" :active="!!platform" :options="opts(t('cbd.directory.platform'), platformList, mobile)" :aria-label="t('cbd.directory.platform')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.type')" :mobile="mobile"><UiSelect v-model="type" :size="mobile ? 'md' : 'pill'" :active="!!type" :options="opts(t('cbd.directory.type'), typeList, mobile)" :aria-label="t('cbd.directory.type')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.niche')" :mobile="mobile"><UiSelect v-model="niche" :size="mobile ? 'md' : 'pill'" :active="!!niche" :options="opts(t('cbd.directory.niche'), nicheList, mobile)" :aria-label="t('cbd.directory.niche')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.followers')" :mobile="mobile"><UiSelect v-model="band" :size="mobile ? 'md' : 'pill'" :active="!!band" :options="opts(t('cbd.directory.followers'), bandList, mobile)" :aria-label="t('cbd.directory.followers')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.engagement')" :mobile="mobile"><UiSelect v-model="minEr" :size="mobile ? 'md' : 'pill'" :active="!!minEr" :options="opts(t('cbd.directory.engagement'), erList, mobile)" :aria-label="t('cbd.directory.engagement')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.service')" :mobile="mobile"><UiSelect v-model="service" :size="mobile ? 'md' : 'pill'" :active="!!service" :options="opts(t('cbd.directory.service'), serviceList, mobile)" :aria-label="t('cbd.directory.service')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.rate')" :mobile="mobile"><UiSelect v-model="rateMax" :size="mobile ? 'md' : 'pill'" :active="!!rateMax" :options="rateOpts" :aria-label="t('cbd.directory.rate')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.region')" :mobile="mobile"><UiSelect v-model="region" :size="mobile ? 'md' : 'pill'" :active="!!region" :options="opts(t('cbd.directory.region'), regionList, mobile)" :aria-label="t('cbd.directory.region')" /></UiFilterField>
            <UiFilterField :label="t('filters.sort')" :mobile="mobile"><UiSelect v-model="sort" :size="mobile ? 'md' : 'pill'" :options="sortOpts" :aria-label="t('filters.sort')" /></UiFilterField>
            <UiFilterField :label="t('cbd.directory.more')" :mobile="mobile">
              <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <label class="flex min-h-10 items-center gap-2"><input v-model="verified" type="checkbox" class="size-4 accent-brand-500">{{ t('cbd.metric.idVerified') }}</label>
                <label class="flex min-h-10 items-center gap-2"><input v-model="includeUnknown" type="checkbox" class="size-4 accent-brand-500">{{ t('cbd.directory.includeUnknown') }}</label>
              </div>
            </UiFilterField>
          </template>
        </UiFilterBar>
        <p v-if="numericFilter && !includeUnknown" class="-mt-2 mb-3 flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('cbd.directory.unknownExcluded') }}</p>
        <p v-if="rateMax" class="-mt-2 mb-3 flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('cbd.directory.rateNote') }}</p>

        <UiErrorState v-if="error" :error="error" @retry="load" />
        <div v-else-if="loading" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"><div v-for="i in 8" :key="i" class="skeleton h-72" /></div>
        <UiEmptyState v-else-if="!items.length && activeKeys.length" :icon="SearchX" :title="t('cbd.directory.empty')" :message="t('cbd.directory.emptyBody')">
          <button type="button" class="btn-secondary" @click="clearAll">{{ t('cb.board.clear') }}</button>
        </UiEmptyState>
        <UiEmptyState v-else-if="!items.length" :icon="UserRoundSearch" :title="t('cbd.directory.none')" :message="t('cbd.directory.noneBody')">
          <button v-if="d.youtubeOn.value" type="button" class="btn-secondary" @click="tab = 'youtube'">{{ t('cbd.youtube.tryCta') }}</button>
        </UiEmptyState>
        <template v-else>
          <p v-anim class="mb-2 text-xs text-muted">{{ t('cbd.directory.results', { n: total }) }}</p>
          <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            <li v-for="(c, i) in items" :key="c.id" v-anim="i % 12"><CbCreatorCard :c="c" :to="profileLink(c.id)" :can-save="canSave" :saving="savingId === c.id" @toggle-save="toggleSave(c)" /></li>
          </ul>
          <div v-if="page < pageCount" class="mt-4 flex justify-center"><button type="button" class="btn-secondary" @click="page++">{{ t('common.showMore') }}</button></div>
        </template>
      </template>

      <CbYouTubeLookup v-else-if="tab === 'youtube'" />

      <template v-else>
        <div v-if="savedLoading" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><div v-for="i in 3" :key="i" class="skeleton h-72" /></div>
        <UiEmptyState v-else-if="!saved.length" :icon="Bookmark" :title="t('cbd.shortlist.empty')" :message="t('cbd.shortlist.emptyBody')" />
        <ul v-else class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          <li v-for="(s, i) in saved" :key="s.profileId" v-anim="i % 12">
            <CbCreatorCard v-if="s.creator" :c="s.creator" :to="profileLink(s.profileId)" :can-save="canSave" :saving="savingId === s.profileId" @toggle-save="toggleSave(s.creator)" />
            <div v-else class="card flex h-full flex-col justify-between gap-3 p-4 text-sm">
              <p class="text-muted">{{ t('cbd.shortlist.gone') }}</p>
              <button type="button" class="btn-ghost btn-sm self-start" @click="removeGone(s.profileId)">{{ t('cbd.shortlist.remove') }}</button>
            </div>
          </li>
        </ul>
      </template>
      <p v-if="tab !== 'youtube'" v-anim class="mt-6 flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('cbd.directory.disclaimer') }}</p>
    </template>
  </div>
</template>
