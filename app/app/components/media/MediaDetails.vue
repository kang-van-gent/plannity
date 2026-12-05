<script setup lang="ts">
import { ArchiveRestore, CheckCircle2, CircleAlert, Download, Folder, FolderInput, Loader2, Trash2 } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { MEDIA_PLATFORMS, type MediaAsset, type MediaPlatform } from '~/types'

/**
 * Details of one library file in a side panel: preview of the original (a
 * short-lived URL fetched on open), rename, platform labels, download, trash.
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
const busy = ref<'save' | 'download' | 'trash' | 'restore' | 'purge' | null>(null)

let seq = 0
watch(() => props.asset?.id, async () => {
  const a = props.asset
  previewUrl.value = null
  previewFailed.value = false
  previewShown.value = false
  if (!a) return
  name.value = a.displayName
  tags.value = [...a.platformTags]
  const id = ++seq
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
      <div class="checker relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-2xl bg-surface-2" data-test="preview">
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

        <dl class="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-surface-2 p-4 text-sm">
          <div><dt class="text-xs text-muted">{{ t('media.info.dimensions') }}</dt><dd class="font-semibold tabular-nums">{{ asset.width && asset.height ? `${asset.width} × ${asset.height}` : '—' }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.size') }}</dt><dd class="font-semibold tabular-nums">{{ formatStorage(asset.bytes) }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.type') }}</dt><dd class="font-semibold">{{ fmt }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('media.info.uploaded') }}</dt><dd class="font-semibold">{{ asset.createdAt ? formatDateTime(asset.createdAt, locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '—' }}</dd>
            <dd v-if="asset.uploadedBy?.name" class="truncate text-xs text-muted">{{ t('media.info.by', { name: asset.uploadedBy.name }) }}</dd></div>
        </dl>
      </div>
    </template>

    <template #footer>
      <div v-if="asset" class="flex w-full flex-wrap gap-2">
        <template v-if="asset.status === 'ready'">
          <button v-if="editable" type="button" class="btn-primary flex-1" :disabled="!dirty || !!busy || !name.trim()" data-test="save" @click="save">
            <Loader2 v-if="busy === 'save'" class="size-4 animate-spin" />{{ t('media.save') }}
          </button>
          <button type="button" class="btn-secondary flex-1" :disabled="!!busy" data-test="download" @click="download">
            <Loader2 v-if="busy === 'download'" class="size-4 animate-spin" /><Download v-else class="size-4" />{{ t('media.download') }}
          </button>
          <button v-if="canEdit" type="button" class="btn-ghost text-danger" :disabled="!!busy" :aria-label="t('media.toTrash')" :title="t('media.toTrash')" data-test="trash" @click="toTrash">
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
