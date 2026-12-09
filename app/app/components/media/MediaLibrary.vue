<script setup lang="ts">
import { Ban, ChevronRight, CloudOff, CloudUpload, Folder, HardDrive, PauseCircle, FolderInput, FolderOpen, FolderPlus, Images, Info, Link2, Loader2, Lock, MoreHorizontal, Plus, Search, Trash2, X } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import type { Brand, MediaAsset, MediaFolder, MediaKindFilter, MediaPlatform, MediaSourceFilter } from '~/types'
import { MEDIA_PLATFORMS } from '~/types'

/**
 * A brand's media library (plannity-context-backblaze-b2.md §12): upload,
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
/** Links work on every plan and need no storage provider (plannity-hybrid-media-spec.md §2). */
const canAddLink = computed(() => !!policy.value?.externalLinksEnabled && !!policy.value?.canUpload && !brand.value?.locked)
const addOpen = ref(false)

// ---- folders: the open one lives in the URL (?folder=…), so back/forward and reload keep the place
const route = useRoute()
const router = useRouter()
const foldersQ = useQuery(() => api.media.folders(id.value), { watch: [id] })
const allFolders = computed(() => foldersQ.data.value ?? [])
const folderId = computed(() => (typeof route.query.folder === 'string' && route.query.folder) || null)
const currentFolder = computed(() => allFolders.value.find((f) => f.id === folderId.value) ?? null)
const byName = (a: MediaFolder, b: MediaFolder) => a.name.localeCompare(b.name)
const childFolders = computed(() => allFolders.value.filter((f) => f.parentId === shownFolderId.value).sort(byName))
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
/** The folder whose files are on screen: lags `folderId` while the next folder loads, so tiles and files change together. */
const shownFolderId = ref<string | null>(null)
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
const kind = ref<MediaKindFilter | ''>('')
const source = ref<MediaSourceFilter | ''>('')
const kindOptions = computed(() => [
  { value: '' as const, label: `${t('media.filters.type')}: ${t('media.filters.all')}` },
  ...(['image', 'video', 'external'] as const).map((k) => ({ value: k, label: t(`media.filters.${k}`) })),
])
const sourceOptions = computed(() => [
  { value: '' as const, label: `${t('media.filters.source')}: ${t('media.filters.all')}` },
  ...(['native', 'drive', 'dropbox', 'published'] as const).map((k) => ({ value: k, label: t(`media.filters.${k}`) })),
])
// In the phone filter panel each field is labelled, so "all" drops its "Type: " prefix.
const plainAll = <T,>(o: { value: T; label: string }[]) => [{ ...o[0]!, label: t('media.filters.all') }, ...o.slice(1)]
const search = ref('')
const mediaChips = computed(() => [
  platform.value && { key: 'platform', label: platform.value === 'untagged' ? t('media.untagged') : PLATFORM_META[platform.value].label },
  kind.value && { key: 'kind', label: kindOptions.value.find((o) => o.value === kind.value)?.label ?? kind.value },
  source.value && { key: 'source', label: sourceOptions.value.find((o) => o.value === source.value)?.label ?? source.value },
].filter(Boolean) as { key: string; label: string }[])
function removeMediaChip(k: string) { if (k === 'platform') platform.value = null; if (k === 'kind') kind.value = ''; if (k === 'source') source.value = '' }
const searchQ = ref('')
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { searchQ.value = v.trim() }, 300) })

