/**
 * Where a new account was heading when it signed up (e.g. /app/creator/profile, an invitation).
 * With email confirmation on, Strapi sends the person back to /login?confirmed=1 without the
 * original `next`, so register.vue keeps it here for a day and login.vue uses it once.
 * Always passed through safeNextPath, so only same-site app paths are ever followed.
 */
export function usePendingNext() {
  const cookie = useCookie<string | null>('plannity_next', { maxAge: 60 * 60 * 24, sameSite: 'lax', path: '/', default: () => null })
  return {
    remember(path: string) { cookie.value = path && path !== '/app' ? path : null },
    /** The saved destination, or `fallback`. */
    peek: (fallback = '/app') => (cookie.value ? safeNextPath(cookie.value, fallback) : fallback),
    clear() { cookie.value = null },
  }
}
