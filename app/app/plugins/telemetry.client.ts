// Product telemetry wiring (spec §4.4): route entries, visible+active heartbeats, client errors and
// tagged CTA clicks. Off unless App settings → analyticsEnabled; staff console pages are never tracked.
// Consent: see composables/useTelemetry.ts.
export default defineNuxtPlugin((nuxtApp) => {
  const features = useFeatures()
  if (!features.analytics) return
  const tel = useTelemetry()
  const { consent, settings } = useAnalytics()
  const session = useSession()
  const router = useRouter()

  const apply = () => {
    const denied = consent.value === 'denied'
    const required = !!settings.value?.requireCookieConsent
    tel.configure({ on: !denied, signedIn: !!session.user.value, userId: session.user.value?.id ? String(session.user.value.id) : null, allowAnon: !denied && (!required || consent.value === 'granted') })
  }
  watch([consent, () => session.user.value?.id], apply, { immediate: true })

  // /review carries a one-time link secret in its first URL and applicant data after: never tracked (growth spec §6).
  const tracked = (path: string) => !path.startsWith('/admin') && !path.startsWith('/auth/') && !path.startsWith('/review')
  router.afterEach((to) => { if (tracked(to.path)) tel.pageView(to.name, to.path) })
  nuxtApp.hook('app:mounted', () => { const r = router.currentRoute.value; if (tracked(r.path)) tel.pageView(r.name, r.path) })

  // Heartbeat every 45 s only while the tab is visible and someone used it in the last minute.
  let lastActivity = Date.now()
  const mark = () => { lastActivity = Date.now() }
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart']) window.addEventListener(ev, mark, { passive: true, capture: true })
  setInterval(() => {
    if (document.visibilityState !== 'visible' || !tracked(router.currentRoute.value.path)) return
    if (Date.now() - lastActivity < 60_000) tel.heartbeat(tel.state.lastRoute || 'unknown', true)
  }, 45_000)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void tel.flush(true) })

  nuxtApp.hook('vue:error', (e) => tel.error(e))
  window.addEventListener('unhandledrejection', (e) => tel.error(e.reason))

  // Marketing / app CTAs opt in with data-track-cta="key" (a fixed key, never text).
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.('[data-track-cta]') as HTMLElement | null
    const key = el?.dataset.trackCta
    if (key) tel.track('cta_clicked', { cta_key: key.toLowerCase().replace(/[^a-z0-9_.:-]+/g, '_').slice(0, 60), route_key: tel.state.lastRoute || 'unknown' })
  }, { capture: true })
})
