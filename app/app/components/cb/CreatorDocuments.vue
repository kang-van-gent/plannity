<script setup lang="ts">
import { Check, Download, ExternalLink, FileText, FolderLock, History, Image as ImageIcon, Plus, Trash2, Upload } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { CreatorDocKind, MyDocs, ReceivedDocRequest } from '~/types/campboard'

// The creator's private documents and the requests brands sent for them (creator profile page).
// Nothing here is visible to a brand until the creator approves a request with chosen files.
const { t, locale } = useLocale()
const notify = useNotify()
const docs = useCreatorDocs()

const q = useQuery<MyDocs>(() => docs.mine())
const d = computed(() => q.data.value ?? null)
const pending = computed(() => d.value?.requests.filter((r) => r.status === 'PENDING') ?? [])
const others = computed(() => d.value?.requests.filter((r) => r.status !== 'PENDING') ?? [])
const nameOf = (id: string) => {
  const x = d.value?.documents.find((doc) => doc.id === id)
  return x ? (x.label || t(`cb.docs.kinds.${x.kind}`)) : null
}
const kindsText = (kinds: CreatorDocKind[]) => kinds.map((k) => t(`cb.docs.kinds.${k}`)).join(', ')
const isImage = (mime: string) => mime.startsWith('image/')
const STATUS_TONE: Record<string, string> = { PENDING: 'sun', APPROVED: 'success', EXPIRED: 'muted', DECLINED: 'muted', CANCELLED: 'muted', REVOKED: 'danger' }

// ---- upload ------------------------------------------------------------------------
const uploadOpen = ref(false)
const kind = ref<CreatorDocKind>('ID_CARD')
const label = ref('')
const file = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const upErr = ref<Record<string, string>>({})
const busy = ref<string | null>(null)
const kindOpts = computed(() => (d.value?.kinds ?? []).map((k) => ({ value: k, label: t(`cb.docs.kinds.${k}`) })))
function openUpload() { kind.value = 'ID_CARD'; label.value = ''; file.value = null; upErr.value = {}; uploadOpen.value = true }
function pick(e: Event) { file.value = (e.target as HTMLInputElement).files?.[0] ?? null; upErr.value = {} }
async function upload(close: () => void) {
  if (!file.value) { upErr.value = { file: t('cb.docs.file') }; return }
  const max = (d.value?.policy.maxFileMb ?? 10) * 1_000_000
  if (file.value.size > max) { upErr.value = { file: t('ch.errors.FILE_TOO_LARGE', { mb: d.value?.policy.maxFileMb ?? 10 }) }; return }
  busy.value = 'upload'
  try {
    await docs.upload(file.value, kind.value, label.value)
    notify.success(t('cb.docs.uploaded'))
    close()
    await q.refresh({ silent: true })
  } catch (e) {
    const code = isApiError(e) ? e.code : ''
    if (code === 'FILE_TYPE' || code === 'FILE_TOO_LARGE' || code === 'STORAGE_UNAVAILABLE') upErr.value = { file: t(`ch.errors.${code}`, { mb: d.value?.policy.maxFileMb ?? 10 }) }
    else if (isApiError(e) && Object.keys(e.fieldErrors).length) upErr.value = { file: e.fieldErrors.file ? e.message : '', kind: e.fieldErrors.kind ? e.message : '' }
    else notify.fromError(e)
  } finally { busy.value = null }
}

async function remove(id: string) {
  if (!(await notify.confirm({ title: t('cb.docs.deleteConfirm'), message: t('cb.docs.deleteBody'), tone: 'danger', confirmLabel: t('cb.docs.delete') }))) return
  busy.value = `del:${id}`
  try { await docs.remove(id); notify.success(t('cb.docs.deleted')); await q.refresh({ silent: true }) } catch (e) { notify.fromError(e) } finally { busy.value = null }
}