const assets = ref<MediaAsset[]>([])
const cursor = ref<string | null>(null)
const loading = ref(false)
const loaded = ref(false)
const listError = ref<ApiError | null>(null)
// Switching folder/filter: the old grid stays (dimmed) for a moment; if the next one takes longer,
// a skeleton takes its place. Either way the new grid slides in as one piece (see <Transition>).
const listKey = computed(() => `${id.value}|${view.value}|${folderId.value ?? ''}|${platform.value ?? ''}|${kind.value}|${source.value}|${searchQ.value}`)
const shownKey = ref<string | null>(null)
const slowSwap = ref(false)
let slowTimer: ReturnType<typeof setTimeout> | undefined
const swapping = computed(() => loading.value && shownKey.value !== listKey.value)
const contentKey = computed(() => (!loaded.value || (swapping.value && slowSwap.value) ? `sk:${listKey.value}` : shownKey.value ?? 'init'))
const showSkeleton = computed(() => contentKey.value.startsWith('sk:'))
let listSeq = 0
async function load(reset = true) {
  const seq = ++listSeq
  const key = listKey.value
  const fid = folderId.value
  loading.value = true
  listError.value = null
  clearTimeout(slowTimer)
  slowSwap.value = false
  if (reset && shownKey.value !== key) slowTimer = setTimeout(() => { if (seq === listSeq) slowSwap.value = true }, 180)
  try {
    // Search looks through the whole library; otherwise only the open folder.
    const folder = view.value === 'trashed' ? undefined : searchQ.value ? 'all' : folderId.value ?? 'root'
    const r = await api.media.list(id.value, { status: view.value, folder, platform: platform.value ?? undefined, kind: kind.value || undefined, source: source.value || undefined, q: searchQ.value || undefined, cursor: reset ? null : cursor.value, limit: 40 })
    if (seq !== listSeq) return
    assets.value = reset ? r.data : [...assets.value, ...r.data.filter((a) => !assets.value.some((x) => x.id === a.id))]
    cursor.value = r.nextCursor
    if (reset) { shownKey.value = key; shownFolderId.value = fid }
    loaded.value = true
    void signThumbs(r.data.filter((a) => a.source !== 'external').map((a) => a.id))
  } catch (e) {
    if (seq === listSeq) { listError.value = toApiError(e); shownKey.value = key; shownFolderId.value = fid }
  } finally {
    if (seq === listSeq) { loading.value = false; clearTimeout(slowTimer); slowSwap.value = false }
  }
}
watch([id, view, platform, kind, source, searchQ, folderId], () => load(true), { immediate: true })
const filtered = computed(() => !!platform.value || !!kind.value || !!source.value || !!searchQ.value)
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
watch([id, view, folderId, platform, kind, source, searchQ], () => { selected.value = [] })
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
const browse = () => fileInput.value?.click()
/** Where a drop or pick on this screen uploads to: the open folder (top level in the trash or search). */
const uploadFolder = () => (view.value === 'ready' && !searchQ.value ? folderId.value : null)

/**
 * Queues picked or dropped files. Before anything starts: only JPG/PNG/WebP within the size limit,
 * at most `maxBatch` at once, and only as many as fit in the storage left (each upload reserves its
 * size plus its thumbnail; files already waiting in the queue count too). The server checks again.
 */
const adding = ref(false)
async function addFiles(list: FileList | File[] | null | undefined, folder: string | null = uploadFolder()) {
  const all = Array.from(list ?? [])
  if (fileInput.value) fileInput.value.value = ''
  if (!all.length || adding.value) return
  if (!canUpload.value) { if (policy.value && !policy.value.uploadsEnabled) notify.warning(t('media.disabled')); return }
  if (gateText.value) { notify.warning(gateText.value); return }
  adding.value = true
  try {
    const p = policy.value!
    const types = p.allowedTypes?.length ? p.allowedTypes : ['image/jpeg', 'image/png', 'image/webp']
    const isImage = (f: File) => types.includes(f.type) || (!f.type && /\.(jpe?g|png|webp)$/i.test(f.name))
    const wrongType = all.filter((f) => !isImage(f)).length
    const tooBig = all.filter((f) => isImage(f) && f.size > p.maxImageBytes).length
    let files = all.filter((f) => isImage(f) && f.size <= p.maxImageBytes)
    const max = p.maxBatch ?? 20
    const overBatch = Math.max(0, files.length - max)
    files = files.slice(0, max)

    // Fresh numbers: other uploads (here or in another tab) may have used space since the page loaded.
    try { await policyQ.refresh({ silent: true }) } catch { /* use what we have */ }
    const avail = policy.value?.status?.availableBytes
    let noRoom = 0
    if (typeof avail === 'number') {
      const extra = policy.value?.reserveExtraBytes ?? 256_000
      let room = avail - uploads.items.value.filter((i) => i.state === 'waiting').reduce((sum, i) => sum + i.size + extra, 0)
      files = files.filter((f) => {
        if (f.size + extra > room) { noRoom++; return false }
        room -= f.size + extra
        return true
      })
    }
    if (files.length) uploads.add(files, [], folder)

    const skipped = [
      wrongType && t('media.skip.type', { n: wrongType }),
      tooBig && t('media.skip.size', { n: tooBig, mb: maxMb.value }),
      overBatch && t('media.skip.batch', { n: overBatch, max }),
      noRoom && t('media.skip.space', { n: noRoom, left: formatStorage(Math.max(0, avail ?? 0)) }),
    ].filter(Boolean) as string[]
    if (skipped.length) {
      notify.warning(files.length ? t('media.skip.someAdded', { n: files.length, total: all.length }) : t('media.skip.noneAdded'), skipped.join(' · '),
        noRoom && policy.value?.isBillingOwner ? { action: { label: t('media.manageStorage'), handler: () => navigateTo('/app/settings#storage') } } : undefined)
    }
  } finally {
    adding.value = false
  }
}

