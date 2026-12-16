// CampBoard rules shared by the demo backend and the UI (plannity-campboard-spec.md).
// The future Strapi service is the authority; these mirror its rules so the demo
// behaves the same way. Money is integer satang everywhere; nothing here uses floats
// for amounts that get stored.

import type {
  ApplicationStatus, AssignmentDeliverable, AssignmentPayment, CampaignBrief, CampaignLifecycle, CbPlatform,
  DeliverableState, EligibilityCheck, PaymentState, ShippingState, WorkState, CreatorProfile, CampaignDraftInput,
  OfferStatus, SocialOwnership, VerificationStatus,
} from '~/types/campboard'
import type { ISODate } from '~/types'

// ---------------------------------------------------------------- config (spec §16)
export const CAMPBOARD_CONFIG = {
  /** Free to start (pricing v2). The server's publish quote is authoritative. */
  publishCredits: 0,
  /** Paid applications are behind their own flag and off at beta. */
  applyCredits: 0,
  offerTtlHours: 48,
  maxSlots: 200,
  maxDeliverables: 6,
  maxRevisionLimit: 5,
  termsVersion: '2026-12-beta',
  applicationsPerDay: 20,
  /** Bio-code ownership proof for social accounts. Off for now (mirrors the server flag). */
  socialOwnershipCheck: false as boolean,
} as const

/** A social account that can be used to apply: proven when the bio check is on, else any not rejected. */
export function usableSocial(s: { ownership: SocialOwnership } | null | undefined): boolean {
  if (!s) return false
  return CAMPBOARD_CONFIG.socialOwnershipCheck ? s.ownership === 'VERIFIED' : s.ownership !== 'REJECTED' && s.ownership !== 'REVOKED'
}

// ---------------------------------------------------------------- money
/** Whole-baht text input → satang (integer). Empty → null. Accepts "1,500.50". */
export function parseBaht(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null
  const text = String(input).replace(/[,\s฿]/g, '')
  if (!text) return null
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN
  const [whole, frac = ''] = text.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}
/** Satang → plain baht text for inputs ("1500" or "1500.5"). */
export function bahtText(satang: number | null | undefined): string {
  if (satang === null || satang === undefined) return ''
  const whole = Math.trunc(satang / 100)
  const frac = Math.abs(satang % 100)
  return frac ? `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}` : String(whole)
}
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
/** a / b, or null when the denominator is zero/unknown (shown as N/A, never 0%). */
export function ratio(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === null || a === undefined || !b) return null
  return a / b
}

// ---------------------------------------------------------------- deliverables & work state
export const DELIVERABLE_DONE: DeliverableState[] = ['ACCEPTED']
export function platformsOfBrief(b: Pick<CampaignBrief, 'deliverables'>): CbPlatform[] {
  return [...new Set(b.deliverables.map((d) => d.platform))]
}
export const postingPlatforms = (b: Pick<CampaignBrief, 'deliverables'>) => platformsOfBrief(b).filter((p) => p !== 'ugc')

/**
 * The assignment's work label, derived from its parts. A computed label, never a
 * stored status, so it can't drive an invalid transition.
 */
export function deriveWorkState(a: { cancelledAt: string | null; completedAt: string | null; shipping: { state: ShippingState }; deliverables: Pick<AssignmentDeliverable, 'state'>[] }): WorkState {
  if (a.cancelledAt) return 'CANCELLED'
  if (a.completedAt) return 'COMPLETED'
  const ds = a.deliverables
  if (ds.length && ds.every((d) => d.state === 'ACCEPTED')) return 'DELIVERED'
  if (a.shipping.state !== 'NOT_REQUIRED' && a.shipping.state !== 'RECEIVED') return 'AWAITING_PRODUCT'
  if (ds.some((d) => d.state === 'DRAFT_SUBMITTED' || d.state === 'POSTED')) return 'IN_REVIEW'
  if (ds.some((d) => d.state === 'REVISION_REQUESTED')) return 'REVISION_REQUESTED'
  if (ds.length && ds.every((d) => d.state === 'APPROVED' || d.state === 'ACCEPTED')) return 'APPROVED'
  return 'IN_PROGRESS'
}

