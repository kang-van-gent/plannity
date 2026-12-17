/**
 * CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md).
 * Server-only module: these shapes mirror server/src/campboard-discovery/service.js.
 * Money in rate cards is in minor units (satang / cents), like the rest of CampBoard.
 */
import type { CampaignBrief, CreatorCategory, MetricOrigin, Region, SocialPlatformKey, DeliverableSpec, ApplyInput } from './campboard'

export type TermKind = 'CREATOR_TYPE' | 'NICHE' | 'INDUSTRY' | 'SEASON'
export interface TaxonomyTerm {
  id: string; kind: TermKind; slug: string; parentSlug: string | null; labelTh: string; labelEn: string; aliases: string[]; sortOrder: number; active: boolean
  suggestedNiches?: string[]; claimsRequired?: boolean
  origin?: 'SEED' | 'STAFF'; updatedAt?: string
}
export interface Taxonomy { creatorTypes: TaxonomyTerm[]; niches: TaxonomyTerm[]; industries: TaxonomyTerm[]; seasons: TaxonomyTerm[] }

export type CompensationKind = 'PAID' | 'GIFTED' | 'AFFILIATE' | 'HYBRID'
export interface TemplateTimeline { closeInDays: number; draftInDays: number | null; publishInDays: number }
export interface TemplateCard {
  id: string; slug: string; locale: 'th' | 'en'; title: string; description: string; purpose: string
  campaignType: CampaignBrief['type']; industryKey: string | null; seasonalTag: string | null; version: number; setupSteps: number
  preview: {
    objective: CampaignBrief['objective']; category: CreatorCategory; outline: string; deliverables: DeliverableSpec[]; checklist: string[]; selectionCriteria: string[]
    timeline: TemplateTimeline; compensationKind: CompensationKind; claimsRequired: boolean; rights: { scope: CampaignBrief['rights']['scope']; termDays: number }
    shippingRequired: boolean; creatorTypes: string[]; categories: CreatorCategory[]
  }
}
export type ExampleField = 'description' | 'deliverables' | 'dates' | 'disclosure' | 'selectionCriteria'
export interface TemplatePrefill {
  template: TemplateCard
  brief: Omit<CampaignBrief, 'revisionNumber' | 'createdAt' | 'title'>
  budgetSatang: number; slotLimit: number; compensationKind: CompensationKind; claimsRequired: boolean
  industryKey: string | null; seasonalTag: string | null; exampleFields: ExampleField[]; checklist: string[]
}

export type EngagementFormula = 'follower_lcs' | 'follower_lc' | 'views_lcs' | 'views_lc'
export interface SocialMetrics {
  followers: number | null; avgViews: number | null; avgLikes: number | null; avgComments: number | null; avgShares: number | null; sampleCount: number | null
  periodStart: string | null; periodEnd: string | null
  engagementRate: number | null; engagementFormula: EngagementFormula | null; viewsEngagementRate: number | null; viewsEngagementFormula: EngagementFormula | null
  source: MetricOrigin; asOf: string | null; fresh: boolean
}
export type MetricsInput = Partial<Pick<SocialMetrics, 'followers' | 'avgViews' | 'avgLikes' | 'avgComments' | 'avgShares' | 'sampleCount' | 'periodStart' | 'periodEnd'>>

export const SERVICE_TYPES = ['SHORT_VIDEO', 'PHOTO_POST', 'CAROUSEL', 'STORY', 'LIVE', 'UGC_VIDEO', 'REVIEW', 'STORE_VISIT', 'OTHER'] as const
export type ServiceType = (typeof SERVICE_TYPES)[number]
export const RATE_UNITS = ['PER_DELIVERABLE', 'PER_CAMPAIGN', 'PER_DAY'] as const
export type RateUnit = (typeof RATE_UNITS)[number]
export type RateCurrency = 'THB' | 'USD'
export interface RateCard {
  id: string; socialId: string | null; serviceType: ServiceType; minAmount: number | null; maxAmount: number | null
  currency: RateCurrency; unit: RateUnit; negotiable: boolean; visibility: 'BRANDS' | 'PRIVATE'; note: string
}
export type RateCardInput = Omit<RateCard, 'id'>

export interface ListingSocial { id: string; platform: SocialPlatformKey; handle: string; profileUrl: string; ownership: string; metrics: SocialMetrics }
export interface MyListing {
  profileId: string; state: 'ready' | 'incomplete'; creatorTypes: string[]; primaryType: string | null
  directory: { visibility: 'PRIVATE' | 'DISCOVERABLE'; consentVersion: string; consentedVersion: string | null; consentedAt: string | null; hiddenByStaff: boolean; listed: boolean }
  completeness: number; socials: ListingSocial[]; rateCards: RateCard[]; freshDays: number; invitationBlocks: number
}

