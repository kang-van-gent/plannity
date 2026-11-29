# Plannity — Cloudflare R2 Storage & Media Foundation

**Version:** 1.0 / implementation proposal · **Branch:** `feature/r2-storage`  
**Audience:** Coding Agent / maintainer · **Stack:** existing Nuxt BFF, Strapi, PostgreSQL, VPS/PM2 (verify actual repository and versions).  
**Goal:** move media binaries off the VPS while preserving existing content, team, proofing and publishing flows. This is a technical specification, not a claim that the integration has been deployed or tested.

## 1. Product decisions and boundaries

- Cloudflare R2 Standard is the initial object-storage provider. Database remains the source of truth for metadata, folder hierarchy, ownership, quota and references.
- Media Library, product/SKU association, platform tagging and manual upload/download are available to all plans. Team and Studio retain existing collaboration entitlements. No AI credit is charged for attaching existing media.
- Upload once, reference many times. A graphic designer's submission, its proof/approval and the final content attachment use the same immutable asset version; never require a second upload to the library.
- A brand may have Facebook, Instagram and TikTok channels. Media can be tagged for multiple channels; actual publishing compatibility is calculated separately by format and provider rules.
- This branch owns storage, secure access, upload validation, quota, migration and shared media primitives. Folder/SKU UX, proofing, Google Drive connector and social provider are separate branches; expose integration contracts without rebuilding them.
- Images first: JPEG, PNG, WebP. Video, GIF, SVG, PSD, PDF and arbitrary files are out of scope for the media upload endpoint until explicitly reviewed. Existing payment slips are a separate sensitive class; do not move them in this release without dedicated migration and retention review.
- Do not implement auto-cropping, AI image generation, inventory/stock, public media gallery or new billing products. Do not alter existing subscription or payment logic outside entitlement integration.
- Prior legal draft proposed 500 MB/brand; this document proposes replacing it with pooled account quotas. Do not silently publish changed limits: confirm commercial policy and update pricing/terms before enabling enforcement for existing customers.

## 2. Pricing, proposed quotas and capacity

R2 Standard published pricing (USD; verify before rollout): 10 GB-month free, 1M Class A and 10M Class B operations free per month across eligible account usage; beyond free allowance $0.015/GB-month, $4.50/M Class A, $0.36/M Class B. Direct R2 egress is free; Workers, processing, backup, tax and other services may charge separately. Billing units round according to provider rules. Free tier is not a spending cap and is not allocated per customer.

| Plan | Existing monthly THB | Proposed pooled storage | Members / brands |
|---|---:|---:|---|
| Solo | 0 | 1 GB | 1 / 2 included |
| Team | 349 | 10 GB | 5 / 2 included |
| Studio | 999 | 30 GB | 10 / unlimited brands |

Use decimal units: 1 GB = 1,000,000,000 bytes, 10 MB = 10,000,000 bytes. Store bytes as bigint; serialize safely. At illustrative FX 35 THB/USD, 100 GB-month with free allowance costs ~47.25 THB for storage alone; 1 TB ~519.75 THB. Do not present these as guaranteed invoices. No paid storage add-on in this branch (10 GB/49 THB per month is only a future pricing hypothesis).

Quota belongs to the billing owner/workspace, not individual collaborators or brands. Additional brands do not add storage automatically. Count unique physical originals and persistent derivatives once within owner scope, plus reserved bytes for in-flight uploads. Soft-deleted retained assets still occupy quota; backup and staging overhead are tracked separately at platform level. Reusing references is free. Enforce a separate global operational budget even on unlimited-brand plans. Existing users exceeding limits keep read/download/delete access, but new uploads are blocked until under limit or upgraded. No automatic deletion on downgrade.

Suggested configurable defaults: max image 10 MB, max decoded pixels 40 million, max side 12000 pixels, 10 attached images per content destination (retain existing stricter limits), batch 20 files, 3 simultaneous uploads/browser, 5 active sessions/user, 60 initiation requests/user/hour (tune after load testing), signed upload 5 minutes, signed read 5 minutes, upload session 15 minutes, staging lifecycle 1 day, trash recovery 7 days if enabled, primary deletion within 30 days where legally applicable, backup expiry within 90 days per current draft policy. These are proposed limits, not Cloudflare limits. Show clear quota and errors before upload.