// ---- answering a request -------------------------------------------------------------
const answering = ref<ReceivedDocRequest | null>(null)
const chosen = ref<string[]>([])
function openApprove(r: ReceivedDocRequest) {
  answering.value = r
  // Preselect what was asked for (everything when the brand asked for "anything").
  const all = d.value?.documents ?? []
  chosen.value = all.filter((x) => !r.kinds.length || r.kinds.includes(x.kind)).map((x) => x.id)
}
async function approve(close: () => void) {
  if (!answering.value || !chosen.value.length) return
  busy.value = 'approve'
  try { await docs.approve(answering.value.id, chosen.value); notify.success(t('cb.docs.approved')); close(); await q.refresh({ silent: true }) } catch (e) { notify.fromError(e); await q.refresh({ silent: true }) } finally { busy.value = null }
}
async function answer(r: ReceivedDocRequest, action: 'decline' | 'revoke') {
  const ok = await notify.confirm(action === 'decline'
    ? { title: t('cb.docs.declineConfirm'), message: t('cb.docs.declineBody'), confirmLabel: t('cb.docs.decline') }
    : { title: t('cb.docs.revokeConfirm'), message: t('cb.docs.revokeBody'), tone: 'danger', confirmLabel: t('cb.docs.revoke') })
  if (!ok) return
  busy.value = `${action}:${r.id}`
  try {
    await (action === 'decline' ? docs.decline(r.id) : docs.revoke(r.id))
    notify.success(t(action === 'decline' ? 'cb.docs.declined' : 'cb.docs.revoked'))
  } catch (e) { notify.fromError(e) } finally { busy.value = null; await q.refresh({ silent: true }) }
}
</script>

