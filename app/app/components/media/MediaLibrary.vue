<script setup lang="ts">
import { Ban, ChevronRight, CloudOff, Folder, HardDrive, PauseCircle, FolderInput, FolderOpen, FolderPlus, Images, Info, Loader2, Lock, MoreHorizontal, Search, Trash2, Upload, X } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import type { Brand, MediaAsset, MediaFolder, MediaPlatform } from '~/types'
import { MEDIA_PLATFORMS } from '~/types'

/**
 * A brand's media library (plannity-context-cloudflare-r2.md §12): upload,
 * storage, filters, grid and the details panel. Used by the sidebar's Media
 * page and by the brand's Media tab. Images go straight from the browser to
 * private storage and are verified on the server; thumbnails and downloads use
 * short-lived URLs only (the pages set a no-referrer policy).
 */
const props = defineProps<{ brand: Brand }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const id = computed(() => props.brand.id)
const policyQ = useQuery(() => api.media.policy(id.value), { watch: [id] })

const brand = computed(() => props.brand)
const policy = computed(() => policyQ.data.value)
const canUpload = computed(() => !!policy.value?.uploadsEnabled && !!policy.value?.canUpload)
const canEdit = computed(() => roleCan(brand.value?.myRole, 'media.update') && !brand.value?.locked && !brand.value?.archivedAt)
const canPurge = computed(() => roleCan(brand.value?.myRole, 'media.purge') && !brand.value?.locked)
/** Why uploading can't start right now (storage full, platform pause…); null = it can. */
const blockedBy = computed(() => (policy.value?.uploadsEnabled ? policy.value?.status?.blockedBy ?? null : null))
const full = computed(() => blockedBy.value === 'QUOTA_EXCEEDED')
const gateText = computed(() => {
  const b = blockedBy.value
  if (!b || b === 'UPLOADS_DISABLED') return ''
  if (b === 'QUOTA_EXCEEDED') return t(policy.value?.isBillingOwner ? 'media.gate.QUOTA_EXCEEDED_owner' : 'media.gate.QUOTA_EXCEEDED_member')
  return t(`media.gate.${b}`)
})
const maxMb = computed(() => Math.round((policy.value?.maxImageBytes ?? 10_000_000) / 1_000_000))
const canTrash = computed(() => roleCan(brand.value?.myRole, 'media.delete') && !brand.value?.locked && !brand.value?.archivedAt)

// ---- folders: the open one lives in the URL (?folder=…), so back/forward and reload keep the place
const route = useRoute()
const router = useRouter()
const foldersQ = useQuery(() => api.media.folders(id.value), { watch: [id] })
const allFolders = computed(() => foldersQ.data.value ?? [])
const folderId = computed(() => (typeof route.query.folder === 'string' && route.query.folder) || null)
const currentFolder = computed(() => allFolders.value.find((f) => f.id === folderId.value) ?? null)
const byName = (a: MediaFolder, b: MediaFolder) => a.name.localeCompare(b.name)
const childFolders = computed(() => allFolders.value.filter((f) => f.parentId === folderId.value).sort(byName))
/** Path of folders from the top level down to `fid`. */
function pathOf(fid: string | null): MediaFolder[] {
  const out: MediaFolder[] = []
  let cur = allFolders.value.find((f) => f.id === fid) ?? null
  for (let guard = 0; cur && guard < 20; guard++) {
    out.unshift(cur)
    const parent: string | null = cur.parentId
    cur = allFolders.value.find((f) => f.id === parent) ?? null
  }
  return out
}
const crumbs = computed(() => pathOf(folderId.value))
const pathLabel = (fid: string | null) => (fid ? pathOf(fid).map((f) => f.name).join(' › ') || null : null)
function openFolder(fid: string | null) {
  void router.push({ query: { ...route.query, folder: fid ?? undefined } })
}
// A folder that no longer exists (deleted, or another brand's after switching): back to the top level.
watch([folderId, allFolders, () => foldersQ.loaded.value], () => {
  if (folderId.value && foldersQ.loaded.value && !foldersQ.pending.value && !currentFolder.value) void router.replace({ query: { ...route.query, folder: undefined } })
})
const refreshFolders = () => foldersQ.refresh({ silent: true })
function folderError(e: unknown) {
  const why = isApiError(e) ? e.fieldErrors.name ?? e.fieldErrors.parentId : undefined
  if (why) notify.warning(t(`media.folders.errors.${why}`, { n: 8 }))
  else notify.fromError(e)
}

