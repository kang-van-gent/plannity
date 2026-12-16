<script setup lang="ts">
import { Archive, CalendarClock, ChevronLeft, ChevronRight, Eye, ImagePlus, LoaderCircle, Megaphone, Pencil, Pin, Plus, Search, Send, Trash2, Undo2, Video, X } from '@lucide/vue'
import type { AnnouncementMedia } from '~/composables/useAnnouncements'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

// Announcement board (spec §6). Drafts → publish now or schedule → archive. Every change carries the
// row version it was made against (409 STALE when someone else edited first) and an Idempotency-Key.
// Reach figures are counts and estimates; a read rate is shown only for a fixed list of users.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.ann.title') })
const admin = useAdmin()
const notify = useNotify()

type Status = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'ARCHIVED' | 'EXPIRED'
interface Notice {
  id: string; title: string; summary: string | null; body: string | null; media: AnnouncementMedia[]; category: string; priority: string; status: Status
  pinned: boolean; placements: string[]; ctaLabel: string | null; ctaUrl: string | null
  audienceType: 'ALL' | 'ROLES' | 'USERS'; audienceRoles: string[]; audienceUserIds: number[]; audienceUserCount: number
  requiresAck: boolean; version: number; rowVersion: number; scheduledAt: string | null; releasedAt: string | null; expiresAt: string | null
  audienceAtRelease: number | null; updatedAt: string; readers: number; acknowledgements: number
}
interface ListResult { items: Notice[]; page: number; hasMore: boolean; counts: Record<Status, number> }
interface Metrics {
  eligibleNow: number; eligibleAtRelease: number | null; viewers: number; readers: number; ctaClicks: number; dismissed: number
  acknowledgements: number; acknowledgementsCurrentVersion: number; readRate: { cohort: number; readers: number; rate: number } | null
  deliveries: Record<string, number>; version: number; as_of: string
}

const STATUSES: Status[] = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'EXPIRED']
const TONE: Record<Status, string> = { DRAFT: 'bg-surface-2 text-muted', SCHEDULED: 'bg-sky/15 text-sky-700 dark:text-sky', PUBLISHED: 'bg-success/15 text-success', ARCHIVED: 'bg-surface-2 text-muted', EXPIRED: 'bg-surface-2 text-muted' }
const CATEGORIES = ['feature', 'maintenance', 'service', 'tip', 'event', 'policy', 'general']
const PRIORITIES = ['normal', 'important', 'critical']
const ROLES = ['brand_owner', 'team_member', 'creator', 'none']

const status = ref<Status | ''>('')
const search = ref('')
const page = ref(1)
const data = ref<ListResult | null>(null)
const error = ref<ApiError | null>(null)
async function load() {
  error.value = null
  const q = new URLSearchParams({ page: String(page.value) })
  if (status.value) q.set('status', status.value)
  if (search.value.trim()) q.set('q', search.value.trim())
  try { data.value = await admin.call<ListResult>(`announcements?${q}`) } catch (e) { error.value = isApiError(e) ? e : toApiError(e) }
}
onMounted(load)
watch([status, page], () => { data.value = null; void load() })