## 3. Cloudflare setup checklist (human operator)

1. Enable R2 in Cloudflare dashboard and verify billing details/notifications. Use Standard storage. Select appropriate location hint if offered; do not claim Thai-only residency. Review processing terms and international transfer requirements.
2. Create private buckets `plannity-media-prod`, `plannity-media-staging` (environment separation), optionally separate private `plannity-upload-quarantine-prod` for untrusted uploads. Use equivalent dev/test buckets. Never share production secrets with staging.
3. Disable public r2.dev access and public custom domains for private media. Do not grant anonymous bucket listing. If using one bucket for staging and final data, scope lifecycle to `tmp/` only; never blanket-expire final assets.
4. Create bucket-scoped R2 Object Read & Write API credentials for backend/worker; separate credentials per environment and sensitive bucket. Store Access Key ID and Secret Access Key in secret manager or protected server environment, never Nuxt public runtime config, Git, logs or screenshots. Rotate leaked credentials. Restrict operator/admin access separately.
5. Set CORS only for actual application origins; confirm whether frontend is `https://plannity.space` or another deployed origin. No wildcard production origin. Add development origin only in dev bucket. CORS is not authentication.
6. Configure staging expiry and abort incomplete multipart uploads if used later. Configure billing notifications and usage monitoring; alerts do not guarantee a hard spending limit. Record bucket settings in deployment runbook/IaC without secrets.
7. Test a private object PUT, HEAD, GET, DELETE from backend and browser upload from allowed origin; test disallowed origin and unauthenticated GET. Verify provider API compatibility against current docs.

Example environment (server only, placeholder values):

```dotenv
MEDIA_STORAGE_PROVIDER=r2
R2_ACCOUNT_ID=
R2_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
R2_REGION=auto
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_MEDIA_BUCKET=plannity-media-prod
R2_QUARANTINE_BUCKET=plannity-upload-quarantine-prod
MEDIA_UPLOAD_URL_TTL_SECONDS=300
MEDIA_READ_URL_TTL_SECONDS=300
MEDIA_UPLOAD_SESSION_TTL_SECONDS=900
MEDIA_MAX_IMAGE_BYTES=10000000
MEDIA_MAX_IMAGE_PIXELS=40000000
MEDIA_QUOTA_SOLO_BYTES=1000000000
MEDIA_QUOTA_TEAM_BYTES=10000000000
MEDIA_QUOTA_STUDIO_BYTES=30000000000
MEDIA_GLOBAL_BUDGET_BYTES=10000000000
MEDIA_UPLOAD_ENABLED=false
```

Global budget is an initial application-side ceiling, not a Cloudflare billing cap. Count physical copies, quarantine, thumbnails, outstanding reservations and backups where measurable; alert at 70/90%, pause new upload initiation at limit. Existing reads should continue. Validate all env values at startup; never silently fall back to local disk in production if R2 config is missing. Separate service health from readiness; do not generate constant paid probes.

Illustrative CORS (apply to quarantine PUT bucket; final bucket needs GET/HEAD only if browser fetch requires it):

```json
[{"AllowedOrigins":["https://plannity.space"],"AllowedMethods":["PUT","GET","HEAD"],"AllowedHeaders":["Content-Type","If-None-Match"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
```

Adjust to exact signed headers/checksum implementation. Never add broad permissions merely to resolve an error. Browser does not manually set Content-Length. CORS errors on expired URLs can obscure underlying status; UI should renew through authenticated API rather than bypass CORS.

## 4. Architecture and contracts

```mermaid
flowchart LR
  UI[Nuxt browser] -->|initiate / complete / read permission| BFF[Nuxt BFF]
  BFF --> API[Strapi service]
  API --> DB[(PostgreSQL)]
  API -->|short-lived signed PUT| UI
  UI -->|raw binary PUT| Q[(Private R2 quarantine)]
  API --> J[Durable verification job]
  J -->|bounded stream, validate| Q
  J -->|immutable copy + thumbnail| R[(Private R2 final media)]
  J --> DB
  UI -->|authorized short-lived GET| R
  P[Publishing worker] --> API
  P -->|provider-compatible temporary read| R
```

