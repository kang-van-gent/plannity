<script setup lang="ts">
import { CheckCheck, ExternalLink, Images, Newspaper, Pin, RefreshCw, ShieldCheck } from '@lucide/vue'
import type { Announcement } from '~/composables/useAnnouncements'
import { toApiError } from '~/services/api/strapi'

// ข่าวสาร / What's New (spec §6.1): notices from the Plannity team. Pinned first, then newest.
// Opening a notice marks it read; "requires acknowledgement" notices carry an explicit button.
// Bodies are a safe Markdown subset rendered without v-html.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('news.title') })
const route = useRoute()
const router = useRouter()
const notify = useNotify()
const ann = useAnnouncements()
const telemetry = useTelemetry()

const unreadOnly = computed(() => route.query.view === 'unread')
const category = ref('')
const items = ref<Announcement[]>([])
const loaded = ref(false)
const loading = ref(false)
const failed = ref<unknown>(null)
async function load() {
  loading.value = true
  failed.value = null
  try {
    items.value = (await ann.board(unreadOnly.value ? 'unread' : 'all')).items
    loaded.value = true
  } catch (e) { failed.value = e } finally { loading.value = false }
}
watch(unreadOnly, load)
onMounted(async () => {
  await load()
  if (typeof route.query.id === 'string') void open(route.query.id)
})

