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
let started = false
let pollTimer: ReturnType<typeof setTimeout> | undefined
let channel: BroadcastChannel | null = null
let lastShared = 0
let offRealtime: (() => void)[] = []

export function useNotifications() {
  const features = useFeatures()
  const realtime = useRealtime()
  const enabled = computed(() => features.notifications && !useIsMock())
  const unread = useState<number>('ntf-unread', () => 0)
  const capped = useState<boolean>('ntf-capped', () => false)
  const cutoff = useState<number>('ntf-cutoff', () => 0)
  const latest = useState<AppNotification[]>('ntf-latest', () => [])
  /** The shared socket is up: no polling needed. */
  const live = realtime.live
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
    if (live.value || !enabled.value || !started) return
    pollTimer = setTimeout(async () => {
      // Another tab fetched recently: reuse its answer.
      if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - lastShared > POLL_MS - 2000) await refreshCount()
      schedulePoll()
    }, POLL_MS)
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
      schedulePoll()
    } else {
      clearTimeout(pollTimer)
    }
  }

  /** Called once by the app layout. The socket itself is started by the layout (useRealtime). */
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
    offRealtime = [
      // (Re)connected: resync from the database (hints may have been missed while offline).
      realtime.on('ready', () => { clearTimeout(pollTimer); refreshCount(); refreshLatest(); version.value++ }),
      realtime.on('closed', () => schedulePoll()),
      realtime.on('notification.changed', onHint),
      realtime.on('notification.unread.changed', onHint),
    ]
    refreshCount()
    schedulePoll()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onVisibility)
  }
  function stop() {
    started = false
    clearTimeout(pollTimer)
    for (const off of offRealtime) off()
    offRealtime = []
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

/** Only in-app (and, for staff work, staff-console) paths from the server's resolver are followed. */
export const safeAppLink = (link: string | null) => (link && /^\/(app|admin)(\/|$|\?)/.test(link) && !link.startsWith('//') ? link : null)