No full binary passes through Nuxt/Strapi HTTP upload route in the normal browser path. Verification worker may read bounded streams from R2 and write derivatives; this consumes compute/bandwidth but must not persist originals on VPS. Run worker with bounded concurrency (initially 2), memory/CPU/time limits and restart-safe jobs. Use existing durable queue if available; otherwise DB job table with leases, not an in-memory PM2 timer. Do not add Redis solely by assumption. Transactional outbox or equivalent durable enqueue on completion. No DB transaction open over network calls.

Define internal provider abstraction, not a public client contract:

```ts
interface StorageProvider {
  signUpload(input: { key: string; contentType: string; expiresIn: number }): Promise<{url: string; headers: Record<string,string>}>;
  head(key: string): Promise<ObjectMetadata | null>;
  read(key: string, options?: {maxBytes?: number; ifMatch?: string}): Promise<NodeJS.ReadableStream>;
  putImmutable(input: PutInput): Promise<ObjectMetadata>;
  delete(key: string): Promise<void>;
  signRead(input: {key: string; expiresIn: number; filename?: string}): Promise<string>;
}
```

Use `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` with R2 endpoint, region `auto` and server-only credentials. Separate quarantine/final providers or explicitly scoped bucket argument. Use raw PUT body, not multipart/form-data POST (R2 presigned POST forms are not supported). Example:

```ts
const client = new S3Client({ region: 'auto', endpoint: env.R2_ENDPOINT,
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY } });
const command = new PutObjectCommand({ Bucket: env.R2_QUARANTINE_BUCKET,
  Key: serverGeneratedKey, ContentType: allowedMime, IfNoneMatch: '*' });
const url = await getSignedUrl(client, command, { expiresIn: 300 });
// Integration test must prove If-None-Match and Content-Type are signed and enforced.
// Browser sends exactly the returned required headers and file as body.
```

Conditional PUT support and SDK header signing must be integration-tested; explicitly configure signable headers as needed. Do not assume signed Content-Type proves actual format or that declared size bounds direct PUT. If conditional upload cannot be enforced, use isolated single-session temporary keys and validate a captured immutable byte stream before writing to final storage; never copy an unverified mutable object. For a strict pre-ingress byte limit use a bounded authenticated Worker/streaming gateway instead of direct PUT if tested limits cannot be guaranteed. Presigned URLs can be replayed until expiry, and billing abuse remains possible; rate limits and cleanup are mandatory.

## 5. Data model (adapt to actual Strapi version)

Use existing identifiers (Strapi documentId vs numeric id as applicable), migrations and auth services. No public CRUD routes generated for internal tables. Store no permanent signed URL, base64 binary or secret in records.

| Entity | Key fields / constraints |
|---|---|
| StorageAccount | owner/billingWorkspaceId unique, limitBytes, usedBytes, reservedBytes, policyVersion, updatedAt |
| MediaFolder | id, brandId, parentId nullable, name, normalizedName, deletedAt; unique active sibling name incl root; prevent cycles |
| Product | id, brandId, sku, normalizedSku, name, description, sellingPoints, folderId; unique SKU per brand, optional link to existing product entity |
| MediaAsset | id, brandId, billingOwnerId, folderId nullable, displayName, type, status, currentVersionId, createdBy, createdAt, deletedAt |
| MediaVersion | id, assetId, immutable objectKey unique, storageProvider, bucket, bytes, detectedMime, width, height, sha256, etag, thumbnailKey/bytes, status, createdBy, createdAt |
| MediaProduct | assetId, productId unique pair (same brand) |
| MediaPlatformTag | assetId or versionId, platform enum, optional format enum; unique pair; tags are not validation |
| UploadSession | id, actorId, brandId, billingOwnerId, stagingKey unique, expectedBytes, expectedMime, reservedBytes, expiresAt, state, idempotencyKey, finalVersionId, errorCode, timestamps |
| ContentMedia | contentId, optional destinationId, mediaVersionId, sortOrder, purpose; same-brand FK validation, no duplicate per destination unless product explicitly supports it |
| MediaReview | existing proof/task review relation; bind approval to exact versionId, reviewerId, revision, timestamp; do not duplicate current review engine |
| StorageJob / Ledger | id, type, session/assetId, unique operation key, leaseUntil, attempts, nextRunAt, status; ledger delta bytes + reason, unique event id |

Object keys generated server-side from stable IDs, never filename/SKU/user-controlled path:

