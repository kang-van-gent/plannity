# Plannity — Storage Allocation & Quota Policy
Version 1.1 | Branch: `feature/storage-quota` | Status: implementation proposal approved in principle

## 1. Purpose and precedence
Implement virtual storage quotas on top of the shared private Cloudflare R2 Standard storage foundation. This document supersedes the 1/10/30 GB plan quotas in `plannity-context-cloudflare-r2.md` and the earlier 500 MB/brand proposal in the legal draft. All other R2 security, validation, migration and access requirements remain applicable. Update pricing, entitlement configuration, UI and legal copy together before public enforcement. Inspect the actual Nuxt/Strapi/PostgreSQL repository first; do not create a second competing quota service.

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
One shared private media storage pool per environment. R2's free tier is account-wide usage, not a bucket per user, not preallocated capacity, and not a hard spending limit. A quota is a maximum entitlement, not reserved physical space. Do not divide the 10 GB free tier equally among registered users. Do not create a bucket for each brand or member.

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

Plan entitlement service is authoritative; do not let editable client metadata or stale cached plan grant extra capacity. Foreign keys and brand-scoped checks prevent cross-account file attachment. Ledger/counters and state transitions are committed atomically in DB. Use durable outbox jobs for external R2 operations; R2 and PostgreSQL cannot share a transaction.

## 6. Upload and concurrency protocol
1. Authenticate through existing BFF; authorize brand/folder upload, resolve owner, check plan, file limits, rate limits, and global control.
2. Within a short DB transaction acquire locks in consistent order (global control then storage account then upload/session where necessary). Re-read current entitlements and counters, reserve requested bytes plus derivative allowance, create unique session and ledger entry. Reject if owner or global cap would be exceeded. Duplicate idempotency key returns original compatible session; mismatched payload is rejected.
3. After commit issue short-lived signed PUT to a unique quarantine key, not the final key. On signing failure cancel/clean safely. Browser uploads directly to R2. Never expose access keys or trust client-reported upload completion.
4. Verification worker validates actual object length, type, image dimensions and decoded limits, then promotes to immutable final object and creates derivatives under bounded resources. Verify actual bytes; reject oversized/mismatched files. Do not publish unverified media.
5. In a new transaction recheck permission, active entitlement, actual bytes and global budget, settle reserved to used exactly once, create media references and mark ready. If checks fail, retain cleanup state, do not expose the asset. Schedule staging deletion. Account for temporary physical copies in global exposure.
6. Failed/cancelled/expired uploads: stop issuing URLs; clean objects, release reservation once safe. An outstanding presigned URL may still write until expiry; keep global exposure tracked until expiry plus cleanup grace and successful reconciliation. Never free the same reservation twice. Retry jobs idempotently and recover crashes between storage write and DB commit.

Keep existing R2 defaults: 10 MB/image, 5-minute upload URL, 15-minute session, bounded concurrent uploads, configurable rate limits. A presigned PUT is not inherently one-time and declared size is not inherently a hard upload cap. Use conditional creation where verified supported, short expiries, cleanup and monitoring. If a strict ingress byte cap is required, use a bounded authenticated streaming gateway/Worker after validating its limits; do not claim quota alone prevents all provider charges.

## 7. Global capacity and cost control
Cloudflare Standard assumptions from prior design: 10 GB-month included, $0.015/GB-month beyond, Class A/B requests separately metered, no R2 egress fee. Reconfirm official pricing and account setup before rollout. Free allowance is shared across applicable buckets; current physical bytes are not identical to monthly billable GB-month. No automatic hard cap at Cloudflare free tier.

Initial beta application guard: alert at 7 GB, urgent alert at 9 GB, pause new upload initiation at 10 GB unless operator explicitly approves paid expansion. Use conservative global accounting across actual media, staging, retained versions, derivatives, orphans, other account buckets and outstanding peak exposure. Account for physical copies during promotion. Reconcile against provider metrics/inventory; if metrics stale or accounting unknown, pause new uploads rather than assume capacity. A Studio 20 GB entitlement does not override beta global cap: before charging customers, either authorize paid capacity or explicitly disclose beta restrictions; do not sell capacity that cannot be delivered.

Modes: `beta_free_guard`, `paid_capacity` (explicit configurable operational cap), `uploads_paused`. Existing reads/downloads/deletes and cleanup continue in all modes. Admin can pause uploads and change cap with audit log, reason and confirmation. No automatic deletion to reduce cost. Alerts deduplicated with hysteresis and include current usage, reservations, orphan bytes, request counts and estimated spend. Monitor billing alerts separately; neither dashboard alert nor application cap guarantees zero charges.

