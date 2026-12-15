// Platform staff console (01-super-admin-panel.md). Shapes returned by /api/admin/* — server-filtered
// by role; masked emails only; no secrets, slips or evidence unless explicitly revealed.
import type { FeedbackPriority, FeedbackStatus, FeedbackType } from './support'

export type StaffRole = 'SUPER_ADMIN' | 'MODERATOR' | 'SUPPORT' | 'FINANCE_REVIEWER' | 'GROWTH_MANAGER'
export type CaseType = 'IDENTITY' | 'SOCIAL' | 'BUSINESS' | 'CAMPAIGN_REPORT' | 'DISPUTE' | 'PAYMENT_EXCEPTION' | 'CHAT_REPORT'
export type CaseStatus = 'OPEN' | 'IN_REVIEW' | 'NEEDS_INFORMATION' | 'ESCALATED' | 'PENDING_ACTION' | 'RESOLVED' | 'REJECTED' | 'CLOSED'
export type CaseAction = 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES' | 'ESCALATE' | 'CLOSE' | 'REOPEN' | 'HIDE_LISTING' | 'RESTORE_LISTING' | 'RECORD_OUTCOME' | 'HIDE_MESSAGE' | 'RESTRICT_SENDER' | 'DISMISS'

export interface AdminModule { key: string; label: string; path: string; available: boolean }

export interface StaffMe {
  userId: number
  name: string
  avatarUrl: string | null
  roleKey: StaffRole
  permissions: string[]
  mfa: { enrolled: boolean; recoveryCodesLeft: number }
  unlocked: boolean
  /** Locks after this unless the person keeps using the console (sliding idle window). */
  sessionExpiresAt: string | null
  /** Hard limit since the MFA unlock: the authenticator code is needed again after this. */
  sessionLimitAt?: string | null
  idleMinutes?: number
  steppedUp: boolean
  /** Local-only PLATFORM_ADMIN_DEV_BYPASS: no staff row / MFA needed. Never true in production. */
  devBypass?: boolean
  modules: AdminModule[]
}

export interface ReviewCaseRow {
  id: string
  caseType: CaseType
  subjectType: string
  subjectId: string
  reviewCycle: number
  status: CaseStatus
  priority: FeedbackPriority
  title: string
  reportCount: number
  assignedStaffId: string | null
  assignedUntil: string | null
  version: number
  openedAt: string
  resolvedAt: string | null
  ageHours: number
}

export interface SafeUser { id: number; username: string | null; name: string | null; emailMasked: string | null; avatarUrl: string | null; blocked?: boolean; confirmed?: boolean; createdAt?: string }

export interface ReviewDetail {
  case: ReviewCaseRow
  available: boolean
  subject: Record<string, unknown> & { kind: string; user?: SafeUser | null; owner?: SafeUser | null; opener?: SafeUser | null }
  sourceVersion: string | null
  stillNeedsReview: boolean
  actions: CaseAction[]
  history: { id: string; action: CaseAction; actorUserId: string; reasonCode: string; publicReason: string | null; privateNote: string | null; occurredAt: string }[]
}

export interface Overview {
  reviews: { open: Partial<Record<CaseType, number>>; oldestOpenHours: number } | null
  feedback?: { new: number; open: number }
  billing?: { awaitingReview: number }
  disputes?: { open: number }
  events?: { pending: number; pendingOverTenMinutes: number; quarantined: number; failedReceipts: number; consumers: string[] }
  modules: AdminModule[]
}

export interface UserDetail {
  user: SafeUser
  memberships: { brandId: string; brandName: string; role: string; verification: string; archived: boolean }[]
  creatorProfile: { id: string; displayName: string; status: string; identityStatus: string } | null
  staff: { roleKey: StaffRole; status: string } | null
  counts: { contents: number; orders: number; feedback: number }
  history: { action: string; reasonCode: string | null; reason: string | null; actorUserId: string; occurredAt: string }[]
}

export interface BrandRow { id: string; name: string; color: string | null; logoUrl: string | null; verification: string; archived: boolean; createdAt: string; owner: { id: number; name: string; avatarUrl: string | null } | null; members: number; campaigns: number }

export interface StaffTicket {
  id: string
  type: FeedbackType
  subject: string | null
  description: string
  comment: string | null
  rating: number | null
  status: FeedbackStatus
  priority: FeedbackPriority
  assignedStaffId: string | null
  tags: string[]
  version: number
  route: string | null
  contextRef: Record<string, string> | null
  campaignId: string | null
  contentId: string | null
  createdAt: string
  lastActivityAt: string
  user: { id: number; username: string | null; name: string | null; avatarUrl: string | null } | null
  replies?: { id: string; from: 'USER' | 'STAFF'; visibility: 'USER_VISIBLE' | 'INTERNAL'; body: string; createdAt: string; author: { id: number; name: string; avatarUrl: string | null } | null }[]
}

export interface BillingException { id: string; reference: string; kind: string; credits: number | null; amountSatang: number; status: string; resultCode: string | null; hasSlip: boolean; hasBankFacts: boolean; createdAt: string; paidAt: string | null; user: { id: number; name: string; avatarUrl: string | null } | null }

export interface AuditRow { id: string; actorUserId: string; staffRole: string | null; permission: string | null; action: string; targetType: string | null; targetId: string | null; caseId: string | null; reasonCode: string | null; reason: string | null; diff: Record<string, unknown> | null; requestId: string | null; occurredAt: string }

export interface StaffRow { id: string; userId: number; name: string; emailMasked: string | null; avatarUrl: string | null; roleKey: StaffRole; status: 'ACTIVE' | 'REVOKED'; mfa: boolean; provisionedBy: string | null; version: number; createdAt: string; revokedAt: string | null }


/** A plan tier as staff see it in /admin/pricing (all statuses), with how many accounts it touches. */
export interface AdminPlanTier {
  id: string; key: string; base: boolean; version: number; sortOrder: number; status: 'active' | 'hidden' | 'archived'; highlight: boolean
  monthlySatang: number; discountSatang: number | null; discountEndsAt: string | null; includedBrands: number | null; maxMembers: number; collaboration: boolean; storageMb: number | null
  nameTh: string; nameEn: string; taglineTh: string; taglineEn: string; ctaTh: string; ctaEn: string; featuresTh: string[]; featuresEn: string[]
  usage: { running: number; subscriptions: number; orders: number; pendingOrders: number }
}
export interface AdminPricingSettings { additionalBrandMonthlySatang: number; aiContentCreditSatang: number; aiBriefCreditSatang: number; version: number }
export interface AdminPricing {
  plans: AdminPlanTier[]
  settings: AdminPricingSettings | null
  limits: { maxTiers: number; maxListed: number; maxFeatures: number; featureLength: number; minPaidSatang: number; maxSortOrder: number }
  basePlan: string
  source: 'database' | 'defaults' | 'test'
}

/** GET /api/admin/design/theme: the brand palette. `colors[k]` null = the built-in colour. */
export interface AdminDesignTheme {
  colors: Record<'brand' | 'ink' | 'pink' | 'sun' | 'sky' | 'lime' | 'success' | 'warning' | 'danger', string | null>
  defaults: Record<'brand' | 'ink' | 'pink' | 'sun' | 'sky' | 'lime' | 'success' | 'warning' | 'danger', string>
  version: number
}
