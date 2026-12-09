import type { AppNotification, NotificationPage, NotificationPreferences, UnreadCount } from '~/types/notifications'
import { toApiError } from '~/services/api/strapi'

/**
 * Notification Center client (03-notifications.md §2, §6). REST through the BFF is the source of
 * truth; the realtime socket only says "something changed, refetch".
 *  - One socket per tab (ticket handshake, reconnect with backoff). Socket down or switched off:
 *    poll the unread count every 45 s while the tab is visible; stop when hidden or offline.
 *  - Tabs share results over BroadcastChannel, so several open tabs don't each poll.
 *  - The badge is driven by the server's durable unread count, never by counting socket hints.
 */
const POLL_MS = 45_000

async function call<T>(path: string, opts: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown } = {}): Promise<T> {
  try {
    const r = await $fetch<{ data: T }>(`/api/bff/${path}`, {
      method: opts.method ?? 'GET',
      body: opts.body === undefined ? undefined : { data: opts.body },
      headers: { 'X-Requested-With': 'plannity' },
    })
    return r.data
  } catch (e) {
    throw toApiError(e)
  }
}

// Per-tab singletons (client only).
let socket: WebSocket | null = null
let started = false
let pollTimer: ReturnType<typeof setTimeout> | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryMs = 1000
let channel: BroadcastChannel | null = null
let lastShared = 0

