import type { CouponQuote, MyRewards, RewardSummary, Predicate, ReferralView, RewardCard, RewardDefinition, RewardGrant } from '~/types/rewards'
import type { OrderInput } from '~/types'
import { toApiError } from '~/services/api/strapi'

/**
 * Rewards Center client (02-rewards-events.md §2, §7). Talks to /api/bff/rewards/* — the server
 * decides eligibility and amounts; the UI only shows them and blocks double taps.
 */
export function useRewards() {
  const features = useFeatures()
  const enabled = computed(() => features.rewards && !useIsMock())

  async function call<T>(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; idempotent?: boolean } = {}): Promise<T> {
    try {
      const r = await $fetch<{ data: T }>(`/api/bff/rewards/${path}`, {
        method: opts.method ?? 'GET',
        body: opts.body === undefined ? undefined : { data: opts.body },
        headers: { 'X-Requested-With': 'plannity', ...(opts.idempotent ? { 'Idempotency-Key': `rw-${crypto.randomUUID()}` } : {}) },
      })
      return r.data
    } catch (e) {
      throw toApiError(e)
    }
  }

  return {
    enabled,
    events: () => call<RewardCard[]>('events'),
    summary: () => call<RewardSummary>('me/summary'),
    mine: () => call<MyRewards>('me/grants'),
    sync: () => call<{ claimed: RewardGrant[] }>('me/sync', { method: 'POST', body: {} }),
    claim: (id: string) => call<RewardGrant>(`events/${id}/claim`, { method: 'POST', body: {}, idempotent: true }),
    activate: (grantId: string) => call<RewardGrant>(`grants/${grantId}/redeem`, { method: 'POST', body: {}, idempotent: true }),
    referral: () => call<ReferralView>('referral/me'),
    quote: (input: OrderInput) => call<CouponQuote[]>('coupons/quote', { method: 'POST', body: input }),
  }
}

/** Picks the reader's language from a { th, en } text, falling back to the other one. */
export function useL10n() {
  const { locale } = useLocale()
  return (v: { th?: string; en?: string } | null | undefined) => (v ? (locale.value === 'en' ? v.en || v.th : v.th || v.en) || '' : '')
}

/** Human labels for a reward definition and its requirements (shared by the Rewards page and checkout). */
export function useRewardText() {
  const { t, locale } = useLocale()
  const planLabel = usePlans().name
  const skuLabel = (s: string) => (s.startsWith('plan:') ? t('rw.sku.plan', { plan: planLabel(s.slice(5)) }) : t(`rw.sku.${s}`))
  const money = (satang: number) => formatTHB(satang, locale.value)
  function reward(r: RewardDefinition | undefined | null): string {
    if (!r) return ''
    if (r.kind === 'CREDIT') return t('rw.reward.CREDIT', { n: r.amount ?? 0 })
    if (r.kind === 'SUBSCRIPTION_TRIAL') return t('rw.reward.SUBSCRIPTION_TRIAL', { plan: planLabel(r.planKey ?? 'team'), n: r.trialDays ?? 0 })
    if (r.kind === 'COUPON' && r.coupon) return r.coupon.type === 'percent' ? t('rw.reward.couponPercent', { n: r.coupon.percent ?? 0 }) : t('rw.reward.couponFixed', { amount: money(r.coupon.amountSatang ?? 0) })
    return t(`rw.reward.${r.kind}`)
  }
  /** Extra lines: where it works, caps, deadlines. */
  function details(r: RewardDefinition | undefined | null): string[] {
    if (!r) return []
    const out: string[] = []
    if (r.kind === 'CREDIT') {
      if (r.skus?.length) out.push(t('rw.card.usableFor', { list: r.skus.map(skuLabel).join(', ') }))
      if (r.expiresInDays) out.push(t('rw.card.expiresAfter', { n: r.expiresInDays }))
    }
    if (r.kind === 'SUBSCRIPTION_TRIAL' && r.activateWithinDays) out.push(t('rw.reward.activateWithin', { n: r.activateWithinDays }))
    if (r.kind === 'COUPON' && r.coupon) {
      out.push(t('rw.card.usableFor', { list: r.coupon.skus.map(skuLabel).join(', ') }))
      if (r.coupon.type === 'percent' && r.coupon.maxDiscountSatang) out.push(t('rw.reward.maxDiscount', { amount: money(r.coupon.maxDiscountSatang) }))
      if (r.coupon.firstPurchaseOnly) out.push(t('rw.reward.firstOnly'))
    }
    return out
  }
  function requirement(type: Predicate, params: Record<string, number> = {}): string {
    return t(`rw.req.${type}`, { days: params.days ?? 0, amount: money(params.minSatang ?? 0) })
  }
  return { reward, details, requirement, money }
}