```text
# quarantine bucket
tmp/{ownerId}/{brandId}/{sessionUuid}/source
# final bucket
owners/{ownerId}/brands/{brandId}/assets/{assetUuid}/versions/{versionUuid}/original.jpg
owners/{ownerId}/brands/{brandId}/assets/{assetUuid}/versions/{versionUuid}/thumb.webp
```

Folders and SKU renames only modify database; never move object keys. Preserve original filename separately with safe normalization. One asset may be referenced from many posts and tagged with multiple SKUs; no cross-tenant dedupe or sharing by hash. Hash is for integrity and optional same-brand duplicate suggestion, not authorization. New version always receives new key. Existing scheduled post points to an immutable version; replacing current artwork must not silently change approved/scheduled output.

## 6. Upload lifecycle and consistency

State machine: `reserved -> uploading -> verifying -> ready` or `failed / expired / cancelled`. `uploading` is optional UI progress state; server is authoritative. Final asset statuses `processing, ready, quarantined, trashed, deleting, deleted, error`. Approval state is independent (`draft, in_review, approved, rejected`); ready storage does not imply approved for publishing.

1. Client selects files, optionally chooses folder, SKU, platform tags. Client prevalidates type and size for UX only. Initiate one session per file or bounded batch.
2. Backend authenticates via existing BFF, resolves active membership and billing owner, checks `media.upload` and folder/brand relation, plan, rate limits and global budget. Reject unknown metadata and oversized or empty file declarations.
3. In a short transaction lock StorageAccount (and global capacity control where applicable), expire eligible old reservations safely, ensure used + reserved + requested <= limit; reserve source plus bounded derivative budget (e.g. up to 256 KB thumbnail); create upload session with unique actor/idempotency key. Concurrent requests must not exceed quota. Return server-generated session ID, PUT URL, required headers, expiry. Never trust client-provided object key or owner ID.
4. Browser PUTs file directly with progress (XHR if needed); bounded concurrency, cancel UI with AbortController/XHR abort. Do not attach file until finalized. Upload success is not business success. If URL expires request replacement only for valid pending session, with same limits and no additional reservation; never issue URLs for finalized/cancelled sessions.
5. Client calls complete(sessionId), server checks actor/current permission, session state and expiry; idempotently marks verifying and enqueues durable verification. Return 202 and status endpoint; browser polls with backoff then stops at terminal state. If client disconnects before complete, recovery can inspect pending upload on authenticated resume or expire and clean it.
6. Worker HEADs quarantine object (expected key), checks actual bytes exactly match declared size and configured limit, MIME metadata and available checksum. A HEAD alone cannot validate bytes. Stream with hard byte cap; detect magic bytes and decode with safe image library (e.g. sharp/libvips with pixel limit, patched dependencies, no arbitrary SVG/URL processing), reject corruption, unsupported animation/type and excessive decoded dimensions; verify complete file. Compute SHA-256 on actual bytes, use authoritative dimensions and MIME. Treat ETag as opaque, not MD5 guarantee. Scan malware if available; do not claim malware-free without scanner. Store validated bytes to server-generated immutable final object using conditional write or safe equivalent. If using CopyObject, bind exact verified source ETag with tested conditional semantics; if unavailable, write validated stream/buffer directly. Bounded temp memory or isolated temporary scratch with cleanup only; never rely on unbounded local files. Validate before exposing reads. Preserve original bytes for approved downloads; generate safe thumbnail with orientation normalized, metadata stripped. Define whether original EXIF should be retained; warn users and strip EXIF from preview/derivative. Do not silently modify original.
7. Re-check permission, ownership, brand state and actual quota in commit. Transactionally create asset/version/references and settle reserved -> used for actual physical bytes, record ledger, mark ready and enqueue staging cleanup. If any check fails do not publish asset; mark cleanup job. Conditional unique keys and idempotent ledger protect against repeated complete, worker retries and restart after R2 write but before DB commit.
8. Staging objects are deleted asynchronously after terminal state, with cleanup delayed until any signed upload URL expires or followed by a later sweep to remove replay-created objects. Failed/expired reservations are released exactly once. Track temporary physical bytes independently until actual deletion; lifecycle is fallback, not the only cleanup mechanism.

