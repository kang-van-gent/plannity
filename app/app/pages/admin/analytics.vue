<script setup lang="ts">
import { Activity, AlertTriangle, Download, Info, Pause, Play, RefreshCw, Search, UserRound } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

// Product analytics (plannity-super-admin-analytics-announcements-spec.md §5). Aggregates and
// pseudonymous references only: no names, emails or content. A person's journey opens only with
// platform.analytics.user_detail and every open is audited on the server.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, tm, locale } = useLocale()
useSeoMeta({ title: () => t('adm.an.title') })
const admin = useAdmin()
const route = useRoute()
const router = useRouter()

type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const TABS = ['overview', 'live', 'users', 'funnels', 'retention', 'features', 'campboard', 'health'] as const
type Tab = typeof TABS[number]
const tab = computed<Tab>({
  get: () => (TABS.includes(route.query.tab as Tab) ? route.query.tab as Tab : 'overview'),
  set: (v) => { void router.replace({ query: { ...route.query, tab: v } }) },
})

// ---- global filters (one row above the charts)
const f = reactive({ days: 30, tz: 'Asia/Bangkok', role: '', device: '', channel: '', includeInternal: false })
const dateIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const query = computed(() => {
  const to = addDays(dateIn(f.tz), 1)
  const q: Record<string, string> = { from: addDays(to, -f.days), to, tz: f.tz }
  if (f.role) q.role = f.role
  if (f.device) q.device = f.device
  if (f.channel) q.channel = f.channel
  if (f.includeInternal) q.includeInternal = 'true'
  return q
})
const qs = (extra: Record<string, string | undefined> = {}) => {
  const all = { ...query.value, ...extra }
  return `?${new URLSearchParams(Object.entries(all).filter(([, v]) => v !== undefined && v !== '') as [string, string][]).toString()}`
}

const data = ref<Any | null>(null)
const error = ref<ApiError | null>(null)
const loading = ref(false)
const preset = ref('brand_onboarding')
const windowDays = ref(7)
const activatedOnly = ref(false)
async function load() {
  error.value = null
  loading.value = true
  try {
    if (tab.value === 'live') { await loadLive(); return }
    if (tab.value === 'users') { await loadUsers(); return }
    const extra: Record<string, string> = {}
    if (tab.value === 'funnels') Object.assign(extra, { preset: preset.value, window: String(windowDays.value) })
    if (tab.value === 'retention' && activatedOnly.value) extra.activatedOnly = 'true'
    data.value = await admin.call<Any>(`analytics/${tab.value}${qs(extra)}`)
  } catch (e) { error.value = isApiError(e) ? e : toApiError(e); data.value = null } finally { loading.value = false }
}
watch([tab, query, preset, windowDays, activatedOnly], () => { data.value = null; void load() })
onMounted(load)

// ---- formatting
const fmt = (n: number | null | undefined) => (n === null || n === undefined ? t('adm.an.na') : formatNumber(n, locale.value))
const pctText = (n: number | null | undefined) => (n === null || n === undefined ? t('adm.an.na') : `${n}%`)
const when = (ts?: string | null) => (ts ? formatDateTime(ts, locale.value) : '—')
const dur = (s: number | null | undefined) => {
  if (s === null || s === undefined) return t('adm.an.na')
  if (s < 60) return t('adm.an.dur.s', { n: s })
  if (s < 3600) return t('adm.an.dur.m', { n: Math.round(s / 60) })
  if (s < 86400) return t('adm.an.dur.h', { n: Math.round(s / 360) / 10 })
  return t('adm.an.dur.d', { n: Math.round(s / 8640) / 10 })
}
const delta = (cur: number | null | undefined, prev: number | null | undefined) => {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null
  if (prev === 0) return cur === 0 ? '±0' : t('adm.an.newVsZero')
  const d = Math.round(((cur - prev) / prev) * 100)
  return `${d > 0 ? '+' : ''}${d}%`
}
const ev = (name: string) => { const k = `adm.an.ev.${name}`; const s = t(k); return s === k ? name : s }
const feat = (k: string) => { const key = `adm.an.feature.${k}`; const s = t(key); return s === key ? k : s }
const roleText = (r: string) => String(r || 'none').split('+').map((x) => { const k = `adm.an.role.${x}`; const s = t(k); return s === k ? x : s }).join(' + ')