// ---- drag & drop: anywhere on the library uploads into the open folder; onto a folder tile, into that folder
const dragging = ref(0)
const dropTarget = ref<string | null>(null)
const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
const onDragEnter = (e: DragEvent) => { if (canUpload.value && hasFiles(e)) dragging.value++ }
const onDragLeave = (e: DragEvent) => { if (hasFiles(e)) dragging.value = Math.max(0, dragging.value - 1) }
function onDragOver(e: DragEvent) {
  if (!hasFiles(e) || !e.dataTransfer) return
  e.dataTransfer.dropEffect = canUpload.value && !gateText.value ? 'copy' : 'none'
}
function onDrop(e: DragEvent) {
  dragging.value = 0
  const target = dropTarget.value
  dropTarget.value = null
  if (hasFiles(e)) void addFiles(e.dataTransfer?.files, target ?? uploadFolder())
}
function onFolderDragOver(f: MediaFolder, e: DragEvent) {
  if (!hasFiles(e) || !canUpload.value) return
  dropTarget.value = f.id
}
function onFolderDragLeave(f: MediaFolder, e: DragEvent) {
  const to = e.relatedTarget as Node | null
  if (dropTarget.value === f.id && !(to && (e.currentTarget as HTMLElement).contains(to))) dropTarget.value = null
}
watch(dragging, (n) => { if (!n) dropTarget.value = null })
const dropLabel = computed(() => {
  const target = dropTarget.value ? allFolders.value.find((f) => f.id === dropTarget.value) : null
  const name = target?.name ?? (uploadFolder() ? currentFolder.value?.name : null)
  return name ? t('media.dropInto', { name }) : t('media.dropIntoLibrary')
})

/** Files still uploading into the folder on screen: shown as tiles where they will land. */
const pendingHere = computed(() => (view.value === 'ready' && !searchQ.value && !platform.value && !kind.value && !source.value && !showSkeleton.value
  ? uploads.items.value.filter((i) => i.folderId === shownFolderId.value && i.state !== 'ready' && i.state !== 'cancelled')
  : []))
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
/** A link was added: show it where it belongs (it uses no storage, but folder counts change). */
function onLinkAdded(a: MediaAsset) {
  addOpen.value = false
  void refreshFolders()
  if (belongsHere(a) && !filtered.value && !assets.value.some((x) => x.id === a.id)) assets.value = [a, ...assets.value]
  openId.value = a.id
  void policyQ.refresh({ silent: true })
}
function onRemoved(assetId: string) {
  assets.value = assets.value.filter((x) => x.id !== assetId)
  openId.value = null
  setTimeout(() => policyQ.refresh({ silent: true }), 1500) // bytes are given back once the files are really deleted
}
</script>