Recovery rules: acquire per-session job lease; job retry exponential backoff with jitter (e.g. 5s, 30s, 2m, 10m, max 5 attempts); permanent validation errors do not retry. Reconcile final objects with pending DB state after crash, using expected immutable key and verified checksum; never overwrite a conflicting object. Fail closed if permission revoked while uploading; cleanup uncommitted bytes. User-visible errors distinguish `UPLOAD_EXPIRED`, `QUOTA_EXCEEDED`, `INVALID_MEDIA`, `SIZE_MISMATCH`, `FORBIDDEN`, `STORAGE_UNAVAILABLE`, `PROCESSING_FAILED`, `RATE_LIMITED`. Do not leak provider credentials, bucket keys or raw errors.

## 7. API specification (adapt routes to repo)

All authenticated routes use existing session/BFF, CSRF protection for cookie-auth mutations, tenant authorization and server-side validation. Internal storage job endpoints must not be internet-public. Use opaque identifiers and consistent error schema.

| Method / route | Behavior |
|---|---|
| GET /api/brands/:brandId/media | paginated assets, folder/SKU/platform/status filters, metadata only; cursor stable |
| POST /api/brands/:brandId/media/uploads | {filename, mime, bytes, folderId?, productIds?, platformTags?, idempotencyKey}; returns sessionId, uploadUrl, headers, expiresAt |
| POST /api/media/uploads/:sessionId/complete | idempotent verification enqueue, 202 or existing result |
| GET /api/media/uploads/:sessionId | status and safe error / assetId, versionId when ready |
| DELETE /api/media/uploads/:sessionId | cancel pending session, release reservation once, cleanup |
| GET /api/media/:assetId/versions/:versionId/read-url | permission check, short-lived URL for thumbnail/original; no-store |
| GET /api/media/:assetId/versions/:versionId/download | permission check, signed GET/redirect; safe filename Content-Disposition if supported and tested |
| PATCH /api/media/:assetId | rename/move/tags with brand permission and optimistic revision |
| DELETE /api/media/:assetId | trash or reject referenced asset; no silent cascade |
| POST /api/media/:assetId/restore | restore eligible trash if entitlement and quota permit |
| GET /api/brands/:brandId/storage-usage | pooled used/reserved/limit; disclose aggregate only to authorized role |
| POST /api/contents/:id/destinations/:destinationId/media | attach ordered same-brand version IDs; reuse binaries |

Response envelope example (never embed permanent URLs in list response):

```json
{"assetId":"asset_uuid","versionId":"version_uuid","status":"ready","filename":"605A-ig.jpg","mime":"image/jpeg","bytes":1842000,"width":1080,"height":1350,"platformTags":["instagram"],"reviewStatus":"draft"}
```

Use HTTP 409 for conflict/stale revision, 413 for size, 415 for unsupported type, 422 for validation, 429 rate limit, 503 temporary storage unavailable. Cross-tenant resource IDs should return generic not found/forbidden without revealing existence. Avoid arbitrary external URL download endpoints (SSRF). Google Drive later must use authorized provider integration, not generic fetch of user URLs.

## 8. Read, download, previews and authorization

- Owner/Admin manage folders, uploads, assets and brand settings according to existing central permissions. Editor/Graphic may upload and attach when their existing role and task/brand scope permits. Position tag is not a permission. Viewer may preview/download only when existing policy permits. Removed members immediately lose ability to issue new URLs; previously issued URLs remain usable until expiry (bearer capability). For immediate revocation-sensitive files use authenticated streaming gateway instead.
- Never expose storage credential, permanent public URL, raw signed URL in logs/analytics or referrer to third parties. Set Referrer-Policy no-referrer on relevant pages; use no-store for signed URL responses. Do not place signed URLs in shareable links or DB. Treat them as sensitive.
- Use signed GET for thumbnail and original; lazy loading, list pagination (e.g. 40 items), bounded batch sign endpoints, cache metadata client-side and renew on expiry only when needed. Avoid HEAD/GET for every calendar cell; dimensions and thumbnail availability are persisted.
- Download original by short-lived signed GET with safe filename disposition if R2/SDK supports tested response overrides; otherwise authorized download gateway or client blob download with size cap. Do not proxy every thumbnail through VPS. Multiple-file downloads may be individual files; ZIP deferred unless streaming implementation has explicit limits.
- Proofing/assignment references same version; upload from task automatically links SKU/folder and destination after authorization. User can pick from Media Library rather than upload again. Replacing design creates new version, resets relevant approval, and invalidates existing schedule snapshot or requires explicit reschedule under existing publishing workflow. Approval never inferred from file dimensions or tags.
- Platform recommendations (not universal API restrictions): FB feed 1:1, IG feed 4:5, TikTok 9:16. Validate actual type/format/aspect ratio/size/count against current publishing provider at schedule and dispatch; warn for recommendation mismatch, block only actual invalid conditions. Separate destination readiness and allow partial success. Video later needs distinct policy, upload and processing path.

