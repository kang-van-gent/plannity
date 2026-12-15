import type { Ref } from 'vue'
import type { ChatConversation, ChatLine, ChatMessage, ChatMessagePage, ChatPage, ChatReportReason, ChatUnread } from '~/types/chat'
import { isApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

/**
 * Workroom chat client (04-realtime-chat.md §3, §5). REST is the source of truth: sends are
 * POSTs with a clientMessageId (a retry reuses it, so nothing is duplicated), history is paged
 * by sequence, and the socket only says "conversation N changed" — the thread then fetches
 * everything after the last sequence it has (no gaps after a reconnect).
 *  - Without the socket: the open thread polls every 4 s while visible; the unread badge every 60 s.
 *  - Message text is never written to browser storage.
 */
const THREAD_POLL_MS = 4_000
const INBOX_POLL_MS = 60_000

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

/** multipart upload through the BFF (the browser sets the boundary). */
async function upload<T>(path: string, form: FormData): Promise<T> {
  try {
    const r = await $fetch<{ data: T }>(`/api/bff/${path}`, { method: 'POST', body: form, headers: { 'X-Requested-With': 'plannity' } })
    return r.data
  } catch (e) {
    throw toApiError(e)
  }
}

/** Where the browser loads an attachment (through the BFF, so the session cookie authorizes it). */
export const attachmentUrl = (id: string, opts: { thumb?: boolean; download?: boolean } = {}) =>
  `/api/bff/chat/attachments/${encodeURIComponent(id)}/file${opts.thumb ? '?thumb=1' : opts.download ? '?download=1' : ''}`

// Per-tab singletons (client only).
let started = false
let pollTimer: ReturnType<typeof setTimeout> | undefined
let channel: BroadcastChannel | null = null
let offRealtime: (() => void)[] = []

export function useChat() {
  const features = useFeatures()
  const realtime = useRealtime()
  const enabled = computed(() => features.chat && !useIsMock())
  const unread = useState<number>('chat-unread', () => 0)
  const capped = useState<boolean>('chat-capped', () => false)
  /** Bumped on every change hint; the inbox list watches it to refetch. */
  const version = useState<number>('chat-version', () => 0)

  async function refreshUnread() {
    if (!enabled.value) return
    try {
      const c = await call<ChatUnread>('chat/unread-count')
      unread.value = c.count
      capped.value = c.capped
      channel?.postMessage({ type: 'unread', count: c.count, capped: c.capped })
    } catch { /* offline: the next poll tries again */ }
  }

  function schedulePoll() {
    clearTimeout(pollTimer)
    if (!started || realtime.live.value) return
    pollTimer = setTimeout(async () => {
      if (document.visibilityState === 'visible' && navigator.onLine) await refreshUnread()
      schedulePoll()
    }, INBOX_POLL_MS)
  }
  let hintTimer: ReturnType<typeof setTimeout> | undefined
  function onHint() {
    clearTimeout(hintTimer)
    hintTimer = setTimeout(() => { refreshUnread(); version.value++ }, 300)
  }
  function onVisibility() { if (document.visibilityState === 'visible') { refreshUnread(); schedulePoll() } else clearTimeout(pollTimer) }

  function start() {
    if (!import.meta.client || started || !enabled.value) return
    started = true
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('plannity-chat')
      channel.onmessage = (m) => {
        if (m.data?.type === 'unread') { unread.value = m.data.count; capped.value = m.data.capped }
        if (m.data?.type === 'changed') version.value++
      }
    }
    offRealtime = [
      realtime.on('ready', () => { clearTimeout(pollTimer); refreshUnread(); version.value++ }),
      realtime.on('closed', () => schedulePoll()),
      realtime.on('chat.unread.changed', onHint),
    ]
    refreshUnread()
    schedulePoll()
    document.addEventListener('visibilitychange', onVisibility)
  }
  function stop() {
    started = false
    clearTimeout(pollTimer)
    for (const off of offRealtime) off()
    offRealtime = []
    channel?.close(); channel = null
    document.removeEventListener('visibilitychange', onVisibility)
  }
  /** Another tab should refresh its counts (e.g. after reading a thread here). */
  const announce = () => channel?.postMessage({ type: 'changed' })

  const list = (q: { cursor?: string | null; unread?: boolean; archived?: boolean; mode?: 'creator' | 'hiring' | ''; campaign?: string } = {}) => {
    const p = new URLSearchParams()
    if (q.cursor) p.set('cursor', q.cursor)
    if (q.unread) p.set('unread', 'true')
    if (q.archived) p.set('archived', 'true')
    if (q.mode) p.set('mode', q.mode)
    if (q.campaign) p.set('campaign', q.campaign)
    return call<ChatPage>(`chat/conversations?${p}`)
  }

  return {
    enabled, unread, capped, version, start, stop, refreshUnread, announce, list,
    detail: (id: string) => call<ChatConversation>(`chat/conversations/${id}`),
    ensure: (assignmentId: string) => call<ChatConversation>(`assignments/${assignmentId}/conversation/ensure`, { method: 'POST', body: {} }),
    /** Pre-hire chat for a campaign: the creator (no applicationId) or the team with one applicant. */
    ensureInquiry: (campaignId: string, applicationId?: string) => call<ChatConversation>(`campboard/board/${encodeURIComponent(campaignId)}/conversation/ensure`, { method: 'POST', body: applicationId ? { applicationId } : {} }),
    messages: (id: string, q: { beforeSeq?: number; afterSeq?: number; limit?: number } = {}) => {
      const p = new URLSearchParams()
      if (q.beforeSeq !== undefined) p.set('beforeSeq', String(q.beforeSeq))
      if (q.afterSeq !== undefined) p.set('afterSeq', String(q.afterSeq))
      p.set('limit', String(q.limit ?? 50))
      return call<ChatMessagePage>(`chat/conversations/${id}/messages?${p}`)
    },
    send: (id: string, body: { clientMessageId: string; bodyText: string }) => call<ChatMessage>(`chat/conversations/${id}/messages`, { method: 'POST', body }),
    sendFile: (id: string, body: { clientMessageId: string; file: File; bodyText?: string }) => {
      const form = new FormData()
      form.append('clientMessageId', body.clientMessageId)
      if (body.bodyText) form.append('bodyText', body.bodyText)
      form.append('file', body.file, body.file.name)
      return upload<ChatMessage>(`chat/conversations/${id}/attachments`, form)
    },
    read: (id: string, throughSeq: number) => call<{ lastReadSeq: number; unread: number }>(`chat/conversations/${id}/read`, { method: 'POST', body: { throughSeq } }),
    mute: (id: string, muted: boolean) => call<{ muted: boolean; mutedUntil: string | null }>(`chat/conversations/${id}/mute`, { method: 'PATCH', body: { muted } }),
    report: (id: string, messageId: string, body: { reasonCode: ChatReportReason; description?: string }) => call<{ reportId: string; duplicate: boolean }>(`chat/conversations/${id}/messages/${messageId}/report`, { method: 'POST', body }),
  }
}

