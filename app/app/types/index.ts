// Domain types mirror the data model in plannity-spec.md §16 and the AI output
// contract in §9. Public identifiers are strings (Strapi documentId / UUID).

export type ISODate = string // YYYY-MM-DD, a calendar date in Asia/Bangkok
export type ISODateTime = string // full ISO timestamp

export const PLATFORMS = ['facebook', 'instagram', 'tiktok', 'youtube', 'line', 'x', 'linkedin'] as const
export type Platform = (typeof PLATFORMS)[number]

export const FORMATS = ['static', 'carousel', 'short_video', 'text'] as const
export type ContentFormat = (typeof FORMATS)[number]

export const OBJECTIVES = ['awareness', 'engagement', 'consideration', 'conversion'] as const
export type Objective = (typeof OBJECTIVES)[number]

export const CONTENT_STATUSES = ['draft', 'in_review', 'approved', 'scheduled', 'published'] as const
export type ContentStatus = (typeof CONTENT_STATUSES)[number]

export const DEFAULT_PILLARS = ['Education', 'Entertainment', 'Promotion', 'Behind the scenes', 'Community', 'Inspiration'] as const

export type ContentLanguage = 'th' | 'en' | 'th-en'

export interface User {
  id: string
  email: string
  name: string
  verifiedAt: ISODateTime | null
  locale: 'th' | 'en'
  timezone: 'Asia/Bangkok'
  createdAt: ISODateTime
  /** Profile photo to show (absolute URL); null/absent = initials. */
  avatarUrl?: string | null
  avatarSource?: AvatarSource | null
  /** A Google account photo was captured at a Google sign-in and can be used. */
  hasGooglePhoto?: boolean
  /** 'local' = email + password; otherwise the provider they sign in with (google, apple…). */
  signInMethod?: string
}

export type AvatarSource = 'upload' | 'gravatar' | 'google'

export interface BrandProfile {
  industry: string
  description: string
  products: string
  usp: string
  audience: string
  painPoints: string
  tone: string
  language: ContentLanguage
  platforms: Platform[]
  guidelines: string
  forbiddenWords: string
  competitors: string
  pillars: string[]
  ctaPreferences: string
  goals: string
}

/** Brand form: what happens to the logo on save (the page uploads it once the brand exists). */
export type LogoChange = { file: File } | { remove: true } | null

export interface Brand {
  /** Brand logo (absolute URL); null/absent = coloured initials. */
  logoUrl?: string | null
  id: string
  name: string
  color: string
  profile: BrandProfile
  archivedAt: ISODateTime | null
  createdAt: ISODateTime
  updatedAt: ISODateTime
  contentCount?: number
  /** The current user's role in this brand (Team Workspace) — effective: read-only while collaboration is suspended. */
  myRole: BrandRole
  /** The current user's position tags in this brand (labels only). */
  myPositionKeys: PositionKey[]
  /** Plan of the account that owns (pays for) this brand, and what it allows here. */
  planKey: PlanKey
  features: FeatureFlags
  /** True when the current user is the paying owner of this brand. */
  isBillingOwner: boolean
  /** The owner's plan no longer includes collaboration, so this member is read-only for now. */
  suspended: boolean
  /** No cover (its brand slot or Studio lapsed): read-only for everyone until renewed. */
  locked: boolean
  /** How the brand is paid for, and until when (null = free / no end). */
  coverKind: BrandCoverKind
  coveredUntil: ISODateTime | null
}

/** included = one of the 2 free brands · plan = covered by Studio · slot = its own monthly slot · none = locked */
export type BrandCoverKind = 'included' | 'plan' | 'slot' | 'none'
export interface BrandCover {
  id: string
  name: string
  color: string
  archivedAt: ISODateTime | null
  createdAt: ISODateTime | null
  kind: BrandCoverKind
  /** When cover ends (Studio end or the slot's paid-until; null for free brands). */
  until: ISODateTime | null
  /** The brand's own slot cover — keeps counting after Studio ends. */
  paidUntil: ISODateTime | null
  locked: boolean
}

