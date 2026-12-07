<script setup lang="ts">
import { ArchiveRestore, CheckCircle2, CircleAlert, Download, ExternalLink, Folder, FolderInput, History, Image as ImageIcon, Link2, Loader2, Trash2, Video } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { MEDIA_PLATFORMS, type MediaAsset, type MediaPlatform, type MediaRevision } from '~/types'

/**
 * Details of one library file in a side panel: preview of the original (a
 * short-lived URL fetched on open), rename, platform labels, download, trash.
 * Links (plannity-hybrid-media-spec.md §4): the source opens in a new tab with
 * the reviewer's own access; unknown size/length shows as Unknown; a changed
 * file gets a new revision (posts keep theirs). Revisions list where each is used.
 */
const props = defineProps<{ asset: MediaAsset | null; canEdit: boolean; canPurge: boolean; trashDays: number; folderPath?: string | null }>()
const emit = defineEmits<{ close: []; changed: [MediaAsset]; removed: [string]; move: [MediaAsset] }>()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()

const name = ref('')
const tags = ref<MediaPlatform[]>([])
const previewUrl = ref<string | null>(null)
const previewFailed = ref(false)
const previewShown = ref(false)
const busy = ref<'save' | 'download' | 'trash' | 'restore' | 'purge' | 'revise' | null>(null)
const external = computed(() => props.asset?.source === 'external')
const KindIcon = computed(() => (props.asset?.kind === 'video' ? Video : props.asset?.kind === 'link' ? Link2 : ImageIcon))

// ---- revisions and where each is used
const revisions = ref<MediaRevision[] | null>(null)
const usedCount = computed(() => (revisions.value ?? []).reduce((n, r) => n + (r.usedBy?.length ?? 0), 0))
async function loadRevisions(assetId: string, id: number) {
  try {
    const r = await api.media.revisions(assetId)
    if (id === seq) revisions.value = r
  } catch { if (id === seq) revisions.value = [] }
}

// ---- new link revision
const reviseOpen = ref(false)
const reviseUrl = ref('')
const reviseError = ref('')
let reviseKey = ''
const reviseCheck = computed(() => (reviseUrl.value.trim() ? checkExternalUrl(reviseUrl.value) : null))
function startRevise() { reviseOpen.value = true; reviseUrl.value = ''; reviseError.value = ''; reviseKey = crypto.randomUUID() }
watch(reviseUrl, () => { reviseError.value = '' })
async function revise() {
  const a = props.asset
  if (!a || !reviseCheck.value?.ok) return
  busy.value = 'revise'
  try {
    const next = await api.media.reviseExternal(a.id, { url: reviseUrl.value.trim(), revision: a.revision, idempotencyKey: reviseKey })
    reviseOpen.value = false
    emit('changed', next)
    notify.success(t('media.ext.revised', { n: next.revisionNumber }))
    void loadRevisions(next.id, seq)
  } catch (e) {
    const why = isApiError(e) ? e.fieldErrors.url ?? (e.fieldErrors.purpose ? 'mismatch' : undefined) : undefined
    if (why) reviseError.value = t(`media.ext.reasons.${why}`)
    else if (isApiError(e) && e.code === 'CONFLICT') notify.warning(t('errors.versionConflict'), t('errors.versionConflictHint'))
    else notify.fromError(e)
  } finally { busy.value = null }
}
const unknown = computed(() => t('media.ext.unknown'))
const dims = (r: { width: number | null; height: number | null }) => (r.width && r.height ? `${r.width} × ${r.height}` : unknown.value)
const reported = (r: { metadataOrigin: string | null }) => (r.metadataOrigin === 'user_reported' ? ` (${t('media.ext.reported')})` : '')

let seq = 0
watch(() => props.asset?.id, async () => {
  const a = props.asset
  previewUrl.value = null
  previewFailed.value = false
  previewShown.value = false
  revisions.value = null
  reviseOpen.value = false
  if (!a) return
  name.value = a.displayName
  tags.value = [...a.platformTags]
  const id = ++seq
  void loadRevisions(a.id, id)
  // Links are never fetched or previewed (no request to the source).
  if (a.source === 'external') return
  try {
    const [r] = await api.media.readUrls([{ id: a.id, variant: 'original' }])
    if (id === seq) previewUrl.value = r?.url ?? null
    if (id === seq && !r?.url) previewFailed.value = true
  } catch { if (id === seq) previewFailed.value = true }
}, { immediate: true })
watch(() => props.asset?.revision, () => {
  if (props.asset) { name.value = props.asset.displayName; tags.value = [...props.asset.platformTags] }
})