## 9. Auto Publishing integration

Existing Social Publishing branch owns scheduling, provider auth, quotas and retries. Storage exposes `getApprovedMediaForDestination` and `issueProviderReadUrl` to trusted backend only. Revalidate brand entitlement, membership/connection, approval version, file existence and content destination immediately before dispatch. Provider may fetch asynchronously; issue URL at dispatch with provider-specific TTL sufficient for documented fetch window and retry policy, not at scheduling days in advance. Some providers require verified domains or their own upload endpoint: signed R2 URL may not satisfy them. Test Facebook, Instagram and TikTok individually before enabling; use provider upload or controlled domain gateway if necessary. Keep private library private; do not enable public bucket just to make provider fetch work. Signed URLs granted to providers cannot be revoked instantly; record grant timing, avoid secrets in logs. If unknown result, reconcile provider status rather than automatically repost. Pin referenced media versions until publishing job and relevant review references no longer need them.

## 10. Deletion, references, reconciliation and retention

- Removing attachment removes reference, not underlying asset. Removing folder with files requires explicit move/trash confirmation; no accidental recursive destructive default. Prevent deletion of an asset/version referenced by scheduled/processing posts; show impacted content and require explicit detach/cancel workflow. Historical published post retains external ID and permitted metadata even when original is legitimately deleted.
- Trash is recoverable for proposed 7 days; prevent new attachment/publish. Before irreversible deletion lock asset/ref state, check all live references and pending jobs, mark deleting, enqueue durable job. Deny new refs once deleting. Worker deletes original and derivatives idempotently; 404 means already absent. Only decrement used bytes once actual physical deletion confirmed; retain tombstone/ledger as necessary. Retry failed deletes; never decrement on request alone.
- Explicit account/brand erasure follows existing legal process and exceptions, including payment record retention and shared brand ownership; coordinate backup expiry. Update privacy policy with Cloudflare processor, data location/transfer, purpose, retention and signed provider access before launch. Do not promise indefinite storage or immediate removal from backups. Do not automatically remove files due to downgrade.
- Daily reconcile DB expected keys against paginated R2 inventory/list in bounded batches; flag missing objects and stale temporary/unreferenced final objects. Never delete unknown objects immediately; quarantine/report, age threshold (e.g. 48h), check active sessions/jobs and migration manifest before removal. Use dry-run by default, log counts and bytes, require explicit destructive enablement. Recompute owner usage from versions and active reservations, compare ledger, alert on drift and repair transactionally. Respect operation costs: avoid full scans every minute; cursor/checkpoint and daily delta where possible.

## 11. Migration from existing VPS / Strapi uploads

Do not replace Strapi's global upload provider blindly: it may serve avatars, logos, legal assets or slips. Inventory actual upload tables, relations, URLs, static paths, backups and dependencies. Classify `brand-media`, `public-brand-assets`, `sensitive-payment`, other. Only migrate approved brand-media scope initially. Preserve existing IDs/references and ability to read legacy media throughout rollout. Use storageProvider field (`local`/`r2`) and read abstraction. For old content image relations create mapping to version IDs without duplicate upload; retain compatibility until all consumers migrated.