/** Overdue is computed from the deadline and unfinished work, never stored. */
export const isDeliverableOverdue = (d: Pick<AssignmentDeliverable, 'state' | 'dueDate'>, today: ISODate) => d.state !== 'ACCEPTED' && d.dueDate < today

// ---------------------------------------------------------------- payments (spec §8)
export function paymentTotals(payments: Pick<AssignmentPayment, 'status' | 'amountSatang'>[]) {
  const confirmed = sum(payments.filter((p) => p.status === 'CONFIRMED').map((p) => p.amountSatang))
  const pending = sum(payments.filter((p) => p.status === 'SUBMITTED').map((p) => p.amountSatang))
  const disputed = sum(payments.filter((p) => p.status === 'DISPUTED').map((p) => p.amountSatang))
  return { confirmed, pending, disputed }
}

export function derivePaymentState(input: { netDueSatang: number; payments: Pick<AssignmentPayment, 'status' | 'amountSatang'>[]; deliveryAccepted: boolean; openPaymentDispute: boolean }): PaymentState {
  if (input.netDueSatang <= 0) return 'NOT_REQUIRED'
  const { confirmed, pending } = paymentTotals(input.payments)
  if (input.openPaymentDispute || input.payments.some((p) => p.status === 'DISPUTED')) return 'DISPUTED'
  if (confirmed >= input.netDueSatang) return 'CONFIRMED'
  if (pending > 0) return 'PAYMENT_SUBMITTED'
  if (confirmed > 0) return 'PARTIAL'
  return input.deliveryAccepted ? 'AWAITING_PAYMENT' : 'NOT_DUE'
}

/** How much more may be reported without exceeding the agreed net obligation. */
export function paymentHeadroom(netDueSatang: number, payments: Pick<AssignmentPayment, 'status' | 'amountSatang'>[]) {
  const { confirmed, pending } = paymentTotals(payments)
  return Math.max(0, netDueSatang - confirmed - pending)
}

// ---------------------------------------------------------------- eligibility (spec §2.3)
export function eligibilityChecks(input: {
  emailVerified: boolean
  profile: CreatorProfile | null
  brief: Pick<CampaignBrief, 'deliverables' | 'dates'>
  open: boolean
  ownBrand: boolean
  alreadyApplied: boolean
  today: ISODate
}): { checks: EligibilityCheck[]; usableSocialIds: string[] } {
  const p = input.profile
  const needed = postingPlatforms(input.brief)
  const usable = (p?.socials ?? []).filter(usableSocial)
  const missing = needed.filter((pl) => !usable.some((s) => s.platform === pl))
  const checks: EligibilityCheck[] = [
    { key: 'open', ok: input.open && input.brief.dates.applicationClosesAt >= input.today },
    { key: 'email', ok: input.emailVerified },
    { key: 'profile', ok: p?.status === 'ACTIVE' },
    { key: 'age', ok: !!p?.ageConfirmed },
    { key: 'identity', ok: p?.identity.status === 'VERIFIED' },
    { key: 'terms', ok: !!p?.termsAcceptedAt },
    { key: 'socials', ok: !missing.length, detail: missing.join(',') },
    { key: 'suspended', ok: p?.status !== 'SUSPENDED' },
    { key: 'ownBrand', ok: !input.ownBrand },
    { key: 'applied', ok: !input.alreadyApplied },
  ]
  return { checks, usableSocialIds: usable.filter((s) => needed.includes(s.platform)).map((s) => s.id) }
}

