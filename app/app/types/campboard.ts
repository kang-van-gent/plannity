// CampBoard & Creator Workspace (plannity-campboard-spec.md). Frontend types only:
// the demo backend (services/api/mock/campboard.ts) implements them in the browser,
// the Strapi side is not built yet. Money is always integer satang; credits are integers.

import type { ISODate, ISODateTime, Paginated } from '~/types'

// ---------------------------------------------------------------- account
export const ACCOUNT_TYPES = ['brand', 'agency', 'creator'] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]
/** Which side of the marketplace the app shows. A preference, never a permission. */
export type ActiveView = 'hiring' | 'creator'

export interface AccountPrefs {
  accountTypes: AccountType[]
  primaryIntent: AccountType | null
  activeView: ActiveView
  /** The one-time, skippable onboarding prompt was answered or dismissed. */
  onboardingSeenAt: ISODateTime | null
  marketplaceTermsVersion: string | null
}

// ---------------------------------------------------------------- verification
export const VERIFICATION_STATUSES = ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED'] as const
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number]
export type MetricOrigin = 'USER_REPORTED' | 'MANUAL_REVIEWED' | 'API_CONFIRMED'
export type SocialOwnership = 'UNVERIFIED' | 'CHALLENGE_PENDING' | 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED' | 'REVOKED'

export const CB_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'youtube', 'ugc'] as const
/** `ugc` = content delivered to the brand, not posted on the creator's account. */
export type CbPlatform = (typeof CB_PLATFORMS)[number]
export type SocialPlatformKey = Exclude<CbPlatform, 'ugc'>

export interface IdentityVerification {
  status: VerificationStatus
  method: 'PROVIDER' | 'MANUAL_REVIEW' | null
  verifiedAt: ISODateTime | null
  expiresAt: ISODateTime | null
  reasonCode: string | null
}

export interface CreatorSocialAccount {
  id: string
  platform: SocialPlatformKey
  handle: string
  profileUrl: string
  ownership: SocialOwnership
  /** One-time code to place in the public bio while the challenge is open. */
  challengeCode: string | null
  challengeExpiresAt: ISODateTime | null
  verifiedAt: ISODateTime | null
  method: 'OAUTH' | 'BIO_CHALLENGE' | null
  followers: number | null
  metricOrigin: MetricOrigin
  metricAsOf: ISODateTime | null
}

export const CREATOR_CATEGORIES = ['beauty', 'food', 'travel', 'lifestyle', 'fitness', 'tech', 'fashion', 'parenting', 'pets', 'gaming', 'education', 'home', 'industrial', 'chemical', 'construction', 'automotive', 'agriculture', 'local', 'other'] as const
export type CreatorCategory = (typeof CREATOR_CATEGORIES)[number]
export const THAI_REGIONS = ['bangkok', 'central', 'north', 'northeast', 'east', 'west', 'south', 'nationwide'] as const
export type Region = (typeof THAI_REGIONS)[number]

export interface CreatorProfileInput {
  displayName: string
  bio: string
  categories: CreatorCategory[]
  languages: string[]
  region: Region | null
  portfolioLinks: string[]
  rateFromSatang: number | null
  visibility: 'MARKETPLACE' | 'HIDDEN'
  availability: 'AVAILABLE' | 'LIMITED' | 'UNAVAILABLE'
  /** 18+ for marketplace participation during the beta (spec §1). */
  ageConfirmed: boolean
}

export interface CreatorProfile extends CreatorProfileInput {
  id: string
  avatarUrl: string | null
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED'
  termsAcceptedAt: ISODateTime | null
  identity: IdentityVerification
  socials: CreatorSocialAccount[]
  updatedAt: ISODateTime
}

/** What the hiring side sees of an applicant: no legal name, contact details or private data. */
export interface CreatorCard {
  profileId: string
  displayName: string
  avatarUrl: string | null
  bio: string
  categories: CreatorCategory[]
  region: Region | null
  identityVerified: boolean
  portfolioLinks: string[]
  socials: Pick<CreatorSocialAccount, 'id' | 'platform' | 'handle' | 'profileUrl' | 'ownership' | 'followers' | 'metricOrigin' | 'metricAsOf'>[]
}