const categories = computed(() => [...new Set(items.value.map((i) => i.category))])
const shown = computed(() => items.value.filter((i) => !category.value || i.category === category.value))
const when = (iso: string | null) => (iso ? formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

// ---- detail
const current = ref<Announcement | null>(null)
const opening = ref(false)
async function open(id: string) {
  opening.value = true
  try {
    const a = await ann.show(id)
    current.value = a
    telemetry.track('announcement_viewed', { placement: 'detail' }, { entityId: a.id })
    if (!a.readAt) {
      await ann.read(a.id)
      const row = items.value.find((i) => i.id === a.id)
      if (row) row.readAt = new Date().toISOString()
    }
    if (route.query.id !== id) void router.replace({ query: { ...route.query, id } })
  } catch (e) {
    notify.fromError(e)
    void router.replace({ query: { ...route.query, id: undefined } })
  } finally { opening.value = false }
}
function close() {
  current.value = null
  void router.replace({ query: { ...route.query, id: undefined } })
}
const acking = ref(false)
async function acknowledge() {
  if (!current.value) return
  acking.value = true
  try {
    await ann.acknowledge(current.value.id, current.value.version)
    current.value = { ...current.value, acknowledged: true }
    const row = items.value.find((i) => i.id === current.value!.id)
    if (row) row.acknowledged = true
    notify.success(t('news.acked'))
  } catch (e) {
    notify.fromError(e)
    if (current.value) void open(current.value.id)
  } finally { acking.value = false }
}
const external = (u: string | null) => Boolean(u && /^https:\/\//.test(u))
function cta(a: Announcement) {
  telemetry.track('announcement_cta_clicked', { placement: 'detail' }, { entityId: a.id })
}
async function markAll() {
  try {
    await ann.readAll()
    const now = new Date().toISOString()
    items.value.forEach((i) => { i.readAt ??= now })
    if (unreadOnly.value) items.value = []
  } catch (e) { notify.fromError(e) }
}
const PRIO: Record<string, string> = { important: 'bg-warning/15 text-warning', critical: 'bg-danger/12 text-danger' }
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('news.title')" :subtitle="t('news.subtitle')">
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-secondary" :disabled="!ann.unread.value" @click="markAll"><CheckCheck class="size-4" />{{ t('news.markAll') }}</button>
        <button v-tip="t('news.refresh')" type="button" class="btn-icon" :aria-label="t('news.refresh')" :disabled="loading" @click="load"><RefreshCw class="size-4" :class="loading && 'animate-spin'" /></button>
      </div>
    </UiPageHeader>

    <div class="mb-4 flex flex-wrap items-center gap-2">
      <div role="tablist" class="inline-flex gap-1 rounded-2xl bg-surface-2 p-1">
        <button type="button" role="tab" :aria-selected="!unreadOnly" class="rounded-xl px-4 py-2 text-sm font-semibold transition" :class="!unreadOnly ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="router.replace({ query: { ...route.query, view: undefined } })">{{ t('news.tabs.all') }}</button>
        <button type="button" role="tab" :aria-selected="unreadOnly" class="rounded-xl px-4 py-2 text-sm font-semibold transition" :class="unreadOnly ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="router.replace({ query: { ...route.query, view: 'unread' } })">
          {{ t('news.tabs.unread') }}<span v-if="ann.unread.value" class="ml-1.5 rounded-full bg-brand-500 px-1.5 py-0.5 text-[0.625rem] font-bold text-white">{{ ann.unread.value }}</span>
        </button>
      </div>
      <div v-if="categories.length > 1" class="h-scroll">
        <button type="button" class="chip-toggle" :aria-pressed="!category" @click="category = ''">{{ t('news.allCategories') }}</button>
        <button v-for="c in categories" :key="c" type="button" class="chip-toggle" :aria-pressed="category === c" @click="category = c">{{ t(`news.cat.${c}`) }}</button>
      </div>
    </div>

    <UiErrorState v-if="failed" :error="toApiError(failed)" @retry="load" />
    <UiSkeletonList v-else-if="!loaded" :rows="3" />
    <UiEmptyState v-else-if="!shown.length" :icon="Newspaper" :title="unreadOnly ? t('news.emptyUnread') : t('news.empty')" :message="unreadOnly ? undefined : t('news.emptyBody')" />
    <ul v-else class="space-y-3">
      <li v-for="a in shown" :key="a.id">
        <button type="button" class="card w-full p-4 text-left transition hover:shadow-soft sm:p-5" :class="!a.readAt && 'ring-1 ring-brand-500/30'" :disabled="opening" @click="open(a.id)">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span v-if="!a.readAt" class="size-2 rounded-full bg-brand-500" :aria-label="t('news.unread')" />
            <Pin v-if="a.pinned" class="size-3.5 text-muted" :aria-label="t('news.pinned')" />
            <span class="rounded-full bg-surface-2 px-2 py-0.5 font-semibold">{{ t(`news.cat.${a.category}`) }}</span>
            <span v-if="a.priority !== 'normal'" class="rounded-full px-2 py-0.5 font-semibold" :class="PRIO[a.priority]">{{ t(`news.prio.${a.priority}`) }}</span>
            <span v-if="a.requiresAck && !a.acknowledged" class="rounded-full bg-warning/15 px-2 py-0.5 font-semibold text-warning">{{ t('news.needsAck') }}</span>
            <span v-if="a.media?.length" class="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 font-semibold text-muted"><Images class="size-3.5" />{{ a.media.length }}</span>
            <span class="ml-auto text-muted">{{ when(a.releasedAt) }}</span>
          </div>
          <p class="mt-2 font-display text-base font-bold" :class="a.readAt && 'text-fg/80'">{{ a.title }}</p>
          <p v-if="a.summary" class="mt-1 line-clamp-2 text-sm text-muted">{{ a.summary }}</p>
        </button>
      </li>
    </ul>

    <SidePanel :open="!!current" size="md" :title="current?.title ?? ''" :subtitle="current ? `${t(`news.cat.${current.category}`)} · ${when(current.releasedAt)}` : ''" :guard="false" @close="close">
      <template v-if="current">
        <p v-if="current.summary" class="text-sm font-medium text-muted">{{ current.summary }}</p>
        <NewsMediaGallery :items="current.media" />
        <UiMarkdown :source="current.body" />
        <p v-if="current.expiresAt" class="text-xs text-muted">{{ t('news.until', { t: when(current.expiresAt) }) }}</p>
      </template>
      <template v-if="current && (current.ctaUrl || current.requiresAck)" #footer>
        <a v-if="current.ctaUrl && external(current.ctaUrl)" :href="current.ctaUrl" target="_blank" rel="noopener noreferrer nofollow" class="btn-secondary" @click="cta(current)">{{ current.ctaLabel }}<ExternalLink class="size-4" /></a>
        <NuxtLink v-else-if="current.ctaUrl" :to="current.ctaUrl" class="btn-secondary" @click="cta(current)">{{ current.ctaLabel }}</NuxtLink>
        <button v-if="current.requiresAck && !current.acknowledged" type="button" class="btn-primary" :disabled="acking" @click="acknowledge"><ShieldCheck class="size-4" />{{ t('news.ack') }}</button>
        <span v-else-if="current.requiresAck" class="inline-flex items-center gap-1.5 text-sm font-semibold text-success"><ShieldCheck class="size-4" />{{ t('news.ackedShort') }}</span>
      </template>
    </SidePanel>
  </div>
</template>
