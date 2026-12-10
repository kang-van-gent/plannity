/**
 * Public marketing pages (plannity-landing-redesign-v2.md §10): one place that decides what the
 * landing pages may claim, from the live feature switches only — never from the proposal.
 *
 * - `live`: CampBoard is switched on → create/apply copy; otherwise the early-access copy.
 * - `fees`: the live CampBoard fees reported by the server. null → no fee is quoted anywhere.
 * - CTA targets reuse the real flows (register / login with a validated `next`), and carry a
 *   valid `?ref=` invite code from the landing URL through to sign-up.
 * - `track()` sends a coarse click event to the site's existing Google tag, only when it is
 *   loaded (consent mode decides the rest). No codes, URLs or identities are ever sent.
 */
const REF = /^[A-Za-z0-9_-]{3,24}$/

export type Audience = 'brand' | 'agency' | 'creator' | 'planner'

export function useMarketing() {
  const features = useFeatures()
  const config = useRuntimeConfig()
  const route = useRoute()
  const { isLoggedIn } = useSession()
  const { locale } = useLocale()

  // Remember an invite code from any landing URL for this visit (register reads ?ref=).
  const ref = useState<string>('mk-ref', () => '')
  const q = route.query.ref
  if (typeof q === 'string' && REF.test(q)) ref.value = q

  const live = computed(() => features.campboard)
  const fees = computed(() => features.campboardFees)
  const creditSatang = Number(config.public.creditPriceSatang) || 0
  /** "10 เครดิต (≈ ฿100)" style parts for the publish fee; null when not reported. */
  const publishFee = computed(() => {
    const f = fees.value
    if (!f) return null
    return { credits: f.publish, baht: creditSatang ? formatTHB(f.publish * creditSatang, locale.value) : null, free: f.publish === 0 }
  })
  const applyFree = computed(() => fees.value?.apply === 0)

  function register(next?: string) {
    const query: Record<string, string> = {}
    if (next) query.next = next
    if (ref.value) query.ref = ref.value
    return { path: '/register', query }
  }
  /** Where each audience's main button goes, in the current mode. */
  const cta = computed(() => {
    const app = (path: string) => (isLoggedIn.value ? path : { path: '/login', query: { next: path } })
    return {
      // Brands need a workspace first: sign-up onboarding creates it, then the campaign wizard.
      brand: isLoggedIn.value ? (live.value ? '/app/campaigns/new' : '/app') : register(),
      creator: isLoggedIn.value ? (live.value ? '/app/creator/profile' : '/app') : register(live.value ? '/app/creator/profile' : undefined),
      jobs: app('/app/campboard'),
      planner: isLoggedIn.value ? '/app/plan' : register(),
      rewards: app('/app/rewards'),
      signup: isLoggedIn.value ? '/app' : register(),
    }
  })

  function track(name: 'audience_cta_clicked' | 'pricing_viewed' | 'landing_view', params: { audience?: Audience; location?: string } = {}) {
    if (!import.meta.client) return
    const w = window as unknown as { gtag?: (...a: unknown[]) => void }
    try { w.gtag?.('event', name, { audience: params.audience, location: params.location, mode: live.value ? 'live' : 'early_access' }) } catch { /* analytics never breaks a click */ }
  }

  /**
   * FAQ entries (spec §8) — only answers that are true in the current mode. Pass the topics a page
   * wants, in order; each topic resolves to the right variant or is dropped.
   */
  type FaqTopic = 'what' | 'postFee' | 'applyFee' | 'needPlan' | 'pay' | 'verified' | 'chat' | 'credits' | 'guarantee' | 'early' | 'followers' | 'agencyBrands'
  const { t } = useLocale()
  function faq(topics: FaqTopic[]): { q: string; a: string }[] {
    const out: { q: string; a: string }[] = []
    const add = (key: string, params?: Record<string, string | number>) => out.push({ q: t(`mk.faq.${key}.q`), a: t(`mk.faq.${key}.a`, params) })
    for (const k of topics) {
      if (k === 'early') { if (!live.value) add('early'); continue }
      if (k === 'needPlan' || k === 'guarantee' || k === 'what') { add(k); continue }
      if (k === 'credits') { add(features.rewards ? 'creditsRewards' : 'credits'); continue }
      if (!live.value) continue // everything below describes a live CampBoard
      if (k === 'postFee') { const f = fees.value; if (f) add(f.publish > 0 ? 'postFee' : 'postFree', { credits: f.publish }) } else if (k === 'applyFee') { if (applyFree.value) add('applyFee') } else if (k === 'chat') add(features.chat ? 'chatOn' : 'chatOff')
      else add(k)
    }
    return out
  }

  return { features, live, fees, publishFee, applyFree, cta, track, faq, isLoggedIn }
}
