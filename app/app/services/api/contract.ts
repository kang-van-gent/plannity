import type { Brand, BrandInput, Content, ContentImportResult, ContentInput, ContentPatch, ContentQuery, ContentRevision, DashboardSummary, FeedbackInput, GenerationInput, GenerationJob, Holiday, ISODate, LedgerEntry, Paginated, PaymentOrder, PromotionInput, PromotionInquiry, RegisterInput, Session, SocialProvider, User, Wallet, BrandRole, ContentImage, InvitationPreview, InviteResult, MyInvitation, TeamSummary, BrandMember, ActivityEntityType, ActivityEntry, Entitlements, OrderInput, PaymentHandoff, PositionKey, Task, TaskAction, TaskInput, DestinationInput, DestinationResult, PublishDestination, ChannelProvider, MetaPageChoice, SocialChannels, SocialConnection, SocialPlatform, SocialTestResult, TiktokAccess, AutopostInfo, TikTokCreator, TikTokPostOptions, PublishOutcome, AccountStorage, MediaAsset, MediaFolder, MediaListQuery, MediaPlatform, MediaPolicy, MediaSignedUrl, MediaUploadState, ExternalLinkInput, MediaRevision, ContentMediaState, MediaReviewAction } from '~/types'
import type { CampboardApi } from '~/types/campboard'
import type { FeedbackTicket, Page, TicketInput } from '~/types/support'

/**
 * The single seam between UI and backend. Pages only talk to this interface,
 * so swapping the in-browser mock for Strapi is a config change
 * (NUXT_PUBLIC_DATA_SOURCE=strapi), not a rewrite.
 * Endpoint mapping lives in ./strapi.ts and follows spec §17.
 */
export interface DataSource {
  readonly kind: 'mock' | 'strapi'

  auth: {
    login(email: string, password: string): Promise<Session>
    register(input: RegisterInput): Promise<Session>
    /** Social sign-in. Real backends return a URL to send the browser to; the mock signs in directly. */
    social(provider: SocialProvider, next?: string): Promise<Session | { redirect: string }>
    /** Verifies email and grants trial credits exactly once (idempotent). */
    verifyEmail(): Promise<{ granted: number; user: User }>
    forgot(email: string): Promise<void>
    /** Sends the sign-up confirmation link again (never reveals whether the account exists). */
    resendConfirmation(email: string): Promise<void>
    /** Sets a new password with the code from the reset email, and signs in. */
    resetPassword(code: string, password: string): Promise<Session>
    logout(): Promise<void>
    me(): Promise<User>
    updateProfile(input: Partial<Pick<User, 'name' | 'locale'>>): Promise<User>
    /** Uploads a profile photo (JPG/PNG/WEBP/GIF, up to 5 MB; cropped square on the server). */
    uploadAvatar(file: File): Promise<User>
    /** Uses the email's Gravatar, the Google account photo, or initials ('none'). */
    setAvatar(source: 'gravatar' | 'google' | 'none'): Promise<User>
    /** Changes the password (email accounts); other sessions are signed out. */
    changePassword(currentPassword: string, password: string): Promise<void>
  }

  dashboard(brandId: string | null): Promise<DashboardSummary>

  /** Team Workspace: brand-scoped members and invitations. Backend enforces every rule. */
  team: {
    get(brandId: string): Promise<TeamSummary>
    invite(brandId: string, input: { email: string; role: BrandRole; positionKeys?: PositionKey[] }): Promise<InviteResult>
    resend(brandId: string, invitationId: string): Promise<InviteResult>
    cancel(brandId: string, invitationId: string): Promise<void>
    updateRole(brandId: string, memberId: string, role: BrandRole): Promise<BrandMember>
    /** Position tags only — never changes the role, seats or assignments. */
    updatePositions(brandId: string, memberId: string, positionKeys: PositionKey[]): Promise<BrandMember>
    remove(brandId: string, memberId: string): Promise<void>
    leave(brandId: string): Promise<void>
  }

  invitations: {
    /** Public: what an invitation link is for (works signed out). */
    preview(token: string): Promise<InvitationPreview>
    accept(token: string): Promise<{ brandId: string }>
    decline(token: string): Promise<void>
    /** Pending invitations addressed to the signed-in user's email. */
    mine(): Promise<MyInvitation[]>
    acceptMine(id: string): Promise<{ brandId: string }>
    declineMine(id: string): Promise<void>
  }

