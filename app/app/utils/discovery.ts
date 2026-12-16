import { intlLocale } from './date'

// Discover Creators display helpers (plannity-campboard-discovery-spec.md §7–8).
// Unknown is never shown as 0: callers render "N/A" for null.

/** Integer minor units (satang / cents) in the card's own currency. */
export function formatMinor(amount: number, currency: 'THB' | 'USD', locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), { style: 'currency', currency, maximumFractionDigits: amount % 100 === 0 ? 0 : 2 }).format(amount / 100)
}

interface RateLike { minAmount: number | null; maxAmount: number | null; currency: 'THB' | 'USD'; unit: string; negotiable: boolean }
type T = (key: string, params?: Record<string, string | number>) => string
/** "฿3,000–฿5,000 / piece · negotiable", or "Ask for a quote" when no amount was given. */
export function formatRate(r: RateLike, t: T, locale: string): string {
  const unit = t(`cbd.unit.${r.unit}`)
  if (r.minAmount === null) return t('cbd.rate.askRate')
  const amount = r.maxAmount !== null && r.maxAmount !== r.minAmount
    ? `${formatMinor(r.minAmount, r.currency, locale)}–${formatMinor(r.maxAmount, r.currency, locale)}`
    : formatMinor(r.minAmount, r.currency, locale)
  return `${amount} / ${unit}${r.negotiable ? ` · ${t('cbd.rate.negotiable')}` : ''}`
}

/** Engagement percentage with its formula key, or null (shown as N/A). */
export function formatRatePct(v: number | null): string | null {
  return v === null ? null : `${Number.isInteger(v) ? v : v.toFixed(2).replace(/0$/, '')}%`
}
