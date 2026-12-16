import { toApiError } from '~/services/api/strapi'

/**
 * ข่าวสาร / What's New board (plannity-super-admin-analytics-announcements-spec.md §6.1).
 * Not part of the mocked API contract: staff-written notices only exist on the server, so these
 * calls go straight to the BFF (like chat). The unread badge polls every 5 minutes while visible;
 * read/ack state lives on the server, so it follows the person across devices.
 */
export interface AnnouncementMedia { id: number; kind: 'image' | 'video'; url: string; thumbnailUrl: string | null; mime: string; width: number | null; height: number | null; name: string }
export interface Announcement {
  id: string; title: string; summary: string | null; media?: AnnouncementMedia[]; category: string; priority: 'normal' | 'important' | 'critical'; pinned: boolean
  placements: string[]; ctaLabel: string | null; ctaUrl: string | null; releasedAt: string; expiresAt: string | null
  requiresAck: boolean; version: number; readAt: string | null; dismissedAt: string | null; acknowledged: boolean; body?: string | null
}
export interface AnnouncementBoard { items: Announcement[]; unread: number; banners: Announcement[]; needsAck: number }

async function call<T>(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> {
  try {
    const r = await $fetch<{ data: T }>(`/api/bff/announcements${path}`, {
      method: opts.method ?? 'GET',
      body: opts.body === undefined ? (opts.method === 'POST' ? { data: {} } : undefined) : { data: opts.body },
      headers: { 'X-Requested-With': 'plannity' },
    })
    return r.data
  } catch (e) {
    throw toApiError(e)
  }
}

const POLL_MS = 5 * 60_000
let started = false
let timer: ReturnType<typeof setInterval> | undefined
let offUser: (() => void) | undefined

export function useAnnouncements() {
  const features = useFeatures()
  const session = useSession()
  const isMock = useIsMock()
  const enabled = computed(() => features.announcements && !isMock && Boolean(session.user.value))
  const unread = useState<number>('ann-unread', () => 0)
  const needsAck = useState<number>('ann-needs-ack', () => 0)
  const banners = useState<Announcement[]>('ann-banners', () => [])

  async function refresh() {
    if (!import.meta.client || !enabled.value) return
    try {
      const r = await call<{ unread: number; needsAck: number }>('/unread-count')
      unread.value = r.unread
      needsAck.value = r.needsAck
    } catch { /* the badge just stays as it was */ }
  }
  async function board(filter: 'all' | 'unread' = 'all') {
    const r = await call<AnnouncementBoard>(filter === 'unread' ? '?filter=unread' : '')
    unread.value = r.unread
    needsAck.value = r.needsAck
    banners.value = r.banners
    return r
  }
  /** Dashboard banners (placement "banner", not dismissed). */
  async function loadBanners() {
    if (!enabled.value) { banners.value = []; return }
    try { banners.value = (await call<AnnouncementBoard>('')).banners } catch { banners.value = [] }
  }
  const show = (id: string) => call<Announcement>(`/${encodeURIComponent(id)}`)
  async function read(id: string) {
    const r = await call<{ read: boolean }>(`/${encodeURIComponent(id)}/read`, { method: 'POST' })
    void refresh()
    return r
  }
  async function readAll() {
    const r = await call<{ marked: number }>('/read-all', { method: 'POST' })
    unread.value = 0
    return r
  }
  async function dismiss(id: string) {
    banners.value = banners.value.filter((b) => b.id !== id)
    return call<{ dismissed: boolean }>(`/${encodeURIComponent(id)}/dismiss`, { method: 'POST' })
  }
  async function acknowledge(id: string, version: number) {
    const r = await call<{ acknowledged: boolean; version: number }>(`/${encodeURIComponent(id)}/acknowledge`, { method: 'POST', body: { version } })
    banners.value = banners.value.filter((b) => b.id !== id)
    void refresh()
    return r
  }

  function onVisible() { if (document.visibilityState === 'visible') void refresh() }
  function start() {
    if (!import.meta.client || started || !enabled.value) return
    started = true
    void refresh()
    offUser = watch(() => session.user.value?.id, () => { unread.value = 0; needsAck.value = 0; banners.value = []; void refresh() })
    timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, POLL_MS)
    document.addEventListener('visibilitychange', onVisible)
  }
  function stop() {
    started = false
    clearInterval(timer)
    offUser?.(); offUser = undefined
    document.removeEventListener('visibilitychange', onVisible)
  }
  return { enabled, unread, needsAck, banners, refresh, board, loadBanners, show, read, readAll, dismiss, acknowledge, start, stop }
}