  /** Who did what, when, in a brand (any member may read; only the server writes). */
  activity: {
    list(brandId: string, q?: { entityType?: ActivityEntityType; entityId?: string; page?: number; pageSize?: number }): Promise<Paginated<ActivityEntry>>
  }

  /** Post images. Mutations need content-edit permission; returns the content's full, ordered list. */
  contentImages: {
    upload(contentId: string, files: File[], onProgress?: (pct: number) => void): Promise<ContentImage[]>
    replace(contentId: string, imageId: string, file: File): Promise<ContentImage[]>
    remove(contentId: string, imageId: string): Promise<ContentImage[]>
    reorder(contentId: string, imageIds: string[]): Promise<ContentImage[]>
    download(contentId: string, imageId: string): Promise<Blob>
  }

  /**
   * Brand media library. Files go straight from the browser to private storage
   * (a short-lived signed upload), are verified on the server, then appear here.
   * Images are shown through short-lived URLs only.
   */
  media: {
    list(brandId: string, q?: MediaListQuery): Promise<{ data: MediaAsset[]; nextCursor: string | null }>
    /** Upload limits and status for this member, plus pooled storage usage for the billing owner. */
    policy(brandId: string): Promise<MediaPolicy>
    /** Settings → Storage: the signed-in user's own pool (plan + storage packs, per-brand usage). */
    accountStorage(): Promise<AccountStorage>
    /**
     * Uploads one image: reserve → direct upload (progress) → verification. Resolves with the
     * verified asset. `signal` cancels it (the reservation is released).
     */
    upload(brandId: string, file: File, opts?: { folderId?: string | null; platformTags?: MediaPlatform[]; idempotencyKey?: string; signal?: AbortSignal; onProgress?: (pct: number) => void; onState?: (state: MediaUploadState) => void }): Promise<MediaAsset>
    /** Short-lived image URLs (thumb for grids, original for previews). */
    readUrls(items: { id: string; variant?: 'thumb' | 'original' }[]): Promise<MediaSignedUrl[]>
    /** A short-lived URL that downloads the exact original. */
    downloadUrl(asset: Pick<MediaAsset, 'id' | 'versionId'>): Promise<{ url: string; filename?: string }>
    update(assetId: string, patch: { displayName?: string; platformTags?: MediaPlatform[]; revision: number }): Promise<MediaAsset>
    /** To the trash (kept for policy.trashDays, still counts toward storage). */
    trash(assetId: string): Promise<MediaAsset>
    restore(assetId: string): Promise<MediaAsset>
    /** Delete for good, from the trash (owners/admins). */
    purge(assetId: string): Promise<void>
    /** Every folder of the brand (flat; build the tree from parentId), with counts. */
    folders(brandId: string): Promise<MediaFolder[]>
    createFolder(brandId: string, input: { name: string; parentId?: string | null }): Promise<MediaFolder>
    /** Rename and/or move (parentId null = top level). */
    updateFolder(folderId: string, patch: { name?: string; parentId?: string | null; revision: number }): Promise<MediaFolder>
    /**
     * Deletes a folder. If files are inside, `files` must say what happens to them
     * ('move' = up one level, 'trash'); otherwise it fails with FOLDER_NOT_EMPTY.
     */
    deleteFolder(folderId: string, files?: 'move' | 'trash'): Promise<void>
    /** Moves files into a folder (null = top level). */
    move(brandId: string, assetIds: string[], folderId: string | null): Promise<MediaAsset[]>
    /**
     * Add media → External link (Drive, Dropbox, a published post). Saved as text only:
     * never downloaded, previewed or checked, and never posted automatically. Uses no storage.
     */
    createExternal(brandId: string, input: ExternalLinkInput): Promise<MediaAsset>
    /** The file changed at its source: a new link revision becomes current; posts keep the revision they had. */
    reviseExternal(assetId: string, input: Pick<ExternalLinkInput, 'url' | 'width' | 'height' | 'durationSeconds' | 'idempotencyKey'> & { revision: number }): Promise<MediaAsset>
    /** Every revision (newest first) and the posts using each. */
    revisions(assetId: string): Promise<MediaRevision[]>
  }

