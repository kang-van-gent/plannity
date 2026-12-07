# Plannity — Hybrid Media & Short Video Specification

**Version:** 1.0 | **Status:** Proposed for beta implementation  
**Branch:** `feature/hybrid-media`  
**Audience:** Coding agents and engineering team

## 1. Objective and scope

Allow marketing teams, agencies and creators to plan, review and deliver short-form video without requiring duplicate uploads or turning Plannity into a general-purpose video hosting service. Support externally hosted media first; optionally support native private Backblaze B2 uploads under strict budgets.

This specification extends the existing B2 storage, SKU, media library, content destination, team and approval architecture. Inspect the repository before making changes; reuse existing entities and services, and adapt names to actual conventions. Do not rebuild storage, billing, authentication or approval. No automatic paid upgrade, transcoding, cloud migration, Google Drive OAuth integration or campaign financial management is in scope.

TikTok remains planning/manual publishing only in production until the app receives appropriate approval. Facebook and Instagram publishing remain subject to existing granted permissions, destination type and API validation. Do not expose sandbox publishing to production users.

## 2. Product decisions

| Capability | Solo | Team | Studio |
|---|---:|---:|---:|
| External video links | Yes | Yes | Yes |
| Native image uploads | Existing entitlement | Existing entitlement | Existing entitlement |
| Native video uploads | Beta flag; off by default | Beta flag | Beta flag |
| Proposed maximum video file | 50 MB | 100 MB | 200 MB |
| Shared owner storage quota | 100 MB | 5 GB | 20 GB |
| Collaborative approval | Existing entitlement | Existing entitlement | Existing entitlement |

All units are decimal (1 MB = 1,000,000 bytes; 1 GB = 1,000,000,000 bytes). Limits are configurable server-side, not hardcoded in the UI. External links consume no native video-byte quota, but still consume metadata capacity and are subject to reasonable record/rate limits. Do not advertise Studio's full quota while the global beta cap prevents fulfillment. Existing customer files must not be automatically deleted on downgrade.

### Beta defaults

- External links: enabled for all plans.
- Native video uploads: disabled globally until provider capability, upload safeguards, quota, and operational tests pass; enable for a small allowlisted cohort thereafter.
- Maximum 10 media references per content destination initially (configurable; publishing limits validated separately).
- Maximum 100 external media records created per owner per day initially; impose per-user/IP rate limits too.
- Support MP4 (H.264 video, AAC audio if present) for native videos initially. No raw footage, project files, archives, MOV or arbitrary formats in beta.
- Target short-form creative: 9:16, 1080×1920, 15–60 seconds. These are recommendations, not universal platform eligibility rules. Proposed native duration ceiling: 180 seconds. Platform-specific restrictions are separately enforced.

## 3. User workflows

### A. External link (MVP)

1. Creator uploads an artwork/video to their existing Google Drive, Dropbox or another supported source.
2. In Media Library, Content Editor or an existing graphic/task submission screen, select **Add media → External link**.
3. Paste a supported HTTPS share URL, enter a title, optionally select SKU(s), folder, platform tags and dimensions/duration if known.
4. Save as an external media revision. Do not download, copy, proxy or rehost the source video.
5. Link that revision to one or more content destinations; reuse the reference without duplicating bytes.
6. Reviewers open the source in a new tab using their own authorized access. Review, comments and approval are recorded in Plannity against the revision.
7. For manual publishing, open the approved source, download using the source provider if permitted, copy caption and post manually. Paste the published post URL as delivery evidence. This is user-reported, not API-confirmed publication.

### B. Native upload (optional beta)

1. Choose **Upload file** and a valid MP4 file; show available quota and per-file limit.
2. Backend authorizes upload and reserves owner/global budget before issuing upload credentials.
3. Browser sends bytes directly to private B2 quarantine; VPS does not proxy the full upload.
4. Finalize and validate actual object, size, media type, dimensions, duration and codec before promotion to immutable verified storage.
5. Generate or accept a small validated poster only if a bounded, safe mechanism is available; otherwise use a generic video placeholder.
6. Reference the verified revision in Content Editor and review workflow. On demand, issue a short-lived signed download/playback URL.
7. Approved native video can be considered for existing Facebook/Instagram API publishing only after platform-specific validation and explicit integration tests.

