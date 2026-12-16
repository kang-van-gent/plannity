import type { StaffMe } from '~/types/admin'
import { toApiError } from '~/services/api/strapi'
import { isApiError } from '~/services/api/contract'

/**
 * Staff console client (01-super-admin-panel.md). Talks to /api/bff/admin/* only; the BFF keeps the
 * MFA staff session in an HttpOnly cookie, so page code never sees a token.
 *  - STAFF_LOCKED → the unlock screen (then back here)
 *  - STEP_UP_REQUIRED → the step-up dialog, then the same request again (same idempotency key)
 *  - sliding session: any request the person makes keeps the console unlocked (the server re-signs
 *    the cookie); `background` polls (menu badges, live feeds) do not, so an idle tab still locks.
 *  - a read that loses its connection (dev reload, API restart, flaky network) is retried once.
 */
type Method = 'GET' | 'POST' | 'PATCH'
interface StepUpRequest { resolve: (ok: boolean) => void }

export function useAdmin() {
  const me = useState<StaffMe | null>('staff-me', () => null)
  const checked = useState<boolean>('staff-me-checked', () => false)
  const stepUpReq = useState<StepUpRequest | null>('staff-stepup', () => null)
  const isMock = computed(() => useApi().kind === 'mock')

  async function raw<T>(path: string, opts: { method?: Method; body?: unknown; key?: string; background?: boolean } = {}): Promise<T> {
    const once = async () => {
      const r = await $fetch<{ data: T }>(`/api/bff/admin/${path}`, {
        method: opts.method ?? 'GET',
        body: opts.body === undefined ? undefined : opts.body instanceof FormData ? opts.body : { data: opts.body },
        headers: { 'X-Requested-With': 'plannity', ...(opts.key ? { 'Idempotency-Key': opts.key } : {}), ...(opts.background ? { 'X-Staff-Background': '1' } : {}) },
      })
      return r.data
    }
    try {
      try {
        return await once()
      } catch (e) {
        const err = toApiError(e)
        // Reads only (commands already carry an idempotency key and their own retry button).
        if ((opts.method ?? 'GET') !== 'GET' || !['NETWORK', 'PROVIDER_UNAVAILABLE'].includes(err.code)) throw err
        await new Promise((r) => setTimeout(r, 1200))
        return await once()
      }
    } catch (e) {
      throw isApiError(e) ? e : toApiError(e)
    }
  }
  /** After a request the person made, the server slid the session: keep the header time honest. */
  function touched() {
    const m = me.value
    if (!m?.unlocked || m.devBypass || !m.idleMinutes) return
    const next = Date.now() + m.idleMinutes * 60_000
    const cap = m.sessionLimitAt ? Date.parse(m.sessionLimitAt) : next
    me.value = { ...m, sessionExpiresAt: new Date(Math.min(next, cap)).toISOString() }
  }

  /** Asks for a fresh authenticator code (dialog in the admin layout). */
  function stepUp(): Promise<boolean> {
    return new Promise((resolve) => { stepUpReq.value = { resolve } })
  }

  async function call<T>(path: string, opts: { method?: Method; body?: unknown; command?: boolean; background?: boolean } = {}): Promise<T> {
    // Commands carry one key for all their retries, so a retry can never apply twice.
    const key = opts.command ? `adm-${crypto.randomUUID()}` : undefined
    try {
      const r = await raw<T>(path, { ...opts, key })
      if (!opts.background) touched()
      return r
    } catch (e) {
      if (isApiError(e) && e.code === 'STEP_UP_REQUIRED' && (await stepUp())) return raw<T>(path, { ...opts, key })
      if (isApiError(e) && e.code === 'STAFF_LOCKED') {
        me.value = me.value ? { ...me.value, unlocked: false } : null
        await navigateTo({ path: '/admin/unlock', query: { next: useRoute().fullPath } })
      }
      throw e
    }
  }

  /** Who am I in the console (null = not staff, or the console is off). */
  async function loadMe(force = false): Promise<StaffMe | null> {
    if (checked.value && !force) return me.value
    if (isMock.value) { checked.value = true; me.value = null; return null }
    try {
      me.value = await raw<StaffMe>('me')
    } catch {
      me.value = null
    }
    checked.value = true
    return me.value
  }

  const can = (permission: string) => Boolean(me.value?.permissions.includes(permission))

  /** Console-specific error messages (stale case, self-review, last admin…), else the app's usual toast. */
  function explain(e: unknown, retry?: () => void) {
    const { t } = useLocale()
    const notify = useNotify()
    if (isApiError(e)) {
      const key = `adm.errors.${e.code}`
      const text = t(key)
      if (text !== key) return notify.warning(text)
      if (e.code === 'STAFF_LOCKED' || e.code === 'STEP_UP_REQUIRED') return
    }
    notify.fromError(e, retry ? { retry } : {})
  }

  async function lock() {
    await raw('session/lock', { method: 'POST' }).catch(() => {})
    if (me.value) me.value = { ...me.value, unlocked: false }
    await navigateTo('/admin/unlock')
  }

  return { me, checked, isMock, stepUpReq, call, raw, loadMe, can, lock, stepUp, explain }
}