  /**
   * Library media on a post's platforms. Each attachment points at an exact revision and has its
   * own review per platform. Removing one never deletes the file. Every call returns the post's full state.
   */
  postMedia: {
    get(contentId: string): Promise<ContentMediaState>
    attach(destinationId: string, input: { assetId: string; versionId?: string }): Promise<ContentMediaState>
    detach(destinationId: string, referenceId: string): Promise<ContentMediaState>
    review(destinationId: string, referenceId: string, action: MediaReviewAction, note?: string): Promise<ContentMediaState>
    /** Use another revision of the same file (its review starts again). */
    switchRevision(destinationId: string, referenceId: string, versionId: string): Promise<ContentMediaState>
  }

  brands: {
    list(opts?: { includeArchived?: boolean }): Promise<Brand[]>
    get(id: string): Promise<Brand>
    create(input: BrandInput): Promise<Brand>
    update(id: string, input: Partial<BrandInput>): Promise<Brand>
    archive(id: string): Promise<Brand>
    restore(id: string): Promise<Brand>
    /** Uploads the brand logo (JPG/PNG/WEBP/GIF ≤ 5 MB; made square, transparency kept). Owners and admins. */
    uploadLogo(id: string, file: File): Promise<{ logoUrl: string | null }>
    /** Back to the coloured initials. */
    removeLogo(id: string): Promise<{ logoUrl: string | null }>
  }

  contents: {
    list(query: ContentQuery): Promise<Paginated<Content>>
    get(id: string): Promise<Content>
    create(input: ContentInput): Promise<Content>
    update(id: string, patch: ContentPatch): Promise<Content>
    archive(id: string): Promise<Content>
    duplicate(id: string): Promise<Content>
    revisions(id: string): Promise<ContentRevision[]>
    /** Paid: creates a 1-credit job and a new revision; the original is kept. */
    regenerate(id: string, idempotencyKey: string): Promise<Content>
    exportCsv(query: ContentQuery): Promise<string>
    /**
     * Content plan import. dryRun (default) only checks the rows (the preview);
     * otherwise the valid rows become manual posts in the brand and invalid ones are skipped.
     */
    importRows(brandId: string, rows: Record<string, string>[], opts?: { dryRun?: boolean }): Promise<ContentImportResult>
  }

  /**
   * Multi-platform content: one destination per platform. Manual publishing only —
   * nothing is posted for you. Editing needs content-edit rights in the brand.
   */
  destinations: {
    list(contentId: string): Promise<PublishDestination[]>
    /** Replaces the post's platform list (kept platforms keep their id and history). */
    replace(contentId: string, items: DestinationInput[]): Promise<DestinationResult<PublishDestination[]>>
    /** "I posted it" on one platform (or undo with published: false). */
    markPublished(destinationId: string, input: { published?: boolean; publishedAt?: string; postUrl?: string | null }): Promise<DestinationResult<PublishDestination>>
    /** Which platforms of this post can be posted automatically (connected accounts, plan). */
    autopost(contentId: string): Promise<AutopostInfo>
    /** TikTok's creator details, shown on the posting screen before every TikTok post. */
    tiktokCreator(contentId: string): Promise<TikTokCreator>
    /** Posts to a connected account now. */
    publish(destinationId: string, options?: TikTokPostOptions): Promise<DestinationResult<PublishDestination> & { result: PublishOutcome | null }>
    /** Posts automatically at the post's (or this platform's own) date and time. */
    schedule(destinationId: string, options?: TikTokPostOptions): Promise<DestinationResult<PublishDestination>>
    /** Cancels automatic posting: back to posting by hand. */
    unschedule(destinationId: string): Promise<DestinationResult<PublishDestination>>
  }

  /**
   * Social channels: each brand connects its own Facebook Page, Instagram and
   * TikTok. Owners/admins on Team or Studio manage them; everyone in the brand
   * can see them. Tokens never reach the browser.
   */
  social: {
    list(brandId: string): Promise<SocialChannels>
    /** Starts signing in with Meta or TikTok; send the browser to the returned URL. */
    connect(brandId: string, provider: ChannelProvider): Promise<{ url: string }>
    /** Facebook Pages to pick from after signing in with Meta. */
    pages(brandId: string, requestId: string): Promise<MetaPageChoice[]>
    /** Connects the Page (and its Instagram account, if linked). */
    choosePage(brandId: string, requestId: string, pageId: string): Promise<{ connections: SocialConnection[]; connected: SocialPlatform[] }>
    /** Checks the connection works (sign-in, permissions, account, can post). Never posts. */
    test(connectionId: string): Promise<SocialTestResult>
    disconnect(connectionId: string): Promise<SocialConnection[]>
    /** Sandbox TikTok app: ask Plannity to add this TikTok account so the brand can connect it. */
    requestTiktokAccess(brandId: string, input: { username: string; note: string }): Promise<TiktokAccess>
    cancelTiktokAccess(brandId: string): Promise<TiktokAccess | null>
  }