### C. Replace / revise

A replacement creates a new revision, never overwrites approved media. Old content references continue pointing to the exact old revision until explicitly updated. New revisions require their own approval. Show prior revisions and usage dependencies. Deleting an unused revision requires explicit user action; never silently delete approved or referenced work.

## 4. UI requirements

### Media Library

Add media type filters (Image, Video, External), source filters (Native, Drive, Dropbox, Published URL), existing SKU/folder/platform filters, and search by title/SKU. Show thumbnail or placeholder, source badge, size when known, duration when known, revision number, review state and storage contribution. Display `Unknown` rather than guessing external metadata. No autoplay or automatic full video requests in list/calendar views. Lazy-load thumbnails and paginate.

### Add media dialog

Two tabs: `External link` (default for video) and `Upload file`. External fields: URL, title, optional SKU/folder/platform, source classification, optional dimensions and duration; show clear notice: "File remains in your storage. Reviewers need access to the original link. Automatic posting is not supported for external media in beta." Native tab: file selection, progress, available quota, max size, cancel/retry, processing status; disabled when entitlement, global or provider budget blocks upload.

### Content editor

Keep platform-specific media slots and caption overrides. Allow reuse of one revision for multiple destinations. Display separate readiness states for review, manual publishing and API publishing. Do not label a link as API-ready or require an API connection for planning. Unknown source dimensions/access are warnings for manual workflow; do not claim automatic compatibility. For TikTok show manual publishing only and allow link evidence after posting.

### Review screen

Show version, source, comments, uploader and approval action using existing role permissions. External revisions are link snapshots, not verified byte snapshots: clearly indicate that the underlying file can change outside Plannity. Require a new link/revision and renewed review when a creator reports a change. Recommend distinct version-specific source files; no claim that an approved external URL is immutable.

### Storage settings

Show owner used, reserved, quota, per-brand breakdown, native media vs external links, and global beta availability without exposing other tenants' usage. External link count is displayed separately. Warn about insufficient storage before upload. Show meaningful messages when global beta upload capacity is reached; link-based workflow remains available.

## 5. Domain model (logical schema, adapt to repository)

Use PostgreSQL and existing Strapi conventions; use migrations and tenant-scoped indexes. Prefer extending existing media entities rather than creating duplicates.

```text
MediaAsset
  id, brandId, storageOwnerId, folderId?, title
  mediaKind: IMAGE | VIDEO | LINK
  createdBy, createdAt, archivedAt?

MediaRevision
  id, mediaAssetId, revisionNumber, sourceType: NATIVE | EXTERNAL
  externalUrl?, externalProvider?, externalPurpose: SOURCE_FILE | PUBLISHED_POST?
  provider?, bucket?, objectKey?, objectVersionId?
  byteSize?, mimeType?, checksum?, width?, height?, durationMs?, codec?
  metadataOrigin: USER_REPORTED | VERIFIED | UNKNOWN
  posterObjectKey?, posterByteSize?
  processingState: PENDING | VERIFYING | READY | REJECTED | DELETING | DELETED
  createdBy, createdAt

ContentMediaReference
  id, contentDestinationId, mediaRevisionId, sortOrder

MediaReview (reuse existing approval entities where possible)
  id, mediaRevisionId, reviewContextId, status, reviewerId?, reviewedAt?, comment?

PublicationEvidence
  id, contentDestinationId, externalPostUrl, submittedBy, submittedAt
  verificationState: USER_REPORTED | API_CONFIRMED
```

