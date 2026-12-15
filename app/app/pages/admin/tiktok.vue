<script setup lang="ts">
import { Check, Copy, ExternalLink, Info, MessageSquareText, Trash2, X } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

// TikTok sandbox access (staff). While Plannity's TikTok app is in Sandbox, only TikTok accounts
// added as target users in the TikTok developer portal can sign in. Brands send their username;
// staff add it in the portal by hand, then mark it here, which notifies the brand and unlocks Connect.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.tiktok.title') })
const admin = useAdmin()
const notify = useNotify()

type Status = 'PENDING' | 'ADDED' | 'REJECTED' | 'CANCELLED' | 'REMOVED'
interface Person { id: string; name: string | null; email: string }
interface Item {
  id: string; status: Status; username: string; note: string | null; staffNote: string | null
  brand: { id: string; name: string; color: string | null }; requestedBy: Person | null; decidedBy: Person | null
  createdAt: string; decidedAt: string | null; version: number
}
interface ListResult { sandbox: boolean; counts: Record<Status, number>; items: Item[] }

const STATUSES: Status[] = ['PENDING', 'ADDED', 'REJECTED', 'REMOVED', 'CANCELLED']
const TONE: Record<Status, string> = { PENDING: 'sun', ADDED: 'success', REJECTED: 'danger', CANCELLED: 'muted', REMOVED: 'muted' }
const status = ref<Status>('PENDING')
const data = ref<ListResult | null>(null)
const error = ref<ApiError | null>(null)
async function load() {
  error.value = null
  try { data.value = await admin.call<ListResult>(`tiktok-access?status=${status.value}`) } catch (e) { error.value = isApiError(e) ? e : toApiError(e) }
}
onMounted(load)
watch(status, () => { data.value = null; load() })

const when = (iso: string | null) => formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const who = (p: Person | null) => (p ? p.name || p.email : '—')
async function copy(u: string) {
  try { await navigator.clipboard.writeText(u); notify.success(t('adm.tiktok.copied', { username: u })) } catch { /* clipboard blocked: the name is on screen */ }
}