// ---- Plans & entitlements (pricing.md v0.2) ---------------------------------
/** Plan tier key. Tiers are managed by platform staff (/admin/pricing); 'solo' is the free base plan. */
export type PlanKey = string
export interface FeatureFlags {
  collaboration: boolean
  memberPositions: boolean
  taskAssignment: boolean
  taskReview: boolean
  postPreview: boolean
  creativeBrief: boolean
  /** Connect social accounts for automatic publishing (Team/Studio; pricing in plannity-context-social-publishing.md §2). */
  socialConnections: boolean
}
export type PlanStatus = 'active' | 'hidden' | 'archived'
export interface PlanConfig {
  key: PlanKey; monthlySatang: number; includedBrands: number | null; maxMembers: number; collaboration: boolean
  /** active = for sale; hidden = only current subscribers renew; archived = not sold or renewed. */
  status?: PlanStatus
  sortOrder?: number
  /** Regular price while a discount runs (monthlySatang is then the sale price new orders pay). */
  listMonthlySatang?: number
  /** When the running discount ends (null = until staff remove it). */
  discountEndsAt?: ISODateTime | null
}
export interface PricingConfig {
  currency: 'THB'
  plans: Record<PlanKey, PlanConfig>
  /** Plan keys, lowest first (upgrade order). */
  order?: PlanKey[]
  additionalBrandMonthlySatang: number
  aiContentCreditSatang: number
  aiBriefCreditSatang: number
}
/** Localised text of a plan tier. */
export interface LocalText { th: string; en: string }
export interface LocalList { th: string[]; en: string[] }
/** One listed tier of the public price list (GET /api/billing/catalog). */
export interface CatalogPlan {
  key: PlanKey; name: LocalText; tagline: LocalText; cta: LocalText; features: LocalList
  monthlySatang: number; includedBrands: number | null; maxMembers: number; collaboration: boolean; highlight: boolean
  status: PlanStatus; sortOrder: number
  /** Regular price; higher than monthlySatang while a discount runs. */
  listMonthlySatang?: number
  discountEndsAt?: ISODateTime | null
}
export interface PlanCatalog {
  currency: 'THB'
  basePlan: PlanKey
  /** Listed tiers (for sale), lowest first. */
  plans: CatalogPlan[]
  /** Names of every tier, also hidden/archived ones (past orders, running periods). */
  names: Record<PlanKey, LocalText>
  additionalBrandMonthlySatang: number
  aiContentCreditSatang: number
  aiBriefCreditSatang: number
}
/** The signed-in account's plan, limits and usage. */
export interface Entitlements {
  planKey: PlanKey
  /** End of the paid plan's current coverage (null on Solo). */
  periodEnd: ISODateTime | null
  brandAddons: number
  /** Owned-brand capacity; null = unlimited (Studio). */
  brandLimit: number | null
  brandsOwned: number
  seatLimit: number
  seatsUsed: number
  features: FeatureFlags
  /** Last paid plan and its end (offered as "renew" after it lapses). */
  lastPlanKey: PlanKey | null
  lastPlanEnd: ISODateTime | null
  /** Paid slots not yet used by a brand. */
  freeSlots: number
  /** Every owned brand and its cover, oldest first. */
  brands: BrandCover[]
  /** Paid months that start later (renewals / downgrades at period end). */
  upcoming: { planKey: PlanKey; periodStart: ISODateTime; periodEnd: ISODateTime }[]
  pricing: PricingConfig
}

// ---- Member positions --------------------------------------------------------
export const POSITION_KEYS = [
  'content_creator', 'graphic_designer', 'video_editor', 'marketing_manager', 'project_manager',
  'stock_manager', 'social_media', 'photographer', 'client',
] as const
export type PositionKey = (typeof POSITION_KEYS)[number]

// ---- Tasks -------------------------------------------------------------------
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'changes_requested', 'completed', 'cancelled'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]
export type TaskAction = 'start' | 'submit' | 'approve' | 'request_changes' | 'cancel'
export type TaskPriority = 'normal' | 'high'
export interface TaskEvent { id: string; action: TaskAction | 'assigned' | 'reassigned' | 'updated'; fromStatus: TaskStatus | null; toStatus: TaskStatus | null; actorName: string; /** Current profile photo (null = initials). */ actorAvatarUrl?: string | null; note: string | null; createdAt: ISODateTime }
export interface Task {
  id: string
  brandId: string
  brandName: string
  brandColor: string
  brandLogoUrl?: string | null
  contentId: string
  contentTitle: string
  contentScheduledDate: ISODate | null
  /** Images on the post (the assignee's final artwork lives there). */
  imageCount: number
  type: 'design'
  positionKey: PositionKey
  /** null when nobody is assigned; `active: false` when they were removed from the brand (needs reassignment). */
  assignee: { memberId: string; userId: string; name: string; positionKeys: PositionKey[]; active: boolean } | null
  assignedByName: string
  dueDate: ISODate | null
  priority: TaskPriority
  note: string | null
  status: TaskStatus
  reviewNote: string | null
  completedAt: ISODateTime | null
  /** Post version and visual brief when assigned. */
  briefVersion: number | null
  briefSnapshot: string | null
  /** The brief was edited after assignment. */
  briefChanged: boolean
  version: number
  createdAt: ISODateTime
  updatedAt: ISODateTime
  isMine: boolean
  /** What the current viewer may do (UX; the server re-checks): work on it, review it, or reassign/cancel it. */
  caps: { assignee: boolean; reviewer: boolean; manager: boolean }
  /** The brand owner's plan no longer includes tasks: read-only. */
  suspended: boolean
  /** History — on the per-post endpoint only. */
  events?: TaskEvent[]
}
export interface TaskInput { positionKey: PositionKey; assigneeId: string; dueDate: ISODate | null; priority: TaskPriority; note: string }