SKU and platform tags use existing relations. Enforce asset/revision/reference same-brand membership at service and database levels where practical. Enforce unique `(mediaAssetId, revisionNumber)` and ordered destination references; use transaction-safe version allocation. Review scope may be per task/content destination: approval in one context does not automatically approve another unless existing business rules explicitly allow it. Native and external source fields must be mutually exclusive, except separately modeled native poster metadata. External links have no native object locator or native file byte charge. Persist object version IDs when supported; references point to exact revisions. Do not store expiring signed URLs as persistent media locations.

## 6. External URL safety

- Accept only HTTPS URLs from a configurable exact-host allowlist for supported sources (initially drive.google.com, docs.google.com, dropbox.com, www.dropbox.com and supported published social URLs). Validate expected share URL shapes. Distinguish published post URLs from downloadable source assets.
- Use a standards-based URL parser; reject credentials, unexpected ports, malformed input, localhost, IP literal URLs, unrecognized hosts and non-HTTPS schemes. Do not use substring host matching; reject lookalike domains.
- Preserve necessary share query parameters; never log full URLs, as links may contain access tokens or identifiers. Do not include them in public analytics, error logs or emails without authorization.
- Treat every link as untrusted text; escape UI output; do not inject HTML/iframe markup. Use `noopener noreferrer` for new-tab navigation.
- MVP performs NO backend URL fetch, link preview scraping, redirect resolution, HEAD request or health check; this avoids SSRF, bandwidth consumption and inadvertent disclosure. Do not implement generic arbitrary URL proxies.
- Future remote fetching must be separately designed with DNS/IP validation, private/link-local address blocking, redirect revalidation, timeouts, size limits, allowlisted providers, OAuth consent and egress caps.
- Do not instruct users to make private client files public. Reviewers should be granted access by the source owner. Link access cannot be guaranteed by Plannity; support user-reported inaccessible/expired link and replacement.
- External media does not support automated publishing in MVP, even if a URL looks downloadable. Source permissions and changes cannot be reliably verified.

## 7. Native B2 upload and verification

Reuse generic S3 storage provider service and existing private quarantine/verified buckets. Store B2 credentials only in server secrets; separate least-privilege keys by responsibility and environment. Configure CORS for exact Plannity origins and necessary methods/headers, not wildcard credentials. Use private objects and short-lived signed URLs; no public bucket.

Upload flow:

1. Authorize user against brand and existing upload permissions; derive storage owner server-side.
2. Validate claimed size/type and configured duration if supplied; reserve declared bytes plus bounded processing overhead (poster/copy). Reserve against owner and global limits atomically.
3. Create upload session with unique quarantine key, expected byte count, expiry, idempotency key, and state. Sign PUT with short expiry (e.g. 5 minutes) only when strict byte-bound upload controls are proven. Do not assume presigned PUT is one-time or automatically enforces file-size limits. Test B2's supported signed headers and browser behavior. If a reliable upload bound is unavailable, keep native video flag OFF rather than silently accepting unbounded uploads.
4. Browser uploads directly; retry within bounded policy; never expose permanent keys. Cancel session marks it canceled but outstanding signatures may still work until expiry.
5. Finalize idempotently, confirm provider object exists and actual bytes match expectations, and capture exact object version. Reject mismatch, oversize, empty, unsupported, corrupt or unexpected objects. Prevent race with replacement/replay: verify and promote exact immutable source version (or equivalent verified snapshot), not whichever latest key happens to exist.
6. Verification worker performs bounded, isolated metadata parsing; enforce CPU, memory, disk, timeout, concurrency and download limits. Prefer an isolated worker and streaming/range reads where sufficient; do not run unlimited FFmpeg or transcoding on low-spec VPS. Never trust file extension or browser MIME alone. If full scanning cannot be safely supported, keep native video disabled; a metadata probe alone is not a malware guarantee.
7. Promote verified object using provider-side copy when supported; account for temporary duplicate bytes until confirmed cleanup. Commit immutable revision/usage ledger transactionally; use durable outbox/job state to recover if object operations and DB commits fail independently.
8. Delete rejected/expired quarantine objects and all unnecessary versions after signed URL expiry, confirming provider deletion. Reconciliation detects late writes and orphan versions. Do not release physical global reservation prematurely if objects still exist.