<template>
  <div @dragenter.prevent="onDragEnter" @dragover.prevent="onDragOver" @dragleave="onDragLeave" @drop.prevent="onDrop">
    <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only" tabindex="-1" aria-hidden="true" data-test="file-input" @change="addFiles(($event.target as HTMLInputElement).files)">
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
      <!-- No upload button: files are dropped onto the library (or picked with "choose files", which phones need) -->
      <div v-else-if="canUpload" class="flex items-center gap-3 rounded-2xl border-2 border-dashed p-3.5 transition-colors duration-200 sm:p-4" :class="dragging ? 'border-brand-400 bg-brand-500/5' : 'border-line'" data-test="drop-hint">
        <span class="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-500 transition-transform duration-200" :class="dragging ? 'scale-110' : ''"><Loader2 v-if="adding" class="size-5 animate-spin" /><CloudUpload v-else class="size-5" /></span>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold">
            {{ dragging ? dropLabel : t('media.dropAnywhere') }}
            <button v-if="!dragging" type="button" class="font-semibold text-brand-600 underline-offset-2 hover:underline dark:text-brand-300" data-test="upload" @click="browse">{{ t('media.browse') }}</button>
          </p>
          <p class="mt-0.5 text-xs text-muted">{{ t('media.rules', { mb: maxMb, n: policy?.maxBatch ?? 20 }) }}</p>
          <p v-if="currentFolder && view === 'ready'" class="mt-1.5 inline-flex items-center gap-1 rounded-full bg-brand-500/10 px-2.5 py-0.5 text-xs font-semibold text-brand-600 dark:text-brand-300" data-test="upload-into"><FolderOpen class="size-3.5" />{{ t('media.folders.uploadInto', { name: currentFolder.name }) }}</p>
        </div>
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
        <TransitionGroup name="crumb">
          <span v-for="(c, i) in crumbs" :key="c.id" class="inline-flex items-center gap-1">
            <ChevronRight class="size-4 shrink-0 text-muted/60" />
            <button type="button" class="max-w-[14rem] truncate rounded-xl px-2 py-1 font-semibold transition hover:bg-surface-2" :class="i === crumbs.length - 1 ? 'text-fg' : 'text-muted'"
              :aria-current="i === crumbs.length - 1 ? 'page' : undefined" @click="openFolder(c.id)">{{ c.name }}</button>
          </span>
        </TransitionGroup>
        <Loader2 v-if="swapping" class="ml-1 size-4 animate-spin text-muted" aria-hidden="true" />
      </nav>
      <button v-if="canEdit" type="button" class="btn-secondary btn-sm" data-test="new-folder" @click="startNewFolder"><FolderPlus class="size-4" />{{ t('media.folders.newFolder') }}</button>
      <button v-if="canAddLink" type="button" class="btn-primary btn-sm" data-test="add-media" @click="addOpen = true"><Plus class="size-4" />{{ t('media.ext.addTitle') }}</button>
    </div>

    <!-- Toolbar -->
    <UiFilterBar v-model:search="search" :search-placeholder="t('media.search')" :active-count="mediaChips.length" :chips="mediaChips" @clear="platform = null; kind = ''; source = ''" @remove="removeMediaChip">
      <template #lead>
        <div class="segmented shrink-0" role="group">
          <button type="button" :aria-pressed="view === 'ready'" :aria-label="t('media.library')" data-test="view-library" @click="view = 'ready'"><Images class="inline size-4 sm:mr-1.5" /><span class="max-sm:hidden">{{ t('media.library') }}</span></button>
          <button type="button" :aria-pressed="view === 'trashed'" :aria-label="t('media.trash')" data-test="view-trash" @click="view = 'trashed'"><Trash2 class="inline size-4 sm:mr-1.5" /><span class="max-sm:hidden">{{ t('media.trash') }}</span></button>
        </div>
      </template>
      <template #filters="{ mobile }">
        <UiFilterField :label="t('media.platforms')" :mobile="mobile">
          <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('media.platforms')">
            <button type="button" class="chip border py-1.5 transition" :class="!platform ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="!platform" @click="platform = null">{{ t('activity.filters.all') }}</button>
            <button v-for="p in MEDIA_PLATFORMS" :key="p" type="button" class="chip gap-1.5 border py-1.5 transition" :class="platform === p ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="platform === p" :data-filter="p" @click="platform = platform === p ? null : p">
              <UiPlatformBadge :platform="p" size="xs" />{{ PLATFORM_META[p].label }}
            </button>
            <button type="button" class="chip border py-1.5 transition" :class="platform === 'untagged' ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="platform === 'untagged'" @click="platform = platform === 'untagged' ? null : 'untagged'">
              <Ban class="size-3" />{{ t('media.untagged') }}
            </button>
          </div>
        </UiFilterField>
        <UiFilterField :label="t('media.filters.type')" :mobile="mobile"><UiSelect v-model="kind" :options="mobile ? plainAll(kindOptions) : kindOptions" :size="mobile ? 'md' : 'pill'" :active="!!kind" :aria-label="t('media.filters.type')" data-test="filter-kind" /></UiFilterField>
        <UiFilterField :label="t('media.filters.source')" :mobile="mobile"><UiSelect v-model="source" :options="mobile ? plainAll(sourceOptions) : sourceOptions" :size="mobile ? 'md' : 'pill'" :active="!!source" :aria-label="t('media.filters.source')" data-test="filter-source" /></UiFilterField>
      </template>
    </UiFilterBar>

    <!-- Folders + files. One piece per folder/filter: it fades out, and the next one slides in once loaded. -->
    <div class="relative min-h-[18rem]" data-test="drop-zone">
      <Transition name="media-swap" mode="out-in">
        <div :key="contentKey" class="transition-opacity duration-200" :class="swapping && !slowSwap && 'pointer-events-none opacity-60'" :aria-busy="swapping || undefined">
          <UiErrorState v-if="listError && !showSkeleton" :error="listError" @retry="load(true)" />
          <!-- Skeleton in the grid's own shape (first load, or a folder that takes a moment) -->
          <div v-else-if="showSkeleton">
            <div v-if="view === 'ready' && !searchQ && allFolders.some((f) => f.parentId === folderId)" class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div v-for="n in Math.min(4, allFolders.filter((f) => f.parentId === folderId).length)" :key="n" class="skeleton h-[4.25rem]" />
            </div>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div v-for="n in 10" :key="n" class="card overflow-hidden"><div class="shimmer aspect-square" /><div class="space-y-1.5 px-3 py-3"><div class="skeleton h-3.5 w-3/4 rounded-md" /><div class="skeleton h-3 w-1/2 rounded-md" /></div></div>
            </div>
          </div>
          <template v-else>
            <!-- Folders inside the open one (drop files onto one to upload straight into it) -->
            <div v-if="showFolders && childFolders.length" class="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-test="folders">
              <div v-for="(f, i) in childFolders" :key="f.id" class="folder-in card group relative flex items-center gap-3 p-3 transition duration-200 hover:-translate-y-0.5 hover:shadow-pop"
                :class="dropTarget === f.id && 'scale-[1.02] ring-2 ring-brand-500 shadow-pop'" :style="{ '--i': Math.min(i, 8) }" :data-folder="f.id"
                @dragover.prevent="onFolderDragOver(f, $event)" @dragleave="onFolderDragLeave(f, $event)">
                <button type="button" class="absolute inset-0 rounded-[inherit] focus-visible:ring-2 focus-visible:ring-brand-500" :aria-label="t('media.folders.open', { name: f.name })" @click="openFolder(f.id)" />
                <span class="folder-icon grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-500 transition group-hover:bg-brand-500/15" :class="dropTarget === f.id && 'bg-brand-500 text-white'">
                  <FolderOpen class="size-5" :class="dropTarget === f.id ? 'block' : 'hidden group-hover:block'" /><Folder class="size-5" :class="dropTarget === f.id ? 'hidden' : 'group-hover:hidden'" />
                </span>
                <div class="folder-text pointer-events-none min-w-0 flex-1">
                  <p class="truncate font-semibold">{{ f.name }}</p>
                  <p class="truncate text-xs text-muted">{{ dropTarget === f.id ? t('media.dropInto', { name: f.name }) : f.fileCount || f.folderCount ? [f.fileCount ? t('media.folders.files', { n: f.fileCount }) : '', f.folderCount ? t('media.folders.subfolders', { n: f.folderCount }) : ''].filter(Boolean).join(' · ') : t('media.folders.empty') }}</p>
                </div>
                <button v-tip="t('media.folders.options', { name: f.name })" v-if="canEdit" type="button" class="btn-ghost relative z-10 size-9 shrink-0 rounded-xl p-0" :aria-label="t('media.folders.options', { name: f.name })" data-test="folder-options" @click="editFolder = f">
                  <MoreHorizontal class="mx-auto size-4" />
                </button>
              </div>
            </div>

            <UiEmptyState v-if="!assets.length && !pendingHere.length && view === 'trashed'" :icon="Trash2" :title="t('media.emptyTrash')" :message="t('media.emptyTrashBody', { n: policy?.trashDays ?? 7 })" />
            <UiEmptyState v-else-if="!assets.length && !pendingHere.length && filtered" :icon="Search" :title="t('media.emptyFiltered')" :message="t('media.emptyFilteredBody')" />
            <template v-else-if="!assets.length && !pendingHere.length && showFolders && childFolders.length" />
            <UiEmptyState v-else-if="!assets.length && !pendingHere.length" :icon="shownFolderId ? FolderOpen : Images" :title="shownFolderId ? t('media.folders.emptyFolder') : t('media.empty')" :message="shownFolderId ? t('media.folders.emptyFolderBody') : t('media.emptyBody')">
              <button v-if="canUpload && !gateText" type="button" class="flex w-full max-w-md flex-col items-center gap-1.5 rounded-3xl border-2 border-dashed border-line p-6 text-sm text-muted transition hover:border-brand-400 hover:bg-brand-500/5" data-test="empty-drop" @click="browse">
                <CloudUpload class="size-7 text-brand-500" /><span class="font-semibold text-fg">{{ t('media.dropAnywhere') }}</span><span>{{ t('media.orBrowse') }}</span>
              </button>
              <button v-if="canAddLink" type="button" class="btn-secondary" @click="addOpen = true"><Link2 class="size-4" />{{ t('media.ext.add') }}</button>
              <button v-if="canEdit && !shownFolderId" type="button" class="btn-secondary" @click="startNewFolder"><FolderPlus class="size-4" />{{ t('media.folders.newFolder') }}</button>
            </UiEmptyState>
            <template v-else>
              <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-test="grid">
                <MediaUploadTile v-for="it in pendingHere" :key="it.key" class="tile-in" :item="it" :max-mb="maxMb" @cancel="uploads.cancel(it)" @retry="uploads.retry(it)" />
                <MediaCard v-for="(a, i) in assets" :key="a.id" class="tile-in" :style="{ '--i': Math.min(i, 12) }" :asset="a" :url="thumbs[a.id] ?? null"
                  :selectable="canSelect" :selected="selected.includes(a.id)" :selecting="selecting" :folder-label="searchQ ? pathLabel(a.folderId) : null"
                  @open="openId = a.id" @toggle="toggleSelect(a.id)" @broken="renewThumb(a.id)" />
              </div>
              <div v-if="cursor" class="mt-5 text-center">
                <button type="button" class="btn-secondary" :disabled="loading" @click="load(false)"><Loader2 v-if="loading" class="size-4 animate-spin" />{{ t('media.loadMore') }}</button>
              </div>
            </template>
          </template>
        </div>
      </Transition>

      <!-- Drop overlay: files being dragged over the library -->
      <Transition enter-from-class="opacity-0 scale-[0.99]" leave-to-class="opacity-0" enter-active-class="transition duration-150 ease-out" leave-active-class="transition duration-150">
        <div v-if="dragging && canUpload && !gateText" class="pointer-events-none absolute -inset-2 z-30 rounded-[1.75rem] border-2 border-dashed border-brand-400 bg-brand-500/[0.06] backdrop-blur-[1px]" data-test="drop-overlay">
          <div class="sticky top-1/3 mx-auto mt-16 flex w-fit items-center gap-2 rounded-full bg-brand-500 px-4 py-2 text-sm font-semibold text-white shadow-pop">
            <CloudUpload class="size-4" />{{ dropLabel }}
          </div>
        </div>
      </Transition>
    </div>

    <!-- Selection bar -->
    <Transition enter-from-class="translate-y-4 opacity-0" leave-to-class="translate-y-4 opacity-0" enter-active-class="transition duration-200" leave-active-class="transition duration-150">
      <div v-if="selecting" class="fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-xl items-center gap-2 rounded-2xl border border-line bg-surface p-2 pl-4 shadow-pop lg:bottom-6" role="toolbar" :aria-label="t('media.selected', { n: selected.length })" data-test="selection-bar">
        <span class="min-w-0 flex-1 truncate text-sm font-semibold">{{ t('media.selected', { n: selected.length }) }}</span>
        <button type="button" class="btn-secondary btn-sm" :disabled="bulkBusy" data-test="move-selected" @click="moveSelected"><FolderInput class="size-4" />{{ t('media.moveSelected') }}</button>
        <button v-if="canTrash" type="button" class="btn-secondary btn-sm text-danger" :disabled="bulkBusy" data-test="trash-selected" @click="trashSelected">
          <Loader2 v-if="bulkBusy" class="size-4 animate-spin" /><Trash2 v-else class="size-4" /><span class="max-sm:sr-only">{{ t('media.trashSelected') }}</span>
        </button>
        <button v-tip="t('media.clearSelection')" type="button" class="btn-ghost btn-sm" :aria-label="t('media.clearSelection')" @click="selected = []"><X class="size-4" /></button>
      </div>
    </Transition>

    <MediaDetails :asset="openAsset" :can-edit="canEdit" :can-purge="canPurge" :trash-days="policy?.trashDays ?? 7" :folder-path="openAsset ? pathLabel(openAsset.folderId) : null"
      @close="openId = null" @changed="onChanged" @removed="onRemoved" @move="moveAsset" />

    <MediaAddPanel :open="addOpen" :brand-id="id" :policy="policy ?? null" :folder-id="uploadFolder()" :folder-name="uploadFolder() ? currentFolder?.name ?? null : null"
      @close="addOpen = false" @added="onLinkAdded" @browse="addOpen = false; browse()" />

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