// ---- Team Workspace --------------------------------------------------------
export type BrandRole = 'owner' | 'admin' | 'editor' | 'viewer'
export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'

export interface BrandMember {
  id: string
  userId: string
  name: string
  email: string
  avatarUrl?: string | null
  role: BrandRole
  positionKeys: PositionKey[]
  joinedAt: ISODateTime
  isYou: boolean
}

export interface BrandInvitation {
  id: string
  email: string
  role: BrandRole
  positionKeys: PositionKey[]
  status: InvitationStatus
  invitedByName: string
  createdAt: ISODateTime
  expiresAt: ISODateTime
}

export interface TeamSummary {
  brandId: string
  /** The paying account's seat pool (unique people across all its brands, owner included). */
  seatLimit: number
  seatsUsed: number
  planKey: PlanKey
  features: FeatureFlags
  /** The current user pays for this brand (can upgrade). */
  isBillingOwner: boolean
  members: BrandMember[]
  /** Pending invitations only. */
  invitations: BrandInvitation[]
}

export interface InviteResult {
  invitation: BrandInvitation
  /** Shown to the inviter so they can share it if email isn't configured. */
  inviteUrl: string
  emailSent: boolean
}

/** Public view of an invitation link (before/after sign-in). */
export interface InvitationPreview {
  status: InvitationStatus
  brandName: string
  brandColor: string
  brandLogoUrl?: string | null
  inviterName: string
  email: string
  role: BrandRole
  positionKeys?: PositionKey[]
  expiresAt: ISODateTime
}

/** A pending invitation addressed to the signed-in user's email. */
export interface MyInvitation {
  id: string
  brandId: string
  brandName: string
  brandColor: string
  brandLogoUrl?: string | null
  inviterName: string
  role: BrandRole
  expiresAt: ISODateTime
}

// ---- Activity log ------------------------------------------------------------
export type ActivityEntityType = 'brand' | 'content' | 'member' | 'media'
export interface ActivityChange { field: string; from: unknown; to: unknown }
/** Append-only "who did what, when" entry, written by the server. */
export interface ActivityEntry {
  id: string
  brandId: string
  actorId: string | null
  /** Name at the time of the action (stays readable after renames/removal). */
  actorName: string
  /** The person's current profile photo (null = initials). */
  actorAvatarUrl?: string | null
  /** e.g. content.updated, content.status_changed, brand.archived, member.role_changed */
  action: string
  entityType: ActivityEntityType
  entityId: string
  /** Content title / brand name / member at the time. */
  entityTitle: string | null
  changes: ActivityChange[]
  createdAt: ISODateTime
}

// ---- Post images -----------------------------------------------------------
export interface ContentImage {
  id: string
  filename: string
  mimeType: string
  size: number
  width: number | null
  height: number | null
  /** Full-size file (preview/download). */
  url: string
  /** Small version for grids; falls back to url. */
  thumbnailUrl: string
  createdAt: ISODateTime
}

// ---- Media library (private object storage) ---------------------------------
export type MediaPlatform = 'facebook' | 'instagram' | 'tiktok'
export const MEDIA_PLATFORMS: MediaPlatform[] = ['facebook', 'instagram', 'tiktok']
export type MediaStatus = 'ready' | 'trashed' | 'deleting'
/** image (default for stored files), video, or a link to a published post. */
export type MediaKind = 'image' | 'video' | 'link'
/** native = bytes in Plannity's private storage; external = a link to the creator's own storage (never fetched). */
export type MediaSource = 'native' | 'external'
export type ExternalProvider = 'google_drive' | 'dropbox' | 'facebook' | 'instagram' | 'tiktok' | 'youtube'
export type ExternalPurpose = 'source_file' | 'published_post'
/** Where width/height/duration come from. Unknown is shown as "Unknown", never guessed. */
export type MetadataOrigin = 'verified' | 'user_reported' | 'unknown'
/**
 * A library item: a verified image in private storage, or an external link
 * (Drive, Dropbox, a published post). Stored files never carry a URL (ask for a
 * short-lived one); links carry the share link, which members open at its source.
 */