  calendar: {
    /** Scheduled items in [from, to]; plus the unscheduled tray unless `includeUnscheduled` is false. */
    range(from: ISODate, to: ISODate, brandId: string | null, opts?: { includeUnscheduled?: boolean }): Promise<Content[]>
    holidays(from: ISODate, to: ISODate): Promise<Holiday[]>
    addHoliday(input: Pick<Holiday, 'date' | 'title'>): Promise<Holiday>
    removeHoliday(id: string): Promise<void>
  }

  generation: {
    create(input: GenerationInput, idempotencyKey: string): Promise<GenerationJob>
    get(id: string): Promise<GenerationJob>
    list(brandId: string | null): Promise<GenerationJob[]>
    cancel(id: string): Promise<GenerationJob>
  }

  credits: {
    balance(): Promise<Wallet>
    ledger(): Promise<LedgerEntry[]>
    orders(): Promise<PaymentOrder[]>
    /** A number buys AI credits (back-compat); plans and brand add-ons pass an OrderInput. */
    createOrder(input: number | OrderInput): Promise<PaymentOrder>
    getOrder(id: string): Promise<PaymentOrder>
    /** Attach the transfer slip to a PromptPay order → status awaiting_review. */
    uploadSlip(orderId: string, file: File): Promise<PaymentOrder>
    /** Sandbox only: asks the backend to emit a signed provider webhook. */
    simulateWebhook?(orderId: string, outcome: 'paid' | 'failed'): Promise<void>
    /** Demo only: stands in for the slip check (staff review today, Slip2Go later). */
    simulateReview?(orderId: string, outcome: 'paid' | 'rejected'): Promise<void>
    /** Owner only: a short-lived link that opens this order on a phone (pay + send the slip there). */
    createHandoff(orderId: string): Promise<PaymentHandoff>
  }

  /** The phone side of a payment hand-off. No sign-in: the token is the only credential, for one order. */
  handoff: {
    get(token: string): Promise<PaymentOrder>
    uploadSlip(token: string, file: File, idempotencyKey: string): Promise<PaymentOrder>
  }

  /** Plans & brand add-ons (pricing.md). Purchases use credits.createOrder / uploadSlip like credit top-ups. */
  billing: {
    me(): Promise<Entitlements>
    /** Demo only: stands in for a plan period ending (to try the downgrade/suspension behaviour). */
    simulateExpire?(): Promise<void>
  }

  /** Task assignment & My Tasks. Every call re-checks membership, role and the brand owner's plan. */
  tasks: {
    forContent(contentId: string): Promise<Task[]>
    mine(): Promise<Task[]>
    forBrand(brandId: string): Promise<Task[]>
    create(contentId: string, input: TaskInput): Promise<Task>
    /** Reassign (restarts at To do) or change due date / priority / note. */
    updateAssignment(taskId: string, input: Partial<TaskInput> & { version: number }): Promise<Task>
    transition(taskId: string, action: TaskAction, input: { version: number; note?: string }): Promise<Task>
  }

  promotions: {
    list(): Promise<PromotionInquiry[]>
    create(input: PromotionInput): Promise<PromotionInquiry>
  }

  feedback: {
    /** Legacy star rating (kept for older callers). */
    submit(input: FeedbackInput): Promise<void>
    /** Bug report, idea, question or campaign issue; lands in the staff console. */
    create(input: TicketInput): Promise<FeedbackTicket>
    mine(cursor?: string | null): Promise<Page<FeedbackTicket>>
    get(id: string): Promise<FeedbackTicket>
    reply(id: string, body: string): Promise<FeedbackTicket>
  }

  /** CampBoard & Creator Workspace (plannity-campboard-spec.md). Demo backend only for now. */
  campboard: CampboardApi
}