// New folder (inside the open one)
const newFolderOpen = ref(false)
const newFolderName = ref('')
const creating = ref(false)
function startNewFolder() { newFolderName.value = ''; newFolderOpen.value = true }
async function createFolder() {
  const name = newFolderName.value.trim()
  if (!name) return
  creating.value = true
  try {
    const f = await api.media.createFolder(id.value, { name, parentId: folderId.value })
    foldersQ.data.value = [...allFolders.value, f]
    newFolderOpen.value = false
    notify.success(t('media.folders.created'))
    void refreshFolders()
  } catch (e) { folderError(e) } finally { creating.value = false }
}

// Folder settings (rename / move / delete)
const editFolder = ref<MediaFolder | null>(null)
function onFolderChanged(f: MediaFolder) {
  foldersQ.data.value = allFolders.value.map((x) => (x.id === f.id ? f : x))
  editFolder.value = f
}
function onFolderDeleted(f: MediaFolder) {
  editFolder.value = null
  // Standing inside the deleted folder (or below it)? Go to where its contents went.
  if (folderId.value && pathOf(folderId.value).some((x) => x.id === f.id)) openFolder(f.parentId)
  void refreshFolders().then(() => load(true))
  void policyQ.refresh({ silent: true })
}

// ---- list -------------------------------------------------------------------
const view = ref<'ready' | 'trashed'>('ready')
const platform = ref<MediaPlatform | 'untagged' | null>(null)
const search = ref('')
const searchQ = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { searchQ.value = v.trim() }, 300) })

const assets = ref<MediaAsset[]>([])
const cursor = ref<string | null>(null)
const loading = ref(false)
const loaded = ref(false)
const listError = ref<ApiError | null>(null)
let listSeq = 0
async function load(reset = true) {
  const seq = ++listSeq
  loading.value = true
  listError.value = null
  try {
    // Search looks through the whole library; otherwise only the open folder.
    const folder = view.value === 'trashed' ? undefined : searchQ.value ? 'all' : folderId.value ?? 'root'
    const r = await api.media.list(id.value, { status: view.value, folder, platform: platform.value ?? undefined, q: searchQ.value || undefined, cursor: reset ? null : cursor.value, limit: 40 })
    if (seq !== listSeq) return
    assets.value = reset ? r.data : [...assets.value, ...r.data.filter((a) => !assets.value.some((x) => x.id === a.id))]
    cursor.value = r.nextCursor
    loaded.value = true
    void signThumbs(r.data.map((a) => a.id))
  } catch (e) {
    if (seq === listSeq) listError.value = toApiError(e)
  } finally {
    if (seq === listSeq) loading.value = false
  }
}
watch([id, view, platform, searchQ, folderId], () => load(true), { immediate: true })
const filtered = computed(() => !!platform.value || !!searchQ.value)
/** Folder tiles show while browsing the library (not in search results or the trash). */
const showFolders = computed(() => view.value === 'ready' && !searchQ.value)
/** Does a file belong in the list on screen now? */
const belongsHere = (a: MediaAsset) => a.status === view.value && (view.value === 'trashed' || !!searchQ.value || (a.folderId ?? null) === folderId.value)

// ---- selection: move or trash several files at once
const selected = ref<string[]>([])
const selecting = computed(() => selected.value.length > 0)
const canSelect = computed(() => canEdit.value && view.value === 'ready')
function toggleSelect(assetId: string) {
  selected.value = selected.value.includes(assetId) ? selected.value.filter((x) => x !== assetId) : [...selected.value, assetId]
}
watch([id, view, folderId, platform, searchQ], () => { selected.value = [] })
const bulkBusy = ref(false)
async function trashSelected() {
  const ids = [...selected.value]
  const ok = await notify.confirm({ title: t('media.trashSelectedConfirm', { n: ids.length }), message: t('media.trashSelectedBody', { days: policy.value?.trashDays ?? 7 }), tone: 'warning', confirmLabel: t('media.trashSelected') })
  if (!ok) return
  bulkBusy.value = true
  let done = 0
  try {
    for (const assetId of ids) { await api.media.trash(assetId); done++ }
  } catch (e) { notify.fromError(e) } finally {
    bulkBusy.value = false
    assets.value = assets.value.filter((a) => !ids.slice(0, done).includes(a.id))
    selected.value = selected.value.filter((x) => !ids.slice(0, done).includes(x))
    if (done) notify.success(t('media.trashedMany', { n: done }))
    void refreshFolders()
  }
}

