// Rewards, referral & marketing events (02-rewards-events.md). Mirrors server/src/rewards/*.
export type L10n = { th?: string; en?: string }
export type RewardKind = 'CREDIT' | 'SUBSCRIPTION_TRIAL' | 'COUPON' | 'CAMPAIGN_CAPACITY' | 'BADGE'
export type RewardReason = 'NOT_ELIGIBLE' | 'ALREADY_CLAIMED' | 'REWARD_QUOTA_EXHAUSTED' | 'EXPIRED' | 'ENTITLEMENT_CONFLICT' | 'COUPON_NOT_APPLICABLE' | 'PRICE_CHANGED'
export type CardStatus = 'AVAILABLE' | 'CLAIMED' | 'NOT_ELIGIBLE' | 'SOLD_OUT' | 'SCHEDULED' | 'PAUSED' | 'ENDED'
export type GrantStatus = 'AVAILABLE' | 'RESERVED' | 'REDEEMED' | 'EXPIRED' | 'REVOKED'
export type Predicate = 'open' | 'email_verified' | 'account_created_after_start' | 'account_age_max_days' | 'plan_is_solo' | 'has_fulfilled_purchase' | 'creator_identity_verified' | 'brand_verified'
export type CouponSku = `plan:${string}` | 'renewal' | 'credits' | 'brand_addon' | 'storage_addon'

export interface CouponRules {
  type: 'percent' | 'fixed'; percent?: number | null; amountSatang?: number | null; maxDiscountSatang?: number | null
  minPurchaseSatang?: number; skus: CouponSku[]; firstPurchaseOnly: boolean; redeemWithinDays: number
}
export interface RewardDefinition {
  kind: RewardKind
  amount?: number; expiresInDays?: number; skus?: string[]
  planKey?: string; trialDays?: number; activateWithinDays?: number
  coupon?: CouponRules
  role?: 'inviter' | 'invitee'
}
export interface RewardCard {
  id: string; key: string; version: number; title: L10n; description: L10n; terms: L10n; termsVersion: string; artwork: string | null
  startAt: string; endAt: string; claimUntil: string; recurrence: 'once' | 'weekly' | 'monthly'; claimMode: 'manual' | 'automatic'
  requirements: { type: Predicate; params: Record<string, number> }[]; ruleOp: 'AND' | 'OR'
  reward: RewardDefinition; phase: string; status: CardStatus; reasonCode: RewardReason | null; unmet: Predicate[]
  periodKey: string; claimedThisPeriod: number; remaining: number | null
}
export interface RewardGrant {
  id: string; kind: RewardKind; source: 'EVENT' | 'REFERRAL' | 'STAFF'; status: GrantStatus; eventId: string | null
  reward: RewardDefinition; redeemBy: string | null; redeemedAt: string | null; createdAt: string; couponId: string | null; title: L10n | null
}
/** Menu badge: rewards to get now, unused coupons/trials, and running events ("<id>:<version>"). */
export interface RewardSummary { claimable: number; unused: number; live: string[] }
export interface PromoLot { id: string; available: number; expiresAt: string | null; skus: string[]; expiringSoon: boolean }
export interface WalletSplit { available: number; reserved: number; purchasedAvailable: number; promoAvailable: number; promoLots: PromoLot[] }
export interface MyRewards { grants: RewardGrant[]; wallet: WalletSplit }
export interface ReferralView {
  enabled: boolean; code: string | null; link: string | null
  program: { title: L10n; terms: L10n; termsVersion: string; referrerCredits: number; inviteeCredits: number; monthlyInviterCap: number; windowDays: number; creditExpiresInDays: number; endAt: string } | null
  counts: { pending: number; qualified: number; rewarded: number }
  earnedThisMonth: number
  history: { id: string; amount: number; role: 'inviter' | 'invitee' | null; createdAt: string; status: GrantStatus }[]
  invitedStatus: string | null
}
export interface CouponQuote { couponId: string; grantId: string; expiresAt: string | null; rules: CouponRules; applicable: boolean; reason: string | null; discountSatang: number; netSatang: number }

// ---- staff console
export type EventKindAdmin = 'CLAIMABLE' | 'REFERRAL'
export interface RewardConfig {
  title: L10n; description: L10n; terms: L10n; artwork?: string | null
  audience: { accountMode: 'any' | 'hiring' | 'creator'; scope: 'USER' | 'BILLING_OWNER' }
  startAt: string; endAt: string; recurrence: 'once' | 'weekly' | 'monthly'; maxPerPeriod: number; maxPerLifetime: number | null
  claimMode: 'manual' | 'automatic'; claimGraceDays: number
  rule: { op: 'AND' | 'OR'; items: { type: Predicate; params?: Record<string, number> }[] }
  reward: RewardDefinition
  budget: { quotaTotal: number | null; creditLimit: number | null }
  termsVersion: string
  referral?: { referrerCredits: number; inviteeCredits: number; monthlyInviterCap: number; windowDays: number; creditExpiresInDays: number }
}
export interface Exposure { unit: 'credits' | 'satang'; perClaim: number; total: number | null; faceValueSatang: number | null }
export interface AdminEventSummary {
  id: string; key: string; kind: EventKindAdmin; status: 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'ARCHIVED'; phase: string; currentVersion: number; revision: number
  title: L10n; startAt: string | null; endAt: string | null; priority: number; rewardKind: RewardKind | 'REFERRAL' | null; updatedAt: string
  budget: { quotaTotal: number | null; granted: number; creditLimit: number | null; creditsGranted: number } | null; claims: number
}
export interface AdminEventDetail extends AdminEventSummary {
  draft: RewardConfig
  versions: { version: number; publishedAt: string; publishedBy: string; termsVersion: string }[]
  preview: { errors: Record<string, string>; exposure: Exposure; stepUpRequired: boolean }
  publishedVersion?: number
}
export interface AdminEventStats {
  grants: { total: number; byStatus: Record<string, number>; outstandingCards: number }
  credits: { granted: number; unspent: number; spent: number }
  referrals: Record<string, number> | null
  recentClaims: { user: string; userId: string; periodKey: string; version: number; mode: string; claimedAt: string }[]
  recentGrants: { user: string; userId: string; kind: RewardKind; status: GrantStatus; amount: number | null; role: string | null; createdAt: string }[]
}
export interface RewardTemplate { key: string; kind: EventKindAdmin; config: RewardConfig }
export interface ReferralCase { id: string; inviter: { id: string; name: string; createdAt: string | null }; invitee: { id: string; name: string; createdAt: string | null }; path: string | null; signals: string[]; attributedAt: string; expiresAt: string; policyVersion: number }
