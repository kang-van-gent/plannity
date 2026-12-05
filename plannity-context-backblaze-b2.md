# Plannity — Backblaze B2 Storage & Media Foundation

**Version:** 2.0 / implementation proposal · **Branch:** `feature/b2-storage`  
**Audience:** Coding Agent / maintainer · **Stack:** existing Nuxt BFF, Strapi, PostgreSQL, VPS/PM2 (verify actual repository and versions).  
**Goal:** move media binaries off the VPS while preserving existing content, team, proofing and publishing flows. This document supersedes plannity-context-cloudflare-r2.md and plannity-context-storage-quota.md for new implementation. This is a technical specification, not a claim that the integration has been deployed or tested.

## 1. Product decisions and boundaries

- Backblaze B2 is the initial object-storage provider. Database remains the source of truth for metadata, folder hierarchy, ownership, quota and references.
- Media Library, product/SKU association, platform tagging and manual upload/download are available to all plans. Team and Studio retain existing collaboration entitlements. No AI credit is charged for attaching existing media.
- Upload once, reference many times. A graphic designer's submission, its proof/approval and the final content attachment use the same immutable asset version; never require a second upload to the library.
- A brand may have Facebook, Instagram and TikTok channels. Media can be tagged for multiple channels; actual publishing compatibility is calculated separately by format and provider rules.
- This branch owns storage, secure access, upload validation, quota, migration and shared media primitives. Folder/SKU UX, proofing, Google Drive connector and social provider are separate branches; expose integration contracts without rebuilding them.
- Images first: JPEG, PNG, WebP. Video, GIF, SVG, PSD, PDF and arbitrary files are out of scope for the media upload endpoint until explicitly reviewed. Existing payment slips are a separate sensitive class; do not move them in this release without dedicated migration and retention review.
- Do not implement auto-cropping, AI image generation, inventory/stock, public media gallery or new billing products. Do not alter existing subscription or payment logic outside entitlement integration.
- Prior legal draft proposed 500 MB/brand; replace it with the agreed pooled account quotas before public enforcement. Do not silently publish changed limits: confirm commercial policy and update pricing/terms before enabling enforcement for existing customers.

## 2. Provider economics and free-first launch policy

Backblaze B2 is the initial provider because Cloudflare R2 billing setup is currently blocked. B2 advertises the first 10 GB of storage free; its published pay-as-you-go download allowance is tied to average monthly stored data (up to 3x), not unlimited egress. Confirm actual no-card account restrictions, operation allowances, caps, region, and current rates in the console before enabling uploads. Do not assume paid-plan allowances apply to an unbilled account. Do not add a payment method or enable paid usage without owner approval.

| Plan | THB/month | Shared account quota | Members / brands |
|---|---:|---:|---|
| Solo | 0 | 100 MB | 1 / 2 included |
| Team | 349 | 5 GB | 5 / 2 included |
| Studio | 999 | 20 GB | 10 / unlimited |

These are virtual limits, not reserved capacity. The global free-first budget overrides upload availability. Proposed conservative operational cap: 9 GB actual + outstanding peak exposure, with warnings at 7 GB and 8.5 GB, leaving 1 GB headroom for drift and temporary objects. Track all buckets/environments sharing the B2 account. Do not sell 20 GB capacity while unable to deliver it; keep paid storage entitlements/add-ons behind a launch gate until capacity is authorized or beta restrictions are clearly agreed. Use decimal bytes and BIGINT. Retain originals, derivatives and retained versions in quota; collaborators charge brand owner. See integrated quota policy in Appendix A.

## 3. Backblaze console setup (human operator)

1. Sign up for B2 Cloud Storage; choose available region and confirm actual free account limits. Record endpoint and region from console, not a guessed region. Review data-processing and cross-border transfer terms.
2. Create private buckets with globally unique names for final media and quarantine (e.g. `plannity-media-prod-<suffix>`, `plannity-quarantine-prod-<suffix>`). Separate test/staging and production; no public bucket required. Do not migrate payment slips in this branch.
3. Create restricted application keys for each bucket/environment, with only required read/write/list/delete capabilities for the relevant service. Master application key is not supported by S3 API. Separate cleanup/admin credentials where practical. Keep keys server-only, rotate and never log them.
4. Configure CORS via B2 console/native API or supported S3 CORS API. Allow actual production origin only; quarantine PUT/HEAD, final GET/HEAD when needed. Allow exact signed headers, expose ETag only if required. Test browser preflight and actual PUT. CORS is not authorization.
5. Configure B2 lifecycle rules for quarantine expiry and old versions using console/native API. B2 may retain prior file versions or hide markers: do not assume DeleteObject reclaims all bytes. Never blanket-expire final media. Test ListObjectVersions/DeleteObject with VersionId, and verify physical purge and account metrics. Never purge referenced final versions.
6. Configure Caps & Alerts in the console where available, including download/transaction constraints. Test actual behavior on free account; dashboard caps are not a substitute for application budget. Record alerts, runbooks and operator contacts.
7. Smoke-test private PUT, HEAD, GET, list versions, exact version delete, CORS and signed URL expiry. Keep feature flag off until passed.

