import { isApiError } from '~/services/api/contract'
import type { MediaAsset, MediaPlatform } from '~/types'

export type UploadState = 'waiting' | 'uploading' | 'verifying' | 'ready' | 'failed' | 'cancelled'
export interface UploadItem {
  key: string
  file: File
  name: string
  size: number
  /** Local preview of the picked file (object URL), never a server URL. */
  previewUrl: string
  state: UploadState
  pct: number
  errorCode: string | null
  asset: MediaAsset | null
  /** Folder the file goes into (null = top level). */
  folderId: string | null
}

/**
 * The media library's upload queue (plannity-context-backblaze-b2.md §6, §12):
 * a bounded number at a time, per-file progress, cancel, and "retry" for the
 * failed files only — finished ones are never uploaded twice.
 */
export function useMediaUploads(brandId: Ref<string>, opts: { concurrency?: number; onAdded?: (a: MediaAsset) => void } = {}) {
  const api = useApi()
  const items = ref<UploadItem[]>([])
  const controllers = new Map<string, AbortController>()
  const concurrency = () => Math.max(1, opts.concurrency ?? 3)
  let seq = 0
  const tags = new Map<string, MediaPlatform[]>()
  const dest = new Map<string, string | null>() // folder each file goes into

  const active = computed(() => items.value.filter((i) => i.state === 'uploading' || i.state === 'verifying' || i.state === 'waiting'))
  const busy = computed(() => active.value.length > 0)
  const failed = computed(() => items.value.filter((i) => i.state === 'failed'))
  const done = computed(() => items.value.filter((i) => i.state === 'ready'))

  function add(files: File[], platformTags: MediaPlatform[] = [], folderId: string | null = null) {
    for (const file of files) {
      items.value.push({ key: `u${++seq}`, file, name: file.name, size: file.size, previewUrl: URL.createObjectURL(file), state: 'waiting', pct: 0, errorCode: null, asset: null, folderId })
      tags.set(`u${seq}`, platformTags)
      dest.set(`u${seq}`, folderId)
    }
    pump()
  }
  function pump() {
    const running = items.value.filter((i) => i.state === 'uploading' || i.state === 'verifying').length
    const next = items.value.filter((i) => i.state === 'waiting').slice(0, Math.max(0, concurrency() - running))
    for (const item of next) void run(item)
  }

  /** The reactive copy of an item (writes through the proxy update the UI). */
  const live = (key: string) => items.value.find((i) => i.key === key)

  async function run(item: UploadItem) {
    const it = live(item.key)
    if (!it) return
    it.state = 'uploading'
    it.pct = 0
    it.errorCode = null
    const ctrl = new AbortController()
    controllers.set(it.key, ctrl)
    for (let attempt = 0; ; attempt++) {
      try {
        const asset = await api.media.upload(brandId.value, it.file, {
          platformTags: tags.get(it.key) ?? [],
          folderId: dest.get(it.key) ?? null,
          signal: ctrl.signal,
          onProgress: (pct) => { const x = live(it.key); if (x) x.pct = pct },
          onState: (s) => { const x = live(it.key); if (x && (s === 'uploading' || s === 'verifying')) x.state = s },
        })
        const x = live(it.key)
        if (x) { x.state = 'ready'; x.pct = 100; x.asset = asset }
        opts.onAdded?.(asset)
        break
      } catch (e) {
        const x = live(it.key)
        if (!x) break
        if ((e as Error)?.name === 'AbortError' || ctrl.signal.aborted) { x.state = 'cancelled'; break }
        // Too many uploads open at once: wait for a slot instead of failing.
        if (isApiError(e) && e.code === 'RATE_LIMITED' && attempt < 8 && !/hour/i.test(e.message)) {
          x.state = 'waiting'
          await new Promise((r) => setTimeout(r, 2500))
          if (ctrl.signal.aborted) { x.state = 'cancelled'; break }
          x.state = 'uploading'
          continue
        }
        x.state = 'failed'
        x.errorCode = isApiError(e) ? e.code : 'generic'
        break
      }
    }
    controllers.delete(it.key)
    pump()
  }

  function cancel(item: UploadItem) {
    const ctrl = controllers.get(item.key)
    if (ctrl) ctrl.abort()
    else { const x = live(item.key); if (x?.state === 'waiting') x.state = 'cancelled' }
    pump()
  }

  function retry(item: UploadItem) {
    const x = live(item.key)
    if (!x || (x.state !== 'failed' && x.state !== 'cancelled')) return
    x.state = 'waiting'
    x.errorCode = null
    pump()
  }
  const retryFailed = () => failed.value.forEach(retry)

  function clearFinished() {
    for (const i of items.value) if (['ready', 'cancelled'].includes(i.state)) URL.revokeObjectURL(i.previewUrl)
    items.value = items.value.filter((i) => !['ready', 'cancelled'].includes(i.state))
  }

  onBeforeUnmount(() => {
    for (const c of controllers.values()) c.abort()
    for (const i of items.value) URL.revokeObjectURL(i.previewUrl)
  })

  return { items, busy, failed, done, add, cancel, retry, retryFailed, clearFinished }
}