// ---- "Move to…" for files (from the selection or the details panel) and folders
type MoveRequest = { kind: 'files'; ids: string[]; title: string } | { kind: 'folder'; folder: MediaFolder; title: string }
const moveReq = ref<MoveRequest | null>(null)
const moving = ref(false)
const moveCurrent = computed<string | null>(() => {
  const r = moveReq.value
  if (!r) return null
  if (r.kind === 'folder') return r.folder.parentId
  const folders = new Set(r.ids.map((x) => assets.value.find((a) => a.id === x)?.folderId ?? null))
  return folders.size === 1 ? [...folders][0]! : '__mixed'
})
const moveDisabled = computed(() => {
  const r = moveReq.value
  if (r?.kind !== 'folder') return []
  const out = [r.folder.id]
  for (let i = 0; i < out.length; i++) out.push(...allFolders.value.filter((f) => f.parentId === out[i]).map((f) => f.id))
  return out
})
function moveSelected() {
  const one = selected.value.length === 1 ? assets.value.find((a) => a.id === selected.value[0]) : null
  moveReq.value = { kind: 'files', ids: [...selected.value], title: one ? t('media.picker.file', { name: one.displayName }) : t('media.picker.files', { n: selected.value.length }) }
}
function moveAsset(a: MediaAsset) {
  moveReq.value = { kind: 'files', ids: [a.id], title: t('media.picker.file', { name: a.displayName }) }
}
function moveFolder(f: MediaFolder) {
  editFolder.value = null
  moveReq.value = { kind: 'folder', folder: f, title: t('media.picker.folder', { name: f.name }) }
}
async function doMove(target: string | null) {
  const r = moveReq.value
  if (!r) return
  moving.value = true
  try {
    if (r.kind === 'files') {
      const moved = await api.media.move(id.value, r.ids, target)
      assets.value = assets.value.flatMap((a) => {
        const m = moved.find((x) => x.id === a.id)
        if (!m) return [a]
        return belongsHere(m) ? [m] : []
      })
      selected.value = []
      if (openId.value && !assets.value.some((a) => a.id === openId.value)) openId.value = null
      notify.success(r.ids.length === 1 ? t('media.folders.moved') : t('media.movedMany', { n: r.ids.length }))
    } else {
      const f = await api.media.updateFolder(r.folder.id, { parentId: target, revision: r.folder.revision })
      foldersQ.data.value = allFolders.value.map((x) => (x.id === f.id ? f : x))
      notify.success(t('media.folders.moved'))
    }
    moveReq.value = null
    void refreshFolders()
  } catch (e) { folderError(e) } finally { moving.value = false }
}

// ---- thumbnails: short-lived URLs, fetched per page and renewed when they fail
const thumbs = ref<Record<string, string | null>>({})
const renewed = new Set<string>()
async function signThumbs(ids: string[]) {
  const want = ids.filter((x) => !(x in thumbs.value))
  for (let i = 0; i < want.length; i += 60) {
    try {
      const urls = await api.media.readUrls(want.slice(i, i + 60).map((x) => ({ id: x, variant: 'thumb' as const })))
      thumbs.value = { ...thumbs.value, ...Object.fromEntries(urls.map((u) => [u.id, u.url])) }
    } catch { /* tiles show a placeholder; opening a file retries */ }
  }
}
function renewThumb(assetId: string) {
  if (renewed.has(assetId)) return // once per page view: a second failure means the file itself is unavailable
  renewed.add(assetId)
  const { [assetId]: _old, ...rest } = thumbs.value
  thumbs.value = rest
  void signThumbs([assetId])
}

