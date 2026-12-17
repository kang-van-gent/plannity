<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { ExternalLink, Info, MonitorPlay, Search, SearchX } from '@lucide/vue'
import type { YouTubeChannel } from '~/types/discovery'

// Creator discovery v2 — live YouTube lookup (live_lookup_only). Deliberately separate from the
// member directory: these channels are NOT Plannity members, nothing is saved, YouTube's own order
// is kept, and only YouTube's raw numbers are shown (no ER, rate, availability or verified badge).
// A search runs on submit only (not per keystroke) because the daily YouTube quota is small.
const { t, locale } = useLocale()
const d = useDiscovery()
const telemetry = useTelemetry()
const route = useRoute()
const router = useRouter()

const query = ref(typeof route.query.yq === 'string' ? route.query.yq.slice(0, 80) : '')
const submitted = ref('')
const items = ref<YouTubeChannel[]>([])
const cursor = ref<string | null>(null)
const observedAt = ref<string | null>(null)
const left = ref<number | null>(null)
const loading = ref(false)
const more = ref(false)
const error = ref<ApiError | null>(null)
const tax = computed(() => d.taxonomyState.value)
// Quick picks from the niche taxonomy (Thai labels search better for Thai channels).
const suggestions = computed(() => (tax.value?.niches ?? []).filter((x) => !x.parentSlug && x.slug !== 'other').slice(0, 10).map((x) => (locale.value === 'en' ? x.labelEn : x.labelTh) || x.slug))

async function run(next = false) {
  const q = (next ? submitted.value : query.value).trim()
  if (q.length < 2) return
  error.value = null
  if (next) more.value = true
  else { loading.value = true; submitted.value = q; router.replace({ query: { ...route.query, yq: q } }) }
  try {
    const r = await d.youtube(q, next ? cursor.value : null)
    items.value = next ? [...items.value, ...r.items.filter((x) => !items.value.some((y) => y.id === x.id))] : r.items
    cursor.value = r.nextCursor
    observedAt.value = r.observedAt
    left.value = r.searchesLeftToday
    if (!next) {
      const n = r.items.length
      telemetry.track('external_creator_search_performed', { source: 'youtube', result_bucket: n === 0 ? '0' : n <= 5 ? '1_5' : n <= 20 ? '6_20' : n <= 100 ? '21_100' : '101_plus' })
    }
  } catch (e) { error.value = asApiError(e) } finally { loading.value = false; more.value = false }
}
function pick(s: string) { query.value = s; run() }
function opened() { telemetry.track('external_source_link_clicked', { source: 'youtube' }) }
onMounted(() => { if (query.value.trim().length >= 2) run() })

const n = (v: number | null) => (v === null ? t('cbd.metric.na') : compactNumber(v, locale.value))
</script>

<template>
  <div>
    <p class="mb-3 flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('cbd.youtube.intro') }}</p>
    <form class="mb-3 flex gap-2" role="search" @submit.prevent="run()">
      <label class="relative min-w-0 flex-1">
        <span class="sr-only">{{ t('cbd.youtube.search') }}</span>
        <Search class="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input v-model="query" type="search" maxlength="80" class="input rounded-full bg-surface pl-11 shadow-soft" :placeholder="t('cbd.youtube.search')">
      </label>
      <button type="submit" class="btn-primary shrink-0" :disabled="loading || query.trim().length < 2">{{ t('cbd.youtube.go') }}</button>
    </form>
    <div v-if="suggestions.length" class="mb-4 flex flex-wrap gap-1.5">
      <button v-for="s in suggestions" :key="s" type="button" class="chip-toggle min-h-9 px-3 text-xs" :aria-pressed="submitted === s" @click="pick(s)">{{ s }}</button>
    </div>

    <UiErrorState v-if="error" :error="error" @retry="run()" />
    <div v-else-if="loading" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"><div v-for="i in 8" :key="i" class="skeleton h-44" /></div>
    <UiEmptyState v-else-if="!submitted" :icon="MonitorPlay" :title="t('cbd.youtube.start')" :message="t('cbd.youtube.startBody')" />
    <UiEmptyState v-else-if="!items.length" :icon="SearchX" :title="t('cbd.youtube.empty')" :message="t('cbd.youtube.emptyBody')" />
    <template v-else>
      <p class="mb-2 text-xs text-muted">
        {{ t('cbd.youtube.results', { n: items.length }) }}
        <template v-if="observedAt"> · {{ t('cbd.youtube.fetched', { time: formatDateTime(observedAt, locale) }) }}</template>
      </p>
      <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        <li v-for="(c, i) in items" :key="c.id" v-anim="i % 12">
          <article class="card flex h-full flex-col gap-3 p-4">
            <div class="flex items-start gap-3">
              <span class="grid size-12 shrink-0 place-items-center rounded-full bg-surface-2"><UiPlatformBadge platform="youtube" /></span>
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ c.title || t('cbd.metric.na') }}</p>
                <p v-if="c.handle" class="truncate text-xs text-muted">{{ c.handle }}</p>
              </div>
            </div>
            <span class="chip self-start bg-warning/12 text-xs text-warning">{{ t('cbd.youtube.badge') }}</span>
            <div class="rounded-2xl bg-surface-2 p-3">
              <dl class="grid grid-cols-3 gap-2 text-center">
                <div><dt class="text-[0.6875rem] text-muted">{{ t('cbd.youtube.subscribers') }}</dt><dd v-tip="c.hiddenSubscriberCount ? t('cbd.youtube.hidden') : t('cbd.youtube.rounded')" class="font-bold tabular-nums">{{ c.hiddenSubscriberCount ? t('cbd.youtube.hiddenShort') : n(c.subscriberCount) }}</dd></div>
                <div><dt class="text-[0.6875rem] text-muted">{{ t('cbd.youtube.videos') }}</dt><dd class="font-bold tabular-nums">{{ n(c.videoCount) }}</dd></div>
                <div><dt class="text-[0.6875rem] text-muted">{{ t('cbd.youtube.views') }}</dt><dd class="font-bold tabular-nums">{{ n(c.viewCount) }}</dd></div>
              </dl>
              <p class="mt-2 text-[0.6875rem] text-muted">{{ t('cbd.youtube.sourceLine') }}</p>
            </div>
            <a :href="c.url" target="_blank" rel="noopener noreferrer nofollow" class="btn-secondary btn-sm mt-auto self-start" @click="opened">
              <ExternalLink class="size-4" />{{ t('cbd.youtube.open') }}
            </a>
          </article>
        </li>
      </ul>
      <div v-if="cursor" class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="more" @click="run(true)">{{ t('common.showMore') }}</button></div>
    </template>
    <p class="mt-6 flex items-start gap-2 text-xs text-muted">
      <Info class="mt-0.5 size-3.5 shrink-0" />
      <span>{{ t('cbd.youtube.disclaimer') }}<template v-if="left !== null"> {{ t('cbd.youtube.left', { n: left }) }}</template></span>
    </p>
  </div>
</template>