// ---------------------------------------------------------------- campaigns
export const CAMPAIGN_TYPES = ['KOC_REVIEW', 'SPONSORED', 'UGC'] as const
export type CampaignType = (typeof CAMPAIGN_TYPES)[number]
export const CAMPAIGN_OBJECTIVES = ['AWARENESS', 'ENGAGEMENT', 'CONTENT_PRODUCTION', 'TRAFFIC', 'CONVERSION', 'PRODUCT_REVIEW'] as const
export type CampaignObjective = (typeof CAMPAIGN_OBJECTIVES)[number]
export type CampaignLifecycle = 'DRAFT' | 'RECRUITING' | 'ACTIVE' | 'COMPLETED' | 'PAUSED' | 'CANCELLED'
export type RecruitmentState = 'OPEN' | 'PAUSED' | 'CLOSED'
export const DELIVERABLE_FORMATS = ['SHORT_VIDEO', 'PHOTO', 'CAROUSEL', 'STORY', 'LIVE', 'RAW_FOOTAGE'] as const
export type DeliverableFormat = (typeof DELIVERABLE_FORMATS)[number]
export type RightsScope = 'NONE' | 'ORGANIC' | 'ORGANIC_AND_PAID'

export interface DeliverableSpec {
  key: string
  platform: CbPlatform
  format: DeliverableFormat
  quantity: number
  /** A draft is reviewed before anything is posted. */
  requiresDraft: boolean
  revisionLimit: number
  guidance: string
}

export interface CampaignEligibility {
  categories: CreatorCategory[]
  region: Region | null
  /** Self-reported by creators; never shown as verified. */
  minFollowers: number | null
  /** Creator types the brand prefers (taxonomy slugs). A preference, not a gate. */
  creatorTypes?: string[]
}

export interface CampaignDates {
  applicationClosesAt: ISODate
  draftDueDate: ISODate | null
  publishDueDate: ISODate
}

export interface UsageRights {
  scope: RightsScope
  /** 0 when scope is NONE. Never perpetual. */
  termDays: number
  channels: string
}

/** One revision of the brief. Offers and assignments keep the exact revision they were made on. */
export interface CampaignBrief {
  revisionNumber: number
  title: string
  type: CampaignType
  objective: CampaignObjective
  category: CreatorCategory
  description: string
  deliverables: DeliverableSpec[]
  eligibility: CampaignEligibility
  /** 0 = gifting only (shown explicitly as "no cash"). */
  cashPerCreatorSatang: number
  /** Top of a pay range; null/absent = fixed pay. cashPerCreatorSatang is then the bottom. */
  cashMaxPerCreatorSatang?: number | null
  giftValueSatang: number
  giftDescription: string
  /** Days after delivery is accepted. */
  paymentTermDays: number
  withholdingNote: string
  shippingRequired: boolean
  rights: UsageRights
  disclosure: string
  permittedClaims: string
  dates: CampaignDates
  /** From a template (editable). */
  selectionCriteria?: string[]
  /** Growth spec §5: optional screening questions on the apply form (max 5). */
  questions?: { id: string; label: string; required: boolean }[]
  checklist?: string[]
  createdAt: ISODateTime
}

export interface CampaignDraftInput {
  brandId: string
  sourceContentId?: string | null
  slotLimit: number
  budgetSatang: number
  brief: Omit<CampaignBrief, 'revisionNumber' | 'createdAt'>
  /** Discovery spec §4 (server only): the template the draft started from, at that exact version. */
  templateId?: string | null
  templateVersion?: number | null
  /** Required with templateId: the brand reviewed every example value from the template. */
  examplesConfirmed?: boolean
  industryKey?: string | null
  seasonalTag?: string | null
  /** "Anyone with the link can view" while recruiting (the public campaign page). */
  publicLink?: boolean
}

export interface CampaignMoney {
  budgetSatang: number
  /** Gross held by pending offers. */
  reservedSatang: number
  /** Gross of accepted assignments (paid or not). */
  committedSatang: number
  /** Net confirmed received by creators. */
  paidNetSatang: number
  withholdingSatang: number
  remainingSatang: number
}