export interface MediaAsset {
  id: string
  brandId: string | null
  /** The exact, immutable revision that is current (a replacement is a new revision). */
  versionId: string | null
  status: MediaStatus
  kind: MediaKind
  source: MediaSource
  displayName: string
  filename: string | null
  mime: string | null
  /** Stored bytes; null for links (they use no storage). */
  bytes: number | null
  width: number | null
  height: number | null
  durationMs: number | null
  metadataOrigin: MetadataOrigin | null
  externalUrl: string | null
  externalProvider: ExternalProvider | null
  externalPurpose: ExternalPurpose | null
  /** Current revision number (1, 2, …) and how many exist. */
  revisionNumber: number
  revisionCount: number
  platformTags: MediaPlatform[]
  /** Folder it's in (null = top level of the library). */
  folderId: string | null
  /** Optimistic concurrency for rename / tags. */
  revision: number
  createdAt: ISODateTime | null
  uploadedBy: { id: string; name: string } | null
  trashedAt: ISODateTime | null
  /** When a trashed file is deleted for good. */
  purgeAt: ISODateTime | null
}
export type StorageLevel = 'ok' | 'warning' | 'critical' | 'full'
/** Why a new upload can't start (null = it can). Platform-wide pauses are told apart from a full personal pool. */
export type UploadBlock = 'QUOTA_EXCEEDED' | 'GLOBAL_STORAGE_LIMIT' | 'UPLOADS_PAUSED' | 'UPLOADS_DISABLED' | 'STORAGE_UNAVAILABLE' | null
/** The billing owner's pooled storage (decimal bytes). limit = plan + active storage packs. */
export interface MediaUsage {
  planKey: PlanKey; limitBytes: number; usedBytes: number; reservedBytes: number
  availableBytes: number; overLimit: boolean; overByBytes: number; level: StorageLevel; grantBytes: number
}
export interface StorageGrant { id: string; packKey: string | null; bytes: number; startsAt: string; expiresAt: string }
export interface StoragePack { key: string; bytes: number; priceSatang: number }
/** Settings → Storage: the signed-in user's own pool as a billing owner. */
export interface AccountStorage extends MediaUsage {
  planEnd: string | null
  baseBytes: number
  grants: StorageGrant[]
  percent: number
  nextGrantExpiry: { expiresAt: string; bytes: number; limitAfterBytes: number } | null
  trashBytes: number
  /** Links (Drive, Dropbox, posts): counted apart — they use no storage. */
  externalLinks: number
  brands: { id: string; name: string; color: string; logoUrl: string | null; archived: boolean; bytes: number; trashBytes: number; files: number; links: number }[]
  uploads: { open: boolean; blockedBy: UploadBlock }
  platform: { mode: string; paused: boolean; full: boolean }
  thresholds: { warnPercent: number; criticalPercent: number }
  addons: { enabled: boolean; packs: StoragePack[] }
  trashDays: number
  externalLinksEnabled: boolean
  nativeVideoEnabled: boolean
}
export interface MediaPolicy {
  uploadsEnabled: boolean
  /** This member may upload to this brand (role, plan, not archived). */
  canUpload: boolean
  maxImageBytes: number
  maxImagePixels: number
  maxImageSide: number
  allowedTypes: string[]
  maxBatch: number
  concurrency: number
  /** Each upload reserves its size plus this (its thumbnail) until processed. */
  reserveExtraBytes?: number
  trashDays: number
  /** Can uploads start right now, and roughly how much room is left (room only for uploaders). */
  status: { blockedBy: UploadBlock; level: StorageLevel; availableBytes: number | null }
  /** Bytes this brand's files take (trash included). */
  brandBytes: number
  /** Links in this brand's library (no storage used). */
  brandLinks?: number
  /** Adding external links (every plan). */
  externalLinksEnabled: boolean
  /** Native video uploads (beta; off). */
  nativeVideoEnabled: boolean
  /** Library media per platform of a post. */
  maxRefsPerDestination: number
  /** Pooled storage of the brand's billing owner — only for the billing owner (null for everyone else). */
  usage: MediaUsage | null
  isBillingOwner: boolean
}
/** `folder`: a folder id, 'root' (top level) or 'all' (whole library, e.g. for search). */
export type MediaKindFilter = 'image' | 'video' | 'external'
export type MediaSourceFilter = 'native' | 'drive' | 'dropbox' | 'published'
export interface MediaListQuery { status?: 'ready' | 'trashed'; folder?: string; platform?: MediaPlatform | 'untagged'; kind?: MediaKindFilter; source?: MediaSourceFilter; q?: string; cursor?: string | null; limit?: number }
/** Add media → External link. Only HTTPS share links from the supported sources are accepted. */
export interface ExternalLinkInput {
  title: string
  url: string
  purpose?: ExternalPurpose
  mediaKind?: MediaKind
  platformTags?: MediaPlatform[]
  folderId?: string | null
  width?: number | null
  height?: number | null
  durationSeconds?: number | null
  idempotencyKey?: string
}
/** One revision of a library item, and the posts using it. */
export interface MediaRevision {
  id: string
  number: number
  source: MediaSource
  status: 'ready' | 'deleting' | 'deleted'
  mime: string | null
  bytes: number | null
  width: number | null
  height: number | null
  durationMs: number | null
  metadataOrigin: MetadataOrigin
  externalUrl: string | null
  externalProvider: ExternalProvider | null
  externalPurpose: ExternalPurpose | null
  createdAt: ISODateTime | null
  createdBy: { id: string; name: string } | null
  current?: boolean
  usedBy?: { referenceId: string; reviewStatus: MediaReviewStatus; destinationId: string; platform: Platform; destinationStatus: DestinationStatus; contentId: string; contentTitle: string }[]
}
export type MediaReviewStatus = 'pending' | 'approved' | 'changes_requested'
/** A library revision attached to one platform of a post, with its own review. */
export interface MediaReference {
  id: string
  destinationId: string | null
  assetId: string
  versionId: string
  sortOrder: number
  title: string | null
  kind: MediaKind | null
  assetStatus: MediaStatus | 'deleted'
  revision: MediaRevision | null
  /** The file's current revision — differs when a newer one was added since. */
  latestVersionId: string | null
  latestRevisionNumber: number | null
  reviewStatus: MediaReviewStatus
  reviewNote: string | null
  reviewedBy: { id: string; name: string } | null
  reviewedAt: ISODateTime | null
  addedBy: { id: string; name: string } | null
  createdAt: ISODateTime | null
}
/** Separate readiness states — never one "ready" flag (spec §11). */
export interface MediaReadiness {
  review: 'none' | MediaReviewStatus
  manual: 'ready' | 'needs_review'
  api: 'none' | 'external_unsupported' | 'library_unsupported'
  publication: { status: string; verification: 'user_reported' | 'api_confirmed' | null; url: string | null }
}
export interface ContentMediaState {
  destinations: Record<string, { references: MediaReference[]; readiness: MediaReadiness }>
  maxPerDestination: number
}
export type MediaReviewAction = 'approve' | 'request_changes' | 'reset'
/** A folder in a brand's media library (database only — files never move in storage). */
export interface MediaFolder {
  id: string
  brandId: string | null
  /** null = top level. */
  parentId: string | null
  name: string
  revision: number
  /** Ready files directly inside. */
  fileCount: number
  /** Folders directly inside. */
  folderCount: number
  createdAt: ISODateTime | null
}
export type MediaUploadState = 'reserved' | 'uploading' | 'verifying' | 'ready' | 'failed' | 'expired' | 'cancelled'
export interface MediaSignedUrl { id: string; url: string | null; expiresAt?: string; filename?: string }