Multipart uploads are out of beta scope; reject oversized files rather than silently enabling multipart. If introduced later, abort abandoned sessions and reconcile parts.

## 8. Quota and global cost guardrails

Use the existing owner-level quota model. Member uploads charge brand owner. One native revision referenced by multiple destinations counts once. Each separately stored physical revision and thumbnail counts; logical references do not. Native bytes in trash remain charged until physical removal; temporary quarantine, copy overhead, retained object versions and orphan bytes count toward provider/global budget. Track reserved and committed bytes separately to avoid double-counting; include verification and retry overhead. External links count zero video bytes but enforce record limits.

```text
owner_available = max(0, entitlement_bytes - committed_bytes - reserved_bytes)
global_available = max(0, configured_cap - physical_bytes - outstanding_reserved_bytes)
```

Use consistent lock ordering (global budget row then owner row, or equivalent atomic strategy), transactional reservation, idempotency constraints and retry-safe ledger. Never rely on client counts. Store byte amounts as BIGINT. On finalized success transfer reservation to actual committed usage exactly once; on failure release only after accounting for remaining physical objects. Reconcile provider inventory and internal records periodically, including all retained versions; alert on drift. Use conservative estimates when provider usage is stale and fail closed for new native uploads when reconciliation is unhealthy.

### Beta free-first guardrails

| Threshold | Action |
|---|---|
| 7 GB physical + outstanding reservations | Admin warning |
| 8.5 GB | Urgent alert; review usage and orphan cleanup |
| 9 GB | Reject new native uploads that would reach/exceed configured cap |
| 10 GB nominal free tier | Not an app-enforced provider hard limit; do not assume cost is zero |

Maintain ~1 GB nominal buffer below free tier; reduce cap further if operational overhead requires. Configure provider caps/alerts wherever available and confirm actual account capabilities before rollout. Storage free tier, download allowances and API charges are provider-specific and may change. Monitor egress separately: full playback, download, verification, copy and publishing may incur usage. Disable native video uploads and/or new playback link issuance when configured usage thresholds are exceeded; preserve metadata, links and manual workflow. Inform users transparently about temporary limits; do not sell capacity that cannot be delivered. No automatic billing enablement.

Example: 40 creators × 50 clips/month × 60 MB × 2 stored revisions × 3 months = 720 GB, before thumbnails and temporary files. This is illustrative and explains why links are the default, not a forecast.

## 9. Private native playback / download

On user click, authorize tenant membership and asset access, then issue a short-lived signed GET for the exact verified revision. Avoid server proxying by default. Use browser playback only on demand (`preload=none`, no autoplay), support range requests and test browser seeking/CORS with B2; fallback to authorized download if unsupported. Signed URLs are bearer credentials until expiration; permission revocation prevents new URLs but cannot guarantee immediate invalidation of previously issued URLs. Use short TTL and do not log URL query strings. Rate-limit URL issuance by actor and owner, and use provider-side caps where supported; a signed URL alone does not enforce actual egress limits. Never use long-lived public file URLs to work around social API requirements.

## 10. API contract (illustrative routes)

Reuse existing Nuxt BFF/Strapi auth, CSRF protections, permissions and error format. All mutations validate server-side input and tenant ownership. No direct unauthenticated Strapi collection writes. Suggested endpoints:

| Method | Route | Purpose |
|---|---|---|
| POST | `/brands/:brandId/media/external` | Create link asset/revision |
| POST | `/brands/:brandId/media/:assetId/revisions/external` | New external revision |
| POST | `/brands/:brandId/media/uploads` | Reserve and initiate native upload |
| POST | `/brands/:brandId/media/uploads/:id/finalize` | Verify/finalize idempotently |
| POST | `/brands/:brandId/media/uploads/:id/cancel` | Cancel safely |
| GET | `/brands/:brandId/media` | Paginated filtered library |
| POST | `/brands/:brandId/media/revisions/:id/access` | Issue authorized signed GET |
| POST | `/content-destinations/:id/media` | Attach exact revision |
| DELETE | `/content-destinations/:id/media/:referenceId` | Detach reference only |
| POST | `/content-destinations/:id/publication-evidence` | Save manual evidence |
| GET | `/account/storage` | Owner usage, quota, breakdown |