export interface Campaign {
  id: string
  brandId: string
  brandName: string
  brandColor: string
  brandLogoUrl: string | null
  brandVerification: VerificationStatus
  sourceContentId: string | null
  sourceContentTitle: string | null
  lifecycle: CampaignLifecycle
  recruitmentState: RecruitmentState
  slotLimit: number
  brief: CampaignBrief
  publishedAt: ISODateTime | null
  /** Credits actually charged at publish (snapshot). */
  feeCredits: number | null
  counts: { applied: number; shortlisted: number; offered: number; accepted: number; rejected: number; withdrawn: number; total: number }
  slots: { reserved: number; committed: number }
  money: CampaignMoney
  caps: { manage: boolean; review: boolean; publish: boolean; finance: boolean; payment: boolean }
  version: number
  createdAt: ISODateTime
  updatedAt: ISODateTime
  /** Discovery spec (server only; absent in the demo backend). */
  templateId?: string | null
  templateVersion?: number | null
  industryKey?: string | null
  seasonalTag?: string | null
  claimsRequired?: boolean
  publicLink?: boolean
}

/** The marketplace-safe projection every signed-in user may read. */
export interface MarketCampaign {
  id: string
  brandName: string
  brandColor: string
  brandLogoUrl: string | null
  brandVerified: boolean
  title: string
  type: CampaignType
  objective: CampaignObjective
  category: CreatorCategory
  description: string
  platforms: CbPlatform[]
  deliverables: DeliverableSpec[]
  eligibility: CampaignEligibility
  cashPerCreatorSatang: number
  /** Top of a pay range; null/absent = fixed pay. cashPerCreatorSatang is then the bottom. */
  cashMaxPerCreatorSatang?: number | null
  giftValueSatang: number
  giftDescription: string
  shippingRequired: boolean
  paymentTermDays: number
  rights: UsageRights
  disclosure: string
  permittedClaims: string
  withholdingNote: string
  dates: CampaignDates
  slotLimit: number
  slotsOpen: number
  briefRevision: number
  publishedAt: ISODateTime
  isOwnBrand: boolean
  myApplication: { id: string; status: ApplicationStatus } | null
  /** What a creator may read about the brand before applying (listing detail only; null on board cards). */
  brand?: BrandPublic | null
}

/** Public brand facts: profile fields the brand wrote for the public + its CampBoard track record. */
export interface BrandPublic {
  industry: string | null
  description: string | null
  products: string | null
  platforms: string[]
  memberSince: ISODateTime | null
  campaignsPosted: number
  collaborationsCompleted: number
}

export interface BoardQuery {
  search?: string
  platform?: CbPlatform | 'all'
  type?: CampaignType | 'all'
  objective?: CampaignObjective | 'all'
  category?: CreatorCategory | 'all'
  region?: Region | 'all'
  minCashSatang?: number | null
  sort?: 'newest' | 'closing' | 'cash'
  page?: number
  pageSize?: number
}

export type EligibilityKey = 'email' | 'identity' | 'profile' | 'age' | 'terms' | 'socials' | 'ownBrand' | 'open' | 'applied' | 'suspended'
export interface EligibilityCheck { key: EligibilityKey; ok: boolean; detail?: string }
export interface Eligibility {
  eligible: boolean
  checks: EligibilityCheck[]
  /** Verified accounts on the platforms this campaign posts to. */
  usableSocialIds: string[]
  feeCredits: number
}

// ---------------------------------------------------------------- applications & offers
export type ApplicationStatus = 'APPLIED' | 'SHORTLISTED' | 'OFFERED' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'OFFER_EXPIRED'
export type OfferStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED'

export interface Offer {
  id: string
  status: OfferStatus
  grossSatang: number
  withholdingSatang: number
  netSatang: number
  giftValueSatang: number
  message: string
  expiresAt: ISODateTime
  createdAt: ISODateTime
  respondedAt: ISODateTime | null
  /** The exact brief the offer was made on. */
  terms: CampaignBrief
}

export interface Application {
  id: string
  campaignId: string
  campaignTitle: string
  brandName: string
  brandColor: string
  brandLogoUrl: string | null
  creator: CreatorCard
  briefRevision: number
  status: ApplicationStatus
  pitch: string
  selectedSocialIds: string[]
  submittedAt: ISODateTime
  offer: Offer | null
  assignmentId: string | null
  /** This person is the applicant (vs. the hiring team). */
  mine: boolean
  version: number
  /** Growth spec §5–6 (server only): applied via the public link (accounts not verified yet), answers and screening result. */
  quickApply?: boolean
  answers?: Record<string, string>
  outcome?: 'SELECTED' | 'NOT_SELECTED' | null
  socialSnapshot?: { socialId: string; platform: string; handle: string; profileUrl: string; followers: number | null; verified: boolean }[]
  /** Hiring side only. */
  externalOverlap?: boolean
  reviewNote?: string
  flags?: string[]
  /** Result date promised to applicants, and the derived state ("result_unconfirmed" is never a rejection). */
  resultDueOn?: string | null
  state?: import('./growth').ApplicantState
}

