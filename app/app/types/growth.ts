import type { PublicCampaign } from '~/types/discovery'

/** Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md). */

export type Payer = 'HIRING_PARTY' | 'PUBLISHER' | 'OTHER'
export interface ScreeningQuestion { id: string; label: string; required: boolean }
export interface ApplyNotice { version: string; recipient: string; publisher: string; sourced: boolean }
interface SourceFacts { sourced: boolean; hiringParty: string | null; publisher: string; payer: Payer; payerNote: string | null; resultDueOn: string | null; notice: ApplyNotice; slug: string }

export type PublicCampaignPage =
  | (PublicCampaign & SourceFacts & { state: 'OPEN'; questions: ScreeningQuestion[]; requiredPlatforms: string[]; minFollowers: number | null })
  | (SourceFacts & { state: 'CLOSED'; id: string; title: string; brandName: string; brandColor: string; brandLogoUrl: string | null })

/** Spec §6 logical states, derived on the server from the existing application statuses. */
export type ApplicantState = 'submitted' | 'shortlisted' | 'selected' | 'rejected' | 'withdrawn' | 'result_unconfirmed' | 'offered' | 'hired'

export interface ApplyContext {
  campaignId: string; slug: string; open: boolean; briefRevision: number
  account: { emailConfirmed: boolean; method: string }
  ownBrand: boolean
  profile: { exists: boolean; displayName: string; status?: string; termsAccepted?: boolean; ageConfirmed?: boolean; socials: { id: string; platform: string; handle: string; profileUrl: string; followers: number | null; verified: boolean }[] }
  myApplication: { id: string; status: string; state: ApplicantState; submittedAt: string } | null
}
export interface QuickApplyInput {
  displayName?: string; ageConfirmed?: boolean; acceptTerms?: boolean
  socials: { platform: string; socialId?: string; handle?: string; followers?: number | null }[]
  answers: Record<string, string>; noticeVersion: string; briefRevision: number
}
export interface ApplyReceipt {
  existing: boolean; applicationId: string; campaignId: string; slug: string; campaignTitle: string; status: string; state: ApplicantState
  submittedAt: string; resultDueOn: string | null; closesOn: string | null
  related: { slug: string; title: string; brandName: string; closesOn: string }[]
}

// ---------------------------------------------------------------- brand side
export interface CampaignSource {
  id: string; sourceUrl: string | null; hiringPartyName: string | null; hiringPartyRef: string | null; payer: Payer; payerNote: string | null
  permissionStatus: 'PENDING' | 'CONFIRMED' | 'REVOKED'; permissionEvidenceRef: string | null; confirmedAt: string | null; reviewCommitmentAt: string | null
  agencyContactName: string | null; disclosures: { showHiringParty: boolean; showPayerNote: boolean }; version: number
}
export interface SourceInput {
  sourceUrl?: string; hiringPartyName?: string; hiringPartyRef?: string; payer: Payer; payerNote?: string; permissionEvidenceRef?: string
  reviewCommitmentAt?: string | null; agencyContactName?: string; disclosures: { showHiringParty: boolean; showPayerNote: boolean }
  confirmPermission?: boolean; revokePermission?: boolean; expectedVersion?: number
}
export interface ShareSettings {
  campaignId: string; publicLink: boolean; slug: string | null; resultDueOn: string | null; sourcingBrand: boolean; source: CampaignSource | null
  canManage: boolean; originalBrandId: string | null; transferred: boolean
}
export type ReviewScope = 'read' | 'note' | 'overlap' | 'decide'
export interface ReviewGrant {
  id: string; email: string; name: string | null; scopes: ReviewScope[]; state: 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'REVOKED'
  expiresAt: string; redeemedAt: string | null; revokedAt: string | null; revokedReason: string | null; lastAccessAt: string | null; accessCount: number; createdAt: string
  claim: { requestedAt: string } | null
}