Illustrative cost only: 100 GB held for a full month less 10 GB free = 90 × $0.015 = $1.35, approximately THB 47.25 at THB 35/USD, excluding requests, taxes, backup and other services. Do not use this fixed exchange rate for invoicing. Paid expansion decisions should include abuse exposure and operations cost, not just storage bytes.

## 8. Deletion, downgrade, migration
- On downgrade/expiry recalculate entitlement immediately. Over-limit accounts retain authorized read/download/delete and existing references, subject to existing brand/role restrictions; block new uploads and storage-growing mutations until capacity available. Do not revoke unrelated content editing solely due to storage quota. Show how much must be freed or added.
- Deletion: check permission and references; refuse destructive removal of versions still required by content, reviews or pending publishing. Soft deletion does not reclaim capacity until purge. Durable delete job confirms object removal before decrementing used bytes; missing object after retry must be reconciled safely. Provide clear trash retention and reclaim estimate.
- Migration: inventory local/R2 files, verify ownership and actual bytes, backfill counters and ledger, preserve existing references. Grandfather existing over-limit users in read/download/delete mode; notify before enforcement. Do not delete local originals until verified migration and backup/rollback gates pass. No double charge during migration copies; global physical overhead tracked separately.
- Account erasure follows legal retention exceptions and backup policy. Update public privacy/storage/terms with actual policy and provider. Never promise indefinite free file retention.

## 9. API and UX contracts
Adapt existing routes, no duplicate APIs if already available:
- `GET /api/account/storage`: owner aggregate used/reserved/limit/available/overLimit, active plan, grants, expiry, per-brand bytes, upload availability.
- `GET /api/brands/:brandId/storage-usage`: brand usage and authorized quota status; collaborators see necessary upload availability, not other brands or billing details unless authorized.
- Existing upload initiate/complete endpoints enforce shared quota service; response codes `QUOTA_EXCEEDED`, `GLOBAL_STORAGE_LIMIT`, `UPLOADS_PAUSED`, `UPLOAD_EXPIRED`, `FORBIDDEN`, `STORAGE_UNAVAILABLE`, `SIZE_MISMATCH`. Return actionable messages; never leak raw R2 errors, other tenant data or keys.
- Account Settings > Storage: used/limit bar, reserved and remaining space, brand breakdown, trash usage, current plan/add-ons, expiry warning, manage files and upgrade/add-on CTA (only if supported).
- Media Library / Content Editor / My Tasks use same upload component and backend. Show quota preflight, progress, per-file failure and retry. Near-quota warning at 80%, critical at 95%, exceeded at 100% (proposed configurable). Distinguish personal quota exhausted from platform-wide beta pause. Thai/English labels, mobile and keyboard accessible. Never present simulated data as live.

## 10. Configuration example (backend only)
```env
MEDIA_QUOTA_SOLO_BYTES=100000000
MEDIA_QUOTA_TEAM_BYTES=5000000000
MEDIA_QUOTA_STUDIO_BYTES=20000000000
MEDIA_GLOBAL_BUDGET_BYTES=10000000000
MEDIA_GLOBAL_WARN_PERCENT=70
MEDIA_GLOBAL_CRITICAL_PERCENT=90
MEDIA_GLOBAL_MODE=beta_free_guard
MEDIA_STORAGE_ADDONS_ENABLED=false
MEDIA_MAX_IMAGE_BYTES=10000000
```
Validate at startup; use existing dynamic entitlement config if available instead of creating dual sources of truth. Never store secrets in repository. Separate staging and production. Any shared Cloudflare billing account needs coordinated global accounting across environments.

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
| Global limit reached | New upload initiation blocked; downloads unaffected |
| Cross-brand access or revoked membership | Denied; no quota leakage |
| Existing local media migration | Verified files and correct counters; no data loss |
| Provider outage or stale usage | Safe failure; no fallback to VPS |

Release gate: automated unit/integration/concurrency tests, real isolated R2 staging tests, migration dry run, backup restore, verified pricing and legal changes, admin alerts and global control, paid capacity approved before commercial quotas are offered. Feature flag off until ready.

## 13. Coding agent instructions
Read this document alongside `plannity-context-cloudflare-r2.md`, `pricing.md`, and current team/media implementations. Treat this document as the latest quota policy, not a replacement for secure storage architecture. Inspect repository and report conflicts before editing. Implement shared quota service, entitlement config, ledger and reconciliation first; then UI and global controls. Reuse existing migrations, payment idempotency, permissions and CI. Keep branch independently reviewable; avoid unrelated media/SKU redesign. Report schema changes, configuration, tests, migration/rollback and unresolved decisions. Do not deploy, purchase R2 capacity or modify live billing without explicit approval.

Open decisions: paid global cap and budget, storage add-on launch, grandfathering notice period, precise trash retention, account ownership transfer policy, actual repository schema and current provider usage. No live source-code or R2 account test has been performed for this specification.