<template>
  <section id="documents" v-anim class="card card-pad scroll-mt-24">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="flex items-center gap-2 font-display text-lg font-bold"><FolderLock class="size-5 text-brand-600 dark:text-brand-300" />{{ t('cb.docs.title') }}</h2>
        <p class="mt-1 text-sm leading-relaxed text-muted">{{ t('cb.docs.subtitle') }}</p>
      </div>
      <button v-if="d" type="button" class="btn-secondary min-h-11 shrink-0" :disabled="d.documents.length >= d.policy.maxDocuments" :aria-label="t('cb.docs.upload')" @click="openUpload"><Plus class="size-4" /><span class="hidden sm:inline">{{ t('cb.docs.upload') }}</span></button>
    </div>

    <UiErrorState v-if="q.error.value" class="mt-4" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!d" class="mt-4" :rows="2" />
    <template v-else>
      <!-- requests waiting for an answer come first -->
      <div v-if="pending.length" class="mt-4 space-y-3">
        <article v-for="r in pending" :key="r.id" class="rounded-2xl border border-sun/40 bg-sun/10 p-4">
          <div class="flex items-start gap-3">
            <UiAvatar :name="r.brand.name" :url="r.brand.logoUrl" :size="40" />
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ r.brand.name }}</p>
              <p class="truncate text-sm text-muted">{{ r.campaign.title }}</p>
            </div>
            <CbBadge :tone="STATUS_TONE[r.status] ?? 'muted'" :label="t(`cb.docs.status.${r.status}`)" />
          </div>
          <p class="mt-3 text-sm font-semibold">{{ r.kinds.length ? t('cb.docs.asks', { kinds: kindsText(r.kinds) }) : t('cb.docs.asksAll') }}</p>
          <p v-if="r.note" class="mt-1 whitespace-pre-line break-words text-sm"><span class="text-muted">{{ t('cb.docs.reason') }}:</span> {{ r.note }}</p>
          <p v-if="r.requestedBy" class="mt-1 text-xs text-muted">{{ t('cb.docs.by', { name: r.requestedBy }) }} · {{ formatDateTime(r.createdAt, locale) }}</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button type="button" class="btn-primary min-h-11 flex-1 sm:flex-none" @click="openApprove(r)"><Check class="size-4" />{{ t('cb.docs.approve') }}</button>
            <button type="button" class="btn-secondary min-h-11" :disabled="!!busy" @click="answer(r, 'decline')">{{ t('cb.docs.decline') }}</button>
          </div>
        </article>
      </div>

      <!-- my files -->
      <template v-if="!d.documents.length">
        <UiEmptyState class="mt-4" :icon="FileText" :title="t('cb.docs.empty')" :message="t('cb.docs.emptyBody')" />
        <button type="button" class="btn-primary mt-3 min-h-11 w-full" @click="openUpload"><Upload class="size-4" />{{ t('cb.docs.upload') }}</button>
      </template>
      <ul v-else class="mt-4 divide-y divide-line rounded-2xl border border-line">
        <li v-for="x in d.documents" :key="x.id" class="flex items-center gap-3 px-4 py-3">
          <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted"><component :is="isImage(x.mime) ? ImageIcon : FileText" class="size-5" /></span>
          <span class="min-w-0 flex-1">
            <span class="block truncate font-semibold">{{ x.label || t(`cb.docs.kinds.${x.kind}`) }}</span>
            <span class="block truncate text-xs text-muted">{{ x.label ? `${t(`cb.docs.kinds.${x.kind}`)} · ` : '' }}{{ x.filename }} · {{ formatBytes(x.bytes) }} · {{ formatDateTime(x.createdAt, locale, { day: 'numeric', month: 'short', year: 'numeric' }) }}</span>
          </span>
          <a :href="ownDocUrl(x.id)" target="_blank" rel="noopener" class="btn-ghost size-11 shrink-0 p-0" :aria-label="`${t('cb.docs.view')} ${x.filename}`"><ExternalLink class="size-4" /></a>
          <button type="button" class="btn-ghost size-11 shrink-0 p-0 text-danger" :disabled="busy === `del:${x.id}`" :aria-label="`${t('cb.docs.delete')} ${x.filename}`" @click="remove(x.id)"><Trash2 class="size-4" /></button>
        </li>
      </ul>
      <p class="mt-2 text-xs text-muted">{{ t('cb.docs.limitHint', { mb: d.policy.maxFileMb, n: d.policy.maxDocuments }) }}</p>

      <!-- answered requests: what is shared, until when, and who downloaded what -->
      <h3 class="mt-6 font-semibold">{{ t('cb.docs.requests') }}</h3>
      <p v-if="!d.requests.length" class="mt-2 text-sm text-muted">{{ t('cb.docs.requestsEmpty') }}</p>
      <ul v-else-if="others.length" class="mt-3 space-y-3">
        <li v-for="r in others" :key="r.id" class="rounded-2xl border border-line p-4">
          <div class="flex items-start gap-3">
            <UiAvatar :name="r.brand.name" :url="r.brand.logoUrl" :size="36" />
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ r.brand.name }}</p>
              <p class="truncate text-sm text-muted">{{ r.campaign.title }}</p>
            </div>
            <CbBadge :tone="STATUS_TONE[r.status] ?? 'muted'" :label="t(`cb.docs.status.${r.status}`)" />
          </div>
          <template v-if="r.status === 'APPROVED' || r.status === 'EXPIRED' || r.status === 'REVOKED'">
            <p v-if="r.status === 'APPROVED' && r.accessExpiresAt" class="mt-3 text-sm font-semibold text-success">{{ t('cb.docs.sharing', { n: r.documentIds.length, date: formatDateTime(r.accessExpiresAt, locale) }) }}</p>
            <div v-if="r.documentIds.length" class="mt-2 flex flex-wrap gap-1.5">
              <span v-for="id in r.documentIds" :key="id" class="chip bg-surface-2 text-fg">{{ nameOf(id) ?? '—' }}</span>
            </div>
            <details class="mt-3 text-sm">
              <summary class="flex min-h-11 cursor-pointer items-center gap-2 font-semibold"><History class="size-4" />{{ t('cb.docs.downloads') }} ({{ r.downloads.length }})</summary>
              <p v-if="!r.downloads.length" class="text-muted">{{ t('cb.docs.noDownloads') }}</p>
              <ul v-else class="space-y-1">
                <li v-for="(l, i) in r.downloads" :key="i" class="flex items-start gap-2 text-muted"><Download class="mt-0.5 size-3.5 shrink-0" /><span>{{ t('cb.docs.downloadedBy', { name: l.by ?? '—', file: l.filename ?? '—' }) }} · {{ formatDateTime(l.at, locale) }}</span></li>
              </ul>
            </details>
            <button v-if="r.status === 'APPROVED'" type="button" class="btn-secondary mt-3 min-h-11 w-full text-danger sm:w-auto" :disabled="!!busy" @click="answer(r, 'revoke')">{{ t('cb.docs.revoke') }}</button>
          </template>
        </li>
      </ul>
    </template>

    <!-- upload -->
    <SidePanel :open="uploadOpen" size="sm" :title="t('cb.docs.upload')" :guard="false" @close="uploadOpen = false">
      <div v-if="d" class="space-y-5">
        <CbField :label="t('cb.docs.kind')" for="doc-kind" :error="upErr.kind"><UiSelect id="doc-kind" v-model="kind" :options="kindOpts" /></CbField>
        <CbField :label="t('cb.docs.label')" for="doc-label" optional><input id="doc-label" v-model="label" class="input" maxlength="80" :placeholder="t('cb.docs.labelPh')"></CbField>
        <CbField :label="t('cb.docs.file')" for="doc-file" :error="upErr.file" :hint="t('cb.docs.limitHint', { mb: d.policy.maxFileMb, n: d.policy.maxDocuments })">
          <input id="doc-file" ref="fileInput" type="file" class="sr-only" :accept="DOC_ACCEPT" @change="pick">
          <button type="button" class="flex min-h-[4.5rem] w-full items-center gap-3 rounded-2xl border-2 border-dashed border-line px-4 py-3 text-left transition hover:border-brand-400" @click="fileInput?.click()">
            <Upload class="size-5 shrink-0 text-muted" />
            <span class="min-w-0 flex-1 truncate text-sm" :class="file ? 'font-semibold' : 'text-muted'">{{ file ? `${file.name} · ${formatBytes(file.size)}` : t('cb.docs.file') }}</span>
          </button>
        </CbField>
      </div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy === 'upload' || !file" @click="upload(close)"><Upload class="size-4" />{{ busy === 'upload' ? t('common.saving') : t('cb.docs.upload') }}</button>
      </template>
    </SidePanel>

    <!-- approve: choose which files this brand may download -->
    <SidePanel :open="!!answering" size="md" :title="answering ? t('cb.docs.chooseTitle', { brand: answering.brand.name }) : ''" :subtitle="t('cb.docs.chooseBody', { days: d?.policy.documentAccessDays ?? 7 })" :guard="false" @close="answering = null">
      <div v-if="answering && d" class="space-y-4">
        <p class="text-sm font-semibold">{{ answering.kinds.length ? t('cb.docs.asks', { kinds: kindsText(answering.kinds) }) : t('cb.docs.asksAll') }}</p>
        <p v-if="answering.note" class="whitespace-pre-line break-words rounded-2xl bg-surface-2 p-3 text-sm"><span class="text-muted">{{ t('cb.docs.reason') }}:</span> {{ answering.note }}</p>
        <p v-if="!d.documents.length" class="rounded-2xl bg-sun/15 p-3 text-sm">{{ t('cb.docs.chooseNone') }}</p>
        <ul v-else class="divide-y divide-line rounded-2xl border border-line">
          <li v-for="x in d.documents" :key="x.id">
            <label class="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2">
              <input v-model="chosen" type="checkbox" class="size-5 shrink-0 accent-brand-600" :value="x.id">
              <span class="min-w-0 flex-1">
                <span class="block truncate font-semibold">{{ x.label || t(`cb.docs.kinds.${x.kind}`) }}</span>
                <span class="block truncate text-xs text-muted">{{ t(`cb.docs.kinds.${x.kind}`) }} · {{ x.filename }}</span>
              </span>
            </label>
          </li>
        </ul>
      </div>
      <template #footer="{ close }">
        <button v-if="d && !d.documents.length" type="button" class="btn-primary min-h-11" @click="close(); openUpload()"><Plus class="size-4" />{{ t('cb.docs.upload') }}</button>
        <template v-else>
          <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
          <button type="button" class="btn-primary min-h-11" :disabled="busy === 'approve' || !chosen.length" @click="approve(close)"><Check class="size-4" />{{ t('cb.docs.share', { n: chosen.length }) }}</button>
        </template>
      </template>
    </SidePanel>
  </section>
</template>
