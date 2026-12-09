import { ApiError, isApiError } from '~/services/api/contract'
import type { Page } from '~/types/support'

/** Cursor-paginated console list with filters (re-queries when a filter changes). */
export function useAdminList<T>(path: string, filters: Record<string, Ref<string>>) {
  const admin = useAdmin()
  const items = ref<T[]>([]) as Ref<T[]>
  const cursor = ref<string | null>(null)
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref<ApiError | null>(null)
  const qs = (c?: string | null) => new URLSearchParams(Object.entries({ ...Object.fromEntries(Object.entries(filters).map(([k, r]) => [k, r.value])), cursor: c ?? '' }).filter(([, v]) => v)).toString()
  let seq = 0
  async function load(more = false) {
    const id = ++seq
    loading.value = true
    error.value = null
    try {
      const page = await admin.call<Page<T>>(`${path}?${qs(more ? cursor.value : null)}`)
      if (id !== seq) return
      items.value = more ? [...items.value, ...page.items] : page.items
      cursor.value = page.nextCursor
      loaded.value = true
    } catch (e) {
      if (id === seq) error.value = isApiError(e) ? e : new ApiError(0, 'UNKNOWN', String(e))
    } finally { if (id === seq) loading.value = false }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(Object.values(filters), () => { clearTimeout(timer); timer = setTimeout(() => load(), 250) })
  onMounted(() => load())
  return { items, cursor, loading, loaded, error, load }
}