export type BrandInput = Pick<Brand, 'name' | 'color'> & { profile: BrandProfile }

/** AI output contract (spec §9). */
export interface ContentDraft {
  title: string
  concept: string
  pillar: string
  objective: Objective
  platform: Platform
  format: ContentFormat
  hook: string
  caption: string
  cta: string
  hashtags: string[]
  visualBrief: string
  videoScript: string | null
  suggestedDate: ISODate | null
  rationale: string
}

export interface Content extends ContentDraft {
  id: string
  brandId: string
  jobItemId: string | null
  source: 'ai' | 'manual'
  status: ContentStatus
  scheduledDate: ISODate | null
  scheduledTime: string | null // HH:mm local time (Asia/Bangkok)
  publishedAt: ISODateTime | null
  postUrl: string | null
  archivedAt: ISODateTime | null
  version: number
  createdAt: ISODateTime
  updatedAt: ISODateTime
  /** Number of attached post images (lists/calendar: no image files are loaded). */
  imageCount?: number
  /** Attached images in order — only on the single-content endpoint. */
  images?: ContentImage[]
  /** Where the post goes: one per platform (lists, calendar and the post itself). */
  destinations?: PublishDestination[]
}

// ---- Multi-platform content (plannity-context-social-publishing.md) -------
/** Manual publishing uses draft → published; the rest belong to automatic publishing (later). */
export const DESTINATION_STATUSES = ['draft', 'scheduled', 'publishing', 'published', 'failed', 'reconciling', 'cancelled', 'paused'] as const
export type DestinationStatus = (typeof DESTINATION_STATUSES)[number]