```dotenv
MEDIA_STORAGE_PROVIDER=backblaze
S3_ENDPOINT=https://s3.<region>.backblazeb2.com
S3_REGION=<region-from-console>
S3_MEDIA_BUCKET=
S3_QUARANTINE_BUCKET=
S3_MEDIA_ACCESS_KEY_ID=
S3_MEDIA_SECRET_ACCESS_KEY=
S3_QUARANTINE_ACCESS_KEY_ID=
S3_QUARANTINE_SECRET_ACCESS_KEY=
MEDIA_UPLOAD_URL_TTL_SECONDS=300
MEDIA_READ_URL_TTL_SECONDS=300
MEDIA_UPLOAD_SESSION_TTL_SECONDS=900
MEDIA_MAX_IMAGE_BYTES=10000000
MEDIA_MAX_IMAGE_PIXELS=40000000
MEDIA_QUOTA_SOLO_BYTES=100000000
MEDIA_QUOTA_TEAM_BYTES=5000000000
MEDIA_QUOTA_STUDIO_BYTES=20000000000
MEDIA_GLOBAL_BUDGET_BYTES=9000000000
MEDIA_STORAGE_ADDONS_ENABLED=false
MEDIA_UPLOAD_ENABLED=false
```

Validate configuration at startup; fail closed, no silent local fallback. Use real configured endpoint/region with AWS SDK v3. Never expose credentials via Nuxt public config. Example CORS configuration (adapt separately per bucket):

```json
{"CORSRules":[{"AllowedOrigins":["https://plannity.space"],"AllowedMethods":["PUT","HEAD"],"AllowedHeaders":["Content-Type"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":300}]}
```

## 4. Architecture and contracts

```mermaid
flowchart LR
  UI[Nuxt browser] -->|initiate / complete / read permission| BFF[Nuxt BFF]
  BFF --> API[Strapi service]
  API --> DB[(PostgreSQL)]
  API -->|short-lived signed PUT| UI
  UI -->|raw binary PUT| Q[(Private B2 quarantine)]
  API --> J[Durable verification job]
  J -->|bounded stream, validate| Q
  J -->|immutable copy + thumbnail| R[(Private B2 final media)]
  J --> DB
  UI -->|authorized short-lived GET| R
  P[Publishing worker] --> API
  P -->|provider-compatible temporary read| R
```

No full binary passes through Nuxt/Strapi HTTP upload route in the normal browser path. Verification worker may read bounded streams from B2 and write derivatives; this consumes compute/bandwidth but must not persist originals on VPS. Run worker with bounded concurrency (initially 2), memory/CPU/time limits and restart-safe jobs. Use existing durable queue if available; otherwise DB job table with leases, not an in-memory PM2 timer. Do not add Redis solely by assumption. Transactional outbox or equivalent durable enqueue on completion. No DB transaction open over network calls.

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

Use `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` server-side. Use raw presigned PUT, not browser POST forms. Configure each client with its own bucket-restricted credentials and actual B2 region. Example (illustrative, adapt existing config):

```ts
const client = new S3Client({
  region: env.S3_REGION, endpoint: env.S3_ENDPOINT,
  credentials: { accessKeyId: env.S3_QUARANTINE_ACCESS_KEY_ID,
    secretAccessKey: env.S3_QUARANTINE_SECRET_ACCESS_KEY },
});
const cmd = new PutObjectCommand({ Bucket: env.S3_QUARANTINE_BUCKET,
  Key: serverGeneratedKey, ContentType: allowedMime });
const url = await getSignedUrl(client, cmd, { expiresIn: 300 });
```