const editable = computed(() => props.canEdit && props.asset?.status === 'ready')
const dirty = computed(() => !!props.asset && (name.value.trim() !== props.asset.displayName || [...tags.value].sort().join() !== [...props.asset.platformTags].sort().join()))
const fmt = computed(() => (props.asset?.mime ?? '').replace('image/', '').replace('jpeg', 'jpg').toUpperCase())
const toggle = (p: MediaPlatform) => { tags.value = tags.value.includes(p) ? tags.value.filter((x) => x !== p) : [...tags.value, p] }

/** Recommended shapes per platform (advice only — the publishing step checks real limits). */
const RATIO: Record<MediaPlatform, number> = { facebook: 1, instagram: 4 / 5, tiktok: 9 / 16 }
const fits = computed(() => {
  const a = props.asset
  if (!a?.width || !a.height) return []
  return tags.value.map((p) => ({ p, ok: Math.abs(a.width! / a.height! - RATIO[p]) / RATIO[p] < 0.04 }))
})

async function save() {
  const a = props.asset
  if (!a || !dirty.value) return
  busy.value = 'save'
  try {
    const next = await api.media.update(a.id, { displayName: name.value.trim(), platformTags: tags.value, revision: a.revision })
    emit('changed', next)
    notify.success(t('media.saved'))
  } catch (e) {
    if (isApiError(e) && e.code === 'CONFLICT') notify.warning(t('errors.versionConflict'), t('errors.versionConflictHint'))
    else notify.fromError(e)
  } finally { busy.value = null }
}