// ---------------------------------------------------------------- reviewer (and brand screening)
export interface Criterion { key: string; state: 'pass' | 'fail' | 'unknown'; value?: number | null; required?: number }
export interface ReviewApplicant {
  id: string; displayName: string; avatarUrl: string | null; region: string | null
  socials: { platform: string | null; handle: string | null; profileUrl: string | null; followers: number | null; verified: boolean }[]
  answers: { id: string; label: string; answer: string }[]; pitch: string; criteria: Criterion[]
  status: string; outcome: 'SELECTED' | 'NOT_SELECTED' | null; state: ApplicantState; externalOverlap: boolean; note?: string; flags: string[]; quickApply: boolean
  submittedAt: string; version: number
}
export type ReviewAction = 'shortlist' | 'select' | 'reject' | 'reopen'
export interface ReviewSummary {
  campaign: {
    id: string; title: string; publisher: string; hiringParty: string | null; closesOn: string | null; resultDueOn: string | null; lifecycle: string; recruitmentState: string; open: boolean
    description: string; deliverables: { platform: string; format: string; quantity: number }[]; eligibility: { minFollowers?: number | null; region?: string | null }
    selectionCriteria: string[]; questions: ScreeningQuestion[]; slotLimit: number
  }
  counts: Record<'total' | 'submitted' | 'shortlisted' | 'selected' | 'rejected' | 'withdrawn' | 'unconfirmed' | 'overlap' | 'qualified', number>
  reviewer: { name: string | null; emailMasked: string; scopes: ReviewScope[]; expiresAt: string }
  claim: { requestedAt: string } | null
}
export interface ReviewQuery { state?: string; platform?: string; overlap?: '' | 'yes' | 'no'; criteria?: '' | 'pass' | 'fail' | 'unknown'; page?: number }
export interface ReviewPage { data: ReviewApplicant[]; meta: { page: number; pageSize: number; total: number; pageCount: number } }

// ---------------------------------------------------------------- transfer
export type TransferStatus = 'PROPOSED' | 'ACCEPTED' | 'COMPLETED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED' | 'FAILED'
export interface TransferBase {
  id: string; campaignId: string; sourceBrandId: string; destinationBrandId: string; status: TransferStatus; campaignVersion: number; expiresAt: string
  acceptedAt: string | null; declinedAt: string | null; executedAt: string | null; cancelledAt: string | null; failureCode: string | null; createdAt: string
  history: { status: string; actor: string; at: string; code?: string; reason?: string | null }[]
}
export interface OwnerTransfer extends TransferBase {
  campaign: { id: string; title: string; lifecycle: string; closesOn: string | null; resultDueOn: string | null; slug: string | null; currentVersion: number } | null
  sourceBrandName: string; destinationBrandName: string; hiringParty: string | null; payer: Payer | null
  applicantCounts: Record<'total' | 'applied' | 'shortlisted' | 'rejected' | 'withdrawn' | 'offered' | 'accepted', number> | null; stale: boolean
}
export interface StaffTransfer extends TransferBase {
  campaignTitle: string; sourceBrandName: string; destinationBrandName: string; authorizationRef: string | null
  dependencySnapshot: { executed?: { revokedReviewLinks: number; movedInvitations: number } } | null
}
export interface TransferCampaign {
  id: string; title: string; brandId: string; brandName: string; lifecycle: string; recruitmentState: string; slug: string | null; version: number
  hiringParty: string | null; permissionStatus: string | null; applications: number; blockers: string[]
}
export interface TransferBrand { id: string; name: string; verification: string; archived: boolean; ownerName: string | null; sourcing: boolean }
export interface TransferPreview {
  campaign: { id: string; title: string; brandId: string; brandName: string; lifecycle: string; version: number; slug: string | null; originalBrandId: string }
  source: { hiringPartyName: string | null; payer: Payer; permissionStatus: string; evidenceRecorded: boolean; confirmedAt: string | null } | null
  destination: { documentId: string; name: string; campboardVerification: string; ownerName: string | null } | null
  counts: { applications: Record<string, number>; offers: number; hired: number; assignments: number; payments: number; disputes: number; inquiryConversations: number; liveDocumentRequests: number; activeReviewLinks: number; pendingInvitations: number }
  blockers: string[]; plan: { object: string; rule: string }[]; claims: { grantId: string; brandId: string; requestedAt: string }[]
}