Verify signed headers, SDK checksum behavior and CORS against B2 staging; avoid assuming AWS-only features work. Do not rely on conditional PUT until proven on B2. Presigned PUT can be replayed until expiry and does not inherently bound size. Use unique staging keys, short TTL, bounded session rates, and capture exact verified bytes (or pin provider version and verify conditional read support) before promoting to an immutable final key. Never promote by copying an unverified mutable key. Track all staging versions and cleanup after URL expiry plus grace. For a strict free-first ingress ceiling, prefer authenticated bounded streaming gateway if direct PUT cannot enforce size; reject over-limit streams before writing final objects, cap concurrency/time, and avoid persistent VPS disk. Do not enable unrestricted direct upload for public beta until abuse controls and account limits are verified.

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
6. Worker HEADs quarantine object (expected key), checks actual bytes exactly match declared size and configured limit, MIME metadata and available checksum. A HEAD alone cannot validate bytes. Stream with hard byte cap; detect magic bytes and decode with safe image library (e.g. sharp/libvips with pixel limit, patched dependencies, no arbitrary SVG/URL processing), reject corruption, unsupported animation/type and excessive decoded dimensions; verify complete file. Compute SHA-256 on actual bytes, use authoritative dimensions and MIME. Treat ETag as opaque, not MD5 guarantee. Scan malware if available; do not claim malware-free without scanner. Store validated bytes to server-generated immutable final object using conditional write or safe equivalent. If using CopyObject, bind exact verified source ETag with tested conditional semantics; if unavailable, write validated stream/buffer directly. Bounded temp memory or isolated temporary scratch with cleanup only; never rely on unbounded local files. Validate before exposing reads. Store an optimized copy instead of the exact upload (decision 2026-12, storage budget): orientation applied, long side ≤ 2048 px, never enlarged; opaque → JPEG (quality ~82), real transparency → PNG; sRGB; EXIF/GPS stripped. Keep the upload unchanged only when it is already the target format/size and re-encoding would not shrink it. Tell users in the upload UI. Quota charges the stored bytes. Generate safe thumbnail with orientation normalized, metadata stripped.
7. Re-check permission, ownership, brand state and actual quota in commit. Transactionally create asset/version/references and settle reserved -> used for actual physical bytes, record ledger, mark ready and enqueue staging cleanup. If any check fails do not publish asset; mark cleanup job. Conditional unique keys and idempotent ledger protect against repeated complete, worker retries and restart after B2 write but before DB commit.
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
- Download original by short-lived signed GET with safe filename disposition if B2/SDK supports tested response overrides; otherwise authorized download gateway or client blob download with size cap. Do not proxy every thumbnail through VPS. Multiple-file downloads may be individual files; ZIP deferred unless streaming implementation has explicit limits.
- Proofing/assignment references same version; upload from task automatically links SKU/folder and destination after authorization. User can pick from Media Library rather than upload again. Replacing design creates new version, resets relevant approval, and invalidates existing schedule snapshot or requires explicit reschedule under existing publishing workflow. Approval never inferred from file dimensions or tags.
- Platform recommendations (not universal API restrictions): FB feed 1:1, IG feed 4:5, TikTok 9:16. Validate actual type/format/aspect ratio/size/count against current publishing provider at schedule and dispatch; warn for recommendation mismatch, block only actual invalid conditions. Separate destination readiness and allow partial success. Video later needs distinct policy, upload and processing path.

## 9. Auto Publishing integration

Existing Social Publishing branch owns scheduling, provider auth, quotas and retries. Storage exposes `getApprovedMediaForDestination` and `issueProviderReadUrl` to trusted backend only. Revalidate brand entitlement, membership/connection, approval version, file existence and content destination immediately before dispatch. Provider may fetch asynchronously; issue URL at dispatch with provider-specific TTL sufficient for documented fetch window and retry policy, not at scheduling days in advance. Some providers require verified domains or their own upload endpoint: signed B2 URL may not satisfy them. Test Facebook, Instagram and TikTok individually before enabling; use provider upload or controlled domain gateway if necessary. Keep private library private; do not enable public bucket just to make provider fetch work. Signed URLs granted to providers cannot be revoked instantly; record grant timing, avoid secrets in logs. If unknown result, reconcile provider status rather than automatically repost. Pin referenced media versions until publishing job and relevant review references no longer need them.

## 10. Deletion, references, reconciliation and retention

- Removing attachment removes reference, not underlying asset. Removing folder with files requires explicit move/trash confirmation; no accidental recursive destructive default. Prevent deletion of an asset/version referenced by scheduled/processing posts; show impacted content and require explicit detach/cancel workflow. Historical published post retains external ID and permitted metadata even when original is legitimately deleted.
- Trash is recoverable for proposed 7 days; prevent new attachment/publish. Before irreversible deletion lock asset/ref state, check all live references and pending jobs, mark deleting, enqueue durable job. Deny new refs once deleting. Worker deletes original and derivatives idempotently; 404 means already absent. Only decrement used bytes once actual physical deletion confirmed; retain tombstone/ledger as necessary. Retry failed deletes; never decrement on request alone.
- Explicit account/brand erasure follows existing legal process and exceptions, including payment record retention and shared brand ownership; coordinate backup expiry. Update privacy policy with Backblaze processor, data location/transfer, purpose, retention and signed provider access before launch. Do not promise indefinite storage or immediate removal from backups. Do not automatically remove files due to downgrade.
- Daily reconcile DB expected keys against paginated B2 inventory/list in bounded batches; flag missing objects and stale temporary/unreferenced final objects. Never delete unknown objects immediately; quarantine/report, age threshold (e.g. 48h), check active sessions/jobs and migration manifest before removal. Use dry-run by default, log counts and bytes, require explicit destructive enablement. Recompute owner usage from versions and active reservations, compare ledger, alert on drift and repair transactionally. Respect operation costs: avoid full scans every minute; cursor/checkpoint and daily delta where possible.

## 11. Migration from existing VPS / Strapi uploads

Do not replace Strapi's global upload provider blindly: it may serve avatars, logos, legal assets or slips. Inventory actual upload tables, relations, URLs, static paths, backups and dependencies. Classify `brand-media`, `public-brand-assets`, `sensitive-payment`, other. Only migrate approved brand-media scope initially. Preserve existing IDs/references and ability to read legacy media throughout rollout. Use storageProvider field (`local`/`r2`) and read abstraction. For old content image relations create mapping to version IDs without duplicate upload; retain compatibility until all consumers migrated.