// ---------------------------------------------------------------- draft validation (spec §4.1)
export function validateCampaignDraft(input: CampaignDraftInput, today: ISODate): Record<string, string> {
  const e: Record<string, string> = {}
  const b = input.brief
  if (!b.title.trim()) e.title = 'required'
  else if (b.title.length > 120) e.title = 'too_long'
  if (b.description.trim().length < 20) e.description = 'too_short'
  if (b.description.length > 4000) e.description = 'too_long'
  if (!b.deliverables.length) e.deliverables = 'pick_one'
  if (b.deliverables.length > CAMPBOARD_CONFIG.maxDeliverables) e.deliverables = 'too_many'
  for (const d of b.deliverables) {
    if (!Number.isInteger(d.quantity) || d.quantity < 1 || d.quantity > 10) e.deliverables = 'quantity'
    if (!Number.isInteger(d.revisionLimit) || d.revisionLimit < 0 || d.revisionLimit > CAMPBOARD_CONFIG.maxRevisionLimit) e.deliverables = 'revision_limit'
  }
  if (!Number.isInteger(input.slotLimit) || input.slotLimit < 1 || input.slotLimit > CAMPBOARD_CONFIG.maxSlots) e.slotLimit = 'slots'
  if (!Number.isInteger(b.cashPerCreatorSatang) || b.cashPerCreatorSatang < 0) e.cash = 'invalid_money'
  if (!Number.isInteger(b.giftValueSatang) || b.giftValueSatang < 0) e.gift = 'invalid_money'
  const max = b.cashMaxPerCreatorSatang ?? null
  if (max !== null && (!Number.isInteger(max) || max < 0)) e.cashMax = 'invalid_money'
  else if (max !== null && !e.cash && max <= b.cashPerCreatorSatang) e.cashMax = 'range_order'
  if (b.cashPerCreatorSatang === 0 && !max && b.giftValueSatang === 0) e.cash = 'no_compensation'
  if (b.giftValueSatang > 0 && !b.giftDescription.trim()) e.giftDescription = 'required'
  if (!Number.isInteger(input.budgetSatang) || input.budgetSatang < 0) e.budget = 'invalid_money'
  else if (input.budgetSatang < b.cashPerCreatorSatang) e.budget = 'budget_below_one'
  if (!b.disclosure.trim()) e.disclosure = 'required'
  if (b.rights.scope !== 'NONE' && (!Number.isInteger(b.rights.termDays) || b.rights.termDays < 1 || b.rights.termDays > 730)) e.rightsTerm = 'rights_term'
  if (!b.dates.applicationClosesAt || b.dates.applicationClosesAt < today) e.applicationClosesAt = 'future_date'
  if (!b.dates.publishDueDate || b.dates.publishDueDate < b.dates.applicationClosesAt) e.publishDueDate = 'after_close'
  if (b.dates.draftDueDate && (b.dates.draftDueDate < b.dates.applicationClosesAt || b.dates.draftDueDate > b.dates.publishDueDate)) e.draftDueDate = 'between'
  if (!Number.isInteger(b.paymentTermDays) || b.paymentTermDays < 0 || b.paymentTermDays > 120) e.paymentTermDays = 'payment_term'
  return e
}

// ---------------------------------------------------------------- UI tones
type Tone = 'muted' | 'brand' | 'sun' | 'sky' | 'success' | 'danger' | 'pink'
export const TONE_CHIP: Record<Tone, string> = {
  muted: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  brand: 'bg-brand-500/12 text-brand-600 dark:text-brand-300',
  sun: 'bg-sun/15 text-amber-700 dark:text-sun',
  sky: 'bg-sky/15 text-sky-700 dark:text-sky',
  success: 'bg-success/12 text-success',
  danger: 'bg-danger/12 text-danger',
  pink: 'bg-pink/15 text-pink',
}
export const TONE_DOT: Record<Tone, string> = {
  muted: 'bg-slate-400', brand: 'bg-brand-500', sun: 'bg-sun', sky: 'bg-sky', success: 'bg-success', danger: 'bg-danger', pink: 'bg-pink',
}