// ---- decide ---------------------------------------------------------------------
type Action = 'add' | 'reject' | 'remove'
const acting = ref<{ item: Item; action: Action } | null>(null)
const note = ref('')
const noteErr = ref('')
const busy = ref(false)
function act(item: Item, action: Action) { acting.value = { item, action }; note.value = ''; noteErr.value = '' }
async function confirmAct() {
  if (!acting.value) return
  const { item, action } = acting.value
  if (action === 'reject' && !note.value.trim()) { noteErr.value = t('adm.tiktok.noteRequired'); return }
  busy.value = true
  try {
    await admin.call(`tiktok-access/${item.id}/decide`, { method: 'POST', command: true, body: { action, note: note.value.trim(), expectedVersion: item.version } })
    notify.success(t(`adm.tiktok.done.${action}`))
    acting.value = null
    await load()
  } catch (e) {
    if (isApiError(e) && (e.code === 'STALE' || e.code === 'INVALID_TRANSITION')) { acting.value = null; await load() }
    admin.explain(e)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="w-full max-w-5xl">
    <UiPageHeader :title="t('adm.tiktok.title')" :subtitle="t('adm.tiktok.subtitle')" />

    <div v-if="data" class="mb-4 space-y-2">
      <p class="flex gap-2 rounded-2xl p-3 text-sm" :class="data.sandbox ? 'bg-sun/15' : 'bg-surface-2 text-muted'"><Info class="mt-0.5 size-4 shrink-0" />{{ data.sandbox ? t('adm.tiktok.sandboxOn') : t('adm.tiktok.sandboxOff') }}</p>
      <p class="flex gap-2 rounded-2xl bg-sky/10 p-3 text-sm leading-relaxed"><Info class="mt-0.5 size-4 shrink-0 text-sky" />{{ t('adm.tiktok.howTo') }}</p>
    </div>

    <div class="h-scroll mb-4">
      <button v-for="s in STATUSES" :key="s" type="button" class="chip-toggle" :aria-pressed="status === s" @click="status = s">
        {{ t(`adm.tiktok.status.${s}`) }}<span v-if="data" class="tabular-nums opacity-80"> · {{ data.counts[s] }}</span>
      </button>
    </div>

    <UiErrorState v-if="error" :error="error" @retry="load" />
    <UiSkeletonList v-else-if="!data" :rows="3" />
    <UiEmptyState v-else-if="!data.items.length" :title="t('adm.tiktok.empty')" />
    <ul v-else class="space-y-3">
      <li v-for="x in data.items" :key="x.id" v-anim class="card p-4 sm:p-5">
        <div class="flex flex-wrap items-start gap-3">
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2">
              <span class="font-mono text-lg font-bold">@{{ x.username }}</span>
              <button type="button" class="btn-ghost btn-icon" :aria-label="t('adm.tiktok.copy')" v-tip="t('adm.tiktok.copy')" @click="copy(x.username)"><Copy class="size-4" /></button>
              <a :href="`https://www.tiktok.com/@${encodeURIComponent(x.username)}`" target="_blank" rel="noopener noreferrer nofollow" class="btn-ghost btn-icon" :aria-label="t('adm.tiktok.open')" v-tip="t('adm.tiktok.open')"><ExternalLink class="size-4" /></a>
            </p>
            <p class="mt-1 flex flex-wrap items-center gap-x-2 text-sm">
              <span class="inline-flex items-center gap-1.5 font-semibold"><span class="size-2.5 rounded-full" :style="{ background: x.brand.color || '#6C4CF5' }" />{{ x.brand.name }}</span>
              <span class="text-muted">· {{ t('adm.tiktok.by', { name: who(x.requestedBy) }) }}</span>
              <span v-if="x.requestedBy?.email && x.requestedBy.name && x.requestedBy.name !== x.requestedBy.email" class="text-muted">({{ x.requestedBy.email }})</span>
            </p>
            <p class="mt-0.5 text-xs text-muted">{{ t('adm.tiktok.at', { date: when(x.createdAt) }) }}<template v-if="x.decidedAt"> · {{ t('adm.tiktok.decided', { status: t(`adm.tiktok.status.${x.status}`), name: who(x.decidedBy), date: when(x.decidedAt) }) }}</template></p>
          </div>
          <CbBadge :tone="TONE[x.status]" :label="t(`adm.tiktok.status.${x.status}`)" />
        </div>
        <p v-if="x.note" class="mt-3 rounded-2xl bg-surface-2 p-3 text-sm"><span class="flex items-center gap-1 text-xs font-semibold text-muted"><MessageSquareText class="size-3.5" />{{ t('adm.tiktok.customerNote') }}</span><span class="mt-1 block whitespace-pre-line break-words">{{ x.note }}</span></p>
        <p v-if="x.staffNote" class="mt-2 text-sm"><span class="text-muted">{{ t('adm.tiktok.staffNote') }}:</span> {{ x.staffNote }}</p>
        <div v-if="x.status === 'PENDING' || x.status === 'ADDED'" class="mt-4 flex flex-wrap gap-2">
          <template v-if="x.status === 'PENDING'">
            <button type="button" class="btn-primary btn-sm" @click="act(x, 'add')"><Check class="size-4" />{{ t('adm.tiktok.markAdded') }}</button>
            <button type="button" class="btn-ghost btn-sm text-danger" @click="act(x, 'reject')"><X class="size-4" />{{ t('adm.tiktok.reject') }}</button>
          </template>
          <button v-else type="button" class="btn-secondary btn-sm" @click="act(x, 'remove')"><Trash2 class="size-4" />{{ t('adm.tiktok.remove') }}</button>
        </div>
      </li>
    </ul>

    <SidePanel :open="!!acting" size="sm" :title="acting ? t(`adm.tiktok.panel.${acting.action}`, { username: acting.item.username }) : ''" :subtitle="acting?.item.brand.name" :guard="false" @close="acting = null">
      <template v-if="acting">
        <p class="rounded-2xl bg-surface-2 p-3 text-sm leading-relaxed">{{ t(`adm.tiktok.panelBody.${acting.action}`) }}</p>
        <div>
          <label class="label" for="tt-staff-note">{{ t('adm.tiktok.note') }}<span v-if="acting.action !== 'reject'" class="ml-1 text-xs font-normal text-muted">({{ t('cb.common.optional') }})</span></label>
          <textarea id="tt-staff-note" v-model="note" class="input" rows="3" maxlength="500" :placeholder="t('adm.tiktok.notePh')" :aria-invalid="!!noteErr" />
          <p v-if="noteErr" class="field-error" role="alert">{{ noteErr }}</p>
        </div>
      </template>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" :class="acting?.action === 'reject' ? 'btn-danger' : 'btn-primary'" :disabled="busy" @click="confirmAct">{{ acting ? t(`adm.tiktok.${acting.action === 'add' ? 'markAdded' : acting.action}`) : '' }}</button>
      </template>
    </SidePanel>
  </div>
</template>