// ---- uploads ----------------------------------------------------------------
const uploads = useMediaUploads(id, {
  onAdded: (a) => {
    void refreshFolders() // file counts
    if (belongsHere(a) && !filtered.value && !assets.value.some((x) => x.id === a.id)) {
      assets.value = [a, ...assets.value]
      void signThumbs([a.id])
    }
    void policyQ.refresh({ silent: true })
  },
})
// A failed upload (storage full, platform paused…) may change what the upload box should say.
watch(() => uploads.failed.value.length, (n, before) => { if (n > (before ?? 0)) void policyQ.refresh({ silent: true }) })
const fileInput = ref<HTMLInputElement | null>(null)
const dragging = ref(0)
function addFiles(list: FileList | File[] | null | undefined) {
  if (!list || !canUpload.value) return
  const max = policy.value?.maxBatch ?? 20
  const files = Array.from(list)
  if (files.length > max) notify.warning(t('media.tooMany', { n: max }))
  uploads.add(files.slice(0, max), [], view.value === 'ready' ? folderId.value : null)
  if (fileInput.value) fileInput.value.value = ''
}
function onDrop(e: DragEvent) {
  dragging.value = 0
  addFiles(e.dataTransfer?.files)
}
const onDragEnter = (e: DragEvent) => { if (canUpload.value && e.dataTransfer?.types.includes('Files')) dragging.value++ }
const onDragLeave = () => { dragging.value = Math.max(0, dragging.value - 1) }
// Leaving while files are still uploading cancels them (their storage is released).
onBeforeRouteLeave(() => !uploads.busy.value || window.confirm(t('media.leaveConfirm')))
/** The page asks before switching brand while uploads are running. */
defineExpose({ busy: uploads.busy })

// ---- details panel ------------------------------------------------------------
const openId = ref<string | null>(null)
const openAsset = computed(() => assets.value.find((a) => a.id === openId.value) ?? null)
function onChanged(a: MediaAsset) {
  if (a.status !== 'ready' || view.value === 'trashed') void refreshFolders()
  const leftView = !belongsHere(a)
  assets.value = leftView ? assets.value.filter((x) => x.id !== a.id) : assets.value.map((x) => (x.id === a.id ? a : x))
  if (leftView) openId.value = null
  void policyQ.refresh({ silent: true })
}
function onRemoved(assetId: string) {
  assets.value = assets.value.filter((x) => x.id !== assetId)
  openId.value = null
  setTimeout(() => policyQ.refresh({ silent: true }), 1500) // bytes are given back once the files are really deleted
}
</script>