1. Backup PostgreSQL and media files off-host; record restore procedure and test sample restore. Freeze destructive changes, not necessarily customer reads. Run dry-run manifest: legacy ID, sanitized source path, owner/brand, bytes, hash, references, target deterministic key, status, error. No secrets/signed URLs in manifest. Resolve ambiguous ownership manually, prevent path traversal and symlinks outside known root.
2. Migrate test/staging sample, then production in small batches (e.g. 100, concurrency 2). Stream from disk to private B2, compare checksum and actual bytes via readback, ensure metadata and thumbnail. Idempotent deterministic keys; never overwrite unrelated object. Record checkpoint and retry. If DB commit fails retain local as source and reconcile cloud orphan. Do not mark migrated solely on PUT success.
3. Commit storage mapping per asset transaction after validation; existing content/editor/calendar/preview/download continues. New upload flag points to B2 for pilot users; use dual-read, not uncontrolled dual-write. Backfill quota, grandfather over-limit accounts. Check legacy image permissions (public paths may need revocation after cutover). No migration of secrets/slips into public media.
4. Compare count/bytes/hash and broken references, spot-check all brands/roles and scheduled posts. Canary rollout then expand. Preserve local copy for proposed 14 days after verified cutover (within applicable retention), block old public paths if sensitive; only delete local files after explicit operator approval and backup verification. Do not remove legal-hold data. Rollback flag disables new B2 uploads; keep dual-read for existing B2 media, never restore stale DB blindly. If restoring DB, reconcile objects created after snapshot. Document recoverability.

## 12. UI acceptance and integration with other branches

Media Library: folder breadcrumb, SKU search, multi-select upload, platform filter, thumbnail + dimensions + format + review status, quota bar and actionable error. Product selection optional/multiple SKUs; show compatible approved files per destination; manual upload from editor and task routes uses same shared upload component/service. For upload batch show per-file progress, retry only failed files, avoid duplicate records on retry. Mobile file picker works without drag/drop. Existing upload is not removed until migration tested. No new menu required for stock manager. Keep Creative CI and Thai/English localization; accessibility keyboard and visible focus. Do not invent content status on upload.

## 13. Security and operational checklist

- Authentication/authorization at initiation, completion, list, read, attach, delete and worker commit; verify all nested IDs belong to same brand. Protect cookie routes against CSRF; restrict CORS; rate-limit by actor, owner and IP with sensible shared-NAT handling.
- Server-owned keys, MIME sniff + image decode, pixel/size limit, no arbitrary remote fetch, safe filename and response content type, private quarantine, no public originals. Ensure pending file URLs never returned for read. Use patched dependencies and restricted worker privileges. Avoid accepting executable files or SVG.
- Direct PUT risk: presign is a bearer URL, not one-time unless conditional write tested; declared byte limit not inherently enforced by signature. Malicious users may upload oversized objects and incur charges before validation. Short TTL, restricted sessions, global budget, alerts, sweeps and abuse suspension reduce risk but cannot eliminate it. If hard limit is required, choose bounded ingress gateway before public launch. Document tradeoff rather than claim prevention.
- Keep PostgreSQL backups outside VPS; B2 durability is not independent backup against application/operator deletion. Separate backup credentials/location, encrypted backups and restore drills. Define proposed RPO 24h / RTO 8h, validate via test; no SLA promise. Backup original media according to business need and deletion policy; account for duplicate storage cost. Retain DB/object mapping together.
- Metrics: upload initiation/completion/failure, verify latency, outstanding reservations, orphan bytes/count, storage used by plan/account, B2 operation counts by applicable billing category, queue age, retry counts, missing originals, signed-read issuance, estimated spend. No raw signed URL or filenames containing sensitive information in logs. Alerts for repeated failure, quota drift, daily spend jump, queue stuck, 7 GB / 8.5 GB / 9 GB global thresholds. Dashboard billing alert is supplementary, not hard cap.
- Configure upload kill switch for new sessions (do not break existing downloads); reconciliation and cleanup continue even when uploads disabled. Monitor staging and backups separately from billable user quota. Plan for provider outage: mark pending, retry safely, show status, never silently store on VPS.

## 14. Tests and release gates

Unit: permission mapping, SKU/folder validation, key generation, filename safety, byte math, quota accounting, state transition, error mapping, image validation, platform policy, deletion reference checks. Integration: real isolated B2 bucket with SDK, signed PUT header mismatch, conditional overwrite, expired URLs, CORS, private GET denial, real size mismatch, corruption/EXIF/huge decoded image, thumbnail generation, GET/download disposition, cleanup. Test direct upload abuse mitigation explicitly. No production credentials or real client media in CI.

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
| B2 unavailable or timeout | No false success, retry/backoff, no local fallback |
| Delete failed / repeated delete | Keep charged until physical delete; settle once |
| Legacy migration rerun | No duplicate files/refs, hash verified |
| Signed URL expires before external provider fetch | Safe renewal/reconciliation; no duplicate posting |
| Account or brand deleted | Authorized retention-aware cleanup; no cross-owner data loss |

