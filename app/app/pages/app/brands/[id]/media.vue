<script setup lang="ts">
import { Ban, CloudOff, Images, Info, Loader2, Lock, Search, Trash2, Upload } from '@lucide/vue'
import type { ApiError } from '~/services/api/contract'
import type { MediaAsset, MediaPlatform } from '~/types'
import { MEDIA_PLATFORMS } from '~/types'

/**
 * Brand → Media library (plannity-context-cloudflare-r2.md §12). Images go
 * straight from the browser to private storage, are verified on the server,
 * then appear here. Thumbnails and downloads use short-lived URLs only, so the
 * page never leaks them as a referrer.
 */
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const route = useRoute()
const id = computed(() => String(route.params.id))
const brandQ = useQuery(() => api.brands.get(id.value), { watch: [id] })
const policyQ = useQuery(() => api.media.policy(id.value), { watch: [id] })
useSeoMeta({ title: () => `${t('media.title')} · ${brandQ.data.value?.name ?? ''}` })
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })

const brand = computed(() => brandQ.data.value)
const policy = computed(() => policyQ.data.value)
const canUpload = computed(() => !!policy.value?.uploadsEnabled && !!policy.value?.canUpload)
const canEdit = computed(() => roleCan(brand.value?.myRole, 'media.update') && !brand.value?.locked && !brand.value?.archivedAt)
const canPurge = computed(() => roleCan(brand.value?.myRole, 'media.purge') && !brand.value?.locked)
const full = computed(() => {
  const u = policy.value?.usage
  return !!u && u.usedBytes + u.reservedBytes >= u.limitBytes
})
const maxMb = computed(() => Math.round((policy.value?.maxImageBytes ?? 10_000_000) / 1_000_000))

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
    const r = await api.media.list(id.value, { status: view.value, platform: platform.value ?? undefined, q: searchQ.value || undefined, cursor: reset ? null : cursor.value, limit: 40 })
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
watch([id, view, platform, searchQ], () => load(true), { immediate: true })
const filtered = computed(() => !!platform.value || !!searchQ.value)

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
    if (view.value === 'ready' && !filtered.value && !assets.value.some((x) => x.id === a.id)) {
      assets.value = [a, ...assets.value]
      void signThumbs([a.id])
    }
    void policyQ.refresh({ silent: true })
  },
})
const fileInput = ref<HTMLInputElement | null>(null)
const dragging = ref(0)
function addFiles(list: FileList | File[] | null | undefined) {
  if (!list || !canUpload.value) return
  const max = policy.value?.maxBatch ?? 20
  const files = Array.from(list)
  if (files.length > max) notify.warning(t('media.tooMany', { n: max }))
  uploads.add(files.slice(0, max))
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

// ---- details panel ------------------------------------------------------------
const openId = ref<string | null>(null)
const openAsset = computed(() => assets.value.find((a) => a.id === openId.value) ?? null)
function onChanged(a: MediaAsset) {
  const leftView = a.status !== view.value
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
  <div class="mx-auto max-w-6xl" @dragenter.prevent="onDragEnter" @dragover.prevent @dragleave="onDragLeave" @drop.prevent="onDrop">
    <UiErrorState v-if="brandQ.error.value" :error="brandQ.error.value" @retry="brandQ.refresh()" />
    <UiSkeletonList v-else-if="!brand || !brandQ.ready.value" :rows="3" />
    <template v-else>
      <div class="mb-5 flex items-center gap-4">
        <UiBrandDot v-anim="{ from: 'pop' }" :name="brand.name" :logo="brand.logoUrl" :color="brand.color" :size="56" />
        <div class="min-w-0 flex-1">
          <h1 v-anim="1" class="truncate font-display text-[1.625rem] font-bold sm:text-3xl">{{ brand.name }}</h1>
          <p v-anim="2" class="text-sm text-muted">{{ t('media.subtitle', { brand: brand.name }) }}</p>
        </div>
      </div>
      <BrandTabs :brand-id="brand.id" active="media" />
      <BrandLockBanner :brand="brand" />

      <!-- Upload + storage -->
      <section v-anim class="card card-pad mb-5 grid gap-5 md:grid-cols-[1fr_minmax(0,18rem)] md:items-center">
        <div v-if="canUpload" class="rounded-2xl border-2 border-dashed p-4 text-center transition-colors sm:p-5" :class="dragging ? 'border-brand-400 bg-brand-500/5' : 'border-line'">
          <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only" :aria-label="t('media.upload')" data-test="file-input" @change="addFiles(($event.target as HTMLInputElement).files)">
          <button type="button" class="btn-primary" :disabled="full" data-test="upload" @click="fileInput?.click()"><Upload class="size-4" />{{ t('media.upload') }}</button>
          <p class="mt-2 text-xs text-muted">{{ dragging ? t('media.dropHere') : `${t('media.drop')} · ${t('media.rules', { mb: maxMb, n: policy?.maxBatch ?? 20 })}` }}</p>
        </div>
        <div v-else-if="policy" class="flex items-start gap-3 rounded-2xl bg-surface-2 p-4 text-sm">
          <CloudOff v-if="!policy.uploadsEnabled" class="mt-0.5 size-5 shrink-0 text-muted" />
          <Lock v-else class="mt-0.5 size-5 shrink-0 text-muted" />
          <p class="text-muted">{{ !policy.uploadsEnabled ? t('media.disabled') : brand.archivedAt ? t('media.archived') : t('media.viewOnly') }}</p>
        </div>
        <div v-else class="h-20 animate-pulse rounded-2xl bg-surface-2" />
        <MediaStorageMeter v-if="policy?.usage" :usage="policy.usage" />
        <p v-else class="flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('media.privateNote') }}</p>
      </section>

      <MediaUploadQueue v-if="uploads.items.value.length" class="mb-5" :items="uploads.items.value" :max-mb="maxMb"
        @cancel="uploads.cancel" @retry="uploads.retry" @retry-failed="uploads.retryFailed" @clear="uploads.clearFinished" />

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

      <!-- Grid -->
      <UiErrorState v-if="listError" :error="listError" @retry="load(true)" />
      <div v-else-if="!loaded" class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div v-for="n in 10" :key="n" class="aspect-[4/5] animate-pulse rounded-3xl bg-surface-2" />
      </div>
      <UiEmptyState v-else-if="!assets.length && view === 'trashed'" :icon="Trash2" :title="t('media.emptyTrash')" :message="t('media.emptyTrashBody', { n: policy?.trashDays ?? 7 })" />
      <UiEmptyState v-else-if="!assets.length && filtered" :icon="Search" :title="t('media.emptyFiltered')" :message="t('media.emptyFilteredBody')" />
      <UiEmptyState v-else-if="!assets.length" :icon="Images" :title="t('media.empty')" :message="t('media.emptyBody')">
        <button v-if="canUpload" type="button" class="btn-primary" :disabled="full" @click="fileInput?.click()"><Upload class="size-4" />{{ t('media.upload') }}</button>
      </UiEmptyState>
      <template v-else>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-test="grid">
          <MediaCard v-for="(a, i) in assets" :key="a.id" v-anim="Math.min(i, 10)" :asset="a" :url="thumbs[a.id] ?? null" @open="openId = a.id" @broken="renewThumb(a.id)" />
        </div>
        <div v-if="cursor" class="mt-5 text-center">
          <button type="button" class="btn-secondary" :disabled="loading" @click="load(false)"><Loader2 v-if="loading" class="size-4 animate-spin" />{{ t('media.loadMore') }}</button>
        </div>
      </template>
    </template>

    <MediaDetails :asset="openAsset" :can-edit="canEdit" :can-purge="canPurge" :trash-days="policy?.trashDays ?? 7" @close="openId = null" @changed="onChanged" @removed="onRemoved" />
  </div>
</template>