export interface ApplyInput {
  briefRevision: number
  selectedSocialIds: string[]
  pitch: string
  acknowledgedFeeCredits: number
}

export interface OfferInput {
  grossSatang: number
  withholdingSatang: number
  expiresInHours: number
  message: string
  version: number
}

// ---------------------------------------------------------------- assignments
export type WorkState = 'AWAITING_PRODUCT' | 'IN_PROGRESS' | 'IN_REVIEW' | 'REVISION_REQUESTED' | 'APPROVED' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED'
export type DeliverableState = 'NOT_STARTED' | 'DRAFT_SUBMITTED' | 'REVISION_REQUESTED' | 'APPROVED' | 'POSTED' | 'ACCEPTED'
export type PaymentState = 'NOT_DUE' | 'AWAITING_PAYMENT' | 'PARTIAL' | 'PAYMENT_SUBMITTED' | 'CONFIRMED' | 'DISPUTED' | 'NOT_REQUIRED'
export type ShippingState = 'NOT_REQUIRED' | 'AWAITING_ADDRESS' | 'ADDRESS_SHARED' | 'SHIPPED' | 'RECEIVED'
export type AssignmentRole = 'creator' | 'hiring'

export interface DeliverableRevision {
  revisionNumber: number
  url: string
  notes: string
  submittedAt: ISODateTime
  review: { action: 'APPROVE' | 'REQUEST_REVISION'; notes: string; reviewerName: string; at: ISODateTime } | null
}

export interface PublicationEvidence {
  url: string
  publishedAt: ISODate
  disclosureAcknowledged: boolean
  /** USER_REPORTED unless an approved API confirmed the post. */
  verificationState: 'USER_REPORTED' | 'API_CONFIRMED'
  submittedAt: ISODateTime
}

export interface AssignmentDeliverable {
  id: string
  specKey: string
  platform: CbPlatform
  format: DeliverableFormat
  ordinal: number
  /** Posting deliverables go live on the creator's account; UGC is handed over. */
  requiresPost: boolean
  requiresDraft: boolean
  revisionLimit: number
  revisionsRequested: number
  dueDate: ISODate
  state: DeliverableState
  revisions: DeliverableRevision[]
  evidence: PublicationEvidence | null
  acceptedAt: ISODateTime | null
  overdue: boolean
}

export type PaymentRecordStatus = 'SUBMITTED' | 'CONFIRMED' | 'DISPUTED'
export interface AssignmentPayment {
  id: string
  amountSatang: number
  transferDate: ISODate
  maskedReference: string
  note: string
  status: PaymentRecordStatus
  submittedByName: string
  createdAt: ISODateTime
  respondedAt: ISODateTime | null
  responseNote: string
}

export type AmendmentKind = 'DEADLINE' | 'COMPENSATION' | 'CANCELLATION'
export interface AssignmentAmendment {
  id: string
  kind: AmendmentKind
  proposedBy: AssignmentRole
  reason: string
  from: { publishDueDate?: ISODate; grossSatang?: number }
  to: { publishDueDate?: ISODate; grossSatang?: number; settlementSatang?: number }
  status: 'PROPOSED' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN'
  createdAt: ISODateTime
  respondedAt: ISODateTime | null
}

export type DisputeReason = 'NONPAYMENT' | 'NON_DELIVERY' | 'UNAUTHORIZED_CHANGE' | 'SAFETY' | 'OTHER'
export interface AssignmentDispute {
  id: string
  openedBy: AssignmentRole
  reason: DisputeReason
  details: string
  status: 'OPEN' | 'UNDER_REVIEW' | 'RESOLVED' | 'CLOSED'
  outcome: string | null
  createdAt: ISODateTime
}