Example external payload:

```json
{
  "title": "Product review V1",
  "url": "https://drive.google.com/file/d/EXAMPLE/view",
  "purpose": "SOURCE_FILE",
  "mediaKind": "VIDEO",
  "platformTags": ["TIKTOK", "INSTAGRAM"],
  "skuIds": [],
  "folderId": null
}
```

Suggested machine-readable errors: `INVALID_EXTERNAL_URL`, `SOURCE_NOT_SUPPORTED`, `NATIVE_VIDEO_DISABLED`, `FILE_TOO_LARGE`, `UNSUPPORTED_MEDIA`, `OWNER_QUOTA_EXCEEDED`, `GLOBAL_STORAGE_LIMIT`, `EGRESS_BUDGET_LIMIT`, `UPLOAD_EXPIRED`, `MEDIA_NOT_VERIFIED`, `MEDIA_IN_USE`, `EXTERNAL_AUTO_PUBLISH_UNSUPPORTED`, `FORBIDDEN`. Map to existing HTTP conventions (400/403/409/413/429/503 as appropriate); never leak other tenants' information or credentials. Use existing idempotency conventions for create/finalize/retry.

## 11. Publishing readiness

Separate `reviewStatus`, `manualReadiness`, `apiReadiness`, and `publicationStatus` rather than one Ready boolean. Manual planning allows draft and missing metadata; actual manual delivery should prompt for approved source and evidence according to existing workflow. Native API readiness requires verified revision, platform/account permission, post type, current platform media constraints, approved state where required, and existing publishing entitlement. External sources remain API-ineligible in beta. Validate constraints at schedule creation and again at execution. A provider failure must not mark content published; manual evidence is explicitly user-reported. Do not send native video to TikTok in production while approval is pending.

## 12. Lifecycle and data protection

- Detaching from content never deletes physical media. Block hard deletion of referenced revisions, including scheduled or in-flight jobs. Provide usage view and explicit detach/cancel flow.
- Retain old versions until user deliberately removes eligible ones. Use soft delete/trash (proposed 30 days, configurable) before hard delete, count physical bytes throughout, and audit operations. Never auto-delete approved work just to meet quota.
- Background cleanup is allowed for abandoned quarantine uploads, rejected files, uncommitted orphans and explicitly expired trash per policy, not active customer assets. Respect outstanding signed upload expiry.
- Keep native files private, tenant-scoped and non-enumerable. Revoke access for removed members; short-lived signed URLs mitigate residual access.
- Do not deduplicate files across tenants based on hashes; avoid cross-tenant existence leaks. Preserve existing backup/restore and deletion obligations. External file retention/access remains source provider responsibility; communicate clearly.

## 13. Configuration example

```env
MEDIA_EXTERNAL_LINKS_ENABLED=true
MEDIA_NATIVE_VIDEO_ENABLED=false
MEDIA_VIDEO_SOLO_MAX_BYTES=50000000
MEDIA_VIDEO_TEAM_MAX_BYTES=100000000
MEDIA_VIDEO_STUDIO_MAX_BYTES=200000000
MEDIA_VIDEO_MAX_DURATION_SECONDS=180
MEDIA_GLOBAL_BUDGET_BYTES=9000000000
MEDIA_GLOBAL_WARN_BYTES=7000000000
MEDIA_GLOBAL_CRITICAL_BYTES=8500000000
MEDIA_EXTERNAL_CREATE_DAILY_LIMIT=100
MEDIA_SIGNED_PUT_TTL_SECONDS=300
MEDIA_SIGNED_GET_TTL_SECONDS=300
MEDIA_TRASH_RETENTION_DAYS=30
```

Integrate with existing config, avoid duplicate env keys, and add separate configurable egress/request budgets once actual B2 account caps and usage telemetry are confirmed. Secrets and storage identifiers remain server-side. Set feature flags per environment; use a separate test bucket and no paid upgrades.