Release gate: operator configured private buckets/CORS/lifecycle/alerts; repo automated tests pass; staging test uses real B2; backup restore tested; migration dry-run reviewed; pricing/terms and Backblaze processor updated; quota policy approved; load test confirms bounded VPS CPU/RAM/disk usage; rollback runbook verified. Feature flag off by default until gate passed. No real social posts or payment changes without explicit authorization.

## 15. Branch plan and coding-agent instructions

1. `feature/b2-storage`: audit repo and report existing upload endpoints/data models/permissions, implement provider abstraction, config validation, private upload/verification/read, quota ledger, lifecycle jobs and automated tests. Keep local legacy read.
2. `feature/media-library`: folders, tags, list UI, thumbnail preview, shared storage service. Can develop against agreed interface.
3. `feature/product-sku`: product metadata and SKU/folder links; no inventory.
4. `feature/content-media-picker`: immutable per-destination refs, existing content migration and task integration.
5. `feature/media-proofing`: reuse existing review, approval bound to exact version.
6. `feature/media-migration`: manifest, dry-run, controlled rollout, operator-approved cleanup.
7. `feature/drive-integration` later or earlier if customer must retain Drive as primary system; do not require manual re-upload. Assess reference vs server-side import, OAuth and revocation separately.

Before writing code: inspect actual repository and prior context docs (`plannity-context-image-feature.md`, `pricing.md`, `terms-and-policy-v0.2.md`, `plannity-context-team-feature.md`, `plannity-context-task-assignment.md`, `plannity-context-social-publishing.md`). Report schema conflicts and choose existing naming conventions. No assumption that Strapi native upload directly supports this secure flow. Do not duplicate membership, billing, review or publishing services. Keep commits small, migrations additive, test rollback. Do not deploy or run destructive migration automatically. At handoff provide files changed, schema/migration commands, env keys (no secrets), Backblaze setup checklist, tests run/results, remaining blockers and explicit commercial decisions required.

Definition of done: ordinary authorized user uploads a valid image directly to private B2, sees a verified media asset with thumbnail, can reuse it in multiple content destinations and download the stored (optimized) copy; graphic/owner roles behave correctly; unauthorized users cannot access private files; quota and cleanup are idempotent under retries; existing content remains readable; VPS does not retain new original binaries.

## 16. Official Backblaze references and release blockers