/**
 * One open thread: history, catch-up, sending with retry, read cursor. Call `markSeen()` only
 * when the newest messages are actually on screen (the component decides that).
 */
export function useChatThread(id: Ref<string | null>) {
  const chat = useChat()
  const realtime = useRealtime()
  const conversation = ref<ChatConversation | null>(null)
  const lines = ref<ChatLine[]>([])
  const error = ref<unknown>(null)
  const loading = ref(false)
  const hasOlder = ref(false)
  const loadingOlder = ref(false)

  const committedMax = () => lines.value.reduce((m, l) => (l.status === 'sent' && l.seq > m ? l.seq : m), 0)
  const committedMin = () => lines.value.reduce((m, l) => (l.status === 'sent' && l.seq < m ? l.seq : m), Number.POSITIVE_INFINITY)

  /** Merge server messages: replace pending copies (same clientMessageId) and updated rows; keep order by seq. */
  function merge(msgs: ChatMessage[]) {
    const next = [...lines.value]
    for (const m of msgs) {
      const line: ChatLine = { ...m, status: 'sent' }
      const byId = next.findIndex((l) => l.id === m.id)
      const byClient = m.clientMessageId ? next.findIndex((l) => l.status !== 'sent' && l.clientMessageId === m.clientMessageId) : -1
      if (byId >= 0) next[byId] = line
      else if (byClient >= 0) next[byClient] = line
      else next.push(line)
    }
    // Committed by sequence; still-sending messages stay at the end in the order they were written.
    next.sort((a, b) => (a.status === 'sent' ? a.seq : Number.MAX_SAFE_INTEGER) - (b.status === 'sent' ? b.seq : Number.MAX_SAFE_INTEGER))
    lines.value = next
  }

  async function load() {
    const cid = id.value
    if (!cid) return
    loading.value = true
    error.value = null
    try {
      const [c, page] = await Promise.all([chat.detail(cid), chat.messages(cid, { limit: 50 })])
      if (cid !== id.value) return
      conversation.value = c
      lines.value = []
      merge(page.items)
      hasOlder.value = page.hasMore
    } catch (e) {
      if (cid === id.value) error.value = e
    } finally { loading.value = false }
  }

  let catching = false
  /** Everything after the last committed sequence (paged), so a reconnect never leaves gaps. */
  async function catchUp() {
    const cid = id.value
    if (!cid || catching || !conversation.value) return
    catching = true
    try {
      for (let i = 0; i < 10; i++) {
        const page = await chat.messages(cid, { afterSeq: committedMax(), limit: 100 })
        if (cid !== id.value) return
        merge(page.items)
        if (!page.hasMore) break
      }
      pollBackoff = THREAD_POLL_MS
    } catch (e) {
      if (isApiError(e) && e.status === 404) error.value = e // access gone
      pollBackoff = Math.min(30_000, pollBackoff * 2)
    } finally { catching = false }
  }

  /** Reload the visible window (moderation can change older messages). */
  async function refreshWindow() {
    const cid = id.value
    if (!cid) return
    try {
      const [c, page] = await Promise.all([chat.detail(cid), chat.messages(cid, { limit: Math.min(100, Math.max(50, lines.value.length)) })])
      if (cid !== id.value) return
      conversation.value = c
      merge(page.items)
    } catch (e) { if (isApiError(e) && e.status === 404) error.value = e }
  }

  async function loadOlder() {
    const cid = id.value
    if (!cid || loadingOlder.value || !hasOlder.value) return
    loadingOlder.value = true
    try {
      const page = await chat.messages(cid, { beforeSeq: committedMin(), limit: 50 })
      if (cid !== id.value) return
      merge(page.items)
      hasOlder.value = page.hasMore
    } finally { loadingOlder.value = false }
  }

  async function deliver(line: ChatLine) {
    const cid = id.value
    if (!cid || !line.clientMessageId || (!line.bodyText && !line.localFile)) return
    line.status = 'pending'
    line.errorCode = undefined
    lines.value = [...lines.value]
    try {
      const m = line.localFile
        ? await chat.sendFile(cid, { clientMessageId: line.clientMessageId, file: line.localFile, bodyText: line.bodyText ?? undefined })
        : await chat.send(cid, { clientMessageId: line.clientMessageId, bodyText: line.bodyText ?? '' })
      if (cid !== id.value) return
      if (line.localPreview) URL.revokeObjectURL(line.localPreview)
      merge([m])
      catchUp()
      markSeen()
    } catch (e) {
      const l = lines.value.find((x) => x.clientMessageId === line.clientMessageId && x.status !== 'sent')
      if (l) {
        l.status = 'failed'
        l.errorCode = isApiError(e) ? e.code : 'NETWORK'
        lines.value = [...lines.value]
      }
      // The room changed under us (read-only, restricted, role): show why.
      if (isApiError(e) && ['CHAT_READ_ONLY', 'CHAT_RESTRICTED', 'FORBIDDEN', 'ACCOUNT_SUSPENDED'].includes(e.code)) refreshWindow()
      throw e
    }
  }

  /** Shown as "sending" until the server commits it: never as sent before that. */
  function send(text: string) {
    const c = conversation.value
    const body = text.trim()
    if (!c || !body) return null
    const line: ChatLine = {
      id: `local-${uid()}`, seq: Number.MAX_SAFE_INTEGER, type: 'TEXT', mine: true, sender: { name: null, avatarUrl: null, side: c.myRole }, bodyText: body,
      hidden: false, clientMessageId: uid('m').replace(/[^\w-]/g, ''), createdAt: new Date().toISOString(), status: 'pending',
    }
    lines.value = [...lines.value, line]
    return deliver(line)
  }
  /** A file (image or document) with an optional caption: shown as "uploading" until the server has it. */
  function sendFile(file: File, caption?: string) {
    const c = conversation.value
    if (!c) return null
    const image = /^image\/(jpeg|png|webp)$/.test(file.type)
    const line: ChatLine = {
      id: `local-${uid()}`, seq: Number.MAX_SAFE_INTEGER, type: 'ATTACHMENT', mine: true, sender: { name: null, avatarUrl: null, side: c.myRole }, bodyText: caption?.trim() || null,
      hidden: false, clientMessageId: uid('f').replace(/[^\w-]/g, ''), createdAt: new Date().toISOString(), status: 'pending', localFile: file,
      localPreview: image ? URL.createObjectURL(file) : undefined,
      attachment: { id: '', kind: image ? 'IMAGE' : 'FILE', filename: file.name, mime: file.type, bytes: file.size, width: null, height: null, preview: false, expiresAt: '', expired: false },
    }
    lines.value = [...lines.value, line]
    return deliver(line)
  }
  /** Same clientMessageId: if the first attempt did reach the server, this returns that message. */
  const retry = (line: ChatLine) => deliver(line)
  function discard(line: ChatLine) { if (line.localPreview) URL.revokeObjectURL(line.localPreview); lines.value = lines.value.filter((l) => l !== line) }

  let reading = false
  async function markSeen() {
    const cid = id.value
    const c = conversation.value
    const max = committedMax()
    if (!cid || !c || reading || max <= c.lastReadSeq || document.visibilityState !== 'visible') return
    reading = true
    try {
      const r = await chat.read(cid, max)
      if (cid === id.value && conversation.value) conversation.value = { ...conversation.value, lastReadSeq: r.lastReadSeq, unread: r.unread }
      chat.refreshUnread()
      chat.announce()
    } catch { /* next visible moment tries again */ } finally { reading = false }
  }

  // ---- live updates: room hints, or polling while the socket is down
  let pollTimer: ReturnType<typeof setTimeout> | undefined
  let pollBackoff = THREAD_POLL_MS
  function schedule() {
    clearTimeout(pollTimer)
    if (!id.value || realtime.live.value) return
    pollTimer = setTimeout(async () => {
      if (document.visibilityState === 'visible' && navigator.onLine) await catchUp()
      schedule()
    }, pollBackoff)
  }
  let leave: (() => void) | null = null
  const offs: (() => void)[] = []
  let hintTimer: ReturnType<typeof setTimeout> | undefined
  function bind(cid: string) {
    leave = realtime.subscribe(`conversation:${cid}`)
    offs.push(
      realtime.on('chat.message.changed', (f) => {
        if (f.conversationId !== cid) return
        clearTimeout(hintTimer)
        // A hint about an older message (moderation) reloads the window; new ones just catch up.
        const old = typeof f.seq !== 'number' || f.seq <= committedMax()
        hintTimer = setTimeout(() => (old ? refreshWindow() : catchUp()), 150)
      }),
      realtime.on('revoked', (f) => { if (f.room === `conversation:${cid}`) refreshWindow() }),
      realtime.on('ready', () => { clearTimeout(pollTimer); catchUp() }),
      realtime.on('closed', () => schedule()),
    )
    schedule()
  }
  function unbind() {
    clearTimeout(pollTimer); clearTimeout(hintTimer)
    leave?.(); leave = null
    while (offs.length) offs.pop()?.()
  }
  function onVisibility() { if (document.visibilityState === 'visible' && id.value) { catchUp(); schedule() } else clearTimeout(pollTimer) }

  watch(id, (cid, prev) => {
    if (prev) unbind()
    conversation.value = null
    lines.value = []
    hasOlder.value = false
    if (cid && import.meta.client) { load(); bind(cid) }
  }, { immediate: true })
  onMounted(() => document.addEventListener('visibilitychange', onVisibility))
  onBeforeUnmount(() => { unbind(); document.removeEventListener('visibilitychange', onVisibility) })

  return { conversation, lines, error, loading, hasOlder, loadingOlder, load, loadOlder, send, sendFile, retry, discard, markSeen, refreshWindow }
}