export interface PublishDestination {
  id: string
  contentId: string
  platform: Platform
  /** null = the post's caption; '' = deliberately no caption on this platform. */
  captionOverride: string | null
  /** null = all of the post's images in order; otherwise these image ids, in this order. */
  mediaOverrideIds: string[] | null
  /** UTC; null = the post's date and time. */
  scheduledAt: ISODateTime | null
  timezone: string
  mode: 'manual' | 'auto'
  status: DestinationStatus
  revision: number
  externalPostUrl: string | null
  publishedAt: ISODateTime | null
  /** How we know it's live: reported by a member (manual) or confirmed by the platform's API. */
  publicationVerification?: 'user_reported' | 'api_confirmed' | null
  lastErrorCode: string | null
  /** The platform's own words for the last failure. */
  lastErrorMessage?: string | null
  /** When a scheduled automatic post goes out (UTC). */
  dueAt?: ISODateTime | null
  /** Posting choices made for automatic posting (TikTok privacy etc.). */
  options?: TikTokPostOptions | null
  updatedAt: ISODateTime
}

/** TikTok's Direct Post choices: privacy is picked by the person every time (no default). */
export interface TikTokPostOptions {
  privacyLevel: 'PUBLIC_TO_EVERYONE' | 'MUTUAL_FOLLOW_FRIENDS' | 'FOLLOWER_OF_CREATOR' | 'SELF_ONLY'
  allowComments: boolean
  /** Promoting your own business. */
  brandOrganic: boolean
  /** Paid partnership with another brand. */
  brandedContent: boolean
}

/** A connected account that can post for the brand. */
export interface AutopostAccount { id: string; status: 'connected' | 'reconnect_required'; displayName: string | null; username: string | null; avatarUrl: string | null }

/** Which of a post's platforms Plannity can post to by itself. */
export interface AutopostInfo {
  /** The brand's plan includes automatic posting and the brand isn't locked. */
  available: boolean
  reason: 'plan_required' | 'brand_locked' | null
  platforms: SocialPlatform[]
  accounts: Partial<Record<SocialPlatform, AutopostAccount>>
  /** TikTok hasn't audited the app yet: posts can only be private. */
  tiktokPrivateOnly: boolean
}

export interface TikTokCreator {
  nickname: string | null
  username: string | null
  avatarUrl: string | null
  privacyOptions: TikTokPostOptions['privacyLevel'][]
  commentDisabled: boolean
  privateOnly: boolean
}

/** Outcome of Post now: published at once, still finishing (TikTok), or failed. */
export interface PublishOutcome { state: 'published' | 'publishing' | 'failed' | 'retrying'; code?: string; message?: string }

export type DestinationInput = Pick<PublishDestination, 'platform'> & Partial<Pick<PublishDestination, 'captionOverride' | 'mediaOverrideIds' | 'scheduledAt' | 'timezone'>>

/** Content fields that move when a destination change changes the whole post (status, version…). */
export type ContentStatePatch = Pick<Content, 'status' | 'version' | 'publishedAt' | 'postUrl' | 'platform'>

export interface DestinationResult<T> {
  data: T
  /** Present when the post itself changed (e.g. every platform is now published). */
  content: ContentStatePatch | null
}

// ---- Social channels: a brand's connected accounts (plannity-context-social-publishing.md §3–4) ----
export type SocialPlatform = 'facebook' | 'instagram' | 'tiktok'
export type ChannelProvider = 'meta' | 'tiktok'

/** One step of "Test connection" (read-only: nothing is posted). */
export interface SocialCheck {
  key: 'token' | 'permissions' | 'account' | 'quota' | 'canPost' | 'reach'
  ok: boolean
  missing?: string[]
  name?: string
  used?: number
  total?: number
  privacyOptions?: string[]
  privateOnly?: boolean
}

export interface SocialConnection {
  id: string
  platform: SocialPlatform
  provider: ChannelProvider
  externalAccountId: string
  displayName: string | null
  username: string | null
  avatarUrl: string | null
  /** reconnect_required: the platform no longer accepts the sign-in (revoked, expired, permission removed). */
  status: 'connected' | 'reconnect_required'
  connectedAt: ISODateTime | null
  connectedBy: { id: string; name: string | null } | null
  lastCheckedAt: ISODateTime | null
  lastCheckOk: boolean | null
  /** auth · permission · limit · rate_limited · unavailable · invalid */
  lastCheckError: string | null
  lastCheck: SocialCheck[] | null
}

/** Which platforms this Plannity server can connect to. */
export interface SocialSettings {
  meta: boolean
  tiktok: boolean
  /** Local testing with stand-in Meta/TikTok (never in production). */
  fake: boolean
  /** TikTok hasn't approved Plannity yet: posts can only be private. */
  tiktokPrivateOnly: boolean
  /** Plannity's TikTok app is in sandbox: only accounts Plannity added can sign in. */
  tiktokSandbox?: boolean
  /** Sandbox only: this brand's latest request to be added (null = never asked). */
  tiktokAccess?: TiktokAccess | null
}