const kpis = computed(() => {
  const c = data.value?.kpis?.current, p = data.value?.kpis?.previous
  if (!c) return []
  return [
    { key: 'signups', value: fmt(c.signups), d: delta(c.signups, p?.signups), hint: t('adm.an.src.db') },
    { key: 'brandCreators', value: fmt(c.brandCreators), d: delta(c.brandCreators, p?.brandCreators), hint: t('adm.an.kpi.brandCreatorsHint') },
    { key: 'brandsCreated', value: fmt(c.brandsCreated), d: delta(c.brandsCreated, p?.brandsCreated), hint: t('adm.an.src.db') },
    { key: 'activeUsers', value: fmt(c.activeUsers), d: delta(c.activeUsers, p?.activeUsers), hint: t('adm.an.kpi.dwm', { d: fmt(c.dau), w: fmt(c.wau), m: fmt(c.mau) }) },
    { key: 'activation', value: pctText(c.activationRate), d: null, hint: t('adm.an.kpi.activationHint', { n: fmt(c.activated), of: fmt(c.activationEligible), h: pctText(c.activationRate24h) }) },
    { key: 'timeToValue', value: dur(c.medianSecondsToFirstValue), d: null, hint: t('adm.an.kpi.median') },
    { key: 'meaningfulActions', value: fmt(c.meaningfulActions), d: delta(c.meaningfulActions, p?.meaningfulActions), hint: t('adm.an.kpi.totalEvents', { n: fmt(c.totalEvents) }) },
    { key: 'visitors', value: fmt(c.uniqueVisitors), d: delta(c.uniqueVisitors, p?.uniqueVisitors), hint: t('adm.an.kpi.visitorsHint') },
    { key: 'sessions', value: fmt(c.sessions), d: delta(c.sessions, p?.sessions), hint: t('adm.an.kpi.activeTime', { d: dur(c.medianActiveSeconds) }) },
    { key: 'd1', value: c.d1?.status ? t('adm.an.pending') : pctText(c.d1?.rate), d: null, hint: c.d1?.eligible ? t('adm.an.kpi.cohort', { n: fmt(c.d1.retained), of: fmt(c.d1.eligible) }) : t('adm.an.kpi.matureOnly') },
    { key: 'd7', value: c.d7?.status ? t('adm.an.pending') : pctText(c.d7?.rate), d: null, hint: c.d7?.eligible ? t('adm.an.kpi.cohort', { n: fmt(c.d7.retained), of: fmt(c.d7.eligible) }) : t('adm.an.kpi.matureOnly') },
  ]
})
const series = (k: string) => (data.value?.series ?? []).map((d: Any) => ({ label: d.date, value: d[k] }))
const funnelRows = (steps: Any[] = []) => steps.map((s: Any, i: number) => ({
  key: s.event, label: `${i + 1}. ${ev(s.event)}`, value: s.users, muted: !s.instrumented,
  note: !s.instrumented ? t('adm.an.notInstrumented') : i === 0 ? '' : t('adm.an.funnel.stepNote', { c: pctText(s.stepConversion), drop: fmt(s.dropOff), time: dur(s.medianSecondsFromPrevious) }),
}))

// ---- live feed: polls every 20 s, newest 100, pausable
const live = ref<Any | null>(null)
const paused = ref(false)
const liveFilter = reactive({ event: '', failures: false, meaningful: false })
const openRow = ref<string | null>(null)
let liveTimer: ReturnType<typeof setInterval> | null = null
async function loadLive(background = false) {
  const extra: Record<string, string> = { limit: '100', from: addDays(dateIn(f.tz), -6) }
  if (liveFilter.event) extra.event = liveFilter.event
  if (liveFilter.failures) extra.failures = 'true'
  if (liveFilter.meaningful) extra.meaningful = 'true'
  live.value = await admin.call<Any>(`analytics/events${qs(extra)}`, { background })
}
watch(liveFilter, () => { if (tab.value === 'live') void load() })
watch([tab, paused], () => {
  if (liveTimer) clearInterval(liveTimer)
  liveTimer = null
  if (tab.value === 'live' && !paused.value) liveTimer = setInterval(() => { if (document.visibilityState === 'visible') loadLive(true).catch(() => {}) }, 20_000)
}, { immediate: true })
onBeforeUnmount(() => { if (liveTimer) clearInterval(liveTimer) })

// ---- users + timeline
const users = ref<Any | null>(null)
const refSearch = ref('')
const loadingMore = ref(false)
async function loadUsers(cursor?: string) {
  const extra: Record<string, string> = {}
  if (refSearch.value.trim()) extra.ref = refSearch.value.trim()
  if (cursor) extra.cursor = cursor
  const r = await admin.call<Any>(`analytics/users${qs(extra)}`)
  users.value = cursor && users.value ? { ...r, items: [...users.value.items, ...r.items] } : r
}
async function moreUsers() { loadingMore.value = true; try { await loadUsers(users.value?.next_cursor) } catch (e) { admin.explain(e) } finally { loadingMore.value = false } }
const canDetail = computed(() => admin.can('platform.analytics.user_detail'))
const timeline = ref<Any | null>(null)
const timelineRef = ref<string | null>(null)
async function openTimeline(ref: string | null, cursor?: string) {
  if (!ref || !canDetail.value || !ref.startsWith('u_')) return
  timelineRef.value = ref
  try {
    const r = await admin.call<Any>(`analytics/users/${ref}/timeline?tz=${encodeURIComponent(f.tz)}${cursor ? `&cursor=${cursor}` : ''}`)
    timeline.value = cursor && timeline.value ? { ...r, items: [...timeline.value.items, ...r.items] } : r
  } catch (e) { admin.explain(e); timelineRef.value = null }
}

