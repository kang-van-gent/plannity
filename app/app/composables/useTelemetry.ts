/**
 * First-party product telemetry (plannity-super-admin-analytics-announcements-spec.md §4).
 *
 * Sends allowlisted intent/navigation events to /api/bff/analytics/events in small batches.
 * Never sends text people typed, URLs with query strings, emails, ids of other users or
 * anything from a form field. Outcomes (content created, post published…) are recorded by the
 * server, never here.
 *
 * Consent (decided by the owner, see IMPLEMENTATION.md): signed-in users are tracked unless they
 * declined analytics cookies; anonymous visitors only when consent is not required or granted.
 * Telemetry is best effort: a full queue drops heartbeats/page views first, failures retry once.
 */
type Props = Record<string, string | number | boolean | undefined | null>
interface Queued { event_id: string; event_name: string; occurred_at: string; properties: Props; brand_id?: string; entity_id?: string; low: boolean; tries: number }

const SESSION_KEY = 'plannity:an-session'
const ANON_KEY = 'plannity:an-anon'
const IDLE_MS = 30 * 60_000
const MAX_QUEUE = 100
const BATCH = 20

const state = {
  on: false,
  signedIn: false,
  userId: null as string | null,
  allowAnon: false,
  queue: [] as Queued[],
  timer: null as ReturnType<typeof setInterval> | null,
  sending: false,
  lastRoute: '',
  lastRouteAt: 0,
  lastFeature: '',
  errorsThisMinute: { minute: 0, n: 0 },
}

const uuid = () => (typeof globalThis.crypto?.randomUUID === 'function' ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16) }))
const store = {
  get(k: string) { try { return localStorage.getItem(k) } catch { return null } },
  set(k: string, v: string) { try { localStorage.setItem(k, v) } catch { /* private mode */ } },
  del(k: string) { try { localStorage.removeItem(k) } catch { /* ignore */ } },
}

/** Current analytics session id (rotates after 30 min idle and when the signed-in user changes). */
function session(touch = true): { id: string; fresh: boolean } {
  const now = Date.now()
  let s: { id: string; last: number; uid: string | null } | null = null
  try { s = JSON.parse(store.get(SESSION_KEY) || 'null') } catch { s = null }
  const fresh = !s || now - s.last > IDLE_MS || s.uid !== state.userId
  if (fresh) s = { id: uuid(), last: now, uid: state.userId }
  else if (touch) s!.last = now
  store.set(SESSION_KEY, JSON.stringify(s))
  return { id: s!.id, fresh }
}

/** For API calls: lets the server tie outcomes to this browser session (header only, UUID). */
export function analyticsSessionHeader(): Record<string, string> {
  if (!state.on || !import.meta.client) return {}
  try { const s = JSON.parse(store.get(SESSION_KEY) || 'null'); return s?.id ? { 'X-Analytics-Session': s.id } : {} } catch { return {} }
}

function anonymousId(): string | null {
  if (!state.allowAnon) return null
  let id = store.get(ANON_KEY)
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) { id = uuid(); store.set(ANON_KEY, id) }
  return id
}

/** "app-brands-id-channels" → "app.brands.id.channels" (route templates only, never ids). */
export const routeKey = (name: unknown, path = '') => {
  const raw = typeof name === 'string' && name ? name : path.split('?')[0]!.replace(/\/[0-9a-z]{16,}|\/\d+/gi, '/id')
  return raw.toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 60) || 'home'
}
const FEATURE_BY_ROUTE: [RegExp, string][] = [
  [/^app\.(brands\.id\.)?(content|calendar|planner|contents?)/, 'content_planning'],
  [/^app\.(brands\.id\.)?tasks?/, 'graphic_brief'],
  [/^app\.(brands\.id\.)?(team|members)/, 'team'],
  [/^app\.(brands\.id\.)?channels/, 'auto_post'],
  [/^app\.(campboard|campaigns|creator|assignments)/, 'campboard'],
  [/^app\.news/, 'announcements'],
  [/^app\.brands\.new/, 'onboarding'],
]
export const featureOf = (rk: string) => FEATURE_BY_ROUTE.find(([re]) => re.test(rk))?.[1] ?? null
const keyOf = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9_.:-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)

function enqueue(name: string, properties: Props = {}, opts: { brandId?: string; entityId?: string; low?: boolean } = {}) {
  if (!state.on || !import.meta.client) return
  if (!state.signedIn && !state.allowAnon) return
  const clean: Props = {}
  for (const [k, v] of Object.entries(properties)) if (v !== undefined && v !== null && v !== '') clean[k] = v
  if (state.queue.length >= MAX_QUEUE) {
    const i = state.queue.findIndex((q) => q.low)
    if (i >= 0) state.queue.splice(i, 1)
    else return // keep memory bounded; drop newest rather than harm the page
  }
  state.queue.push({ event_id: uuid(), event_name: name, occurred_at: new Date().toISOString(), properties: clean, brand_id: opts.brandId, entity_id: opts.entityId, low: Boolean(opts.low), tries: 0 })
  if (state.queue.length >= BATCH) void flush()
}