<template>
  <div @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="onDragLeave" @drop.prevent="onDrop">
    <!-- Upload + storage -->
    <section v-anim class="card card-pad mb-5 grid gap-5 md:grid-cols-[1fr_minmax(0,18rem)] md:items-center">
      <!-- Uploading is possible for this member, but blocked right now: say why (own storage vs. the whole platform) -->
      <div v-if="canUpload && gateText" class="flex items-start gap-3 rounded-2xl p-4 text-sm" :class="full ? 'bg-danger/10' : 'bg-warning/15'" role="status" data-test="upload-blocked" :data-reason="blockedBy">
        <HardDrive v-if="full" class="mt-0.5 size-5 shrink-0 text-danger" /><PauseCircle v-else class="mt-0.5 size-5 shrink-0 text-warning" />
        <div class="min-w-0">
          <p>{{ gateText }}</p>
          <div v-if="full && policy?.isBillingOwner" class="mt-2 flex flex-wrap gap-2">
            <NuxtLink to="/app/settings#storage" class="btn-secondary btn-sm">{{ t('media.manageStorage') }}</NuxtLink>
            <button type="button" class="btn-ghost btn-sm" @click="view = 'trashed'"><Trash2 class="size-4" />{{ t('media.trash') }}</button>
          </div>
        </div>
      </div>
      <div v-else-if="canUpload" class="rounded-2xl border-2 border-dashed p-4 text-center transition-colors sm:p-5" :class="dragging ? 'border-brand-400 bg-brand-500/5' : 'border-line'">
        <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only" :aria-label="t('media.upload')" data-test="file-input" @change="addFiles(($event.target as HTMLInputElement).files)">
        <button type="button" class="btn-primary" :disabled="full" data-test="upload" @click="fileInput?.click()"><Upload class="size-4" />{{ t('media.upload') }}</button>
        <p class="mt-2 text-xs text-muted">{{ dragging ? t('media.dropHere') : `${t('media.drop')} · ${t('media.rules', { mb: maxMb, n: policy?.maxBatch ?? 20 })}` }}</p>
        <p v-if="currentFolder && view === 'ready'" class="mt-1.5 inline-flex items-center gap-1 rounded-full bg-brand-500/10 px-2.5 py-0.5 text-xs font-semibold text-brand-600 dark:text-brand-300" data-test="upload-into"><FolderOpen class="size-3.5" />{{ t('media.folders.uploadInto', { name: currentFolder.name }) }}</p>
      </div>
      <div v-else-if="policy" class="flex items-start gap-3 rounded-2xl bg-surface-2 p-4 text-sm">
        <CloudOff v-if="!policy.uploadsEnabled" class="mt-0.5 size-5 shrink-0 text-muted" />
        <Lock v-else class="mt-0.5 size-5 shrink-0 text-muted" />
        <p class="text-muted">{{ !policy.uploadsEnabled ? t('media.disabled') : brand.archivedAt ? t('media.archived') : t('media.viewOnly') }}</p>
      </div>
      <div v-else class="h-20 animate-pulse rounded-2xl bg-surface-2" />
      <MediaStorageMeter v-if="policy?.usage" :usage="policy.usage" :brand-bytes="policy.brandBytes" />
      <div v-else class="space-y-1.5 text-xs text-muted">
        <!-- Collaborators: room left and a warning, not the owner's billing details -->
        <p v-if="policy?.status && policy.status.level !== 'ok'" class="font-semibold" :class="policy.status.level === 'warning' ? 'text-warning' : 'text-danger'" data-test="storage-level">
          {{ policy.status.level === 'full' ? t('media.levelFull') : policy.status.level === 'critical' ? t('media.levelCritical') : t('media.levelFilling') }}<template v-if="policy.status.availableBytes !== null"> · {{ t('media.storageLeft', { n: formatStorage(policy.status.availableBytes) }) }}</template>
        </p>
        <p class="flex items-start gap-2"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('media.privateNote') }}</p>
      </div>
    </section>

    <MediaUploadQueue v-if="uploads.items.value.length" class="mb-5" :items="uploads.items.value" :max-mb="maxMb"
      @cancel="uploads.cancel" @retry="uploads.retry" @retry-failed="uploads.retryFailed" @clear="uploads.clearFinished" />

    <!-- Where am I: library › folder › subfolder, plus "New folder" -->
    <div v-if="view === 'ready'" v-anim class="mb-3 flex flex-wrap items-center gap-2">
      <nav class="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-sm" :aria-label="t('media.folders.location')" data-test="breadcrumb">
        <button type="button" class="inline-flex items-center gap-1.5 rounded-xl px-2 py-1 font-semibold transition hover:bg-surface-2" :class="folderId ? 'text-muted' : 'text-fg'" :aria-current="!folderId ? 'page' : undefined" @click="openFolder(null)">
          <Images class="size-4" />{{ t('media.title') }}
        </button>
        <template v-for="(c, i) in crumbs" :key="c.id">
          <ChevronRight class="size-4 shrink-0 text-muted/60" />
          <button type="button" class="max-w-[14rem] truncate rounded-xl px-2 py-1 font-semibold transition hover:bg-surface-2" :class="i === crumbs.length - 1 ? 'text-fg' : 'text-muted'"
            :aria-current="i === crumbs.length - 1 ? 'page' : undefined" @click="openFolder(c.id)">{{ c.name }}</button>
        </template>
      </nav>
      <button v-if="canEdit" type="button" class="btn-secondary btn-sm" data-test="new-folder" @click="startNewFolder"><FolderPlus class="size-4" />{{ t('media.folders.newFolder') }}</button>
    </div>

    <!-- Toolbar -->
    <div v-anim class="mb-4 flex flex-wrap items-center gap-2">
      <div class="segmented" role="group">
        <button type="button" :aria-pressed="view === 'ready'" data-test="view-library" @click="view = 'ready'"><Images class="mr-1.5 inline size-4" />{{ t('media.library') }}</button>
        <button type="button" :aria-pressed="view === 'trashed'" data-test="view-trash" @click="view = 'trashed'"><Trash2 class="mr-1.5 inline size-4" />{{ t('media.trash') }}</button>
      </div>
      <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('media.platforms')">
        <button type="button" class="chip border py-1.5 transition" :class="!platform ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="!platform" @click="platform = null">{{ t('activity.filters.all') }}</button>
        <button v-for="p in MEDIA_PLATFORMS" :key="p" type="button" class="chip gap-1.5 border py-1.5 transition" :class="platform === p ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="platform === p" :data-filter="p" @click="platform = platform === p ? null : p">
          <UiPlatformBadge :platform="p" size="xs" />{{ PLATFORM_META[p].label }}
        </button>
        <button type="button" class="chip border py-1.5 transition" :class="platform === 'untagged' ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="platform === 'untagged'" @click="platform = platform === 'untagged' ? null : 'untagged'">
          <Ban class="size-3" />{{ t('media.untagged') }}
        </button>
      </div>
      <label class="relative ml-auto w-full sm:w-56">
        <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input v-model="search" type="search" class="input pl-9" :placeholder="t('media.search')" :aria-label="t('media.search')" data-test="search">
      </label>
    </div>

    <!-- Folders inside the open one -->
    <div v-if="showFolders && childFolders.length" class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-test="folders">
      <div v-for="(f, i) in childFolders" :key="f.id" v-anim="Math.min(i, 8)" class="card group relative flex items-center gap-3 p-3 transition hover:-translate-y-0.5 hover:shadow-pop" :data-folder="f.id">
        <button type="button" class="absolute inset-0 rounded-[inherit] focus-visible:ring-2 focus-visible:ring-brand-500" :aria-label="t('media.folders.open', { name: f.name })" @click="openFolder(f.id)" />
        <span class="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-500 transition group-hover:bg-brand-500/15">
          <FolderOpen class="hidden size-5 group-hover:block" /><Folder class="size-5 group-hover:hidden" />
        </span>
        <div class="pointer-events-none min-w-0 flex-1">
          <p class="truncate font-semibold">{{ f.name }}</p>
          <p class="truncate text-xs text-muted">{{ f.fileCount || f.folderCount ? [f.fileCount ? t('media.folders.files', { n: f.fileCount }) : '', f.folderCount ? t('media.folders.subfolders', { n: f.folderCount }) : ''].filter(Boolean).join(' · ') : t('media.folders.empty') }}</p>
        </div>
        <button v-if="canEdit" type="button" class="btn-ghost relative z-10 size-9 shrink-0 rounded-xl p-0" :aria-label="t('media.folders.options', { name: f.name })" data-test="folder-options" @click="editFolder = f">
          <MoreHorizontal class="mx-auto size-4" />
        </button>
      </div>
    </div>

    <!-- Files -->
    <UiErrorState v-if="listError" :error="listError" @retry="load(true)" />
    <div v-else-if="!loaded" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      <div v-for="n in 10" :key="n" class="aspect-[4/5] animate-pulse rounded-3xl bg-surface-2" />
    </div>
    <UiEmptyState v-else-if="!assets.length && view === 'trashed'" :icon="Trash2" :title="t('media.emptyTrash')" :message="t('media.emptyTrashBody', { n: policy?.trashDays ?? 7 })" />
    <UiEmptyState v-else-if="!assets.length && filtered" :icon="Search" :title="t('media.emptyFiltered')" :message="t('media.emptyFilteredBody')" />
    <template v-else-if="!assets.length && showFolders && childFolders.length" />
    <UiEmptyState v-else-if="!assets.length && folderId" :icon="FolderOpen" :title="t('media.folders.emptyFolder')" :message="t('media.folders.emptyFolderBody')">
      <button v-if="canUpload" type="button" class="btn-primary" :disabled="full" @click="fileInput?.click()"><Upload class="size-4" />{{ t('media.upload') }}</button>
    </UiEmptyState>
    <UiEmptyState v-else-if="!assets.length" :icon="Images" :title="t('media.empty')" :message="t('media.emptyBody')">
      <button v-if="canUpload" type="button" class="btn-primary" :disabled="full" @click="fileInput?.click()"><Upload class="size-4" />{{ t('media.upload') }}</button>
      <button v-if="canEdit" type="button" class="btn-secondary" @click="startNewFolder"><FolderPlus class="size-4" />{{ t('media.folders.newFolder') }}</button>
    </UiEmptyState>
    <template v-else>
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-test="grid">
        <MediaCard v-for="(a, i) in assets" :key="a.id" v-anim="Math.min(i, 10)" :asset="a" :url="thumbs[a.id] ?? null"
          :selectable="canSelect" :selected="selected.includes(a.id)" :selecting="selecting" :folder-label="searchQ ? pathLabel(a.folderId) : null"
          @open="openId = a.id" @toggle="toggleSelect(a.id)" @broken="renewThumb(a.id)" />
      </div>
      <div v-if="cursor" class="mt-5 text-center">
        <button type="button" class="btn-secondary" :disabled="loading" @click="load(false)"><Loader2 v-if="loading" class="size-4 animate-spin" />{{ t('media.loadMore') }}</button>
      </div>
    </template>

    <!-- Selection bar -->
    <Transition enter-from-class="translate-y-4 opacity-0" leave-to-class="translate-y-4 opacity-0" enter-active-class="transition duration-200" leave-active-class="transition duration-150">
      <div v-if="selecting" class="fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-xl items-center gap-2 rounded-2xl border border-line bg-surface p-2 pl-4 shadow-pop lg:bottom-6" role="toolbar" :aria-label="t('media.selected', { n: selected.length })" data-test="selection-bar">
        <span class="min-w-0 flex-1 truncate text-sm font-semibold">{{ t('media.selected', { n: selected.length }) }}</span>
        <button type="button" class="btn-secondary btn-sm" :disabled="bulkBusy" data-test="move-selected" @click="moveSelected"><FolderInput class="size-4" />{{ t('media.moveSelected') }}</button>
        <button v-if="canTrash" type="button" class="btn-secondary btn-sm text-danger" :disabled="bulkBusy" data-test="trash-selected" @click="trashSelected">
          <Loader2 v-if="bulkBusy" class="size-4 animate-spin" /><Trash2 v-else class="size-4" /><span class="max-sm:sr-only">{{ t('media.trashSelected') }}</span>
        </button>
        <button type="button" class="btn-ghost btn-sm" :aria-label="t('media.clearSelection')" @click="selected = []"><X class="size-4" /></button>
      </div>
    </Transition>

    <MediaDetails :asset="openAsset" :can-edit="canEdit" :can-purge="canPurge" :trash-days="policy?.trashDays ?? 7" :folder-path="openAsset ? pathLabel(openAsset.folderId) : null"
      @close="openId = null" @changed="onChanged" @removed="onRemoved" @move="moveAsset" />

    <!-- New folder -->
    <SidePanel :open="newFolderOpen" size="sm" :guard="false" :title="t('media.folders.newFolder')" :subtitle="t('media.folders.in', { place: currentFolder?.name ?? t('media.title') })" @close="newFolderOpen = false">
      <form id="new-folder-form" @submit.prevent="createFolder">
        <label class="label" for="new-folder-name">{{ t('media.folders.name') }}</label>
        <input id="new-folder-name" v-model="newFolderName" class="input" maxlength="80" :placeholder="t('media.folders.namePh')" required autofocus>
      </form>
      <template #footer>
        <button type="submit" form="new-folder-form" class="btn-primary w-full" :disabled="!newFolderName.trim() || creating" data-test="create-folder">
          <Loader2 v-if="creating" class="size-4 animate-spin" /><FolderPlus v-else class="size-4" />{{ t('media.folders.create') }}
        </button>
      </template>
    </SidePanel>

    <MediaFolderPanel :folder="editFolder" :folders="allFolders" :can-trash="canTrash" :trash-days="policy?.trashDays ?? 7"
      @close="editFolder = null" @changed="onFolderChanged" @deleted="onFolderDeleted" @move="moveFolder" />
    <MediaFolderPicker :open="!!moveReq" :folders="allFolders" :title="t('media.picker.title')" :subtitle="moveReq?.title" :current="moveCurrent" :disabled-ids="moveDisabled" :busy="moving"
      @close="moveReq = null" @pick="doMove" />
  </div>
</template>
