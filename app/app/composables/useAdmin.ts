import type { StaffMe } from '~/types/admin'
import { toApiError } from '~/services/api/strapi'
import { isApiError } from '~/services/api/contract'

/**
 * Staff console client (01-super-admin-panel.md). Talks to /api/bff/admin/* only; the BFF keeps the
 * MFA staff session in an HttpOnly cookie, so page code never sees a token.
 *  - STAFF_LOCKED → the unlock screen (then back here)
 *  - STEP_UP_REQUIRED → the step-up dialog, then the same request again (same idempotency key)
 */
type Method = 'GET' | 'POST' | 'PATCH'
interface StepUpRequest { resolve: (ok: boolean) => void }

export function useAdmin() {
  const me = useState<StaffMe | null>('staff-me', () => null)
  const checked = useState<boolean>('staff-me-checked', () => false)
  const stepUpReq = useState<StepUpRequest | null>('staff-stepup', () => null)
  const isMock = computed(() => useApi().kind === 'mock')

  async function raw<T>(path: string, opts: { method?: Method; body?: unknown; key?: string } = {}): Promise<T> {
    try {
      const r = await $fetch<{ data: T }>(`/api/bff/admin/${path}`, {
        method: opts.method ?? 'GET',
        body: opts.body === undefined ? undefined : { data: opts.body },
        headers: { 'X-Requested-With': 'plannity', ...(opts.key ? { 'Idempotency-Key': opts.key } : {}) },
      })
      return r.data
    } catch (e) {
      throw toApiError(e)
    }
  }

  /** Asks for a fresh authenticator code (dialog in the admin layout). */
  function stepUp(): Promise<boolean> {
    return new Promise((resolve) => { stepUpReq.value = { resolve } })
  }

  async function call<T>(path: string, opts: { method?: Method; body?: unknown; command?: boolean } = {}): Promise<T> {
    // Commands carry one key for all their retries, so a retry can never apply twice.
    const key = opts.command ? `adm-${crypto.randomUUID()}` : undefined
    try {
      return await raw<T>(path, { ...opts, key })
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