async function flush(keepalive = false) {
  if (!state.on || state.sending || !state.queue.length) return
  const s = session(false)
  const batch = state.queue.splice(0, BATCH)
  state.sending = true
  try {
    const body = JSON.stringify({
      sessionId: s.id, anonymousId: anonymousId(),
      events: batch.map(({ low: _l, tries: _t, brand_id, entity_id, ...e }) => ({ ...e, ...(brand_id ? { brand_id } : {}), ...(entity_id ? { entity_id } : {}) })),
    })
    const res = await fetch('/api/bff/analytics/events', { method: 'POST', body, keepalive, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'plannity' } })
    if (res.status === 202) {
      const r = await res.json().catch(() => null) as { data?: { enabled?: boolean } } | null
      if (r?.data?.enabled === false) stop()
    } else if (res.status >= 500) throw new Error('retry')
  } catch {
    // One retry for network/5xx; after that the events are dropped.
    for (const e of batch) if (e.tries < 1) { e.tries += 1; state.queue.unshift(e) }
  } finally {
    state.sending = false
  }
}

function stop() {
  state.on = false
  state.queue = []
  if (state.timer) clearInterval(state.timer)
  state.timer = null
}

export function useTelemetry() {
  /** Record a client intent/navigation event from the catalog. */
  function track(name: string, properties: Props = {}, opts: { brandId?: string; entityId?: string } = {}) {
    enqueue(name, properties, opts)
  }

  /** Route entry: page_viewed (+ feature_opened when the feature changes). Debounced. */
  function pageView(name: unknown, path: string) {
    const rk = routeKey(name, path)
    const now = Date.now()
    if (rk === state.lastRoute && now - state.lastRouteAt < 2000) return
    state.lastRoute = rk
    state.lastRouteAt = now
    const s = session()
    if (s.fresh) startSession(rk)
    enqueue('page_viewed', { route_key: rk }, { low: true })
    const f = featureOf(rk)
    if (f && f !== state.lastFeature) enqueue('feature_opened', { feature_key: f, route_key: rk })
    state.lastFeature = f ?? state.lastFeature
  }

  function startSession(rk: string) {
    const q = useRoute().query
    const utm = (k: string) => (typeof q[k] === 'string' ? keyOf(q[k]) || undefined : undefined)
    const ref = (() => { try { return document.referrer ? new URL(document.referrer).hostname : '' } catch { return '' } })()
    const channel = utm('utm_source') || utm('utm_campaign') ? 'campaign'
      : !ref ? 'direct'
        : ref === location.hostname ? 'internal'
          : /google\.|bing\.|duckduckgo\.|yahoo\./.test(ref) ? 'search'
            : /facebook\.|instagram\.|tiktok\.|line\.me|t\.co|x\.com|twitter\.|youtube\.|linkedin\./.test(ref) ? 'social'
              : /mail\./.test(ref) ? 'email' : 'referral'
    const w = window.innerWidth
    const device = /mobi|iphone|android/i.test(navigator.userAgent) && w < 768 ? 'mobile' : w < 1024 && 'ontouchstart' in window ? 'tablet' : 'desktop'
    enqueue('session_started', { route_key: rk, device_category: device, channel, utm_source: utm('utm_source'), utm_medium: utm('utm_medium'), utm_campaign: utm('utm_campaign') })
    if (!rk.startsWith('app') && !rk.startsWith('admin')) enqueue('landing_viewed', { route_key: rk, channel, utm_source: utm('utm_source'), utm_medium: utm('utm_medium'), utm_campaign: utm('utm_campaign') })
  }

  /** Normalized client error (code only: never messages or stacks). Max 10 a minute. */
  function error(e: unknown) {
    const minute = Math.floor(Date.now() / 60_000)
    if (state.errorsThisMinute.minute !== minute) state.errorsThisMinute = { minute, n: 0 }
    if (++state.errorsThisMinute.n > 10) return
    const err = e as { code?: string; name?: string; statusCode?: number } | null
    const code = keyOf(err?.code || (err?.statusCode ? `http_${err.statusCode}` : '') || err?.name || 'unknown') || 'unknown'
    enqueue('client_error', { error_code: code, feature_key: featureOf(state.lastRoute) ?? 'navigation', route_key: state.lastRoute || 'unknown' })
  }

  /** Field names only, never values. */
  function invalid(form: string, fields: string[]) {
    for (const f of fields.slice(0, 5)) enqueue('form_validation_failed', { form_key: keyOf(form), field_key: keyOf(f) })
  }

  function configure(opts: { on: boolean; signedIn: boolean; userId: string | null; allowAnon: boolean }) {
    const was = state.on
    state.on = opts.on
    state.signedIn = opts.signedIn
    state.allowAnon = opts.allowAnon
    if (state.userId !== opts.userId) { state.userId = opts.userId; state.lastFeature = '' }
    if (!opts.allowAnon) store.del(ANON_KEY)
    if (!opts.on) { stop(); return }
    if (!was || !state.timer) {
      state.timer = setInterval(() => { void flush() }, 10_000)
    }
  }

  return { track, pageView, error, invalid, configure, flush, heartbeat: (rk: string, active: boolean) => enqueue('session_heartbeat', { route_key: rk, visible: document.visibilityState === 'visible', active }, { low: true }), state }
}
