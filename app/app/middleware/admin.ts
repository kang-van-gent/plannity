// Staff console gate. Server-side checks are authoritative; this only routes the person to the
// right screen: not staff → back to the app, no MFA yet → setup, locked → unlock.
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return
  const admin = useAdmin()
  if (admin.isMock.value) return // pages show the "real backend only" notice
  const me = await admin.loadMe(true)
  if (!me) return navigateTo('/app')
  const open = ['/admin/mfa', '/admin/unlock']
  if (!me.mfa.enrolled && to.path !== '/admin/mfa') return navigateTo('/admin/mfa')
  if (me.mfa.enrolled && !me.unlocked && !open.includes(to.path)) return navigateTo({ path: '/admin/unlock', query: { next: to.fullPath } })
})