export interface AssignmentEvent {
  id: string
  at: ISODateTime
  actor: AssignmentRole | 'system'
  /** Creator display name, or the brand for hiring-side actions. */
  actorName: string
  /** The person who acted (hiring side: the team member) and their current photo. */
  actorPersonName?: string | null
  actorAvatarUrl?: string | null
  type: string
  params?: Record<string, string | number>
  comment?: string
}

export interface AssignmentShipping {
  state: ShippingState
  carrier: string
  tracking: string
  /** Shared privately for this assignment only; the hiring side sees it until the product is received. */
  address: string | null
  shippedAt: ISODateTime | null
  receivedAt: ISODateTime | null
}

export interface AssignmentSummary {
  id: string
  campaignId: string
  campaignTitle: string
  brandName: string
  brandColor: string
  brandLogoUrl: string | null
  creatorName: string
  creatorAvatarUrl: string | null
  role: AssignmentRole
  workState: WorkState
  paymentState: PaymentState
  grossSatang: number
  netDueSatang: number
  paidNetSatang: number
  giftValueSatang: number
  nextDueDate: ISODate | null
  overdue: boolean
  openDispute: boolean
  deliverablesDone: number
  deliverablesTotal: number
}

export interface Assignment extends AssignmentSummary {
  brandId: string
  terms: CampaignBrief
  withholdingSatang: number
  shipping: AssignmentShipping
  deliverables: AssignmentDeliverable[]
  payments: AssignmentPayment[]
  paymentDueDate: ISODate | null
  deliveryAcceptedAt: ISODateTime | null
  completedAt: ISODateTime | null
  cancelledAt: ISODateTime | null
  amendments: AssignmentAmendment[]
  disputes: AssignmentDispute[]
  events: AssignmentEvent[]
  creator: CreatorCard
  caps: { review: boolean; payment: boolean }
  version: number
}

export interface AmendmentInput {
  kind: AmendmentKind
  reason: string
  publishDueDate?: ISODate
  grossSatang?: number
  settlementSatang?: number
}