## 14. Observability and acceptance tests

Metrics: external links created/reused, native bytes used/reserved, physical reconciliation drift, upload/verification success and latency, orphan bytes, playback link issuance, provider egress/request usage, rejection reasons, review completion, manual delivery completion. Do not send full links, filenames containing sensitive information, captions or signed query strings to analytics. Alert on budget threshold crossings, stuck jobs, cleanup failures and unusual egress.

Required test cases:

- Solo/Team/Studio can add valid external links without native byte charge; folder/SKU/platform tagging and cross-destination reuse work.
- Invalid URL, malicious lookalike domain, credential-bearing URL, unsafe scheme and cross-brand access are rejected; no backend outbound URL request occurs for external link creation.
- External link approval indicates mutable source; replacement creates new revision and never silently inherits old approval.
- TikTok can be planned and marked manually posted with evidence but production API publishing is blocked; external links cannot be scheduled for API publishing on any platform.
- Native video default flag is off; no upload credentials issued while disabled. Validate owner and global quota, including simultaneous uploads, transaction rollback, duplicate finalize, expired/canceled sessions, late/replayed PUT, incorrect declared size, invalid codec, corrupt/oversize file, and retained object versions.
- Verify exact object revision immutability and cleanup recovery after DB/object operation failures. Confirm storage ledger consistency and reconcile orphans without deleting valid assets.
- Verify private download, signed URL expiry, unauthorized access denial, range playback or safe fallback, no video network requests on initial calendar/list render, and budget-triggered restrictions.
- Downgrade preserves access according to existing permissions and blocks new over-quota native uploads; no destructive migration. Test mobile UI and legacy image upload, editor, review and existing Facebook/Instagram workflows.

## 15. Implementation order and release gates

### Phase 1 — `feature/external-media-links`
Inspect repo and existing entities; additive migration; external link UI and API; SKU/folder/destination references; review revision handling; manual publication evidence; tests. No B2 video dependency. Release to private beta after tenant security and regression tests pass.

### Phase 2 — `feature/native-video-beta`
Add feature flag, validation and quota checks, private upload/playback, bounded verification and monitoring. Keep disabled until B2 integration tests demonstrate upload bounds, exact-version handling, cleanup, egress visibility and safe resource usage. Enable for allowlisted users only; no promised capacity beyond available budget.

### Phase 3 — `feature/video-publishing` (later)
Validate current Facebook/Instagram API requirements and existing credentials; test native video publishing with eligible accounts. TikTok only after production approval. Separate design for remote provider import/OAuth, BYOS, streaming or external transcoding if user research supports them.

## 16. Coding agent instructions

1. Inspect current repository, existing B2 storage implementation, data model, entitlements, permissions, publishing and review flow. Identify reusable modules and incompatibilities. Do not assume every previous design document has been implemented.
2. Deliver Phase 1 first. Keep native video disabled; do not provision paid resources or add automatic media fetching. Use additive migrations and feature flags; preserve legacy images and current publishing behavior.
3. Implement and run relevant automated tests, lint and build using project conventions. Do not deploy or delete production data without explicit authorization.
4. Report changed files, migrations, configuration, tested scenarios, unresolved provider constraints and rollout/rollback instructions. If any native video safety guarantee cannot be demonstrated, leave that feature disabled.

## 17. Assumptions and open decisions

This is an implementation proposal based on the current product discussion, not an audit of source code or the actual B2 account. The video size limits, 180-second duration cap, record limits, TTLs and trash retention are proposed defaults, configurable and subject to beta feedback. Confirm B2 account limits, actual pricing, CORS, signed upload size enforcement and provider version semantics against official documentation and real integration tests before enabling native video. Current production TikTok availability is based on the product owner's report. No live provider verification was performed in drafting this document.

Official reference starting points: https://www.backblaze.com/docs/cloud-storage and https://www.backblaze.com/cloud-storage/pricing.
