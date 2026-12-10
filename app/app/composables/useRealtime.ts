/**
 * One realtime socket per tab, shared by the Notification Center and workroom chat
 * (00-shared-integration-contract.md §5: the notifications gateway is the only socket).
 *  - Ticket handshake via the BFF, reconnect with backoff, closes while the tab is hidden.
 *  - Messages are hints only ("something changed: refetch"); REST stays the source of truth.
 *  - Rooms (e.g. `conversation:12`) are reference-counted and re-subscribed after every reconnect;
 *    the server authorizes each one and may answer `denied` / `revoked`.
 */
type Frame = { type?: string; room?: string; [k: string]: unknown }
type Handler = (frame: Frame) => void

let socket: WebSocket | null = null
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryMs = 1000
let wanted = false
const handlers = new Map<string, Set<Handler>>()
const rooms = new Map<string, number>()

function emit(type: string, frame: Frame) {
  for (const fn of handlers.get(type) ?? []) {
    try { fn(frame) } catch { /* one bad listener never breaks the socket */ }
  }
}
const sendFrame = (frame: Frame) => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame)) }

export function useRealtime() {
  const features = useFeatures()
  const live = useState<boolean>('rt-live', () => false)
  const available = computed(() => features.realtime && !useIsMock())

  function connect() {
    if (!import.meta.client || !wanted || !available.value || socket || document.visibilityState !== 'visible' || !navigator.onLine) return
    clearTimeout(retryTimer)
    $fetch<{ data: { ticket: string; url: string } }>('/api/realtime/ticket', { method: 'POST', headers: { 'X-Requested-With': 'plannity' } })
      .then(({ data }) => {
        if (!wanted || socket) return
        const ws = new WebSocket(data.url)
        socket = ws
        ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', ticket: data.ticket }))
        ws.onmessage = (m) => {
          let frame: Frame
          try { frame = JSON.parse(String(m.data)) } catch { return }
          if (!frame?.type) return
          if (frame.type === 'ready') {
            live.value = true
            retryMs = 1000
            for (const room of rooms.keys()) sendFrame({ type: 'subscribe', room })
          }
          emit(frame.type, frame)
        }
        ws.onclose = (ev) => {
          if (socket === ws) socket = null
          const was = live.value
          live.value = false
          if (was) emit('closed', { type: 'closed' })
          // 4401: ticket/session rejected. Back off harder; a fresh ticket is fetched next time.
          if (wanted && document.visibilityState === 'visible' && navigator.onLine) {
            retryMs = Math.min(60_000, retryMs * (ev.code === 4401 ? 4 : 2))
            retryTimer = setTimeout(connect, retryMs + Math.random() * 1000)
          }
        }
        ws.onerror = () => ws.close()
      })
      .catch(() => {
        // Gateway off or unreachable: callers poll; try again later.
        retryMs = Math.min(5 * 60_000, retryMs * 2)
        retryTimer = setTimeout(connect, retryMs)
      })
  }

  function onVisibility() {
    if (document.visibilityState === 'visible') connect()
    else { clearTimeout(retryTimer); socket?.close(); socket = null }
  }

  /** Called by the app/admin layout. Safe to call repeatedly. */
  function start() {
    if (!import.meta.client || wanted) return
    wanted = true
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onVisibility)
    connect()
  }
  function stop() {
    wanted = false
    clearTimeout(retryTimer)
    socket?.close(); socket = null
    live.value = false
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('online', onVisibility)
  }

  /** Listen for one frame type ('ready', 'closed', 'notification.changed', …). Returns an unsubscribe. */
  function on(type: string, fn: Handler) {
    if (!handlers.has(type)) handlers.set(type, new Set())
    handlers.get(type)!.add(fn)
    return () => { handlers.get(type)?.delete(fn) }
  }

  /** Join an authorized room while the caller needs it. Returns the leave function. */
  function subscribe(room: string) {
    rooms.set(room, (rooms.get(room) ?? 0) + 1)
    if (rooms.get(room) === 1 && live.value) sendFrame({ type: 'subscribe', room })
    let left = false
    return () => {
      if (left) return
      left = true
      const n = (rooms.get(room) ?? 1) - 1
      if (n > 0) { rooms.set(room, n); return }
      rooms.delete(room)
      sendFrame({ type: 'unsubscribe', room })
    }
  }

  return { live, available, start, stop, on, subscribe }
}