async function download() {
  const a = props.asset
  if (!a) return
  busy.value = 'download'
  try {
    const { url, filename } = await api.media.downloadUrl(a)
    const link = document.createElement('a')
    link.href = url
    link.rel = 'noopener noreferrer'
    if (url.startsWith('blob:')) link.download = filename ?? a.displayName
    document.body.appendChild(link)
    link.click()
    link.remove()
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}

async function toTrash() {
  const a = props.asset
  if (!a) return
  const ok = await notify.confirm({ title: t('media.trashConfirm'), message: t('media.trashConfirmBody', { name: a.displayName, n: props.trashDays }), tone: 'warning', confirmLabel: t('media.toTrash') })
  if (!ok) return
  busy.value = 'trash'
  try {
    const next = await api.media.trash(a.id)
    emit('changed', next)
    notify.success(t('media.trashed'))
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}

async function restore() {
  const a = props.asset
  if (!a) return
  busy.value = 'restore'
  try {
    emit('changed', await api.media.restore(a.id))
    notify.success(t('media.restored'))
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}

async function purge() {
  const a = props.asset
  if (!a) return
  const ok = await notify.confirm({ title: t('media.deleteConfirm'), message: t('media.deleteConfirmBody', { name: a.displayName }), tone: 'danger', confirmLabel: t('media.deleteForever') })
  if (!ok) return
  busy.value = 'purge'
  try {
    await api.media.purge(a.id)
    emit('removed', a.id)
    notify.success(t('media.deleted'))
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}
</script>

<template>
  <SidePanel :open="!!asset" :title="asset?.displayName ?? ''" :subtitle="asset?.status === 'trashed' ? t('media.inTrash') : t('media.details')" :dirty="dirty" @close="emit('close')">
    <template v-if="asset">
      <!-- A link: where it lives and what that means. Never embedded, fetched or played here. -->
      <div v-if="external" class="rounded-2xl border border-line p-4" data-test="link-card">
        <div class="flex items-center gap-3">
          <span class="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-500"><component :is="KindIcon" class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <p class="font-semibold">{{ providerLabel(asset.externalProvider) }}</p>
            <p class="text-xs text-muted">{{ asset.externalPurpose ? t(`media.ext.purpose.${asset.externalPurpose}`) : '' }} · {{ t('media.ext.revisionN', { n: asset.revisionNumber }) }}</p>
          </div>
          <a v-if="asset.externalUrl" :href="asset.externalUrl" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="btn-secondary btn-sm shrink-0" data-test="open-source">
            <ExternalLink class="size-4" />{{ t('media.ext.open') }}
          </a>
        </div>
        <p class="mt-3 text-xs text-muted">{{ t('media.ext.openHint') }}</p>
        <p class="mt-3 flex items-start gap-2 rounded-xl bg-warning/15 p-2.5 text-xs" data-test="mutable-note"><CircleAlert class="mt-0.5 size-3.5 shrink-0 text-warning" />{{ t('media.ext.mutable') }}</p>
      </div>
      <div v-else class="checker relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-2xl bg-surface-2" data-test="preview">
        <span v-if="!previewFailed && !previewShown" class="shimmer absolute inset-0" aria-hidden="true" />
        <img v-if="previewUrl && !previewFailed" :src="previewUrl" :alt="asset.displayName" referrerpolicy="no-referrer"
          class="absolute inset-0 size-full object-contain p-2 transition duration-500 ease-out" :class="previewShown ? 'scale-100 opacity-100' : 'scale-[0.98] opacity-0'"
          @load="previewShown = true" @error="previewFailed = true">
        <p v-else-if="previewFailed" class="text-sm text-muted">{{ t('errors.loadFailed') }}</p>
      </div>

      <p v-if="asset.status === 'trashed' && asset.purgeAt" class="mt-3 flex items-start gap-2 rounded-2xl bg-warning/15 px-3 py-2 text-sm">
        <CircleAlert class="mt-0.5 size-4 shrink-0 text-warning" />{{ t('media.purgeOn', { date: formatDateTime(asset.purgeAt, locale, { day: 'numeric', month: 'long', year: 'numeric' }) }) }}
      </p>

      <div class="mt-5 space-y-4">
        <div>
          <label class="label" for="media-name">{{ t('media.name') }}</label>
          <input id="media-name" v-model="name" class="input" maxlength="120" :disabled="!editable" @keydown.enter.prevent="save">
        </div>
        <div>
          <span class="label">{{ t('media.platforms') }}</span>
          <div class="flex flex-wrap gap-2" role="group" :aria-label="t('media.platforms')">
            <button v-for="p in MEDIA_PLATFORMS" :key="p" type="button" class="chip gap-1.5 border py-1.5 transition" :disabled="!editable"
              :class="tags.includes(p) ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="tags.includes(p)" @click="toggle(p)">
              <UiPlatformBadge :platform="p" size="xs" />{{ PLATFORM_META[p].label }}
            </button>
          </div>
          <p class="mt-1.5 text-xs text-muted">{{ t('media.platformsHint') }}</p>
          <ul v-if="fits.length" class="mt-2 space-y-1">
            <li v-for="f in fits" :key="f.p" class="flex items-start gap-1.5 text-xs">
              <CheckCircle2 v-if="f.ok" class="mt-0.5 size-3.5 shrink-0 text-success" /><CircleAlert v-else class="mt-0.5 size-3.5 shrink-0 text-warning" />
              <span>{{ t(`media.fit.${f.p}`) }} — <span :class="f.ok ? 'text-success' : 'text-muted'">{{ f.ok ? t('media.fit.ok') : t('media.fit.off') }}</span></span>
            </li>
          </ul>
        </div>

        <div v-if="asset.status === 'ready'">
          <span class="label">{{ t('media.folders.location') }}</span>
          <div class="flex items-center gap-2 rounded-2xl border border-line px-3 py-2">
            <Folder class="size-4 shrink-0 text-muted" />
            <span class="min-w-0 flex-1 truncate text-sm" data-test="asset-folder">{{ folderPath || `${t('media.title')} · ${t('media.folders.topLevel')}` }}</span>
            <button v-if="editable" type="button" class="btn-ghost btn-sm" data-test="asset-move" @click="emit('move', asset)"><FolderInput class="size-3.5" />{{ t('media.folders.moveTo') }}</button>
          </div>
        </div>

        <dl v-if="external" class="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-surface-2 p-4 text-sm" data-test="link-info">
          <div><dt class="text-xs text-muted">{{ t('media.info.dimensions') }}</dt><dd class="font-semibold tabular-nums">{{ dims(asset) }}<span class="font-normal text-muted">{{ asset.width ? reported(asset) : '' }}</span></dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.infoMore.duration') }}</dt><dd class="font-semibold tabular-nums">{{ formatDuration(asset.durationMs) ?? unknown }}<span class="font-normal text-muted">{{ asset.durationMs ? reported(asset) : '' }}</span></dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.size') }}</dt><dd class="font-semibold">{{ unknown }}</dd><dd class="text-xs text-muted">{{ t('media.ext.noStorage') }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.infoMore.revision') }}</dt><dd class="font-semibold tabular-nums">{{ asset.revisionNumber }}<span class="font-normal text-muted"> / {{ asset.revisionCount }}</span></dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.type') }}</dt><dd class="font-semibold">{{ t(`media.ext.kinds.${asset.kind}`) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.infoMore.added') }}</dt><dd class="font-semibold">{{ asset.createdAt ? formatDateTime(asset.createdAt, locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '—' }}</dd>
            <dd v-if="asset.uploadedBy?.name" class="truncate text-xs text-muted">{{ t('media.info.by', { name: asset.uploadedBy.name }) }}</dd></div>
        </dl>
        <dl v-else class="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-surface-2 p-4 text-sm">
          <div><dt class="text-xs text-muted">{{ t('media.info.dimensions') }}</dt><dd class="font-semibold tabular-nums">{{ asset.width && asset.height ? `${asset.width} × ${asset.height}` : '—' }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.size') }}</dt><dd class="font-semibold tabular-nums">{{ formatStorage(asset.bytes ?? 0) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.type') }}</dt><dd class="font-semibold">{{ fmt }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.uploaded') }}</dt><dd class="font-semibold">{{ asset.createdAt ? formatDateTime(asset.createdAt, locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '—' }}</dd>
            <dd v-if="asset.uploadedBy?.name" class="truncate text-xs text-muted">{{ t('media.info.by', { name: asset.uploadedBy.name }) }}</dd></div>
        </dl>

        <!-- Revisions (newest first) and the posts using each -->
        <section v-if="external || usedCount" data-test="revisions">
          <div class="mb-2 flex items-center gap-2">
            <h3 class="flex items-center gap-1.5 text-sm font-semibold"><History class="size-4 text-muted" />{{ t('media.ext.revisions') }}</h3>
            <span class="flex-1" />
            <button v-if="external && editable && !reviseOpen" type="button" class="btn-ghost btn-sm" data-test="revise-open" @click="startRevise"><Link2 class="size-3.5" />{{ t('media.ext.newRevision') }}</button>
          </div>
          <form v-if="reviseOpen" class="mb-3 space-y-2 rounded-2xl border border-line p-3" @submit.prevent="revise">
            <p class="text-xs text-muted">{{ t('media.ext.newRevisionHint') }}</p>
            <input v-model="reviseUrl" type="url" class="input" :class="reviseError && 'input-error'" :placeholder="t('media.ext.urlPh')" maxlength="2048" spellcheck="false" :aria-label="t('media.ext.url')" autofocus data-test="revise-url">
            <p v-if="reviseError || (reviseCheck && !reviseCheck.ok && reviseUrl.trim().length > 8)" class="field-error" role="alert">{{ reviseError || (reviseCheck && !reviseCheck.ok ? t(`media.ext.reasons.${reviseCheck.reason}`) : '') }}</p>
            <div class="flex gap-2">
              <button type="submit" class="btn-primary btn-sm" :disabled="!reviseCheck?.ok || busy === 'revise'" data-test="revise-save"><Loader2 v-if="busy === 'revise'" class="size-4 animate-spin" />{{ t('media.ext.reviseSave') }}</button>
              <button type="button" class="btn-ghost btn-sm" @click="reviseOpen = false">{{ t('common.cancel') }}</button>
            </div>
          </form>
          <p v-if="revisions === null" class="skeleton h-12 w-full" />
          <ol v-else class="space-y-2">
            <li v-for="r in revisions" :key="r.id" class="rounded-2xl border border-line p-3 text-sm" :data-revision="r.number">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold">{{ t('media.ext.revisionN', { n: r.number }) }}</span>
                <span v-if="r.current" class="chip bg-brand-500/10 py-0.5 text-brand-600 dark:text-brand-300">{{ t('media.ext.current') }}</span>
                <span class="flex-1" />
                <span class="text-xs text-muted">{{ r.createdAt ? formatDateTime(r.createdAt, locale, { day: 'numeric', month: 'short' }) : '' }}<template v-if="r.createdBy?.name"> · {{ r.createdBy.name }}</template></span>
              </div>
              <a v-if="r.externalUrl" :href="r.externalUrl" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="mt-1 flex items-center gap-1 truncate text-xs text-brand-600 underline dark:text-brand-300">
                <ExternalLink class="size-3 shrink-0" /><span class="truncate">{{ providerLabel(r.externalProvider) }} · {{ r.externalUrl }}</span>
              </a>
              <p class="mt-1.5 text-xs text-muted">{{ t('media.ext.usedBy') }}:
                <template v-if="r.usedBy?.length">
                  <NuxtLink v-for="(u, i) in r.usedBy" :key="u.referenceId" :to="`/app/content/${u.contentId}#platforms`" class="text-fg underline-offset-2 hover:underline">{{ i ? ', ' : '' }}{{ u.contentTitle }} ({{ PLATFORM_META[u.platform].label }})</NuxtLink>
                </template>
                <template v-else>{{ t('media.ext.notUsed') }}</template>
              </p>
            </li>
          </ol>
        </section>
        <p v-if="usedCount && asset.status === 'ready' && canEdit" class="flex items-start gap-2 text-xs text-muted"><CircleAlert class="mt-0.5 size-3.5 shrink-0" />{{ t('media.ext.inUse', { n: usedCount }) }}</p>
      </div>
    </template>

    <template #footer>
      <div v-if="asset" class="flex w-full flex-wrap gap-2">
        <template v-if="asset.status === 'ready'">
          <button v-if="editable" type="button" class="btn-primary flex-1" :disabled="!dirty || !!busy || !name.trim()" data-test="save" @click="save">
            <Loader2 v-if="busy === 'save'" class="size-4 animate-spin" />{{ t('media.save') }}
          </button>
          <a v-if="external && asset.externalUrl" :href="asset.externalUrl" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="btn-secondary flex-1"><ExternalLink class="size-4" />{{ t('media.ext.open') }}</a>
          <button v-else type="button" class="btn-secondary flex-1" :disabled="!!busy" data-test="download" @click="download">
            <Loader2 v-if="busy === 'download'" class="size-4 animate-spin" /><Download v-else class="size-4" />{{ t('media.download') }}
          </button>
          <button v-if="canEdit" type="button" class="btn-ghost text-danger" :disabled="!!busy" :aria-label="t('media.toTrash')" v-tip="t('media.toTrash')" data-test="trash" @click="toTrash">
            <Loader2 v-if="busy === 'trash'" class="size-4 animate-spin" /><Trash2 v-else class="size-4" />
          </button>
        </template>
        <template v-else>
          <button v-if="canEdit" type="button" class="btn-primary flex-1" :disabled="!!busy" data-test="restore" @click="restore">
            <Loader2 v-if="busy === 'restore'" class="size-4 animate-spin" /><ArchiveRestore v-else class="size-4" />{{ t('media.restore') }}
          </button>
          <button v-if="canPurge" type="button" class="btn-secondary flex-1 text-danger" :disabled="!!busy" data-test="purge" @click="purge">
            <Loader2 v-if="busy === 'purge'" class="size-4 animate-spin" /><Trash2 v-else class="size-4" />{{ t('media.deleteForever') }}
          </button>
        </template>
      </div>
    </template>
  </SidePanel>
</template>

<style scoped>
.checker {
  background-image: linear-gradient(45deg, rgb(0 0 0 / 0.05) 25%, transparent 25%), linear-gradient(-45deg, rgb(0 0 0 / 0.05) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, rgb(0 0 0 / 0.05) 75%), linear-gradient(-45deg, transparent 75%, rgb(0 0 0 / 0.05) 75%);
  background-size: 18px 18px;
  background-position: 0 0, 0 9px, 9px -9px, -9px 0;
}
</style>
