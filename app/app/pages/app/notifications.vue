<script setup lang="ts">
import { Bell, CheckCheck, ChevronDown, Radio, RefreshCw, Settings } from '@lucide/vue'
import type { AppNotification, NotificationCategory } from '~/types/notifications'
import { NOTIFICATION_CATEGORIES } from '~/types/notifications'

// Notification inbox (03-notifications.md §2): All / Unread, category and brand filters, grouped
// similar notices, mark one / a group / all read. Links come from the server's resolver only.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('nt.title') })
const route = useRoute()
const router = useRouter()
const notify = useNotify()
const ntf = useNotifications()
const { title, body } = useNotificationText()
const brands = useBrands()

const unreadOnly = computed(() => route.query.view === 'unread')
const category = computed(() => (NOTIFICATION_CATEGORIES.includes(route.query.category as NotificationCategory) ? String(route.query.category) : ''))
const brandId = computed(() => (typeof route.query.brand === 'string' ? route.query.brand : ''))
const setQuery = (patch: Record<string, string | undefined>) => router.replace({ query: { ...route.query, ...patch } })

const items = ref<AppNotification[]>([])
const cursor = ref<string | null>(null)
const cutoff = ref(0)
const loading = ref(false)
const loaded = ref(false)
const failed = ref<unknown>(null)

async function load(more = false) {
  loading.value = true
  failed.value = null
  try {
    const page = await ntf.list({ cursor: more ? cursor.value : null, category: category.value || undefined, brandId: brandId.value || undefined, unread: unreadOnly.value })
    items.value = more ? [...items.value, ...page.items] : page.items
    cursor.value = page.nextCursor
    // The cutoff the person has actually seen: "mark all read" never touches anything newer.
    if (!more) cutoff.value = page.cutoff
    loaded.value = true
  } catch (e) {
    failed.value = e
  } finally {
    loading.value = false
  }
}
watch(() => [unreadOnly.value, category.value, brandId.value], () => load())
// Server change hint (socket) or poll result: refresh the first page.
watch(() => ntf.version.value, () => { if (!cursor.value || items.value.length <= 20) load() })
onMounted(() => { load(); ntf.refreshCount() })

// Consecutive notices with the same group key (e.g. new applications for one campaign) collapse
// into one row; every underlying notice stays readable and actionable when expanded.
interface Row { key: string; first: AppNotification; rest: AppNotification[] }
const rows = computed<Row[]>(() => {
  const out: Row[] = []
  for (const n of items.value) {
    const last = out[out.length - 1]
    if (n.groupKey && last && last.first.groupKey === n.groupKey) last.rest.push(n)
    else out.push({ key: n.id, first: n, rest: [] })
  }
  return out
})
const expanded = ref<Set<string>>(new Set())
const toggle = (k: string) => { const s = new Set(expanded.value); s.has(k) ? s.delete(k) : s.add(k); expanded.value = s }

async function openItem(n: AppNotification) {
  try {
    const r = await ntf.markRead(n)
    items.value = items.value.map((x) => (x.id === n.id ? { ...x, readAt: r.readAt } : x))
  } catch { /* opening still works */ }
  const to = safeAppLink(n.link)
  if (to) await navigateTo(to)
  else if (!n.accessible) notify.info(t('nt.noAccess'))
}
async function markAll() {
  try {
    await ntf.readAll({ cutoff: cutoff.value })
    await load()
  } catch (e) { notify.fromError(e) }
}
async function markGroup(r: Row) {
  try {
    await ntf.readAll({ groupKey: r.first.groupKey ?? undefined, cutoff: cutoff.value })
    await load()
  } catch (e) { notify.fromError(e) }
}