// ---- export (aggregates / pseudonymous rows; audited, 5 per hour)
const canExport = computed(() => admin.can('platform.analytics.export'))
const EXPORT_FOR: Partial<Record<Tab, string>> = { overview: 'series', users: 'users', funnels: 'funnel', retention: 'retention', features: 'features' }
const exporting = ref(false)
async function exportCsv() {
  const kind = EXPORT_FOR[tab.value]
  if (!kind) return
  exporting.value = true
  try {
    const filters = { ...query.value, ...(kind === 'funnel' ? { preset: preset.value, window: String(windowDays.value) } : {}) }
    const r = await admin.call<{ filename: string; csv: string }>('analytics/exports', { method: 'POST', body: { kind, filters } })
    const url = URL.createObjectURL(new Blob([`﻿${r.csv}`], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = r.filename; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) { admin.explain(e) } finally { exporting.value = false }
}
const EVENT_NAMES = ['page_viewed', 'feature_opened', 'signup_completed', 'login_succeeded', 'brand_created', 'content_created', 'content_status_changed', 'brief_created', 'post_published', 'post_publish_failed', 'campaign_published', 'campaign_application_submitted', 'client_error', 'business_action_failed']
const unavailable = computed(() => error.value?.code === 'MODULE_UNAVAILABLE')
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.an.title')" :subtitle="t('adm.an.subtitle')">
              <button v-if="canExport && EXPORT_FOR[tab]" type="button" class="btn-secondary btn-sm" :disabled="exporting" @click="exportCsv"><Download class="size-4" />{{ t('adm.an.export') }}</button>
        <button type="button" class="btn-ghost btn-icon" :aria-label="t('adm.an.refresh')" v-tip="t('adm.an.refresh')" @click="load"><RefreshCw class="size-4" :class="loading && 'animate-spin'" /></button>
    </UiPageHeader>

    <div class="h-scroll mb-3" role="tablist">
      <button v-for="k in TABS" :key="k" type="button" role="tab" class="chip-toggle" :aria-pressed="tab === k" :aria-selected="tab === k" @click="tab = k">{{ t(`adm.an.tabs.${k}`) }}</button>
    </div>

    <!-- filters: one row above the charts -->
    <div v-if="tab !== 'health'" class="card mb-4 flex flex-wrap items-end gap-3 p-3">
      <label class="text-xs font-semibold text-muted">{{ t('adm.an.f.range') }}
        <select v-model.number="f.days" class="input mt-1 py-1.5 text-sm"><option v-for="d in [7, 14, 30, 60, 90]" :key="d" :value="d">{{ t('adm.an.f.lastDays', { n: d }) }}</option></select>
      </label>
      <label class="text-xs font-semibold text-muted">{{ t('adm.an.f.tz') }}
        <select v-model="f.tz" class="input mt-1 py-1.5 text-sm"><option value="Asia/Bangkok">Asia/Bangkok</option><option value="UTC">UTC</option></select>
      </label>
      <label class="text-xs font-semibold text-muted">{{ t('adm.an.f.role') }}
        <select v-model="f.role" class="input mt-1 py-1.5 text-sm"><option value="">{{ t('adm.an.f.all') }}</option><option v-for="r in ['brand_owner', 'team_member', 'creator', 'none']" :key="r" :value="r">{{ roleText(r) }}</option></select>
      </label>
      <label class="text-xs font-semibold text-muted">{{ t('adm.an.f.device') }}
        <select v-model="f.device" class="input mt-1 py-1.5 text-sm"><option value="">{{ t('adm.an.f.all') }}</option><option v-for="d in ['mobile', 'tablet', 'desktop']" :key="d" :value="d">{{ t(`adm.an.device.${d}`) }}</option></select>
      </label>
      <label class="text-xs font-semibold text-muted">{{ t('adm.an.f.channel') }}
        <select v-model="f.channel" class="input mt-1 py-1.5 text-sm"><option value="">{{ t('adm.an.f.all') }}</option><option v-for="c in ['direct', 'search', 'social', 'referral', 'email', 'campaign']" :key="c" :value="c">{{ t(`adm.an.channel.${c}`) }}</option></select>
      </label>
      <label class="flex items-center gap-2 pb-2 text-sm"><input v-model="f.includeInternal" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.an.f.internal') }}</label>
    </div>

    <!-- coverage / freshness -->
    <p v-if="data || live || users" class="mb-4 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-2xl bg-surface-2 p-3 text-xs text-muted">
      <Info class="size-4 shrink-0" />
      <span>{{ t('adm.an.asOf', { t: when((data ?? live ?? users)?.as_of) }) }}</span>
      <span>· {{ (data ?? live ?? users)?.coverage_start ? t('adm.an.coverage', { t: when((data ?? live ?? users)?.coverage_start) }) : t('adm.an.noCoverage') }}</span>
      <span v-if="(data ?? live ?? users)?.partial_data" class="font-semibold text-warning">· {{ t('adm.an.partial') }}</span>
      <span v-if="!f.includeInternal">· {{ t('adm.an.internalExcluded') }}</span>
    </p>

    <UiEmptyState v-if="unavailable" :icon="Activity" :title="t('adm.an.off')" :message="error?.message" />
    <UiErrorState v-else-if="error" :error="error" @retry="load" />

    <!-- OVERVIEW -->
    <template v-else-if="tab === 'overview'">
      <UiSkeletonList v-if="!data" :rows="4" />
      <template v-else>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
          <div v-for="k in kpis" :key="k.key" class="card p-4">
            <p class="text-xs font-medium text-muted">{{ t(`adm.an.kpi.${k.key}`) }}</p>
            <p class="mt-1 flex items-baseline gap-2"><span class="font-display text-2xl font-bold tabular-nums">{{ k.value }}</span><span v-if="k.d" class="text-xs tabular-nums text-muted">{{ t('adm.an.vsPrev', { d: k.d }) }}</span></p>
            <p class="mt-1 text-[0.6875rem] leading-snug text-muted">{{ k.hint }}</p>
          </div>
        </div>
        <div class="mt-4 grid gap-3 lg:grid-cols-3">
          <AdminChartColumns :title="t('adm.an.chart.active')" :points="series('activeUsers')" />
          <AdminChartColumns :title="t('adm.an.chart.signups')" :points="series('signups')" />
          <AdminChartColumns :title="t('adm.an.chart.brands')" :points="series('brandsCreated')" />
        </div>
        <div class="mt-4 grid gap-3 lg:grid-cols-2">
          <div class="card p-4"><AdminChartBars :title="t('adm.an.funnel.onboarding')" :rows="funnelRows(data.funnel)" /></div>
          <div class="card p-4">
            <AdminChartBars :title="t('adm.an.adoptionTitle')" :rows="data.features.map((x: Any) => ({ key: x.feature, label: feat(x.feature), value: x.users, note: t('adm.an.actionsN', { n: fmt(x.actions) }) }))" />
            <p v-if="!data.features.length" class="text-sm text-muted">{{ t('adm.an.noEvents') }}</p>
          </div>
          <div class="card p-4">
            <AdminChartBars :title="t('adm.an.channelsTitle')" :rows="data.channels.map((x: Any) => ({ key: x.channel, label: t(`adm.an.channel.${x.channel}`), value: x.sessions }))" />
            <p v-if="!data.channels.length" class="text-sm text-muted">{{ t('adm.an.noEvents') }}</p>
          </div>
          <div class="card p-4">
            <AdminChartBars :title="t('adm.an.rolesTitle')" :rows="data.roles.map((x: Any) => ({ key: x.role, label: roleText(x.role), value: x.users }))" />
            <p v-if="!data.roles.length" class="text-sm text-muted">{{ t('adm.an.noEvents') }}</p>
          </div>
        </div>
        <div class="mt-4 grid gap-3 lg:grid-cols-2">
          <div class="card p-4">
            <p class="text-sm font-semibold">{{ t('adm.an.recent') }}</p>
            <ul class="mt-2 divide-y divide-line text-sm">
              <li v-for="e in data.recent" :key="e.id" class="flex items-center justify-between gap-2 py-1.5"><span class="truncate">{{ ev(e.event) }}</span><span class="shrink-0 text-xs text-muted">{{ when(e.at) }}</span></li>
              <li v-if="!data.recent.length" class="py-2 text-muted">{{ t('adm.an.noEvents') }}</li>
            </ul>
          </div>
          <div class="card p-4">
            <p class="text-sm font-semibold">{{ t('adm.an.topErrors') }}</p>
            <ul class="mt-2 divide-y divide-line text-sm">
              <li v-for="e in data.errors" :key="`${e.event}${e.code}${e.operation}`" class="flex items-center justify-between gap-2 py-1.5"><span class="min-w-0 truncate"><AlertTriangle class="mr-1 inline size-3.5 text-warning" />{{ ev(e.event) }} · <code class="text-xs">{{ e.code }}</code></span><span class="shrink-0 tabular-nums">{{ fmt(e.count) }}</span></li>
              <li v-if="!data.errors.length" class="py-2 text-muted">{{ t('adm.an.noErrors') }}</li>
            </ul>
          </div>
        </div>
        <details class="card mt-4 p-4 text-sm">
          <summary class="cursor-pointer font-semibold">{{ t('adm.an.definitions') }}</summary>
          <ul class="mt-2 list-disc space-y-1 pl-5 text-muted"><li v-for="(d, i) in tm<string[]>('adm.an.defs')" :key="i">{{ d }}</li></ul>
        </details>
      </template>
    </template>

    <!-- LIVE -->
    <template v-else-if="tab === 'live'">
      <UiSkeletonList v-if="!live" :rows="5" />
      <template v-else>
        <div class="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="card p-3"><p class="text-xs text-muted">{{ t('adm.an.live.online') }}</p><p class="font-display text-2xl font-bold tabular-nums">{{ fmt(live.onlineEstimate) }}</p><p class="text-[0.6875rem] text-muted">{{ t('adm.an.live.onlineHint') }}</p></div>
          <div class="card p-3"><p class="text-xs text-muted">{{ t('adm.an.live.last') }}</p><p class="text-sm font-semibold">{{ when(live.lastReceivedAt) }}</p></div>
          <div class="card p-3"><p class="text-xs text-muted">{{ t('adm.an.live.delay') }}</p><p class="text-sm font-semibold">{{ live.ingestionDelaySeconds ? t('adm.an.live.delayV', { p50: live.ingestionDelaySeconds.p50, p95: live.ingestionDelaySeconds.p95 }) : t('adm.an.na') }}</p></div>
          <div class="card flex items-center justify-between gap-2 p-3">
            <p class="text-xs text-muted">{{ paused ? t('adm.an.live.paused') : t('adm.an.live.polling') }}</p>
            <button type="button" class="btn-secondary btn-sm" @click="paused = !paused"><component :is="paused ? Play : Pause" class="size-4" />{{ paused ? t('adm.an.live.resume') : t('adm.an.live.pause') }}</button>
          </div>
        </div>
        <div class="mb-3 flex flex-wrap items-center gap-3 text-sm">
          <select v-model="liveFilter.event" class="input w-auto py-1.5 text-sm"><option value="">{{ t('adm.an.live.allEvents') }}</option><option v-for="n in EVENT_NAMES" :key="n" :value="n">{{ ev(n) }}</option></select>
          <label class="flex items-center gap-2"><input v-model="liveFilter.meaningful" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.an.live.meaningful') }}</label>
          <label class="flex items-center gap-2"><input v-model="liveFilter.failures" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.an.live.failures') }}</label>
        </div>
        <UiEmptyState v-if="!live.items.length" :title="t('adm.an.noEvents')" />
        <ul v-else class="card divide-y divide-line">
          <li v-for="e in live.items" :key="e.id" class="p-3 text-sm">
            <button type="button" class="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left" :aria-expanded="openRow === e.id" @click="openRow = openRow === e.id ? null : e.id">
              <span class="w-28 shrink-0 text-xs tabular-nums text-muted">{{ when(e.at) }}</span>
              <span class="font-semibold" :class="e.outcome === 'failure' && 'text-danger'">{{ ev(e.event) }}</span>
              <span class="rounded-full bg-surface-2 px-2 py-0.5 text-xs">{{ feat(e.feature) }}</span>
              <span class="text-xs text-muted">{{ e.source === 'server' ? t('adm.an.server') : t('adm.an.client') }}</span>
              <span class="ml-auto font-mono text-xs text-muted">{{ e.actorRef ?? '—' }}</span>
            </button>
            <div v-if="openRow === e.id" class="mt-2 grid gap-2 rounded-2xl bg-surface-2 p-3 text-xs sm:grid-cols-2">
              <p>{{ t('adm.an.live.role') }}: {{ roleText(e.role) }}</p>
              <p>{{ t('adm.an.live.session') }}: <code>{{ e.sessionRef ?? '—' }}</code></p>
              <p>{{ t('adm.an.live.brand') }}: <code>{{ e.brandRef ?? '—' }}</code></p>
              <p>{{ t('adm.an.live.entity') }}: {{ e.entityType ?? '—' }} <code>{{ e.entityRef ?? '' }}</code></p>
              <pre class="col-span-full overflow-x-auto whitespace-pre-wrap">{{ JSON.stringify(e.properties, null, 2) }}</pre>
              <button v-if="canDetail && e.actorRef?.startsWith('u_')" type="button" class="btn-secondary btn-sm col-span-full justify-self-start" @click="openTimeline(e.actorRef)"><UserRound class="size-4" />{{ t('adm.an.openJourney') }}</button>
            </div>
          </li>
        </ul>
        <p class="mt-2 text-xs text-muted">{{ t('adm.an.live.cap') }}</p>
      </template>
    </template>

    <!-- USERS -->
    <template v-else-if="tab === 'users'">
      <form class="mb-3 flex gap-2" @submit.prevent="load">
        <div class="relative max-w-xs flex-1"><Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input v-model.trim="refSearch" class="input pl-9" :placeholder="t('adm.an.users.search')" maxlength="12"></div>
        <button type="submit" class="btn-secondary">{{ t('adm.an.users.find') }}</button>
      </form>
      <UiSkeletonList v-if="!users" :rows="5" />
      <div v-else class="card overflow-x-auto">
        <table class="w-full min-w-[760px] text-sm">
          <thead class="text-left text-xs text-muted"><tr>
            <th v-for="h in ['ref', 'role', 'signup', 'last', 'brands', 'meaningful', 'sessions', 'activation']" :key="h" class="p-3 font-semibold">{{ t(`adm.an.users.cols.${h}`) }}</th>
          </tr></thead>
          <tbody>
            <tr v-for="u in users.items" :key="u.ref" class="border-t border-line">
              <td class="p-3"><button v-if="canDetail" type="button" class="font-mono text-brand-600 hover:underline dark:text-brand-300" @click="openTimeline(u.ref)">{{ u.ref }}</button><span v-else class="font-mono">{{ u.ref }}</span></td>
              <td class="p-3">{{ roleText(u.role) }}</td>
              <td class="p-3 text-xs">{{ when(u.signedUpAt) }}</td>
              <td class="p-3 text-xs">{{ when(u.lastActivityAt) }}</td>
              <td class="p-3 tabular-nums">{{ fmt(u.brands) }}</td>
              <td class="p-3 tabular-nums">{{ fmt(u.meaningfulEvents) }}</td>
              <td class="p-3 tabular-nums">{{ fmt(u.sessions) }}</td>
              <td class="p-3 text-xs">{{ t(`adm.an.users.act.${u.activation}`) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!users.items.length" class="p-4 text-sm text-muted">{{ t('adm.an.users.none') }}</p>
        <div v-if="users.next_cursor" class="border-t border-line p-3 text-center"><button type="button" class="btn-secondary btn-sm" :disabled="loadingMore" @click="moreUsers">{{ t('adm.an.more') }}</button></div>
      </div>
      <p class="mt-2 text-xs text-muted">{{ canDetail ? t('adm.an.users.auditNote') : t('adm.an.users.noDetail') }}</p>
    </template>

    <!-- FUNNELS -->
    <template v-else-if="tab === 'funnels'">
      <div class="mb-3 flex flex-wrap gap-3">
        <select v-model="preset" class="input w-auto py-1.5 text-sm"><option v-for="p in ['brand_onboarding', 'acquisition', 'auto_post', 'campboard_brand', 'campboard_creator']" :key="p" :value="p">{{ t(`adm.an.funnel.presets.${p}`) }}</option></select>
        <select v-model.number="windowDays" class="input w-auto py-1.5 text-sm"><option v-for="w in [1, 3, 7, 14, 30]" :key="w" :value="w">{{ t('adm.an.funnel.window', { n: w }) }}</option></select>
      </div>
      <UiSkeletonList v-if="!data" :rows="4" />
      <div v-else class="card p-5">
        <AdminChartBars :rows="funnelRows(data.steps)" :max="data.cohortSize" />
        <div class="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span>{{ t('adm.an.funnel.overall') }}: <b>{{ pctText(data.overallConversion) }}</b> ({{ fmt(data.steps.at(-1)?.users) }} / {{ fmt(data.cohortSize) }})</span>
          <span class="text-muted">{{ t('adm.an.funnel.pending', { n: fmt(data.pending) }) }}</span>
        </div>
        <p v-if="data.derived" class="mt-2 text-sm">{{ t('adm.an.funnel.derived', { n: fmt(data.derived.users) }) }}</p>
        <p v-if="data.anonymousPartial" class="mt-2 text-xs text-warning">{{ t('adm.an.funnel.anonPartial') }}</p>
        <p class="mt-2 text-xs text-muted">{{ t('adm.an.funnel.howto') }}</p>
      </div>
    </template>

    <!-- RETENTION -->
    <template v-else-if="tab === 'retention'">
      <label class="mb-3 flex items-center gap-2 text-sm"><input v-model="activatedOnly" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.an.ret.activatedOnly') }}</label>
      <UiSkeletonList v-if="!data" :rows="4" />
      <template v-else>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div v-for="n in ['d1', 'd7', 'd14', 'd30']" :key="n" class="card p-4">
            <p class="text-xs text-muted">{{ t('adm.an.ret.day', { n: n.slice(1) }) }}</p>
            <p class="font-display text-2xl font-bold tabular-nums">{{ data.totals[n].status ? t('adm.an.pending') : pctText(data.totals[n].rate) }}</p>
            <p v-if="!data.totals[n].status" class="text-[0.6875rem] text-muted">{{ t('adm.an.kpi.cohort', { n: fmt(data.totals[n].retained), of: fmt(data.totals[n].eligible) }) }}</p>
          </div>
        </div>
        <div class="mt-3 grid gap-3 lg:grid-cols-2">
          <div class="card p-4"><AdminChartBars :title="t('adm.an.ret.weekly')" :max="100" :rows="data.weekly.map((w: Any) => ({ key: String(w.week), label: t('adm.an.ret.week', { n: w.week }), value: w.rate ?? 0, display: w.rate === null ? t('adm.an.pending') : `${w.rate}%`, note: w.eligible ? t('adm.an.kpi.cohort', { n: fmt(w.retained), of: fmt(w.eligible) }) : '' }))" /></div>
          <div class="card p-4 text-sm">
            <p class="font-semibold">{{ t('adm.an.ret.returning') }}</p>
            <p class="mt-1 font-display text-2xl font-bold tabular-nums">{{ fmt(data.returningUsers) }} <span class="text-sm font-normal text-muted">/ {{ fmt(data.activeUsers) }}</span></p>
            <p class="mt-1 text-xs text-muted">{{ t('adm.an.ret.returningHint') }}</p>
          </div>
        </div>
        <div class="card mt-3 overflow-x-auto">
          <table class="w-full min-w-[560px] text-sm tabular-nums">
            <thead class="text-left text-xs text-muted"><tr><th class="p-3">{{ t('adm.an.ret.cohort') }}</th><th class="p-3">{{ t('adm.an.ret.size') }}</th><th v-for="n in [1, 7, 14, 30]" :key="n" class="p-3">D{{ n }}</th></tr></thead>
            <tbody>
              <tr v-for="c in data.cohorts" :key="c.date" class="border-t border-line">
                <td class="p-3">{{ c.date }}</td><td class="p-3">{{ fmt(c.size) }}</td>
                <td v-for="n in ['d1', 'd7', 'd14', 'd30']" :key="n" class="p-3" :class="c[n].status && 'text-xs text-muted'">{{ c[n].status ? t(`adm.an.ret.${c[n].status}`) : `${pctText(c[n].rate)} (${c[n].retained})` }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="!data.cohorts.length" class="p-4 text-sm text-muted">{{ t('adm.an.ret.none') }}</p>
        </div>
        <p class="mt-2 text-xs text-muted">{{ t('adm.an.ret.howto') }}</p>
      </template>
    </template>

    <!-- FEATURES -->
    <template v-else-if="tab === 'features'">
      <UiSkeletonList v-if="!data" :rows="4" />
      <template v-else>
        <p class="mb-3 text-sm">{{ t('adm.an.feat.eligible', { n: fmt(data.eligibleActiveUsers) }) }}</p>
        <div class="card overflow-x-auto">
          <table class="w-full min-w-[720px] text-sm tabular-nums">
            <thead class="text-left text-xs text-muted"><tr><th v-for="h in ['feature', 'users', 'adoption', 'perUser', 'repeat', 'roles', 'last']" :key="h" class="p-3">{{ t(`adm.an.feat.cols.${h}`) }}</th></tr></thead>
            <tbody>
              <tr v-for="x in data.items" :key="x.feature" class="border-t border-line">
                <td class="p-3 font-semibold">{{ feat(x.feature) }}<span v-if="!x.instrumented" class="ml-1 text-xs font-normal text-muted">({{ t('adm.an.notInstrumented') }})</span></td>
                <td class="p-3">{{ fmt(x.users) }}</td><td class="p-3">{{ pctText(x.adoption) }}</td><td class="p-3">{{ x.actionsPerUser ?? t('adm.an.na') }}</td>
                <td class="p-3">{{ fmt(x.repeatUsers) }}</td>
                <td class="p-3 text-xs">{{ x.roles.map((r: Any) => `${roleText(r.role)} ${r.users}`).join(' · ') || '—' }}</td>
                <td class="p-3 text-xs">{{ when(x.lastAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-xs text-muted">{{ t('adm.an.feat.howto') }}</p>
      </template>
    </template>

    <!-- CAMPBOARD -->
    <template v-else-if="tab === 'campboard'">
      <UiSkeletonList v-if="!data" :rows="3" />
      <template v-else>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div v-for="k in ['publishedCampaigns', 'campaignsWithApplications', 'campaignsWithoutApplicants', 'applications', 'uniqueApplicants', 'activeCreatorProfiles']" :key="k" class="card p-4">
            <p class="text-xs text-muted">{{ t(`adm.an.cb.${k}`) }}</p><p class="font-display text-2xl font-bold tabular-nums">{{ fmt(data[k]) }}</p>
          </div>
          <div class="card p-4"><p class="text-xs text-muted">{{ t('adm.an.cb.timeToFirst') }}</p><p class="font-display text-2xl font-bold tabular-nums">{{ data.medianHoursToFirstApplication === null ? t('adm.an.na') : t('adm.an.dur.h', { n: data.medianHoursToFirstApplication }) }}</p></div>
        </div>
        <p class="mt-2 text-xs text-muted">{{ t('adm.an.cb.source') }}</p>
      </template>
    </template>

    <!-- HEALTH -->
    <template v-else-if="tab === 'health'">
      <UiSkeletonList v-if="!data" :rows="4" />
      <template v-else>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div class="card p-4 text-sm"><p class="text-xs text-muted">{{ t('adm.an.h.flags') }}</p><p v-for="(v, k) in data.flags" :key="k" class="mt-1">{{ t(`adm.an.h.flag.${k}`) }}: <b :class="v ? 'text-success' : 'text-muted'">{{ v ? t('adm.an.h.on') : t('adm.an.h.offShort') }}</b></p></div>
          <div class="card p-4 text-sm"><p class="text-xs text-muted">{{ t('adm.an.h.ingestion') }}</p><p class="mt-1">{{ t('adm.an.h.last24', { c: fmt(data.ingestion.last24h.client ?? 0), s: fmt(data.ingestion.last24h.server ?? 0) }) }}</p><p>{{ t('adm.an.live.last') }}: {{ when(data.ingestion.lastReceivedAt) }}</p><p>{{ t('adm.an.h.lag', { n: data.ingestion.clientLagP95Seconds ?? '—' }) }}</p></div>
          <div class="card p-4 text-sm"><p class="text-xs text-muted">{{ t('adm.an.h.queue') }}</p><p class="mt-1">{{ t('adm.an.h.queueV', { p: fmt(data.queue.pending ?? 0), q: fmt(data.queue.quarantined ?? 0), f: fmt(data.queue.failedReceipts) }) }}</p><p>{{ t('adm.an.h.rollup') }}: {{ when(data.aggregation.lastRollupAt) }}</p></div>
          <div class="card p-4 text-sm"><p class="text-xs text-muted">{{ t('adm.an.h.publish') }}</p><p class="mt-1 font-display text-2xl font-bold">{{ pctText(data.publishFailureRate.rate) }}</p><p class="text-xs text-muted">{{ t('adm.an.kpi.cohort', { n: fmt(data.publishFailureRate.failed), of: fmt(data.publishFailureRate.attempts) }) }}</p></div>
        </div>
        <div v-if="Object.keys(data.ingestion.rejectedSinceStart).length" class="card mt-3 p-4 text-sm">
          <p class="font-semibold">{{ t('adm.an.h.rejected') }}</p>
          <p class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs"><span v-for="(n, k) in data.ingestion.rejectedSinceStart" :key="k"><code>{{ k }}</code> {{ fmt(n as number) }}</span></p>
        </div>
        <div class="card mt-3 overflow-x-auto">
          <p class="p-4 pb-0 text-sm font-semibold">{{ t('adm.an.topErrors') }}</p>
          <table class="w-full min-w-[640px] text-sm"><thead class="text-left text-xs text-muted"><tr><th class="p-3">{{ t('adm.an.h.cols.event') }}</th><th class="p-3">{{ t('adm.an.h.cols.code') }}</th><th class="p-3">{{ t('adm.an.h.cols.where') }}</th><th class="p-3">{{ t('adm.an.h.cols.count') }}</th><th class="p-3">{{ t('adm.an.h.cols.users') }}</th><th class="p-3">{{ t('adm.an.h.cols.seen') }}</th></tr></thead>
            <tbody><tr v-for="e in data.errors" :key="`${e.event}${e.code}${e.operation}`" class="border-t border-line"><td class="p-3">{{ ev(e.event) }}</td><td class="p-3"><code class="text-xs">{{ e.code }}</code></td><td class="p-3 text-xs">{{ e.operation || feat(e.feature) }}</td><td class="p-3 tabular-nums">{{ fmt(e.count) }}</td><td class="p-3 tabular-nums">{{ fmt(e.users) }}</td><td class="p-3 text-xs">{{ when(e.firstAt) }} – {{ when(e.lastAt) }}</td></tr></tbody>
          </table>
          <p v-if="!data.errors.length" class="p-4 text-sm text-muted">{{ t('adm.an.noErrors') }}</p>
        </div>
        <details class="card mt-3 p-4">
          <summary class="cursor-pointer text-sm font-semibold">{{ t('adm.an.h.catalog') }}</summary>
          <div class="mt-2 overflow-x-auto"><table class="w-full min-w-[640px] text-xs"><thead class="text-left text-muted"><tr><th class="p-2">{{ t('adm.an.h.cols.event') }}</th><th class="p-2">{{ t('adm.an.h.cols.source') }}</th><th class="p-2">{{ t('adm.an.h.cols.feature') }}</th><th class="p-2">{{ t('adm.an.h.cols.status') }}</th><th class="p-2">{{ t('adm.an.h.cols.seen') }}</th><th class="p-2">{{ t('adm.an.h.cols.count') }}</th></tr></thead>
            <tbody><tr v-for="c in data.catalog" :key="c.event" class="border-t border-line"><td class="p-2 font-mono">{{ c.event }}</td><td class="p-2">{{ c.source }}</td><td class="p-2">{{ feat(c.feature) }}</td><td class="p-2" :title="c.note ?? ''">{{ c.instrumented ? t('adm.an.h.instrumented') : t('adm.an.notInstrumented') }}</td><td class="p-2">{{ when(c.lastSeenAt) }}</td><td class="p-2 tabular-nums">{{ fmt(c.total) }}</td></tr></tbody>
          </table></div>
        </details>
      </template>
    </template>

    <!-- one person's journey (audited) -->
    <SidePanel :open="!!timelineRef" size="lg" :title="t('adm.an.tl.title', { ref: timelineRef ?? '' })" :subtitle="t('adm.an.tl.subtitle')" :guard="false" @close="timelineRef = null; timeline = null">
      <UiSkeletonList v-if="!timeline" :rows="4" />
      <template v-else>
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div><dt class="text-xs text-muted">{{ t('adm.an.users.cols.role') }}</dt><dd>{{ roleText(timeline.user.role) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.an.users.cols.signup') }}</dt><dd>{{ when(timeline.user.signedUpAt) }} · {{ timeline.user.authMethod }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.an.tl.firstValue') }}</dt><dd>{{ when(timeline.user.firstValueAt) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.an.users.cols.brands') }}</dt><dd>{{ fmt(timeline.user.brands) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.an.tl.returnDays') }}</dt><dd>{{ fmt(timeline.user.returnDays) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.an.tl.failures') }}</dt><dd>{{ fmt(timeline.user.failures) }}</dd></div>
        </dl>
        <div v-if="timeline.features.length">
          <p class="text-sm font-semibold">{{ t('adm.an.tl.features') }}</p>
          <p class="mt-1 flex flex-wrap gap-2 text-xs"><span v-for="x in timeline.features" :key="x.feature" class="rounded-full bg-surface-2 px-2 py-1">{{ feat(x.feature) }} · {{ x.actions }}</span></p>
        </div>
        <div v-if="timeline.sessions.length">
          <p class="text-sm font-semibold">{{ t('adm.an.tl.sessions') }}</p>
          <ul class="mt-1 space-y-1 text-xs">
            <li v-for="s in timeline.sessions.slice(0, 8)" :key="s.ref" class="rounded-xl bg-surface-2 px-3 py-2">{{ when(s.startedAt) }} · {{ t('adm.an.tl.sessionLine', { d: dur(s.estimatedActiveSeconds), n: s.events, entry: s.entryRoute ?? '—', exit: s.exitRoute ?? '—' }) }}</li>
          </ul>
          <p class="mt-1 text-[0.6875rem] text-muted">{{ t('adm.an.tl.estimated') }}</p>
        </div>
        <div>
          <p class="text-sm font-semibold">{{ t('adm.an.tl.events') }}</p>
          <ol class="mt-1 divide-y divide-line text-sm">
            <li v-for="e in timeline.items" :key="e.id" class="flex items-center justify-between gap-2 py-1.5"><span :class="e.outcome === 'failure' && 'text-danger'">{{ ev(e.event) }} <span class="text-xs text-muted">· {{ feat(e.feature) }}</span></span><span class="shrink-0 text-xs text-muted">{{ when(e.at) }}</span></li>
          </ol>
          <button v-if="timeline.next_cursor" type="button" class="btn-secondary btn-sm mt-2" @click="openTimeline(timelineRef, timeline.next_cursor)">{{ t('adm.an.more') }}</button>
        </div>
      </template>
    </SidePanel>
  </div>
</template>