1. Backup PostgreSQL and media files off-host; record restore procedure and test sample restore. Freeze destructive changes, not necessarily customer reads. Run dry-run manifest: legacy ID, sanitized source path, owner/brand, bytes, hash, references, target deterministic key, status, error. No secrets/signed URLs in manifest. Resolve ambiguous ownership manually, prevent path traversal and symlinks outside known root.
2. Migrate test/staging sample, then production in small batches (e.g. 100, concurrency 2). Stream from disk to private R2, compare checksum and actual bytes via readback, ensure metadata and thumbnail. Idempotent deterministic keys; never overwrite unrelated object. Record checkpoint and retry. If DB commit fails retain local as source and reconcile cloud orphan. Do not mark migrated solely on PUT success.
3. Commit storage mapping per asset transaction after validation; existing content/editor/calendar/preview/download continues. New upload flag points to R2 for pilot users; use dual-read, not uncontrolled dual-write. Backfill quota, grandfather over-limit accounts. Check legacy image permissions (public paths may need revocation after cutover). No migration of secrets/slips into public media.
4. Compare count/bytes/hash and broken references, spot-check all brands/roles and scheduled posts. Canary rollout then expand. Preserve local copy for proposed 14 days after verified cutover (within applicable retention), block old public paths if sensitive; only delete local files after explicit operator approval and backup verification. Do not remove legal-hold data. Rollback flag disables new R2 uploads; keep dual-read for existing R2 media, never restore stale DB blindly. If restoring DB, reconcile objects created after snapshot. Document recoverability.

## 12. UI acceptance and integration with other branches

Media Library: folder breadcrumb, SKU search, multi-select upload, platform filter, thumbnail + dimensions + format + review status, quota bar and actionable error. Product selection optional/multiple SKUs; show compatible approved files per destination; manual upload from editor and task routes uses same shared upload component/service. For upload batch show per-file progress, retry only failed files, avoid duplicate records on retry. Mobile file picker works without drag/drop. Existing upload is not removed until migration tested. No new menu required for stock manager. Keep Creative CI and Thai/English localization; accessibility keyboard and visible focus. Do not invent content status on upload.

## 13. Security and operational checklist

- Authentication/authorization at initiation, completion, list, read, attach, delete and worker commit; verify all nested IDs belong to same brand. Protect cookie routes against CSRF; restrict CORS; rate-limit by actor, owner and IP with sensible shared-NAT handling.
- Server-owned keys, MIME sniff + image decode, pixel/size limit, no arbitrary remote fetch, safe filename and response content type, private quarantine, no public originals. Ensure pending file URLs never returned for read. Use patched dependencies and restricted worker privileges. Avoid accepting executable files or SVG.
- Direct PUT risk: presign is a bearer URL, not one-time unless conditional write tested; declared byte limit not inherently enforced by signature. Malicious users may upload oversized objects and incur charges before validation. Short TTL, restricted sessions, global budget, alerts, sweeps and abuse suspension reduce risk but cannot eliminate it. If hard limit is required, choose bounded ingress gateway before public launch. Document tradeoff rather than claim prevention.
- Keep PostgreSQL backups outside VPS; R2 durability is not independent backup against application/operator deletion. Separate backup credentials/location, encrypted backups and restore drills. Define proposed RPO 24h / RTO 8h, validate via test; no SLA promise. Backup original media according to business need and deletion policy; account for duplicate storage cost. Retain DB/object mapping together.
- Metrics: upload initiation/completion/failure, verify latency, outstanding reservations, orphan bytes/count, storage used by plan/account, R2 Class A/B counts, queue age, retry counts, missing originals, signed-read issuance, estimated spend. No raw signed URL or filenames containing sensitive information in logs. Alerts for repeated failure, quota drift, daily spend jump, queue stuck, 70/90/100% global budget. Dashboard billing alert is supplementary, not hard cap.
- Configure upload kill switch for new sessions (do not break existing downloads); reconciliation and cleanup continue even when uploads disabled. Monitor staging and backups separately from billable user quota. Plan for provider outage: mark pending, retry safely, show status, never silently store on VPS.

## 14. Tests and release gates

Unit: permission mapping, SKU/folder validation, key generation, filename safety, byte math, quota accounting, state transition, error mapping, image validation, platform policy, deletion reference checks. Integration: real isolated R2 bucket with SDK, signed PUT header mismatch, conditional overwrite, expired URLs, CORS, private GET denial, real size mismatch, corruption/EXIF/huge decoded image, thumbnail generation, GET/download disposition, cleanup. Test direct upload abuse mitigation explicitly. No production credentials or real client media in CI.

Concurrency/failure acceptance matrix:

| Scenario | Expected |
|---|---|
| Two simultaneous uploads compete for remaining quota | At most permitted bytes reserved; other rejected |
| Duplicate initiate/complete or job retries | One session/result and one quota settlement |
| Worker crash after final write before DB commit | Resume safely or clean orphan; no duplicate charge |
| Malicious file with valid JPEG header but corrupted content | Decode rejects; no final read |
| Replayed PUT after approval | Final object cannot be changed; staging eventually cleaned |
| Member removed during upload | Commit denied, reservation released, temp cleanup |
| Cross-brand asset ID attached/read/deleted | Denied server-side |
| One asset referenced by 20 posts | One physical original, references distinct |
| Replace approved image while scheduled | New version; old snapshot protected or schedule invalidated |
| Downgrade over limit | Read/download/delete continue, new upload blocked |
| R2 unavailable or timeout | No false success, retry/backoff, no local fallback |
| Delete failed / repeated delete | Keep charged until physical delete; settle once |
| Legacy migration rerun | No duplicate files/refs, hash verified |
| Signed URL expires before external provider fetch | Safe renewal/reconciliation; no duplicate posting |
| Account or brand deleted | Authorized retention-aware cleanup; no cross-owner data loss |

Release gate: operator configured private buckets/CORS/lifecycle/alerts; repo automated tests pass; staging test uses real R2; backup restore tested; migration dry-run reviewed; pricing/terms and Cloudflare processor updated; quota policy approved; load test confirms bounded VPS CPU/RAM/disk usage; rollback runbook verified. Feature flag off by default until gate passed. No real social posts or payment changes without explicit authorization.

## 15. Branch plan and coding-agent instructions

1. `feature/r2-storage`: audit repo and report existing upload endpoints/data models/permissions, implement provider abstraction, config validation, private upload/verification/read, quota ledger, lifecycle jobs and automated tests. Keep local legacy read.
2. `feature/media-library`: folders, tags, list UI, thumbnail preview, shared storage service. Can develop against agreed interface.
3. `feature/product-sku`: product metadata and SKU/folder links; no inventory.
4. `feature/content-media-picker`: immutable per-destination refs, existing content migration and task integration.
5. `feature/media-proofing`: reuse existing review, approval bound to exact version.
6. `feature/media-migration`: manifest, dry-run, controlled rollout, operator-approved cleanup.
7. `feature/drive-integration` later or earlier if customer must retain Drive as primary system; do not require manual re-upload. Assess reference vs server-side import, OAuth and revocation separately.

Before writing code: inspect actual repository and prior context docs (`plannity-context-image-feature.md`, `pricing.md`, `terms-and-policy-v0.2.md`, `plannity-context-team-feature.md`, `plannity-context-task-assignment.md`, `plannity-context-social-publishing.md`). Report schema conflicts and choose existing naming conventions. No assumption that Strapi native upload directly supports this secure flow. Do not duplicate membership, billing, review or publishing services. Keep commits small, migrations additive, test rollback. Do not deploy or run destructive migration automatically. At handoff provide files changed, schema/migration commands, env keys (no secrets), Cloudflare setup checklist, tests run/results, remaining blockers and explicit commercial decisions required.

Definition of done: ordinary authorized user uploads a valid image directly to private R2, sees a verified media asset with thumbnail, can reuse it in multiple content destinations and download exact original; graphic/owner roles behave correctly; unauthorized users cannot access private files; quota and cleanup are idempotent under retries; existing content remains readable; VPS does not retain new original binaries.

## 16. Official Cloudflare references

Reviewed for this specification; re-check before implementation because provider behavior/prices may change.

- [R2 getting started](https://developers.cloudflare.com/r2/get-started/)
- [R2 pricing](https://developers.cloudflare.com/r2/pricing/)
- [Presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [AWS SDK JS v3 example](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-js-v3/)
- [CORS configuration](https://developers.cloudflare.com/r2/buckets/cors/)
- [S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/)
- [Conditional operations](https://developers.cloudflare.com/r2/api/s3/conditional-operations/)
- [Consistency model](https://developers.cloudflare.com/r2/reference/consistency/)
- [R2 limits](https://developers.cloudflare.com/r2/platform/limits/)
- [Data location](https://developers.cloudflare.com/r2/reference/data-location/)
- [Usage-based billing](https://developers.cloudflare.com/billing/understand/usage-based-billing/)

**Open decisions:** actual repo schema and deployment domains, plan quotas and grandfathering, provider billing setup, backup strategy, EXIF policy, malware scanning availability, whether hard ingress cap requires Worker gateway, Google Drive adoption, video support and external publishing provider media requirements. This document proposes defaults; implementation and live API tests remain outstanding.