const admin = useAdmin()
onMounted(() => { admin.loadMe().catch(() => {}) })
const categoryOptions = computed(() => [{ value: '', label: t('nt.filters.allCategories') }, ...NOTIFICATION_CATEGORIES.filter((c) => c !== 'STAFF' || Boolean(admin.me.value)).map((c) => ({ value: c, label: t(`nt.category.${c}`) }))])
const brandOptions = computed(() => [{ value: '', label: t('nt.filters.allWorkspaces') }, ...brands.brands.value.map((b) => ({ value: b.id, label: b.name, color: b.color }))])
const activeFilters = computed(() => (category.value ? 1 : 0) + (brandId.value ? 1 : 0))
const when = (iso: string) => relativeTime(iso, locale.value)
const unreadIn = (r: Row) => [r.first, ...r.rest].filter((n) => !n.readAt).length
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('nt.title')" :subtitle="t('nt.subtitle')">
      <div class="flex flex-wrap items-center gap-2">
        <span class="hidden items-center gap-1.5 text-xs font-semibold text-muted sm:flex" :title="ntf.live.value ? t('nt.live') : t('nt.polling')">
          <Radio class="size-3.5" :class="ntf.live.value ? 'text-success' : ''" />{{ ntf.live.value ? t('nt.live') : t('nt.polling') }}
        </span>
        <button type="button" class="btn-secondary" :disabled="!ntf.unread.value" @click="markAll"><CheckCheck class="size-4" />{{ t('nt.markAll') }}</button>
        <NuxtLink to="/app/settings/notifications" class="btn-ghost"><Settings class="size-4" />{{ t('nt.settings') }}</NuxtLink>
      </div>
    </UiPageHeader>

    <div v-anim class="mb-4 flex flex-wrap items-center gap-2">
      <div role="tablist" class="inline-flex gap-1 rounded-2xl bg-surface-2 p-1">
        <button type="button" role="tab" :aria-selected="!unreadOnly" class="rounded-xl px-4 py-2 text-sm font-semibold transition" :class="!unreadOnly ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="setQuery({ view: undefined })">{{ t('nt.tabs.all') }}</button>
        <button type="button" role="tab" :aria-selected="unreadOnly" class="rounded-xl px-4 py-2 text-sm font-semibold transition" :class="unreadOnly ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="setQuery({ view: 'unread' })">
          {{ t('nt.tabs.unread') }}<span v-if="ntf.unread.value" class="ml-1.5 rounded-full bg-brand-500 px-1.5 py-0.5 text-[0.625rem] font-bold text-white">{{ badgeText(ntf.unread.value, ntf.capped.value) }}</span>
        </button>
      </div>
      <UiFilterBar inline :active-count="activeFilters" @clear="setQuery({ category: undefined, brand: undefined })">
        <template #filters="{ mobile }">
          <UiFilterField :label="t('nt.filters.category')" :mobile="mobile"><UiSelect :model-value="category" :size="mobile ? 'md' : 'pill'" :active="!!category" :aria-label="t('nt.filters.category')" :options="categoryOptions" @update:model-value="setQuery({ category: $event || undefined })" /></UiFilterField>
          <UiFilterField v-if="brands.brands.value.length > 1" :label="t('nt.filters.workspace')" :mobile="mobile"><UiSelect :model-value="brandId" :size="mobile ? 'md' : 'pill'" :active="!!brandId" :aria-label="t('nt.filters.workspace')" :options="brandOptions" @update:model-value="setQuery({ brand: $event || undefined })" /></UiFilterField>
        </template>
      </UiFilterBar>
      <button v-tip="t('nt.refresh')" type="button" class="btn-icon ml-auto" :aria-label="t('nt.refresh')" :disabled="loading" @click="load()"><RefreshCw class="size-4" :class="loading && 'animate-spin'" /></button>
    </div>

    <UiErrorState v-if="failed && !items.length" :error="(failed as never)" @retry="load()" />
    <UiSkeletonList v-else-if="!loaded" :rows="6" />
    <UiEmptyState v-else-if="!items.length" :icon="Bell" :title="unreadOnly ? t('nt.emptyUnread') : t('nt.empty')" :message="unreadOnly ? t('nt.emptyUnreadBody') : t('nt.emptyBody')" />
    <ul v-else class="grid gap-2">
      <li v-for="r in rows" :key="r.key" v-anim class="card overflow-hidden">
        <button type="button" class="flex w-full items-start gap-3 p-4 text-left transition hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-none" @click="openItem(r.first)">
          <AppNotificationIcon :category="r.first.category" />
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
              <span class="font-semibold uppercase tracking-wide">{{ t(`nt.category.${r.first.category}`) }}</span>
              <span>{{ when(r.first.createdAt) }}</span>
              <span v-if="r.first.brand?.name" class="truncate">· {{ r.first.brand.name }}</span>
              <span v-if="r.first.essential" class="chip bg-warning/15 py-0 text-warning">{{ t('nt.essential') }}</span>
            </span>
            <span class="mt-0.5 block" :class="r.first.readAt ? 'text-muted' : 'font-semibold'">{{ title(r.first) }}</span>
            <span class="mt-0.5 block text-sm text-muted">{{ body(r.first) }}</span>
          </span>
          <span v-if="!r.first.readAt" class="mt-2 size-2.5 shrink-0 rounded-full bg-brand-500"><span class="sr-only">{{ t('nt.unreadDot') }}</span></span>
        </button>
        <div v-if="r.rest.length" class="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2">
          <button type="button" class="btn-ghost btn-sm" :aria-expanded="expanded.has(r.key)" @click="toggle(r.key)">
            <ChevronDown class="size-4 transition" :class="expanded.has(r.key) && 'rotate-180'" />{{ expanded.has(r.key) ? t('nt.collapse') : t('nt.expand', { n: r.rest.length + 1 }) }}
          </button>
          <button v-if="unreadIn(r)" type="button" class="btn-ghost btn-sm" @click="markGroup(r)"><CheckCheck class="size-4" />{{ t('nt.markGroup') }}</button>
        </div>
        <ul v-if="expanded.has(r.key)" class="grid border-t border-line">
          <li v-for="n in r.rest" :key="n.id" v-anim="{ from: 'fade', scroll: false }">
            <button type="button" class="flex w-full items-start gap-3 px-4 py-3 pl-16 text-left text-sm transition hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-none" @click="openItem(n)">
              <span class="min-w-0 flex-1">
                <span class="block" :class="n.readAt ? 'text-muted' : 'font-semibold'">{{ title(n) }}</span>
                <span class="text-xs text-muted">{{ when(n.createdAt) }}</span>
              </span>
              <span v-if="!n.readAt" class="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500"><span class="sr-only">{{ t('nt.unreadDot') }}</span></span>
            </button>
          </li>
        </ul>
      </li>
    </ul>
    <div v-if="cursor" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="loading" @click="load(true)">{{ t('nt.loadMore') }}</button></div>
  </div>
</template>