export type TiktokAccessStatus = 'PENDING' | 'ADDED' | 'REJECTED' | 'CANCELLED' | 'REMOVED'
export interface TiktokAccess {
  id: string
  status: TiktokAccessStatus
  username: string
  note: string | null
  /** A message from the Plannity team (why it was rejected, what to do next…). */
  staffNote: string | null
  requestedBy: string | null
  createdAt: string
  decidedAt: string | null
  version: number
}

export interface SocialChannels { connections: SocialConnection[]; settings: SocialSettings }

export interface SocialTestResult {
  ok: boolean
  errorKind: string | null
  errorCode: string | null
  checks: SocialCheck[]
  connection: SocialConnection
}

/** A Facebook Page offered after signing in with Meta; its linked Instagram account comes with it. */
export interface MetaPageChoice {
  id: string
  name: string
  pictureUrl: string | null
  instagram: { id: string; username: string | null; name: string | null; pictureUrl: string | null } | null
}

export type ContentInput = Partial<Omit<Content, 'id' | 'createdAt' | 'updatedAt' | 'version' | 'jobItemId' | 'source'>> & {
  brandId: string
  title: string
}

export interface ContentPatch extends Partial<Omit<Content, 'id' | 'createdAt' | 'updatedAt' | 'jobItemId' | 'source'>> {
  /** Optimistic concurrency token (spec §17). */
  version: number
}

export interface ContentRevision {
  id: string
  contentId: string
  version: number
  reason: 'edit' | 'regenerate' | 'create'
  snapshot: ContentDraft
  createdAt: ISODateTime
}

export interface ContentQuery {
  brandId?: string | null
  search?: string
  platform?: Platform | ''
  pillar?: string
  status?: ContentStatus | 'unscheduled' | ''
  from?: ISODate | ''
  to?: ISODate | ''
  sort?: 'updated' | 'date'
  includeArchived?: boolean
  page?: number
  pageSize?: number
}

export interface Paginated<T> {
  data: T[]
  meta: { page: number; pageSize: number; total: number; pageCount: number }
}

export interface GenerationInput {
  brandId: string
  dateFrom: ISODate
  dateTo: ISODate
  objective: Objective
  campaign: string
  promotion: string
  keyDates: string[]
  platforms: Platform[]
  count: number
  formats: ContentFormat[]
  pillarMix: Record<string, number> | null
  notes: string
}

export type JobStatus = 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'
export type ItemStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface GenerationItem {
  id: string
  jobId: string
  ordinal: number
  status: ItemStatus
  attempts: number
  errorCode: string | null
  contentId: string | null
}

export interface GenerationJob {
  id: string
  brandId: string
  brandName: string
  input: GenerationInput
  requestedCount: number
  status: JobStatus
  completedCount: number
  failedCount: number
  cancelledCount: number
  createdAt: ISODateTime
  updatedAt: ISODateTime
  items: GenerationItem[]
}

export interface Wallet {
  available: number
  reserved: number
  creditPriceSatang: number
}

export type LedgerType = 'trial_grant' | 'purchase' | 'reserve' | 'consume' | 'release' | 'adjustment' | 'promo_grant' | 'promo_expire' | 'promo_revoke'

export interface LedgerEntry {
  id: string
  type: LedgerType
  deltaAvailable: number
  deltaReserved: number
  availableAfter: number
  refType: 'job' | 'item' | 'payment' | 'campaign' | null
  refId: string | null
  createdAt: ISODateTime
}

/**
 * pending = waiting for the transfer · awaiting_review = slip uploaded, being checked
 * paid = verified, credits added · rejected = slip didn't match (upload a new one)
 */
export type PaymentStatus = 'pending' | 'verifying' | 'awaiting_review' | 'paid' | 'rejected' | 'failed' | 'expired' | 'refunded'
/** Why the last slip check ended the way it did (Slip2Go), shown to the customer. */
export type SlipResult = 'paid' | 'receiver_mismatch' | 'amount_mismatch' | 'date_mismatch' | 'not_found' | 'invalid_slip' | 'duplicate' | 'unavailable' | 'unclear' | 'manual'

export type OrderKind = 'credits' | 'plan' | 'brand_addon' | 'renewal' | 'storage_addon'
/** What to buy: AI credits, a plan month, new brand slots, or a renewal (plan month + a month for each listed brand) in one payment. */
export type OrderInput = ({ kind: 'credits'; credits: number } | { kind: 'plan'; planKey: PlanKey } | { kind: 'brand_addon'; quantity: number }
  | { kind: 'renewal'; planKey: PlanKey | null; brandIds: string[] }
  | { kind: 'storage_addon'; storagePack: string })
  // Reward coupon (02-rewards-events.md): the server prices the discount and binds it to the order.
  & { couponId?: string }