// ---------------------------------------------------------------- creator workspace
export const EXTERNAL_SOURCES = ['LINE', 'AGENCY', 'FACEBOOK', 'INSTAGRAM', 'TIKTOK', 'EMAIL', 'OTHER'] as const
export type ExternalSource = (typeof EXTERNAL_SOURCES)[number]
export type ExternalJobStatus = 'PLANNED' | 'IN_PROGRESS' | 'DELIVERED' | 'PAID' | 'CANCELLED'
export const EXPENSE_CATEGORIES = ['TRAVEL', 'PRODUCTION', 'EQUIPMENT', 'OTHER'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export interface ExternalJobPayment { id: string; amountSatang: number; receivedAt: ISODate; note: string; createdAt: ISODateTime }
export interface CreatorExpense { id: string; amountSatang: number; category: ExpenseCategory; incurredAt: ISODate; note: string }

export interface ExternalJobInput {
  clientName: string
  title: string
  platform: CbPlatform | null
  source: ExternalSource
  grossSatang: number | null
  withholdingSatang: number | null
  giftValueSatang: number | null
  startDate: ISODate | null
  dueDate: ISODate | null
  deliverables: string
  postUrl: string
  status: ExternalJobStatus
  notes: string
}

export interface ExternalJob extends ExternalJobInput {
  id: string
  /** Always self-reported: never marketplace earnings or verified completion. */
  origin: 'EXTERNAL_SELF_REPORTED'
  netDueSatang: number | null
  receivedSatang: number
  payments: ExternalJobPayment[]
  expenses: CreatorExpense[]
  deliveredAt: ISODateTime | null
  archivedAt: ISODateTime | null
  createdAt: ISODateTime
  updatedAt: ISODateTime
  version: number
}

export type EarningsSource = 'all' | 'marketplace' | 'external'
export interface EarningsQuery { from: ISODate; to: ISODate; source: EarningsSource }
export interface EarningsLine { date: ISODate; amountSatang: number; origin: 'MARKETPLACE_CONFIRMED' | 'EXTERNAL_SELF_REPORTED'; title: string; counterparty: string; link: string }
export interface Earnings {
  range: { from: ISODate; to: ISODate }
  received: { totalSatang: number; marketplaceSatang: number; externalSatang: number }
  awaiting: { totalSatang: number; overdueSatang: number; disputedSatang: number; marketplaceSatang: number; externalSatang: number }
  wipSatang: number
  grossAgreedSatang: number
  withholdingSatang: number
  expensesSatang: number
  /** received − recorded expenses. Not taxable profit. */
  cashNetSatang: number
  pipeline: { applications: number; offers: number; offerValueSatang: number }
  byMonth: { month: string; marketplaceSatang: number; externalSatang: number }[]
  stages: { key: 'applied' | 'offers' | 'active' | 'awaitingPayment' | 'completed' | 'external'; count: number }[]
  upcoming: { date: ISODate; title: string; kind: 'deliverable' | 'payment' | 'external'; link: string; overdue: boolean }[]
  history: EarningsLine[]
}

// ---------------------------------------------------------------- hiring dashboards
export interface HiringOverview {
  campaigns: Record<CampaignLifecycle, number>
  money: CampaignMoney & { plannedSatang: number }
  recruiting: { applicants: number; offered: number; accepted: number; slotLimit: number; fillRate: number | null }
  delivery: { assignments: number; deliverablesApproved: number; deliverablesTotal: number; overdue: number; delivered: number; completed: number; disputes: number; outstandingSatang: number }
  creditsConsumed: number
  /** Comparable cost per accepted asset (confirmed paid net / accepted assets). Null = N/A. */
  costPerAssetSatang: number | null
}

export interface CampboardSummary {
  view: ActiveView
  hiring: { recruiting: number; toReview: number; awaitingPayment: number; applicants: number } | null
  creator: { applied: number; offers: number; active: number; awaitingSatang: number } | null
}

// ---------------------------------------------------------------- the API seam
export type DemoTarget =
  | { kind: 'identity' }
  | { kind: 'social'; id: string }
  | { kind: 'brand'; id: string }
  | { kind: 'application'; id: string }
  | { kind: 'assignment'; id: string }

export interface CampboardApi {
  prefs(): Promise<AccountPrefs>
  updatePrefs(patch: Partial<Omit<AccountPrefs, 'marketplaceTermsVersion'>>): Promise<AccountPrefs>

  creator: {
    me(): Promise<CreatorProfile | null>
    save(input: CreatorProfileInput): Promise<CreatorProfile>
    acceptTerms(): Promise<CreatorProfile>
    addSocial(input: { platform: SocialPlatformKey; handle: string; followers: number | null }): Promise<CreatorProfile>
    removeSocial(id: string): Promise<CreatorProfile>
    /** Starts (or restarts) the bio-code challenge. */
    startChallenge(id: string): Promise<CreatorProfile>
    /** "I've added the code" → staff review. */
    submitChallenge(id: string): Promise<CreatorProfile>
    /** Asks for identity verification (provider or documented staff review). */
    requestIdentity(): Promise<CreatorProfile>
  }

  /** Hiring-party verification, per brand. */
  brandVerification(brandId: string): Promise<{ status: VerificationStatus; requestedAt: ISODateTime | null }>
  requestBrandVerification(brandId: string): Promise<{ status: VerificationStatus; requestedAt: ISODateTime | null }>

  board(q: BoardQuery): Promise<Paginated<MarketCampaign>>
  listing(id: string): Promise<MarketCampaign>
  eligibility(id: string): Promise<Eligibility>

  campaigns(brandId: string | null): Promise<Campaign[]>
  campaign(id: string): Promise<Campaign>
  createDraft(input: CampaignDraftInput): Promise<Campaign>
  updateDraft(id: string, input: CampaignDraftInput & { version: number }): Promise<Campaign>
  publishQuote(id: string): Promise<{ feeCredits: number; available: number; payerIsMe: boolean }>
  publish(id: string, input: { expectedVersion: number; acknowledgedFeeCredits: number; idempotencyKey: string }): Promise<Campaign>
  recruitment(id: string, action: 'pause' | 'resume' | 'close'): Promise<Campaign>
  cancel(id: string, reason: string): Promise<Campaign>
  duplicate(id: string): Promise<Campaign>

  applications(campaignId: string): Promise<Application[]>
  myApplications(): Promise<Application[]>
  apply(campaignId: string, input: ApplyInput): Promise<Application>
  applicationAction(id: string, action: 'shortlist' | 'reject' | 'withdraw', version: number): Promise<Application>
  sendOffer(applicationId: string, input: OfferInput): Promise<Application>
  offerAction(applicationId: string, action: 'accept' | 'decline' | 'revoke'): Promise<Application>

  assignments(scope: AssignmentRole, brandId?: string | null): Promise<AssignmentSummary[]>
  assignment(id: string): Promise<Assignment>
  shipping(id: string, action: 'share_address' | 'ship' | 'receive', input?: { address?: string; carrier?: string; tracking?: string }): Promise<Assignment>
  submitRevision(deliverableId: string, input: { url: string; notes: string }): Promise<Assignment>
  review(deliverableId: string, action: 'approve' | 'request_revision', notes: string): Promise<Assignment>
  submitEvidence(deliverableId: string, input: { url: string; publishedAt: ISODate; disclosureAcknowledged: boolean }): Promise<Assignment>
  acceptDelivery(deliverableId: string): Promise<Assignment>
  reportPayment(assignmentId: string, input: { amountSatang: number; transferDate: ISODate; maskedReference: string; note: string; idempotencyKey: string }): Promise<Assignment>
  paymentAction(paymentId: string, action: 'confirm' | 'dispute', note: string): Promise<Assignment>
  proposeAmendment(assignmentId: string, input: AmendmentInput): Promise<Assignment>
  amendmentAction(amendmentId: string, action: 'accept' | 'decline' | 'withdraw'): Promise<Assignment>
  openDispute(assignmentId: string, input: { reason: DisputeReason; details: string }): Promise<Assignment>
  comment(assignmentId: string, text: string): Promise<Assignment>

  externalJobs(opts?: { includeArchived?: boolean }): Promise<ExternalJob[]>
  externalJob(id: string): Promise<ExternalJob>
  createExternalJob(input: ExternalJobInput): Promise<ExternalJob>
  updateExternalJob(id: string, input: ExternalJobInput & { version: number }): Promise<ExternalJob>
  archiveExternalJob(id: string, archived: boolean): Promise<ExternalJob>
  addExternalPayment(jobId: string, input: { amountSatang: number; receivedAt: ISODate; note: string }): Promise<ExternalJob>
  addExpense(jobId: string, input: Omit<CreatorExpense, 'id'>): Promise<ExternalJob>

  earnings(q: EarningsQuery): Promise<Earnings>
  overview(brandId: string | null): Promise<HiringOverview>
  summary(): Promise<CampboardSummary>

  /** Demo only: acts as the other party (or staff review) for one step. */
  simulate?(target: DemoTarget): Promise<{ did: string }>
}

// ---- private creator documents (shared only through an approved request) ----------------
export const CREATOR_DOC_KINDS = ['ID_CARD', 'PASSPORT', 'BANK_BOOK', 'TAX_DOC', 'COMPANY_DOC', 'OTHER'] as const
export type CreatorDocKind = typeof CREATOR_DOC_KINDS[number]
export type DocRequestStatus = 'PENDING' | 'APPROVED' | 'EXPIRED' | 'DECLINED' | 'CANCELLED' | 'REVOKED'
export interface CreatorDoc { id: string; kind: CreatorDocKind; label: string | null; filename: string; mime: string; bytes: number; createdAt: string }
export interface DocDownload { documentId: string; filename: string | null; by: string | null; at: string }
export interface ReceivedDocRequest {
  id: string; status: DocRequestStatus; kinds: CreatorDocKind[]; note: string | null
  brand: { name: string; color: string; logoUrl: string | null }; campaign: { id: string; title: string }; requestedBy: string | null
  documentIds: string[]; createdAt: string; decidedAt: string | null; accessExpiresAt: string | null; downloads: DocDownload[]
}
export interface MyDocs {
  documents: CreatorDoc[]; requests: ReceivedDocRequest[]
  policy: { maxFileMb: number; documentAccessDays: number; maxDocuments: number }; kinds: CreatorDocKind[]
}
export interface ApplicantDocs {
  applicationId: string; applicationStatus: string; creatorName: string; requestable: boolean; availableKinds: CreatorDocKind[]
  request: { id: string; status: DocRequestStatus; kinds: CreatorDocKind[]; note: string | null; createdAt: string; decidedAt: string | null; accessExpiresAt: string | null; files: CreatorDoc[] } | null
}
export interface CampaignDocs { items: ApplicantDocs[]; canRequest: boolean; documentAccessDays: number; kinds: CreatorDocKind[] }