export type ApiErrorCode =
  | 'INVALID_INPUT' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT'
  | 'INSUFFICIENT_CREDITS' | 'VERSION_CONFLICT' | 'RATE_LIMITED' | 'PROVIDER_UNAVAILABLE' | 'NETWORK' | 'CLIENT_ERROR' | 'UNKNOWN'
  // Team Workspace
  | 'SEAT_LIMIT' | 'PLAN_REQUIRED' | 'BRAND_LIMIT' | 'ALREADY_MEMBER' | 'DUPLICATE_INVITE' | 'INVITE_EXPIRED' | 'INVITE_INVALID' | 'EMAIL_MISMATCH' | 'LAST_OWNER'
  // Post images
  | 'FILE_TYPE' | 'FILE_TOO_LARGE' | 'TOO_MANY_IMAGES' | 'STORAGE'
  // Mobile payment hand-off
  | 'LINK_EXPIRED'
  // Media library
  | 'QUOTA_EXCEEDED' | 'GLOBAL_STORAGE_LIMIT' | 'UPLOADS_PAUSED' | 'FOLDER_NOT_EMPTY' | 'UPLOAD_EXPIRED' | 'UNSUPPORTED_TYPE' | 'INVALID_MEDIA' | 'SIZE_MISMATCH' | 'PROCESSING_FAILED' | 'UPLOADS_DISABLED' | 'STORAGE_UNAVAILABLE'
  // External links & post media
  | 'INVALID_EXTERNAL_URL' | 'SOURCE_NOT_SUPPORTED' | 'EXTERNAL_LINKS_DISABLED' | 'MEDIA_IN_USE' | 'EXTERNAL_AUTO_PUBLISH_UNSUPPORTED'
  // CampBoard
  | 'VERIFICATION_REQUIRED' | 'CAMPAIGN_CLOSED' | 'ALREADY_APPLIED' | 'CAPACITY_REACHED' | 'BUDGET_EXCEEDED' | 'OFFER_EXPIRED'
  | 'INVALID_TRANSITION' | 'PAYMENT_AMOUNT_EXCEEDED' | 'NOT_IMPLEMENTED'
  // CampBoard growth (public apply, Agency review, ownership transfer)
  | 'NOTICE_CHANGED' | 'LINK_INVALID' | 'REVIEW_SESSION_REQUIRED' | 'CODE_EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'STATE_CHANGED' | 'TRANSFER_BLOCKED'
  | 'REAPPROVAL_REQUIRED' | 'NOT_ACCEPTED' | 'LIMIT_REACHED' | 'TRY_AGAIN' | 'SOURCE_PERMISSION_REQUIRED'
  // Staff console (01-super-admin-panel.md)
  | 'STAFF_LOCKED' | 'STEP_UP_REQUIRED' | 'MFA_ENROLLMENT_REQUIRED' | 'ALREADY_ENROLLED' | 'INVALID_CODE' | 'IDEMPOTENCY_KEY_REQUIRED' | 'IDEMPOTENCY_KEY_REUSED'
  | 'IN_USE' | 'STALE' | 'STALE_CASE' | 'STALE_SOURCE' | 'SOURCE_GONE' | 'SELF_REVIEW' | 'ASSIGNED_TO_OTHER' | 'MODULE_UNAVAILABLE' | 'STAFF_ACCOUNT'
  | 'LAST_SUPER_ADMIN' | 'TRANSFER_ALREADY_USED' | 'AMOUNT_MISMATCH' | 'NOT_CONFIGURED'
  // TikTok sandbox access
  | 'TIKTOK_ACCESS_REQUIRED' | 'ALREADY_REQUESTED' | 'NOT_NEEDED'
  // Sign-up email confirmation
  | 'EMAIL_NOT_CONFIRMED' | 'CONFIRMATION_EMAIL_FAILED'
  // Workroom chat (04-realtime-chat.md)
  | 'CHAT_READ_ONLY' | 'CHAT_RESTRICTED' | 'MESSAGE_TOO_LONG' | 'IDEMPOTENCY_CONFLICT' | 'ACCOUNT_SUSPENDED'

/** Mirrors the error envelope in spec §17: {error:{code,message,fieldErrors,requestId}}. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ApiErrorCode,
    message: string,
    public fieldErrors: Record<string, string> = {},
    public requestId: string = Math.random().toString(36).slice(2, 10),
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'ApiError')
}