export interface DirectoryAccount { id: string; platform: SocialPlatformKey; handle: string; profileUrl: string; ownershipVerified: boolean; metrics: SocialMetrics }
export interface DirectoryCard {
  id: string; displayName: string; avatarUrl: string | null; creatorTypes: string[]; primaryType: string | null; categories: CreatorCategory[]; region: Region | null
  identityVerified: boolean; completeness: number; account: DirectoryAccount | null; accountCount: number
  rate: RateCard | null; rateCount: number; negotiable: boolean; shortlisted: boolean
}
export interface DirectoryCreator extends DirectoryCard {
  bio: string; portfolioLinks: string[]; languages: string[]; availability: 'AVAILABLE' | 'LIMITED' | 'UNAVAILABLE'
  accounts: DirectoryAccount[]; rateCards: RateCard[]
  pendingInvitations?: { campaignId: string; expiresAt: string | null }[]; isSelf?: boolean
}
export const FOLLOWER_BANDS = ['nano', 'micro', 'mid', 'macro', 'mega'] as const
export type FollowerBand = (typeof FOLLOWER_BANDS)[number]
export type DirectorySort = 'relevance' | 'followers' | 'engagement' | 'newest'
export interface DirectoryQuery {
  search?: string; platforms?: string[]; types?: string[]; niches?: string[]; followers?: FollowerBand[]; minEngagement?: number | null
  erFormula?: 'follower_lcs' | 'follower_lc'; includeUnknown?: boolean; rateMin?: number | null; rateMax?: number | null; rateCurrency?: RateCurrency
  rateUnit?: RateUnit; rateService?: ServiceType | null; verified?: boolean; regions?: string[]; sort?: DirectorySort; page?: number; pageSize?: number; brandId?: string | null
}
export interface DirectoryPage { data: DirectoryCard[]; meta: { page: number; pageSize: number; total: number; pageCount: number }; filters: { erFormula: string; sort: DirectorySort } }
export interface ShortlistEntry { profileId: string; note: string; savedAt: string; creator: DirectoryCard | null }

/**
 * Creator discovery v2: a public YouTube channel found by live lookup. NOT a Plannity member:
 * no rate, availability, verification or engagement rate. Numbers are YouTube's raw stats
 * (subscribers rounded by YouTube; null when the owner hides them). Nothing is stored.
 */
export interface YouTubeChannel {
  kind: 'external'; source: 'youtube'; id: string; title: string | null; handle: string | null; url: string
  subscriberCount: number | null; hiddenSubscriberCount: boolean; videoCount: number | null; viewCount: number | null; observedAt: string
}
export interface YouTubePage { items: YouTubeChannel[]; nextCursor: string | null; observedAt: string; cached: boolean; searchesLeftToday: number; source: { name: string; url: string } }

export type CampaignInvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' | 'EXPIRED'
export interface Invitation {
  id: string; campaignId: string; brandId: string; profileId: string; status: CampaignInvitationStatus; message: string
  expiresAt: string | null; respondedAt: string | null; createdAt: string; applicationId: string | null; version: number; duplicate?: boolean
  campaign: { id: string; title: string; brandName: string; brandColor: string; brandLogoUrl: string | null; closesOn: string | null; cashPerCreatorSatang: number; cashMaxPerCreatorSatang?: number | null; giftValueSatang: number; deliverables: DeliverableSpec[] } | null
  creator?: { id: string; displayName: string; avatarUrl: string | null } | null
}
export type AcceptInvitationInput = ApplyInput
export interface DiscoveryStatus { templates: boolean; discovery: boolean; invitations: boolean }

/** The public campaign page (only campaigns marked "anyone with the link", while open). */
export interface PublicCampaign {
  id: string; brandName: string; brandColor: string; brandLogoUrl: string | null; brandVerified: boolean
  title: string; type: CampaignBrief['type']; objective: CampaignBrief['objective']; category: CreatorCategory; description: string; platforms: string[]
  deliverables: DeliverableSpec[]; eligibility: CampaignBrief['eligibility']; cashPerCreatorSatang: number; cashMaxPerCreatorSatang?: number | null; giftValueSatang: number; giftDescription: string
  shippingRequired: boolean; paymentTermDays: number; rights: CampaignBrief['rights']; disclosure: string; permittedClaims: string; withholdingNote: string
  dates: CampaignBrief['dates']; slotLimit: number; selectionCriteria: string[]; checklist: string[]; slotsOpen: number; briefRevision: number; publishedAt: string
  /** Stable public-link slug (growth spec Module A) when the brand turned the public link on. */
  slug?: string | null
}