- [B2 pricing](https://www.backblaze.com/cloud-storage/pricing)
- [Getting started with an integration](https://www.backblaze.com/docs/en/cloud-storage-get-started-with-a-backblaze-integration)
- [S3-compatible API](https://www.backblaze.com/apidocs/introduction-to-the-s3-compatible-api)
- [S3 application keys](https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys)
- [CORS](https://www.backblaze.com/docs/cloud-storage-enable-cors-with-the-s3-compatible-api)
- [Data caps and alerts](https://www.backblaze.com/docs/cloud-storage-data-caps-and-alerts)
- [Application key capabilities](https://www.backblaze.com/docs/cloud-storage-application-key-capabilities)

Open blockers: actual B2 account free restrictions, billing/cap behavior, real S3 compatibility and version deletion tests, source code inspection, backup/restore, actual deployment domains, privacy and entitlement publication. No live account or repository tests have been run. Do not deploy or purchase capacity without approval.

## 17. B2-specific cost, versioning and egress controls

- Add provider/bucket/key/versionId to each physical object record; capture version ID from provider response where supported. If absent, resolve and verify via listing before destructive operations. Use immutable unique final keys; never overwrite final objects. Reconcile noncurrent versions and hide markers separately from visible objects.
- Use exact version deletion and verify no retained physical versions remain for a purged object. Do not decrement physical usage on a hide marker alone. Cleanup jobs must wait until all outstanding upload URLs expire plus grace, then enumerate and purge all staging versions. If delete/list is unavailable, keep bytes reserved in global exposure and alert.
- B2 download allowance is not R2's unlimited egress. Record estimated bytes for browser preview/download, verification reads, thumbnail generation, migration, backups and social publishing. Signed URLs can be reused, so issuance estimates are not exact billing. Reconcile with provider usage and stop issuing new bulk/high-cost reads when budget is threatened; show clear retry/admin guidance. Do not silently proxy unlimited bytes through VPS. Ordinary authorized access remains a priority, subject to real provider availability and caps.
- Generate one bounded thumbnail (e.g. 320–480px WebP, max 256 KB), lazy-load visible items, paginate, reuse unexpired authorized URLs and avoid repeated HEAD/GET calls. No public CDN cache for private client files without an authorization-aware design. No permanent public URLs. For publishing, issue fresh limited-duration signed GET only when provider fetch is required; verify compatibility and avoid logging URL queries.
- Monitor daily/monthly provider operations, downloaded bytes, storage bytes, job retries, failure rates and caps. Use backoff and circuit breakers on 429/5xx/cap errors. Budget unknown or stale: pause new uploads. Provider account caps may interrupt reads or writes; do not promise availability past them. Keep paid expansion off by default.
- Migration: keep a registry of provider adapters (`local`, `backblaze`, optional `r2` later). Route each read/delete by persisted provider and bucket, not current default. New writes use B2 only after feature flag. Copy legacy files with bounded streaming, verify size/hash and access, atomically switch metadata, retain originals until rollback window and backup checks pass. No automatic migration or deletion of existing R2/local files.

## Appendix A — integrated storage allocation policy

# Plannity — Storage Allocation & Quota Policy
Version 1.1 | Branch: `feature/storage-quota` | Status: implementation proposal approved in principle

## 1. Purpose and precedence
Implement virtual storage quotas on top of the shared private Backblaze B2 storage foundation. This policy supersedes the old 1/10/30 GB plan quotas and the earlier 500 MB/brand proposal in the legal draft. All other B2 security, validation, migration and access requirements remain applicable. Update pricing, entitlement configuration, UI and legal copy together before public enforcement. Inspect the actual Nuxt/Strapi/PostgreSQL repository first; do not create a second competing quota service.

## 2. Commercial policy
| Plan | Monthly subscription (THB) | Included storage | Exact bytes | Included brands |
|---|---:|---:|---:|---|
| Solo | 0 | 100 MB | 100000000 | 2 |
| Team | 349 | 5 GB | 5000000000 | 2 + paid extras |
| Studio | 999 | 20 GB | 20000000000 | Unlimited |

Use decimal units (1 GB = 1,000,000,000 bytes; 1 MB = 1,000,000 bytes). All calculations and enforcement use integer bytes, never rounded display values. Storage is persistent capacity, not a monthly upload allowance; renewal does not reset used bytes. Additional brands do not increase storage. AI credits and publishing quotas remain independent.

Proposed monthly storage add-ons, available to all plans once enabled:
| Add-on | Bytes | THB/month |
|---|---:|---:|
| 1 GB | 1000000000 | 19 |
| 5 GB | 5000000000 | 49 |
| 10 GB | 10000000000 | 79 |
| 50 GB | 50000000000 | 199 |

Add-ons are optional and feature-flagged off until billing is implemented/tested. Allow stacking active purchased grants; no automatic renewal, consistent with current Plannity billing. Each grant has explicit startsAt/expiresAt; expiry removes capacity, not files. Use existing payment order and entitlement service; grant exactly once after verified payment. Do not implement a new payment provider or change subscription prices. Display expiry, total capacity and post-expiry capacity before purchase. Price and quota values must be configurable server-side. Add-on commercial terms remain proposed until launch approval.

## 3. Allocation model
One shared private media storage pool per environment. B2's free tier is account-wide usage, not a bucket per user, not preallocated capacity, and not a hard spending limit. A quota is a maximum entitlement, not reserved physical space. Do not divide the 10 GB free tier equally among registered users. Do not create a bucket for each brand or member.

The billing owner/workspace owns the quota across all brands it owns. Resolve billingOwnerId on the server from the brand, not from client input or uploader identity. Invited graphic designers consume the brand owner's quota; a user invited to multiple workspaces must not mix their quotas. Additional brands share the same pool. A separate per-brand usage breakdown is informational; no per-brand limit in MVP. Ownership transfer is out of scope unless already supported; if supported, atomically transfer accounting after verifying destination capacity and authorizations; do not silently charge a different owner.

Example: Team has 5 GB; Brand A uses 2.1 GB, Brand B 0.8 GB, Brand C 0.3 GB. Total 3.2 GB, remaining 1.8 GB (before reservations). Uploading by an invited editor to Brand A consumes the same pool. Reusing that file for FB, IG, TikTok or another content within the same authorized brand creates references only, not another physical file.

## 4. Byte accounting rules
- Charge the actual verified physical bytes of originals, persistent thumbnails/derivatives and retained versions, once per physical object within its billing owner scope. Never count every content reference. Avoid cross-tenant deduplication.
- Count retained trash until the underlying object is confirmed deleted. Moving folders, renaming files, tagging and SKU linking do not change usage. Replacement temporarily requires capacity for both versions if the old version is retained; never destroy approved/published references to free space automatically.
- Reserve declared upload size plus bounded derivative budget before issuing a URL. Outstanding reservations reduce available capacity. Quarantine/staging, orphan objects, physical duplicates during promotion and backups are tracked separately in global operational accounting; avoid counting the same bytes twice within one category. Payment slip storage is excluded from customer media quota and tracked as platform overhead separately.
- `limit = active plan base + sum(active storage grants)`; `available = max(0, limit - used - reserved)`; `overLimit = used > limit`; report reserved separately. Use BIGINT in PostgreSQL and safe integer/BigInt arithmetic in server code; serialize byte counts safely as decimal strings where needed.
- Downgrade or grant expiry never resets usage. Do not round up individual files for quota accounting. Provider billing units and billable time are tracked separately from application quota.

## 5. Data model (adapt existing entities)
| Entity | Required fields / invariant |
|---|---|
| StorageAccount | billingOwnerId unique, usedBytes, reservedBytes, policyVersion, updatedAt; nonnegative counters |
| StorageGrant | ownerId, productId, bytes, startsAt, expiresAt, paymentOrderId unique per grant line, status |
| MediaObject / existing MediaVersion | id, brandId, billingOwnerId, immutable objectKey unique, sizeBytes, checksum, kind, state, createdAt |
| UploadSession | id, actorId, brandId, billingOwnerId, expectedBytes, reservedBytes, stagingKey unique, expiresAt, state, idempotencyKey |
| StorageLedger | ownerId, eventType, deltaUsed, deltaReserved, object/session ref, unique operationKey, timestamp |
| GlobalStorageControl | singleton per environment or shared account coordinator, capBytes, physicalEstimateBytes, pendingExposureBytes, mode, updatedAt |

Plan entitlement service is authoritative; do not let editable client metadata or stale cached plan grant extra capacity. Foreign keys and brand-scoped checks prevent cross-account file attachment. Ledger/counters and state transitions are committed atomically in DB. Use durable outbox jobs for external B2 operations; B2 and PostgreSQL cannot share a transaction.

## 6. Upload and concurrency protocol
1. Authenticate through existing BFF; authorize brand/folder upload, resolve owner, check plan, file limits, rate limits, and global control.
2. Within a short DB transaction acquire locks in consistent order (global control then storage account then upload/session where necessary). Re-read current entitlements and counters, reserve requested bytes plus derivative allowance, create unique session and ledger entry. Reject if owner or global cap would be exceeded. Duplicate idempotency key returns original compatible session; mismatched payload is rejected.
3. After commit issue short-lived signed PUT to a unique quarantine key, not the final key. On signing failure cancel/clean safely. Browser uploads directly to B2. Never expose access keys or trust client-reported upload completion.
4. Verification worker validates actual object length, type, image dimensions and decoded limits, then promotes to immutable final object and creates derivatives under bounded resources. Verify actual bytes; reject oversized/mismatched files. Do not publish unverified media.
5. In a new transaction recheck permission, active entitlement, actual bytes and global budget, settle reserved to used exactly once, create media references and mark ready. If checks fail, retain cleanup state, do not expose the asset. Schedule staging deletion. Account for temporary physical copies in global exposure.
6. Failed/cancelled/expired uploads: stop issuing URLs; clean objects, release reservation once safe. An outstanding presigned URL may still write until expiry; keep global exposure tracked until expiry plus cleanup grace and successful reconciliation. Never free the same reservation twice. Retry jobs idempotently and recover crashes between storage write and DB commit.

Keep existing B2 defaults: 10 MB/image, 5-minute upload URL, 15-minute session, bounded concurrent uploads, configurable rate limits. A presigned PUT is not inherently one-time and declared size is not inherently a hard upload cap. Use conditional creation where verified supported, short expiries, cleanup and monitoring. If a strict ingress byte cap is required, use a bounded authenticated streaming gateway/Worker after validating its limits; do not claim quota alone prevents all provider charges.

## 7. Global capacity and cost control
B2 free storage allowance is shared across applicable buckets; download and operation limits also apply. Verify the actual account caps and pricing before rollout. The application cap is not a billing guarantee.

Initial beta application guard: alert at 7 GB, urgent alert at 8.5 GB, pause new upload initiation at 9 GB unless operator explicitly approves paid expansion. Use conservative global accounting across actual media, staging, retained versions, derivatives, orphans, other account buckets and outstanding peak exposure. Account for physical copies during promotion. Reconcile against provider metrics/inventory; if metrics stale or accounting unknown, pause new uploads rather than assume capacity. A Studio 20 GB entitlement does not override beta global cap: before charging customers, either authorize paid capacity or explicitly disclose beta restrictions; do not sell capacity that cannot be delivered.

Modes: `beta_free_guard`, `paid_capacity` (explicit configurable operational cap), `uploads_paused`. Existing reads/downloads/deletes and cleanup remain enabled in all application modes, subject to provider caps and availability. Admin can pause uploads and change cap with audit log, reason and confirmation. No automatic deletion to reduce cost. Alerts deduplicated with hysteresis and include current usage, reservations, orphan bytes, request counts and estimated spend. Monitor billing alerts separately; neither dashboard alert nor application cap guarantees zero charges.


## 8. Deletion, downgrade, migration
- On downgrade/expiry recalculate entitlement immediately. Over-limit accounts retain authorized read/download/delete and existing references, subject to existing brand/role restrictions; block new uploads and storage-growing mutations until capacity available. Do not revoke unrelated content editing solely due to storage quota. Show how much must be freed or added.
- Deletion: check permission and references; refuse destructive removal of versions still required by content, reviews or pending publishing. Soft deletion does not reclaim capacity until purge. Durable delete job confirms object removal before decrementing used bytes; missing object after retry must be reconciled safely. Provide clear trash retention and reclaim estimate.
- Migration: inventory local/B2 files, verify ownership and actual bytes, backfill counters and ledger, preserve existing references. Grandfather existing over-limit users in read/download/delete mode; notify before enforcement. Do not delete local originals until verified migration and backup/rollback gates pass. No double charge during migration copies; global physical overhead tracked separately.
- Account erasure follows legal retention exceptions and backup policy. Update public privacy/storage/terms with actual policy and provider. Never promise indefinite free file retention.

## 9. API and UX contracts
Adapt existing routes, no duplicate APIs if already available:
- `GET /api/account/storage`: owner aggregate used/reserved/limit/available/overLimit, active plan, grants, expiry, per-brand bytes, upload availability.
- `GET /api/brands/:brandId/storage-usage`: brand usage and authorized quota status; collaborators see necessary upload availability, not other brands or billing details unless authorized.
- Existing upload initiate/complete endpoints enforce shared quota service; response codes `QUOTA_EXCEEDED`, `GLOBAL_STORAGE_LIMIT`, `UPLOADS_PAUSED`, `UPLOAD_EXPIRED`, `FORBIDDEN`, `STORAGE_UNAVAILABLE`, `SIZE_MISMATCH`. Return actionable messages; never leak raw B2 errors, other tenant data or keys.
- Account Settings > Storage: used/limit bar, reserved and remaining space, brand breakdown, trash usage, current plan/add-ons, expiry warning, manage files and upgrade/add-on CTA (only if supported).
- Media Library / Content Editor / My Tasks use same upload component and backend. Show quota preflight, progress, per-file failure and retry. Near-quota warning at 80%, critical at 95%, exceeded at 100% (proposed configurable). Distinguish personal quota exhausted from platform-wide beta pause. Thai/English labels, mobile and keyboard accessible. Never present simulated data as live.

## 10. Configuration example (backend only)
```env
MEDIA_QUOTA_SOLO_BYTES=100000000
MEDIA_QUOTA_TEAM_BYTES=5000000000
MEDIA_QUOTA_STUDIO_BYTES=20000000000
MEDIA_GLOBAL_BUDGET_BYTES=9000000000
MEDIA_GLOBAL_WARN_BYTES=7000000000
MEDIA_GLOBAL_CRITICAL_BYTES=8500000000
MEDIA_GLOBAL_MODE=beta_free_guard
MEDIA_STORAGE_ADDONS_ENABLED=false
MEDIA_MAX_IMAGE_BYTES=10000000
```
Validate at startup; use existing dynamic entitlement config if available instead of creating dual sources of truth. Never store secrets in repository. Separate staging and production. Any shared Backblaze billing account needs coordinated global accounting across environments.

## 11. Reconciliation and observability
Scheduled reconciliation (proposed daily plus targeted recovery): compare ledger and counters, active sessions, object inventory and provider usage. Paginate/throttle to control requests. Identify missing objects, orphans, stale reservations and drift; quarantine discrepancies and repair via audited idempotent adjustments, never blind overwrite counters during active uploads. Report last reconciliation time, queue lag, estimated spend, physical and reserved bytes, per-plan usage, failed uploads and alert history. Test restore and runbooks before launch.

## 12. Acceptance and release tests
| Test | Expected outcome |
|---|---|
| Solo uses 99 MB, requests 2 MB | Reject (including derivatives) |
| Team uses 3.2 GB across three brands | Remaining 1.8 GB before reservations |
| Two uploads compete for last capacity | Only allowed reservations commit |
| Invited graphic uploads | Charge brand owner, not uploader |
| Reference one file in three platform posts | No additional bytes |
| Add brand to Solo/Team | No storage increase |
| Studio adds many brands | Shared 20 GB limit remains |
| Duplicate payment callback | One storage grant per purchased line |
| Grant expires or downgrade exceeds limit | Keep files; block storage growth |
| Duplicate complete/worker retry | One settlement |
| Expired URL with late upload / crash | No ready asset; cleanup and accounting recover |
| Wrong file size or malicious oversized PUT | Reject and clean; record exposure |
| Trash/restore/purge | Charge until physical purge; no double decrement |
| Global limit reached | New upload initiation blocked; download access remains enabled, subject to provider caps |
| Cross-brand access or revoked membership | Denied; no quota leakage |
| Existing local media migration | Verified files and correct counters; no data loss |
| Provider outage or stale usage | Safe failure; no fallback to VPS |

Release gate: automated unit/integration/concurrency tests, real isolated B2 staging tests, migration dry run, backup restore, verified pricing and legal changes, admin alerts and global control, paid capacity approved before commercial quotas are offered. Feature flag off until ready.

## 13. Coding agent instructions
Read this document alongside this document, `pricing.md`, and current team/media implementations. Treat this document as the latest quota policy, not a replacement for secure storage architecture. Inspect repository and report conflicts before editing. Implement shared quota service, entitlement config, ledger and reconciliation first; then UI and global controls. Reuse existing migrations, payment idempotency, permissions and CI. Keep branch independently reviewable; avoid unrelated media/SKU redesign. Report schema changes, configuration, tests, migration/rollback and unresolved decisions. Do not deploy, purchase B2 capacity or modify live billing without explicit approval.

Open decisions: paid global cap and budget, storage add-on launch, grandfathering notice period, precise trash retention, account ownership transfer policy, actual repository schema and current provider usage. No live source-code or B2 account test has been performed for this specification.