const when = (iso: string | null) => (iso ? formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const fmt = (n: number | null | undefined) => (n === null || n === undefined ? '—' : formatNumber(n, locale.value))
const canWrite = computed(() => admin.can('platform.announcements.write'))
const canPublish = computed(() => admin.can('platform.announcements.publish'))
const canTargetUsers = computed(() => admin.can('platform.users.read'))
const unavailable = computed(() => error.value?.code === 'MODULE_UNAVAILABLE')

// ---- detail + metrics
const open = ref<Notice | null>(null)
const metrics = ref<Metrics | null>(null)
async function show(n: Notice) {
  open.value = n
  metrics.value = null
  if (n.status !== 'DRAFT') {
    try { metrics.value = await admin.call<Metrics>(`announcements/${n.id}/metrics`) } catch (e) { admin.explain(e) }
  }
}

// ---- composer
const toLocalInput = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
const blank = () => ({
  title: '', summary: '', body: '', category: 'general', priority: 'normal', pinned: false, requiresAck: false,
  banner: false, inbox: true, ctaLabel: '', ctaUrl: '', audienceType: 'ALL' as Notice['audienceType'], audienceRoles: [] as string[],
  audienceUserIds: '', expiresAt: '', materialRevision: false, media: [] as AnnouncementMedia[],
})
const form = reactive(blank())
const editing = ref<Notice | null>(null)
const composing = ref(false)
const fe = ref<Record<string, string>>({})
const saving = ref(false)
const preview = ref(false)
const initial = ref('')
const snapshot = () => JSON.stringify(form)
function compose(n?: Notice) {
  Object.assign(form, blank())
  if (n) Object.assign(form, {
    title: n.title, summary: n.summary ?? '', body: n.body ?? '', category: n.category, priority: n.priority, pinned: n.pinned, requiresAck: n.requiresAck,
    banner: n.placements.includes('banner'), inbox: n.placements.includes('inbox'), ctaLabel: n.ctaLabel ?? '', ctaUrl: n.ctaUrl ?? '',
    audienceType: n.audienceType, audienceRoles: [...n.audienceRoles], audienceUserIds: n.audienceUserIds.join(', '), expiresAt: toLocalInput(n.expiresAt), media: [...(n.media ?? [])],
  })
  editing.value = n ?? null
  fe.value = {}
  preview.value = false
  composing.value = true
  open.value = null
  initial.value = snapshot()
  void estimate()
}
const payload = () => ({
  title: form.title, summary: form.summary, body: form.body, category: form.category, priority: form.priority, pinned: form.pinned, requiresAck: form.requiresAck,
  placements: ['board', ...(form.banner ? ['banner'] : []), ...(form.inbox ? ['inbox'] : [])],
  ctaLabel: form.ctaLabel, ctaUrl: form.ctaUrl, expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
  media: form.media.map((m) => m.id),
  ...(editing.value?.status === 'PUBLISHED' ? {} : {
    audienceType: form.audienceType, audienceRoles: form.audienceRoles,
    audienceUserIds: form.audienceUserIds.split(/[\s,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  }),
})
const reach = ref<number | null>(null)
let estTimer: ReturnType<typeof setTimeout> | undefined
async function estimate() {
  if (!canWrite.value) return
  try { reach.value = (await admin.call<{ estimate: number }>('announcements/audience-preview', { method: 'POST', body: payload() })).estimate } catch { reach.value = null }
}
watch(() => [form.audienceType, form.audienceRoles.join(), form.audienceUserIds], () => { clearTimeout(estTimer); estTimer = setTimeout(estimate, 400) })

function failed(e: unknown) {
  if (isApiError(e) && Object.keys(e.fieldErrors ?? {}).length) { fe.value = e.fieldErrors as Record<string, string>; return }
  if (isApiError(e) && e.code === 'STALE') { notify.warning(t('adm.ann.stale')); void load(); return }
  admin.explain(e)
}
async function save(): Promise<Notice | null> {
  saving.value = true
  fe.value = {}
  try {
    const n = editing.value
      ? await admin.call<Notice>(`announcements/${editing.value.id}`, { method: 'PATCH', command: true, body: { ...payload(), expectedVersion: editing.value.rowVersion, ...(form.materialRevision ? { materialRevision: true } : {}) } })
      : await admin.call<Notice>('announcements', { method: 'POST', command: true, body: payload() })
    editing.value = n
    initial.value = snapshot()
    notify.success(t('adm.ann.saved'))
    void load()
    return n
  } catch (e) { failed(e); return null } finally { saving.value = false }
}
// ---- images & videos (uploaded first, attached on save in the order shown)
const MEDIA_MAX = 10
const IMG_MB = 10
const VID_MB = 100
const MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm'
const mediaBase = String(useRuntimeConfig().public.mediaBaseUrl || '').replace(/\/$/, '')
const mediaSrc = (u: string | null) => (u && u.startsWith('/') ? `${mediaBase}${u}` : u ?? '')
const uploading = ref(0)
const fileInput = ref<HTMLInputElement | null>(null)
async function addMedia(ev: Event) {
  const input = ev.target as HTMLInputElement
  const picked = [...(input.files ?? [])]
  input.value = ''
  const room = MEDIA_MAX - form.media.length
  if (picked.length > room) notify.warning(t('adm.ann.fe.too_many'))
  const ok = picked.slice(0, Math.max(0, room)).filter((f) => {
    const video = f.type.startsWith('video/')
    if (!video && !f.type.startsWith('image/')) { notify.warning(t('adm.ann.f.badType', { name: f.name })); return false }
    if (f.size > (video ? VID_MB : IMG_MB) * 1048576) { notify.warning(t('adm.ann.f.tooBig', { name: f.name })); return false }
    return true
  })
  // One request per file: a large video doesn't hold up the images, and progress is visible.
  for (const f of ok) {
    uploading.value += 1
    try {
      const fd = new FormData()
      fd.append('files', f, f.name)
      const r = await admin.call<{ items: AnnouncementMedia[] }>('announcements/media', { method: 'POST', body: fd })
      form.media.push(...r.items)
    } catch (e) { admin.explain(e) } finally { uploading.value -= 1 }
  }
}
function moveMedia(i: number, d: -1 | 1) {
  const j = i + d
  if (j < 0 || j >= form.media.length) return
  const [m] = form.media.splice(i, 1)
  form.media.splice(j, 0, m!)
}
const fieldMsg = (k: string) => (fe.value[k] ? t(`adm.ann.fe.${fe.value[k]}`) : '')

// ---- lifecycle
const scheduleAt = ref('')
async function publish(n: Notice, at?: string) {
  const ok = await notify.confirm({
    title: at ? t('adm.ann.confirm.schedule') : t('adm.ann.confirm.publish'),
    message: t('adm.ann.confirm.publishBody', { n: fmt(reach.value ?? metrics.value?.eligibleNow ?? null) }),
    confirmLabel: at ? t('adm.ann.schedule') : t('adm.ann.publishNow'),
  })
  if (!ok) return
  try {
    const r = await admin.call<Notice>(`announcements/${n.id}/publish`, { method: 'POST', command: true, body: { expectedVersion: n.rowVersion, ...(at ? { at: new Date(at).toISOString() } : {}) } })
    notify.success(r.status === 'SCHEDULED' ? t('adm.ann.scheduled', { t: when(r.scheduledAt) }) : t('adm.ann.published'))
    composing.value = false
    void load()
    void show(r)
  } catch (e) { failed(e) }
}
async function saveAndPublish(at?: string) {
  const dirty = snapshot() !== initial.value || !editing.value
  const n = dirty ? await save() : editing.value
  if (n) await publish(n, at)
}
async function act(n: Notice, action: 'cancel' | 'archive' | 'delete') {
  const ok = await notify.confirm({ title: t(`adm.ann.confirm.${action}`), message: t(`adm.ann.confirm.${action}Body`), tone: action === 'delete' ? 'danger' : 'warning', confirmLabel: t(`adm.ann.${action}`) })
  if (!ok) return
  try {
    const r = await admin.call<Notice | { deleted: true }>(`announcements/${n.id}/${action}`, { method: 'POST', command: true, body: { expectedVersion: n.rowVersion } })
    notify.success(t(`adm.ann.done.${action}`))
    open.value = 'deleted' in r ? null : r
    void load()
  } catch (e) { failed(e) }
}
const audienceText = (n: Notice) => (n.audienceType === 'ALL' ? t('adm.ann.aud.ALL') : n.audienceType === 'USERS' ? t('adm.ann.aud.usersN', { n: n.audienceUserCount }) : n.audienceRoles.map((r) => t(`adm.an.role.${r}`)).join(', '))
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.ann.title')" :subtitle="t('adm.ann.subtitle')">
      <button v-if="canWrite && !unavailable" type="button" class="btn-primary" @click="compose()"><Plus class="size-4" />{{ t('adm.ann.new') }}</button>
    </UiPageHeader>

    <UiEmptyState v-if="unavailable" :icon="Megaphone" :title="t('adm.ann.off')" :message="error?.message" />
    <template v-else>
      <div class="mb-3 flex flex-wrap items-center gap-2">
        <div class="h-scroll" role="tablist">
          <button type="button" class="chip-toggle" :aria-pressed="status === ''" @click="status = ''; page = 1">{{ t('adm.ann.all') }}</button>
          <button v-for="s in STATUSES" :key="s" type="button" class="chip-toggle" :aria-pressed="status === s" @click="status = s; page = 1">{{ t(`adm.ann.status.${s}`) }} <span v-if="data?.counts?.[s]" class="tabular-nums opacity-70">{{ data.counts[s] }}</span></button>
        </div>
        <form class="relative ml-auto w-full max-w-xs" @submit.prevent="page = 1; load()">
          <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input v-model="search" class="input pl-9" :placeholder="t('adm.ann.search')" maxlength="80">
        </form>
      </div>

      <UiErrorState v-if="error" :error="error" @retry="load" />
      <UiSkeletonList v-else-if="!data" :rows="4" />
      <UiEmptyState v-else-if="!data.items.length" :icon="Megaphone" :title="t('adm.ann.empty')" :message="canWrite ? t('adm.ann.emptyHint') : undefined" />
      <ul v-else class="card divide-y divide-line">
        <li v-for="n in data.items" :key="n.id">
          <button type="button" class="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-4 text-left hover:bg-surface-2/60" @click="show(n)">
            <span class="rounded-full px-2 py-0.5 text-xs font-semibold" :class="TONE[n.status]">{{ t(`adm.ann.status.${n.status}`) }}</span>
            <Pin v-if="n.pinned" class="size-3.5 text-muted" :aria-label="t('adm.ann.f.pinned')" />
            <span class="min-w-0 flex-1 truncate font-semibold">{{ n.title }}</span>
            <span class="text-xs text-muted">{{ t(`adm.ann.cat.${n.category}`) }}<template v-if="n.priority !== 'normal'"> · {{ t(`adm.ann.prio.${n.priority}`) }}</template></span>
            <span class="w-full text-xs text-muted sm:w-auto">
              {{ n.status === 'SCHEDULED' ? t('adm.ann.at', { t: when(n.scheduledAt) }) : n.releasedAt ? when(n.releasedAt) : t('adm.ann.edited', { t: when(n.updatedAt) }) }}
              <template v-if="n.status !== 'DRAFT'"> · {{ t('adm.ann.readersN', { n: fmt(n.readers) }) }}</template>
            </span>
          </button>
        </li>
      </ul>
      <div v-if="data && (page > 1 || data.hasMore)" class="mt-3 flex justify-center gap-2">
        <button type="button" class="btn-secondary btn-sm" :disabled="page <= 1" @click="page -= 1">{{ t('adm.ann.prev') }}</button>
        <button type="button" class="btn-secondary btn-sm" :disabled="!data.hasMore" @click="page += 1">{{ t('adm.ann.next') }}</button>
      </div>
    </template>

    <!-- detail -->
    <SidePanel :open="!!open" size="lg" :title="open?.title ?? ''" :subtitle="open ? `${t(`adm.ann.status.${open.status}`)} · ${t(`adm.ann.cat.${open.category}`)}` : ''" :guard="false" @close="open = null">
      <template v-if="open">
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div><dt class="text-xs text-muted">{{ t('adm.ann.f.audience') }}</dt><dd>{{ audienceText(open) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.ann.f.placements') }}</dt><dd>{{ open.placements.map((p) => t(`adm.ann.place.${p}`)).join(', ') }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.ann.f.priority') }}</dt><dd>{{ t(`adm.ann.prio.${open.priority}`) }}<template v-if="open.requiresAck"> · {{ t('adm.ann.f.requiresAck') }}</template></dd></div>
          <div><dt class="text-xs text-muted">{{ open.status === 'SCHEDULED' ? t('adm.ann.f.scheduledAt') : t('adm.ann.f.releasedAt') }}</dt><dd>{{ when(open.status === 'SCHEDULED' ? open.scheduledAt : open.releasedAt) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.ann.f.expiresAt') }}</dt><dd>{{ when(open.expiresAt) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('adm.ann.f.version') }}</dt><dd>v{{ open.version }}</dd></div>
        </dl>

        <div v-if="metrics" class="rounded-2xl bg-surface-2 p-4">
          <p class="text-sm font-semibold">{{ t('adm.ann.m.title') }}</p>
          <div class="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div><p class="text-xs text-muted">{{ t('adm.ann.m.eligible') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ fmt(metrics.eligibleAtRelease ?? metrics.eligibleNow) }}</p><p class="text-[0.6875rem] text-muted">{{ metrics.eligibleAtRelease !== null ? t('adm.ann.m.atRelease', { n: fmt(metrics.eligibleNow) }) : t('adm.ann.m.estimate') }}</p></div>
            <div><p class="text-xs text-muted">{{ t('adm.ann.m.readers') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ fmt(metrics.readers) }}</p><p v-if="metrics.readRate" class="text-[0.6875rem] text-muted">{{ t('adm.ann.m.readRate', { r: metrics.readRate.rate, n: metrics.readRate.readers, of: metrics.readRate.cohort }) }}</p></div>
            <div><p class="text-xs text-muted">{{ t('adm.ann.m.viewers') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ fmt(metrics.viewers) }}</p><p class="text-[0.6875rem] text-muted">{{ t('adm.ann.m.viewersNote') }}</p></div>
            <div><p class="text-xs text-muted">{{ t('adm.ann.m.cta') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ fmt(metrics.ctaClicks) }}</p></div>
            <div><p class="text-xs text-muted">{{ t('adm.ann.m.dismissed') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ fmt(metrics.dismissed) }}</p></div>
            <div v-if="open.requiresAck"><p class="text-xs text-muted">{{ t('adm.ann.m.acks') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ fmt(metrics.acknowledgementsCurrentVersion) }}</p><p class="text-[0.6875rem] text-muted">{{ t('adm.ann.m.acksAll', { n: fmt(metrics.acknowledgements), v: metrics.version }) }}</p></div>
          </div>
          <p v-if="Object.keys(metrics.deliveries).length" class="mt-3 text-xs text-muted">{{ t('adm.ann.m.inbox') }}: <span v-for="(n, k) in metrics.deliveries" :key="k" class="mr-2">{{ t(`adm.ann.m.del.${k}`) }} {{ fmt(n) }}</span></p>
          <p class="mt-2 text-[0.6875rem] text-muted">{{ t('adm.ann.m.howto') }}</p>
        </div>

        <div class="card p-4">
          <p v-if="open.summary" class="mb-3 text-sm text-muted">{{ open.summary }}</p>
          <NewsMediaGallery :items="open.media" class="mb-3" />
          <UiMarkdown :source="open.body" />
          <p v-if="open.ctaUrl" class="mt-3 text-sm"><span class="btn-secondary btn-sm pointer-events-none">{{ open.ctaLabel }}</span> <code class="ml-2 text-xs text-muted">{{ open.ctaUrl }}</code></p>
        </div>
      </template>
      <template v-if="open" #footer>
        <div class="flex flex-wrap gap-2">
          <button v-if="canWrite && !['ARCHIVED', 'EXPIRED'].includes(open.status)" type="button" class="btn-secondary" @click="compose(open)"><Pencil class="size-4" />{{ t('adm.ann.edit') }}</button>
          <button v-if="canPublish && open.status === 'DRAFT'" type="button" class="btn-primary" @click="publish(open)"><Send class="size-4" />{{ t('adm.ann.publishNow') }}</button>
          <button v-if="canPublish && open.status === 'SCHEDULED'" type="button" class="btn-secondary" @click="act(open, 'cancel')"><Undo2 class="size-4" />{{ t('adm.ann.cancel') }}</button>
          <button v-if="canPublish && ['PUBLISHED', 'EXPIRED'].includes(open.status)" type="button" class="btn-secondary" @click="act(open, 'archive')"><Archive class="size-4" />{{ t('adm.ann.archive') }}</button>
          <button v-if="canWrite && open.status === 'DRAFT'" type="button" class="btn-ghost text-danger" @click="act(open, 'delete')"><Trash2 class="size-4" />{{ t('adm.ann.delete') }}</button>
        </div>
      </template>
    </SidePanel>

    <!-- composer -->
    <SidePanel :open="composing" size="lg" :title="editing ? t('adm.ann.editTitle') : t('adm.ann.newTitle')" :subtitle="editing?.status === 'PUBLISHED' ? t('adm.ann.liveEditNote') : t('adm.ann.composerHint')" :dirty="snapshot() !== initial" @close="composing = false">
      <form id="ann-form" class="space-y-4" @submit.prevent="save">
        <div>
          <label class="label" for="ann-title">{{ t('adm.ann.f.title') }}</label>
          <input id="ann-title" v-model="form.title" class="input" maxlength="140" required :aria-invalid="!!fe.title">
          <p v-if="fe.title" class="field-error">{{ fieldMsg('title') }}</p>
        </div>
        <div>
          <label class="label" for="ann-summary">{{ t('adm.ann.f.summary') }}</label>
          <input id="ann-summary" v-model="form.summary" class="input" maxlength="300">
          <p class="mt-1 text-xs text-muted">{{ t('adm.ann.f.summaryHint') }}</p>
        </div>
        <div>
          <div class="flex items-center justify-between">
            <label class="label" for="ann-body">{{ t('adm.ann.f.body') }}</label>
            <button type="button" class="btn-ghost btn-sm" @click="preview = !preview"><Eye class="size-4" />{{ preview ? t('adm.ann.write') : t('adm.ann.preview') }}</button>
          </div>
          <div v-if="preview" class="card min-h-40 space-y-3 p-4"><NewsMediaGallery :items="form.media" /><UiMarkdown :source="form.body" /></div>
          <textarea v-else id="ann-body" v-model="form.body" class="input min-h-40 font-mono text-sm" maxlength="10000" :aria-invalid="!!fe.body" />
          <p v-if="fe.body" class="field-error">{{ fieldMsg('body') }}</p>
          <p class="mt-1 text-xs text-muted">{{ t('adm.ann.f.bodyHint') }}</p>
        </div>
        <div>
          <p class="label">{{ t('adm.ann.f.media') }}</p>
          <ul v-if="form.media.length" class="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <li v-for="(m, i) in form.media" :key="m.id" class="group relative overflow-hidden rounded-2xl border border-line bg-surface-2">
              <video v-if="m.kind === 'video'" :src="mediaSrc(m.url)" preload="metadata" muted playsinline class="aspect-video w-full bg-black object-contain" />
              <img v-else :src="mediaSrc(m.thumbnailUrl || m.url)" :alt="m.name" class="aspect-video w-full object-cover">
              <span v-if="m.kind === 'video'" class="absolute left-2 top-2 rounded-full bg-black/60 p-1 text-white"><Video class="size-3.5" /></span>
              <div class="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/60 to-transparent p-1.5">
                <div class="flex gap-1">
                  <button type="button" class="rounded-full bg-white/90 p-1 text-fg disabled:opacity-40" :disabled="i === 0" :aria-label="t('adm.ann.f.moveLeft')" @click="moveMedia(i, -1)"><ChevronLeft class="size-3.5" /></button>
                  <button type="button" class="rounded-full bg-white/90 p-1 text-fg disabled:opacity-40" :disabled="i === form.media.length - 1" :aria-label="t('adm.ann.f.moveRight')" @click="moveMedia(i, 1)"><ChevronRight class="size-3.5" /></button>
                </div>
                <button type="button" class="rounded-full bg-white/90 p-1 text-danger" :aria-label="t('adm.ann.f.removeMedia')" @click="form.media.splice(i, 1)"><X class="size-3.5" /></button>
              </div>
            </li>
          </ul>
          <input ref="fileInput" type="file" multiple :accept="MEDIA_ACCEPT" class="sr-only" @change="addMedia">
          <button type="button" class="btn-secondary btn-sm" :disabled="form.media.length >= MEDIA_MAX || uploading > 0" @click="fileInput?.click()">
            <LoaderCircle v-if="uploading" class="size-4 animate-spin" /><ImagePlus v-else class="size-4" />{{ uploading ? t('adm.ann.f.uploading') : t('adm.ann.f.addMedia') }}
          </button>
          <p v-if="fe.media" class="field-error">{{ fieldMsg('media') }}</p>
          <p class="mt-1 text-xs text-muted">{{ t('adm.ann.f.mediaHint', { n: MEDIA_MAX, img: IMG_MB, vid: VID_MB }) }}</p>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="label">{{ t('adm.ann.f.category') }}
            <select v-model="form.category" class="input mt-1"><option v-for="c in CATEGORIES" :key="c" :value="c">{{ t(`adm.ann.cat.${c}`) }}</option></select>
          </label>
          <label class="label">{{ t('adm.ann.f.priority') }}
            <select v-model="form.priority" class="input mt-1"><option v-for="p in PRIORITIES" :key="p" :value="p">{{ t(`adm.ann.prio.${p}`) }}</option></select>
          </label>
        </div>
        <fieldset class="space-y-2">
          <legend class="label">{{ t('adm.ann.f.placements') }}</legend>
          <p class="text-xs text-muted">{{ t('adm.ann.place.boardAlways') }}</p>
          <label class="flex items-center gap-2 text-sm"><input v-model="form.inbox" type="checkbox" class="size-4 accent-brand-500" :disabled="editing?.status === 'PUBLISHED'">{{ t('adm.ann.place.inboxHint') }}</label>
          <label class="flex items-center gap-2 text-sm"><input v-model="form.banner" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.ann.place.bannerHint') }}</label>
          <label class="flex items-center gap-2 text-sm"><input v-model="form.pinned" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.ann.f.pinnedHint') }}</label>
          <label class="flex items-center gap-2 text-sm"><input v-model="form.requiresAck" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.ann.f.requiresAckHint') }}</label>
          <label v-if="editing?.status === 'PUBLISHED' && form.requiresAck" class="flex items-center gap-2 text-sm"><input v-model="form.materialRevision" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.ann.f.materialRevision') }}</label>
        </fieldset>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label class="label" for="ann-cta-l">{{ t('adm.ann.f.ctaLabel') }}</label>
            <input id="ann-cta-l" v-model="form.ctaLabel" class="input" maxlength="40" :aria-invalid="!!fe.ctaLabel">
            <p v-if="fe.ctaLabel" class="field-error">{{ fieldMsg('ctaLabel') }}</p>
          </div>
          <div>
            <label class="label" for="ann-cta-u">{{ t('adm.ann.f.ctaUrl') }}</label>
            <input id="ann-cta-u" v-model="form.ctaUrl" class="input" placeholder="/app/... · https://..." :aria-invalid="!!fe.ctaUrl">
            <p v-if="fe.ctaUrl" class="field-error">{{ fieldMsg('ctaUrl') }}</p>
          </div>
        </div>
        <fieldset class="space-y-2" :disabled="editing?.status === 'PUBLISHED'">
          <legend class="label">{{ t('adm.ann.f.audience') }}</legend>
          <div class="flex flex-wrap gap-2">
            <button v-for="a in (canTargetUsers ? ['ALL', 'ROLES', 'USERS'] : ['ALL', 'ROLES'])" :key="a" type="button" class="chip-toggle" :aria-pressed="form.audienceType === a" @click="form.audienceType = a as Notice['audienceType']">{{ t(`adm.ann.aud.${a}`) }}</button>
          </div>
          <div v-if="form.audienceType === 'ROLES'" class="flex flex-wrap gap-3">
            <label v-for="r in ROLES" :key="r" class="flex items-center gap-2 text-sm"><input v-model="form.audienceRoles" type="checkbox" :value="r" class="size-4 accent-brand-500">{{ t(`adm.an.role.${r}`) }}</label>
          </div>
          <p v-if="fe.audienceRoles" class="field-error">{{ fieldMsg('audienceRoles') }}</p>
          <div v-if="form.audienceType === 'USERS'">
            <textarea v-model="form.audienceUserIds" class="input min-h-20 font-mono text-sm" :placeholder="t('adm.ann.f.userIdsHint')" />
            <p v-if="fe.audienceUserIds" class="field-error">{{ fieldMsg('audienceUserIds') }}</p>
          </div>
          <p class="text-xs text-muted">{{ editing?.status === 'PUBLISHED' ? t('adm.ann.aud.locked') : reach === null ? '' : t('adm.ann.aud.estimate', { n: fmt(reach) }) }}</p>
        </fieldset>
        <div class="grid gap-3 sm:grid-cols-2">
          <div>
            <label class="label" for="ann-exp">{{ t('adm.ann.f.expiresAt') }}</label>
            <input id="ann-exp" v-model="form.expiresAt" type="datetime-local" class="input" :aria-invalid="!!fe.expiresAt">
            <p v-if="fe.expiresAt" class="field-error">{{ fieldMsg('expiresAt') }}</p>
          </div>
          <div v-if="canPublish && (!editing || ['DRAFT', 'SCHEDULED'].includes(editing.status))">
            <label class="label" for="ann-at">{{ t('adm.ann.f.scheduleAt') }}</label>
            <input id="ann-at" v-model="scheduleAt" type="datetime-local" class="input">
          </div>
        </div>
      </form>
      <template #footer>
        <div class="flex flex-wrap gap-2">
          <button type="submit" form="ann-form" class="btn-secondary" :disabled="saving || uploading > 0">{{ editing ? t('adm.ann.save') : t('adm.ann.saveDraft') }}</button>
          <template v-if="canPublish && (!editing || ['DRAFT', 'SCHEDULED'].includes(editing.status))">
            <button v-if="scheduleAt" type="button" class="btn-primary" :disabled="saving || uploading > 0" @click="saveAndPublish(scheduleAt)"><CalendarClock class="size-4" />{{ t('adm.ann.schedule') }}</button>
            <button v-else type="button" class="btn-primary" :disabled="saving || uploading > 0" @click="saveAndPublish()"><Send class="size-4" />{{ t('adm.ann.publishNow') }}</button>
          </template>
        </div>
      </template>
    </SidePanel>
  </div>
</template>