<style scoped>
/* Folder/filter change: the old grid fades out quickly, the new one rises in. */
.media-swap-enter-active { transition: opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1), transform 0.28s cubic-bezier(0.22, 1, 0.36, 1); }
.media-swap-leave-active { transition: opacity 0.12s ease-in; }
.media-swap-enter-from { opacity: 0; transform: translateY(8px); }
.media-swap-leave-to { opacity: 0; }

/* Tiles of a freshly shown grid come in one after another (CSS only: no per-tile observers). */
.tile-in { animation: tile-in 0.42s cubic-bezier(0.22, 1, 0.36, 1) backwards; animation-delay: calc(var(--i, 0) * 28ms); }
@keyframes tile-in {
  from { opacity: 0; transform: translateY(10px) scale(0.98); }
}

/* Folder cards: the card rises with a soft overshoot, then its icon pops open and the name slides in. */
.folder-in { --d: calc(var(--i, 0) * 45ms); animation: folder-in 0.5s cubic-bezier(0.22, 1, 0.36, 1) var(--d) backwards; }
.folder-in .folder-icon { animation: folder-icon 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) calc(var(--d) + 0.16s) backwards; }
.folder-in .folder-text { animation: folder-text 0.4s cubic-bezier(0.22, 1, 0.36, 1) calc(var(--d) + 0.1s) backwards; }
@keyframes folder-in {
  0% { opacity: 0; transform: translateY(14px) scale(0.94); }
  60% { opacity: 1; transform: translateY(-2px) scale(1.01); }
  100% { transform: none; }
}
@keyframes folder-icon {
  0% { opacity: 0; transform: scale(0.5) rotate(-14deg); }
  100% { opacity: 1; transform: none; }
}
@keyframes folder-text {
  from { opacity: 0; transform: translateX(-8px); }
}

.crumb-enter-active, .crumb-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; }
.crumb-enter-from, .crumb-leave-to { opacity: 0; transform: translateX(-6px); }
.crumb-leave-active { position: absolute; }

@media (prefers-reduced-motion: reduce) {
  .media-swap-enter-active, .media-swap-leave-active, .crumb-enter-active, .crumb-leave-active { transition: none; }
  .media-swap-enter-from { transform: none; }
  .tile-in, .folder-in, .folder-in .folder-icon, .folder-in .folder-text { animation: none; }
}
</style>