export const LIFECYCLE_TONE: Record<CampaignLifecycle, Tone> = { DRAFT: 'muted', RECRUITING: 'brand', ACTIVE: 'sky', COMPLETED: 'success', PAUSED: 'sun', CANCELLED: 'danger' }
export const APPLICATION_TONE: Record<ApplicationStatus, Tone> = { APPLIED: 'muted', SHORTLISTED: 'sky', OFFERED: 'brand', ACCEPTED: 'success', REJECTED: 'danger', WITHDRAWN: 'muted', OFFER_EXPIRED: 'sun' }
export const OFFER_TONE: Record<OfferStatus, Tone> = { PENDING: 'brand', ACCEPTED: 'success', DECLINED: 'danger', EXPIRED: 'sun', REVOKED: 'muted' }
export const WORK_TONE: Record<WorkState, Tone> = { AWAITING_PRODUCT: 'sun', IN_PROGRESS: 'brand', IN_REVIEW: 'sky', REVISION_REQUESTED: 'pink', APPROVED: 'sky', DELIVERED: 'success', COMPLETED: 'success', CANCELLED: 'muted' }
export const DELIVERABLE_TONE: Record<DeliverableState, Tone> = { NOT_STARTED: 'muted', DRAFT_SUBMITTED: 'sky', REVISION_REQUESTED: 'pink', APPROVED: 'brand', POSTED: 'sky', ACCEPTED: 'success' }
export const PAYMENT_TONE: Record<PaymentState, Tone> = { NOT_DUE: 'muted', AWAITING_PAYMENT: 'sun', PARTIAL: 'sun', PAYMENT_SUBMITTED: 'sky', CONFIRMED: 'success', DISPUTED: 'danger', NOT_REQUIRED: 'muted' }
export const VERIFICATION_TONE: Record<VerificationStatus, Tone> = { NOT_STARTED: 'muted', PENDING: 'sun', VERIFIED: 'success', REJECTED: 'danger', REVOKED: 'danger', EXPIRED: 'sun' }

export const CB_PLATFORM_META: Record<CbPlatform, { label: string; short: string; bg: string; fg: string }> = {
  tiktok: { label: 'TikTok', short: 'TT', bg: '#111111', fg: '#ffffff' },
  instagram: { label: 'Instagram', short: 'IG', bg: '#E1306C', fg: '#ffffff' },
  facebook: { label: 'Facebook', short: 'f', bg: '#1877F2', fg: '#ffffff' },
  youtube: { label: 'YouTube', short: 'YT', bg: '#FF0000', fg: '#ffffff' },
  ugc: { label: 'UGC', short: 'UGC', bg: '#6C4CF5', fg: '#ffffff' },
}

/** Format a follower count compactly (48,200 → 48.2K). */
export function compactNumber(n: number | null | undefined, locale: string): string {
  if (n === null || n === undefined) return '—'
  return new Intl.NumberFormat(locale === 'th' ? 'th-TH' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

/** Month key (YYYY-MM) for grouping. */
export const monthKey = (iso: string) => iso.slice(0, 7)

/** Per-creator pay as shown to people: "฿3,000", "฿2,000 – ฿5,000" or "Up to ฿5,000". '' when there is no cash. */
export function formatCashRange(min: number, max: number | null | undefined, locale: string): string {
  if (max && max > min) return min > 0 ? `${formatTHB(min, locale)} – ${formatTHB(max, locale)}` : `${locale === 'th' ? 'ไม่เกิน' : 'Up to'} ${formatTHB(max, locale)}`
  return min > 0 ? formatTHB(min, locale) : ''
}
/** Any cash on offer (fixed or a range). */
export const hasCash = (c: { cashPerCreatorSatang: number; cashMaxPerCreatorSatang?: number | null }) => c.cashPerCreatorSatang > 0 || (c.cashMaxPerCreatorSatang ?? 0) > 0