export function useNotifications() {
  const features = useFeatures()
  const enabled = computed(() => features.notifications && !useIsMock())
  const unread = useState<number>('ntf-unread', () => 0)
  const capped = useState<boolean>('ntf-capped', () => false)
  const cutoff = useState<number>('ntf-cutoff', () => 0)
  const latest = useState<AppNotification[]>('ntf-latest', () => [])
  const live = useState<boolean>('ntf-live', () => false)
  /** Bumped on every server change hint; pages watch it to refetch. */
  const version = useState<number>('ntf-version', () => 0)

  function apply(c: UnreadCount) {
    unread.value = c.count
    capped.value = c.capped
    cutoff.value = c.cutoff
  }

  async function refreshCount() {
    if (!enabled.value) return
    try {
      const c = await call<UnreadCount>('notifications/unread-count')
      apply(c)
      lastShared = Date.now()
      channel?.postMessage({ type: 'count', count: c })
    } catch { /* offline or signed out: the next poll tries again */ }
  }
  async function refreshLatest() {
    if (!enabled.value) return
    try { latest.value = (await call<NotificationPage>('notifications?limit=8')).items } catch { /* keep what we have */ }
  }

  // ---------------------------------------------------------------- polling fallback
  function schedulePoll() {
    clearTimeout(pollTimer)
    if (live.value || !enabled.value) return
    pollTimer = setTimeout(async () => {
      // Another tab fetched recently: reuse its answer.
      if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - lastShared > POLL_MS - 2000) await refreshCount()
      schedulePoll()
    }, POLL_MS)
  }

  // ---------------------------------------------------------------- realtime
  function connect() {
    if (!features.realtime || !enabled.value || socket || document.visibilityState !== 'visible' || !navigator.onLine) return
    clearTimeout(retryTimer)
    $fetch<{ data: { ticket: string; url: string } }>('/api/realtime/ticket', { method: 'POST', headers: { 'X-Requested-With': 'plannity' } })
      .then(({ data }) => {
        const ws = new WebSocket(data.url)
        socket = ws
        ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', ticket: data.ticket }))
        ws.onmessage = (m) => {
          let msg: { type?: string }
          try { msg = JSON.parse(String(m.data)) } catch { return }
          if (msg.type === 'ready') {
            live.value = true
            retryMs = 1000
            clearTimeout(pollTimer)
            // Reconnected: resync from the database (hints may have been missed).
            refreshCount(); refreshLatest(); version.value++
          } else if (msg.type === 'notification.changed' || msg.type === 'notification.unread.changed') {
            onHint()
          }
        }
        ws.onclose = (ev) => {
          socket = null
          live.value = false
          schedulePoll()
          // 4401: ticket/session rejected. Back off harder; a fresh ticket is fetched next time.
          if (document.visibilityState === 'visible' && navigator.onLine) {
            retryMs = Math.min(60_000, retryMs * (ev.code === 4401 ? 4 : 2))
            retryTimer = setTimeout(connect, retryMs + Math.random() * 1000)
          }
        }
        ws.onerror = () => ws.close()
      })
      .catch(() => {
        // Gateway off or unreachable: polling covers it; try again later.
        retryMs = Math.min(5 * 60_000, retryMs * 2)
        retryTimer = setTimeout(connect, retryMs)
      })
  }

  let hintTimer: ReturnType<typeof setTimeout> | undefined
  function onHint() {
    // Bursts of hints (one per notice) collapse into one refetch.
    clearTimeout(hintTimer)
    hintTimer = setTimeout(() => { refreshCount(); refreshLatest(); version.value++ }, 250)
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') {
      refreshCount()
      connect()
      schedulePoll()
    } else {
      clearTimeout(pollTimer)
    }
  }

  /** Called once by the app layout. */
  function start() {
    if (!import.meta.client || started || !enabled.value) return
    started = true
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('plannity-notifications')
      channel.onmessage = (m) => {
        if (m.data?.type === 'count') { apply(m.data.count); lastShared = Date.now() }
        if (m.data?.type === 'changed') { refreshLatest(); version.value++ }
      }
    }
    refreshCount()
    schedulePoll()
    connect()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onVisibility)
  }
  function stop() {
    started = false
    clearTimeout(pollTimer); clearTimeout(retryTimer)
    socket?.close(); socket = null
    channel?.close(); channel = null
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onVisibility)
  }

  // ---------------------------------------------------------------- actions
  async function markRead(n: AppNotification) {
    if (n.readAt) return n
    const updated = await call<AppNotification>(`notifications/${n.id}/read`, { method: 'POST', body: {} })
    unread.value = Math.max(0, unread.value - 1)
    latest.value = latest.value.map((x) => (x.id === n.id ? { ...x, readAt: updated.readAt } : x))
    channel?.postMessage({ type: 'changed' })
    return updated
  }
  /** Read everything up to the cutoff the person has seen; anything newer stays unread. */
  async function readAll(opts: { groupKey?: string; cutoff?: number } = {}) {
    const r = await call<{ updated: number; cutoff: number }>('notifications/read-all', { method: 'POST', body: { cutoff: opts.cutoff ?? cutoff.value, ...(opts.groupKey ? { groupKey: opts.groupKey } : {}) } })
    await Promise.all([refreshCount(), refreshLatest()])
    channel?.postMessage({ type: 'changed' })
    version.value++
    return r
  }

  const list = (q: { cursor?: string | null; category?: string; brandId?: string; unread?: boolean } = {}) => {
    const p = new URLSearchParams()
    if (q.cursor) p.set('cursor', q.cursor)
    if (q.category) p.set('category', q.category)
    if (q.brandId) p.set('brandId', q.brandId)
    if (q.unread) p.set('unread', 'true')
    p.set('limit', '20')
    return call<NotificationPage>(`notifications?${p}`)
  }

  return {
    enabled, unread, capped, cutoff, latest, live, version,
    start, stop, refreshCount, refreshLatest, markRead, readAll, list,
    preferences: () => call<NotificationPreferences>('notifications/preferences'),
    updatePreferences: (body: Partial<Omit<NotificationPreferences, 'categories'>> & { categories?: Record<string, { in_app?: boolean; email?: boolean }>; version?: number }) =>
      call<NotificationPreferences>('notifications/preferences', { method: 'PATCH', body }),
  }
}

/** Badge text: exact up to 99, then "99+". */
export const badgeText = (n: number, capped = false) => (capped || n > 99 ? '99+' : String(n))

/** Localized title/body for a notice; generic text when the resource is no longer accessible. */
export function useNotificationText() {
  const { t } = useLocale()
  const key = (k: string, part: 'title' | 'body') => `nt.tpl.${k.replace(/\./g, '_')}.${part}`
  function text(n: AppNotification, part: 'title' | 'body') {
    if (!n.accessible) return t(`nt.generic.${part}`)
    const params = { n: '', hours: '', days: '', credits: '', ...n.params, brand: n.params.brand ?? '', campaign: n.params.campaign ?? '', content: n.params.content || t('nt.untitled'), creator: n.params.creator || t('nt.someone'), member: n.params.member || t('nt.someone') }
    const k = key(n.templateKey, part)
    const out = t(k, params)
    if (out !== k) return out
    return t(`nt.fallback.${part}`, { category: t(`nt.category.${n.category}`) })
  }
  return { title: (n: AppNotification) => text(n, 'title'), body: (n: AppNotification) => text(n, 'body') }
}

/** Only in-app paths from the server's resolver are followed. */
export const safeAppLink = (link: string | null) => (link && /^\/app(\/|$|\?)/.test(link) && !link.startsWith('//') ? link : null)