/** Mobile payment hand-off: a short-lived link (shown as a QR on the computer) that opens one order on a phone, no sign-in. */
export interface PaymentHandoff {
  token: string
  url: string
  expiresAt: ISODateTime
}

export interface PaymentOrder {
  id: string
  kind: OrderKind
  credits: number
  planKey: PlanKey | null
  quantity: number | null
  /** kind = renewal: brands renewed for a month each. */
  brandIds?: string[]
  /** kind = storage_addon: the storage pack bought for a month. */
  storagePack?: string | null
  storageBytes?: number | null
  amountSatang: number
  currency: 'THB'
  status: PaymentStatus
  provider: 'promptpay' | 'sandbox' | string
  providerRef: string
  /** Short code to put in the transfer note, e.g. PLN-7KQ3XZ. */
  reference: string
  /** Who to pay (from server config, never from the client). */
  payee: { promptpayId: string; name: string } | null
  slipUploadedAt: ISODateTime | null
  /** Why a slip was rejected (shown to the user). */
  reviewNote: string | null
  /** Pending orders stop accepting payment after this. */
  expiresAt: ISODateTime | null
  /** Last slip check result (null before any slip). */
  resultCode?: SlipResult | null
  /** Paid and what was bought has been delivered. Paid but not yet fulfilled = activating. */
  fulfilled?: boolean
  /** PromptPay payload generated by Slip2Go (server-checked). Null → build the QR locally from payee + amount. */
  qrPayload?: string | null
  /** Reward coupon: price before the discount and the discount (amountSatang is what to transfer). */
  listAmountSatang?: number | null
  discountSatang?: number
  couponId?: string | null
  createdAt: ISODateTime
  paidAt: ISODateTime | null
}

export interface Holiday {
  id: string
  date: ISODate
  title: { th: string; en: string }
  kind: 'holiday' | 'observance' | 'shopping' | 'custom'
  country: 'TH'
  source: string
  year: number
  verified: boolean
  custom?: boolean
}

export type PromotionService = 'creator_collab' | 'community_promo' | 'campaign_consult'
export type InquiryStatus = 'submitted' | 'contacted' | 'quoted' | 'closed'

export interface PromotionInquiry {
  id: string
  reference: string
  brandId: string
  contentId: string | null
  serviceType: PromotionService
  platform: Platform
  postUrl: string | null
  objective: Objective
  budgetSatang: number
  brief: string
  contactConsentAt: ISODateTime
  status: InquiryStatus
  createdAt: ISODateTime
}

export type PromotionInput = Omit<PromotionInquiry, 'id' | 'reference' | 'status' | 'createdAt' | 'contactConsentAt'> & {
  consent: boolean
}

export interface FeedbackInput {
  contentId: string | null
  rating: number
  comment: string
}

export interface DashboardSummary {
  wallet: Wallet
  brandCount: number
  monthCount: number
  statusCounts: Record<ContentStatus, number>
  upcoming: Content[]
  backlog: Content[]
  recentJobs: GenerationJob[]
}

export interface Session {
  user: User
  token: string
}

export type SocialProvider = 'google' | 'facebook' | 'apple'

export interface RegisterInput {
  name: string
  email: string
  password: string
  acceptTerms: boolean
  /** Invite & Earn: optional code; attached by the server only to the new account. */
  referralCode?: string
  referralSource?: 'LINK' | 'CODE'
}

/** Editable string-based form state for content (dates/times as input values). */
export interface ContentFormModel {
  brandId: string
  title: string
  concept: string
  pillar: string
  objective: Objective
  /** The post's main platform (always platforms[0] when creating). */
  platform: Platform
  /** Creating a post: every platform it goes to. */
  platforms: Platform[]
  format: ContentFormat
  hook: string
  caption: string
  cta: string
  hashtags: string
  visualBrief: string
  videoScript: string
  scheduledDate: string
  scheduledTime: string
}

/** Content plan import (CSV / Excel): one checked row, as the server read it. */
export interface ContentImportCheckRow {
  /** 1-based index in the rows sent. */
  row: number
  ok: boolean
  data: Partial<Pick<Content, 'title' | 'platform' | 'format' | 'scheduledDate' | 'scheduledTime' | 'status' | 'objective' | 'pillar' | 'caption' | 'hashtags'>>
  platforms: Platform[]
  /** field → required | too_long | invalid | not_allowed | needs_date | too_many */
  errors: Record<string, string>
  /** 'duplicate': same title and date as an existing post or an earlier row. */
  warnings: string[]
}
export interface ContentImportResult {
  rows: ContentImportCheckRow[]
  valid: number
  invalid: number
  /** Only after importing: the posts created. */
  created?: { row: number; id: string }[]
}
