# Plannity — CampBoard Campaign-led Acquisition & Ownership Transfer

Version: 1.0 | Status: Implementation proposal | Date: 2026-12-16

## 0. Instructions for coding agent

Inspect the repository before implementation: existing campaign/application entities, authentication, brand membership and tenancy, super-admin RBAC, media storage, notifications, analytics, payment/workflow relations, routes and test conventions. Reuse existing services, UI components and state machines. The names and endpoints below are logical contracts, not assertions about the current stack. Document mapping to existing code and any migration conflicts before changing schemas. Do not replace working CampBoard functionality or introduce a parallel campaign model. Implement backward-compatible migrations and feature flags. Never use production personal data in fixtures.

## 1. Product objective and hard constraints

Acquire Creators through real campaigns and convert external Agencies into self-service customers through campaign review and ownership transfer. A campaign is created using the existing brand-side CampBoard by Plannity Agent (recommended for neutral sourcing) or Upstify. **Super Admin must not have a new campaign creation/editing module.** Its new capability is authorized ownership transfer, transfer history and operational oversight only; existing moderation remains unchanged.

- Obtain permission from the actual Agency before republishing or accepting applications; record source, approval, hiring party, payment responsibility and expected selection result date.
- Creators can view a public campaign, register/sign in and apply without visiting a dashboard or generic role-selection screen.
- Agency can review applicants via a secure external link without creating a workspace first.
- Agency can mark overlap with its existing manual recruitment, review applicants and return results; export is optional, not the primary workflow.
- Super Admin can transfer the existing campaign to an authorized brand of the real Agency after acceptance, preserving IDs, applicants, status, history and URL.
- No payment/escrow redesign, scraping, automatic social-data collection, AI matching or new Super Admin campaign creation in this release.

## 2. Actors and permissions

| Actor | Allowed scope |
|---|---|
| Anonymous visitor | Read published public-safe campaign fields only |
| Creator | Apply, edit own draft/profile, view own applications, withdraw when allowed |
| Source brand owner/authorized staff | Existing campaign creation and management; issue/revoke scoped review invitations; record sourcing approval |
| External Agency reviewer | Verified, time-limited access to one campaign's applicant review; permitted status changes only |
| Destination brand owner | Accept transfer proposal for their own brand; manage campaign after completion |
| Super Admin with `campaign.transfer` | Preview, initiate, execute authorized transfer; view audit; no new campaign CRUD |
| Analytics admin | Aggregated metrics; no unnecessary personal data access |

Authorize every API server-side. A logged-in user may hold multiple brand/creator roles; adding Creator capability must not overwrite existing roles. Reviewer access never grants membership, payments, brand settings or other campaigns.

## 3. End-to-end journey

```mermaid
flowchart TD
 A[Find real campaign and obtain permission] --> B[Create in existing brand CampBoard]
 B --> C[Publish public campaign link]
 C --> D[Creator opens link]
 D --> E[Quick register or sign in and apply]
 E --> F[Application stored in original campaign]
 F --> G[Verified Agency review link]
 G --> H[Screen and return selection results]
 H --> I{Agency wants ownership?}
 I -->|No| J[Continue review under source brand]
 I -->|Yes| K[Agency registers and creates or selects brand]
 K --> L[Destination owner accepts proposal]
 L --> M[Super Admin executes atomic transfer]
 M --> N[Agency manages same campaign]
```

Business pilot: agree on qualification criteria, number of applicants sought, closing date and result-update deadline. Do not promise selection or payment by Plannity. Agency may continue its existing recruitment channels. If permission or participation in result updates cannot be obtained, do not collect applications on its behalf; an authorized external listing linking to the original form is a separate future option.

## 4. Module A — Public Campaign Link (P0)

Proposed route `/campaign/:slug` (adapt to existing routing). Stable unique slug independent of brand; transfer must not change it. Share URL includes optional UTM/referral parameters, never applicant PII.

### Public UI
- Mobile-first, accessible, fast on Facebook/LINE in-app browsers.
- Campaign title, image, actual hiring party, publisher, platform, deliverables, category, requirements, compensation type/range/currency, quantity, location if relevant, deadline, expected result date, payment responsibility and application terms.
- Explicit label for externally sourced campaigns: `Recruitment supported by Plannity Agent` or relevant source brand; do not imply the publisher is employer if different.
- Sticky Apply CTA; copy/share link; existing applicant sees View application rather than duplicate form.
- Draft/unpublished/private campaigns inaccessible anonymously; closed campaigns show closed state and no apply CTA; revoked campaigns expose no private data. Server validates status and time on submit regardless of UI.
- Open Graph metadata uses only approved public information. No applicant counts unless existing policy explicitly permits. Never show reviewer link, contact secrets or private brief attachments.

### Source brand management extension
Add sourcing metadata to existing creation/edit form (or reuse existing fields): source URL, actual Agency identifier/name, permission evidence reference (private), confirmed-by/at, external payment party, review deadline and permitted disclosures. Restrict sourced publishing to authorized staff and enforce confirmed permission before publish. Never publish internal permission evidence. No automatic copying from social groups.

## 5. Module B — Quick Register & Apply (P0)

Proposed route `/campaign/:slug/apply`. Goal: first application within 60 seconds for typical users, returning application within 5 seconds when no additional fields are required; validate via pilot, not a guaranteed SLA.

1. Guest opens apply form; show only campaign-required fields and clear notice of who receives data.
2. Authenticate with existing Google OAuth or email OTP/passwordless fallback if supported; preserve campaign and safe draft through auth redirects. Use signed state/PKCE where relevant, allowlisted return paths and short-lived server-side draft or safe session storage. Do not place contact data in URL.
3. Existing user signs in to same account; no forced second account; verified identity required. New account accepts terms and creates minimal Creator profile atomically with application where feasible. If external auth is separate, safely resume incomplete onboarding without duplicate application.
4. Prefill verified existing profile; user confirms channel and relevant answers. Do not silently overwrite existing profile or enable public directory visibility.
5. Submit once, show receipt, next expected update, My Applications and related open campaigns. No mandatory generic onboarding or verification not required for this stage.

### Minimum fields
Display name, verified account contact, selected social platform and channel URL/handle, follower count if required, preferred contact if needed, campaign-specific screening answers and rate if required. Category, portfolio, engagement, full verification and bank details deferred unless truly necessary for the specific job. Distinguish self-reported metrics from verified data. Support configurable required questions via existing campaign schema, no new form builder unless needed.

Privacy notice names actual recipient and purpose; record notice version and required acknowledgment/legal basis as appropriate. Optional marketing and public directory visibility separate, off by default. No unrelated sharing with Upstify or other brands.

### Validation and integrity
- Normalize supported social URLs/handles; allow HTTPS safe URLs only, no arbitrary server fetching. Followers integer >=0, rate nonnegative, answers length-limited and sanitized.
- Unique active application per `(campaign_id, creator_user_id)`; reuse existing uniqueness policy, define reapply behavior for withdrawn applications. Use DB unique constraint plus idempotency key; concurrent requests must not duplicate.
- Same social account across users: flag potential duplicate for human review, never merge accounts automatically. Do not expose other applicants to Creator.
- Rate-limit authentication and apply; abuse protection proportional to risk; CSRF/session checks. Return meaningful errors for closed campaign, missing fields, duplicate, expired session; preserve draft on retry.

## 6. Module C — Agency Review Portal (P0)

Called Agency Public CampBoard Link in product discussions, but **not actually public** because it contains applicant data. Proposed route `/campaign/review/:token` or invite exchange route. Existing source-brand authorized staff issues invitation scoped to one campaign and named reviewer email. No workspace signup needed.

### Security contract
- Cryptographically random >=256-bit invitation secret, stored hashed; expiration configurable (default 7 days for invite), single-use exchange into short-lived scoped session; email OTP or equivalent verification bound to intended reviewer; support fresh invitation and revoke.
- Never put raw token in analytics, audit payloads, logs or referrer. Exchange token then redirect to clean URL; `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, no third-party trackers; noindex. Token alone never grants applicant access.
- Verify campaign, reviewer identity, grant scopes and revocation on every request. Revocation and transfer invalidate old sessions and grants. Rate-limit and audit review access and exports.
- Minimize contact visibility (mask until needed and permitted); reviewer sees only application data authorized for that actual hiring party, no full private Creator account.

### Reviewer UI
Campaign summary, deadline, applicant count, qualified count, overlap count, filters by channel/requirements/status, paginated applicant cards/table, public social link, campaign-specific answers and self-reported metrics. Show required criteria pass/fail/unknown without making hiring decisions. Add internal review note, mark overlap, shortlist, reject, confirm selected if reviewer scope allows. Batch actions with preview and explicit confirmation; optional export with permission and audit. Claim CTA: sign in/register and select/create own brand to request ownership; no auto transfer.

### State semantics
Reuse existing application lifecycle. Map logical states to existing enums:
- `submitted` -> `under_review` -> `shortlisted` -> `selected` or `rejected`.
- `withdrawn` per existing policy; `result_unconfirmed` when deadline passes without confirmed outcome (can later resolve).
- `selected` means selection, not confirmed paid work; actual hiring tracked separately using existing workflow/confirmation.
- `external_overlap` is independent boolean/status with reviewer and timestamp; never automatically reject or delete duplicate application. Agency can confirm outcome for overlapping applicant. No notification of confidential internal notes.
- Every change records actor, old/new state, timestamp and version. Use optimistic concurrency (409 on stale edit). Terminal reversal requires authorized correction and audit.

### Optional P1 import
CSV/XLSX import into a staging area with preview and explicit mapping, only with lawful authorization. Normalize platform + canonical handle/account ID; exact verified match can flag overlap, uncertain matches require manual review. Names alone never match. Imported entries are campaign-scoped external applicants, not Plannity accounts; do not expose or invite without authorization. Preserve source and provenance. For P0 manual overlap flag is sufficient to test the workflow. Do not count unreviewed records as proven unique acquisitions.

## 7. Module D — Ownership Transfer (P0)

Super Admin page `/super-admin/campboard/transfers` only: search existing campaigns by ID/source brand, select destination, preview dependencies, initiate/execute transfer, view history. No Create Campaign action or duplicate campaign editor.

### Transfer policy
- Eligible campaigns originate from explicitly authorized sourcing brands (configurable IDs, initially Plannity Agent and optionally Upstify), not name matching. Destination brand active, different, legitimate recipient for the campaign, verified owner/admin accepts proposal. Require recorded authorization from source brand and actual Agency; Super Admin privilege alone is insufficient.
- P0 block transfers with unresolved financial obligations, escrow, invoices, pending payout or downstream contracts/assets whose tenant reassignment is not supported. Agent must inventory existing relations and define explicit handling; never move money or legal responsibility implicitly. Closed campaigns may transfer only if existing workflow and retention permit; default P0 restrict to recruitment-stage campaigns.
- Destination owner preview shows campaign, applicant counts, responsibility and data handling terms; no applicant PII until authorized. Acceptance binds exact campaign, source, destination, version and expiry. Any changed destination or material scope invalidates acceptance.

### Atomic transfer service
1. Validate actor and proposal, consent/notice scope, source/destination, version and eligibility; run dry-run dependency inventory.
2. Lock campaign and transfer record within transaction; serialize against applications/reviewer writes or use a documented equivalent isolation strategy. Recheck eligibility and proposal version under lock.
3. Change canonical owner brand relation in-place; update only dependent tenant-scoped records that must follow campaign using explicit mapping. Preserve IDs, original creator/publisher attribution, applications, state history, briefs, attachments, conversations if supported, timestamps, analytics attribution and stable slug. Do not transfer unrelated brand records, credentials, payment methods, or creator accounts.
4. Revoke old reviewer grants and source-brand access; destination brand's existing RBAC becomes authoritative. Update media ACL references, search indexes/cache via secure invalidation strategy; avoid old tenant cached access. Access checks must be correct immediately on commit, including media downloads.
5. Record immutable audit event and transfer snapshot of ownership/dependency metadata (no unnecessary PII); insert outbox messages in same transaction for notifications, index invalidation and analytics.
6. Commit; return same campaign ID and new owner. On error rollback all DB changes. Idempotency key and unique completion record prevent double transfer. Outbox retries must be idempotent; external side effect failures cannot grant stale access.

| Object | Transfer rule |
|---|---|
| Campaign ID / slug | unchanged |
| Owner brand | destination |
| Original publisher/source | preserved |
| Applicant IDs/status/history | unchanged |
| Campaign-related media | reauthorize, preserve references |
| Review tokens/sessions | revoke; issue new if requested |
| Source staff | lose campaign access unless independently authorized |
| Creator | retains own application access |
| Analytics | historical attribution unchanged; record ownership change |
| Financial/legal records | block if unsafe; no silent reassignment |

Transfer states: `proposed`, `accepted`, `completed`, `declined`, `expired`, `cancelled`, `failed` (failure audit without partial ownership change). Optional later claim workflow may create proposal request, not execute. No blind undo; correction requires new authorized transfer and full revalidation; if irreversible dependency exists, escalate for manual resolution.

## 8. Data model (logical, map to existing models)

| Entity | Fields / constraints |
|---|---|
| Campaign | existing ID, ownerBrandId, stableSlug unique, originalPublisherBrandId, source metadata FK, published/closing/result dates, version |
| CampaignSource | campaignId unique, sourceUrl, hiringPartyRef/name, payer, permissionStatus, permissionEvidenceRef private, approvedAt/by, reviewCommitmentAt |
| Application | existing ID, campaignId, creatorUserId, selectedSocialAccountId, answers snapshot, contact visibility, status, externalOverlap, noticeVersion, version, timestamps; unique active campaign/user |
| ReviewGrant | campaignId, recipientEmail normalized, tokenHash unique, scopes, expiresAt, redeemedAt, revokedAt, issuedBy |
| ReviewSession | grantId, verified identity, expiry/revocation, session secret hash if applicable |
| ApplicationReviewEvent | applicationId, campaignId, actorType/ref, before/after state, overlap, internal note reference, createdAt |
| TransferProposal | campaignId, sourceBrandId, destinationBrandId, requestedBy, acceptedBy/At, authorizationRef, status, expiry, campaignVersion, idempotencyKey |
| TransferAudit | proposalId, campaignId, from/to brand, actor, dependency counts, timestamp, outcome, reason |
| Outbox | eventId unique, type, aggregateId, minimal payload, delivery state, retry count |

Indexes: public slug, campaign status+closing date, campaign applications status/createdAt, creator applications, review expiry/revocation, transfer campaign/status and destination, outbox delivery. Use existing tenancy conventions; do not add duplicate fields where relations already support them. Migrate old campaigns to stable slug only as needed; public visibility defaults to existing policy/private, never bulk publish. Backfill original owner attribution deterministically where known, otherwise mark unknown.

## 9. Proposed API contracts

All mutation endpoints require authorization, validated schemas, idempotency where appropriate and audit. Use existing REST/GraphQL conventions. Error response includes stable code and safe user message; no cross-tenant existence leak.

| Method | Path (illustrative) | Actor / result |
|---|---|---|
| GET | /public/campaigns/:slug | public-safe details |
| POST | /campaigns/:id/applications | verified Creator; create or return existing receipt |
| GET | /me/applications | Creator's own paginated history |
| POST | /campaigns/:id/review-invitations | authorized source/owner staff; issue invitation |
| POST | /review/exchange | token + verified email flow; scoped session |
| GET | /review/applicants | scoped reviewer; filtered paginated applicants |
| PATCH | /review/applicants/:id | scoped reviewer; status/overlap/note, expectedVersion |
| POST | /campaigns/:id/review-invitations/:grantId/revoke | authorized owner staff |
| POST | /admin/campaign-transfers/preview | super admin; dependency/eligibility report |
| POST | /admin/campaign-transfers | super admin; proposal |
| POST | /campaign-transfers/:id/accept | destination owner; exact proposal acceptance |
| POST | /admin/campaign-transfers/:id/execute | super admin; idempotent execution |
| GET | /admin/campaign-transfers | super admin; history and status |

Example logical apply body: `{"socialAccountId":"...","answers":{},"noticeVersion":"v1","expectedCampaignVersion":3}`. New social account can be resolved through existing profile service. Never trust client-supplied user/brand ID as authority. Transfer execute body: `{"expectedVersion":3,"idempotencyKey":"..."}`; resolve destination exclusively from accepted proposal. Return 401/403/404/409/410/422/429 as appropriate to existing conventions.

## 10. Notifications and outcome resolution

Reuse notification module; if not ready, durable outbox + in-app status is minimum and email only if existing delivery service available. Notify Creator on receipt, confirmed shortlist/selection/rejection as appropriate, material job updates and result overdue; avoid exposing internal review notes or overlap flags. Remind Agency before/after agreed result date with bounded frequency. If no answer, show `ยังไม่ได้รับผลจากผู้ว่าจ้าง` and allow later correction; never fabricate rejection. Super Admin/source staff can monitor overdue campaigns via existing operational tools. Transfer notifies authorized source/destination and informs applicants of owner/data-recipient change when applicable; if recipient scope changes beyond original notice, block until appropriate authorization and notice requirements are met. Notification failure must not undo application or transfer.

## 11. Analytics integration

Reuse previously planned first-party activity tracker. Server-authoritative events for successful mutations, client events for navigation only. Deduplicate via event ID. No tokens, contacts, free-text answers or sensitive content in event properties.

| Event | Suggested safe properties |
|---|---|
| campaign_public_viewed | campaignId, source channel, UTM allowlist |
| campaign_apply_started | campaignId, anonymous session ID |
| quick_auth_completed | campaignId, auth method, new/existing user |
| campaign_application_submitted | campaignId, applicationId, newCreator flag |
| agency_review_opened | campaignId, grantId |
| agency_applicant_reviewed | campaignId, applicationId, outcome |
| applicant_overlap_marked | campaignId, applicationId |
| application_result_resolved | campaignId, result type |
| campaign_transfer_proposed/accepted/completed/failed | campaignId, proposalId, from/to brand IDs, safe reason code |
| agency_repeat_campaign_published | brandId, campaignId |

Metrics: public view -> apply start -> submitted funnel (unique sessions/users with explicit attribution rules); first-apply duration; unique newly registered Creators; qualified rate = qualified / assessed; verified incremental applicants = reviewed and confirmed non-overlap (unknown separately); Agency review rate; status resolution rate by deadline; repeat applications; accepted/completed transfers; repeat agency campaigns; confirmed hires separately from shortlisted/selected. Track cohorts and sample size; do not label all applications hires or all submitted users new. Observe 3–5 pilot campaigns before expansion. Set targets after baseline.

## 12. Delivery plan and branch boundaries

- Branch A `feature/campboard-public-quick-apply`: source metadata, public visibility/slug, public page, quick auth/apply, creator receipt/history and shared event contracts.
- Branch B `feature/campboard-agency-review`: invite/session, applicant review, overlap/status, notifications, claim entry point. Depends on application and event contracts from A; P1 import separate.
- Branch C `feature/campboard-ownership-transfer`: proposal/acceptance/transaction, Super Admin transfer UI and history, permission invalidation. Depends on A/B stable IDs, grant revocation and state services.
- Merge shared schema/contracts first or rebase sequentially A -> B -> C; do not independently duplicate migrations. Feature flags `campboard_public_apply`, `campboard_external_review`, `campboard_transfer`. Deploy migrations before enabling flags; test old private campaign flows. Turn flags off to halt new operations; do not revert ownership by schema rollback. Maintain old routes and IDs.

## 13. Acceptance criteria and tests

| ID | Given / When / Then |
|---|---|
| A01 | Published authorized campaign -> anonymous opens slug -> safe details only, mobile CTA works |
| A02 | Private/draft/expired/closed campaign -> direct API apply -> rejected according to policy |
| A03 | New Creator completes auth -> returns to same campaign, minimal profile and one application, receipt displayed |
| A04 | Existing brand user applies -> existing account and membership unchanged, Creator capability added only as authorized |
| A05 | Retry/double-click/concurrent apply -> one application, consistent receipt |
| A06 | In-app browser OAuth unavailable -> supported fallback preserves context |
| B01 | Wrong email, expired/revoked token or direct ID guessing -> no PII or access |
| B02 | Verified reviewer -> only invited campaign applicants and scoped operations |
| B03 | Mark overlap -> independent flag, no rejection or automatic merge |
| B04 | Reviewer confirms result -> own Creator sees result, one notification; internal notes hidden |
| B05 | Deadline passes without response -> unconfirmed, not fabricated rejection |
| B06 | Concurrent review update -> stale request rejected; audit retains confirmed change |
| C01 | Unauthorized admin/source/destination or missing acceptance -> transfer rejected |
| C02 | Valid accepted proposal -> same campaign slug/ID/application IDs/statuses, new owner access |
| C03 | Old owner/reviewer uses cached link/session/media -> denied immediately after transfer |
| C04 | Inject failure mid-transaction -> original ownership intact, no partial reassignment |
| C05 | Concurrent transfer/apply/review -> no lost applications/statuses or unauthorized writes |
| C06 | Retry completed transfer -> same result, one audit/outbox set |
| C07 | Unsupported financial/legal relation -> blocked with safe reason |
| C08 | Destination acceptance expired or changed campaign version -> reapproval required |
| C09 | Super Admin UI has no new create/edit campaign module |
| D01 | Analytics counts submitted vs new users vs hires correctly; secrets absent |
| D02 | Old existing private CampBoard functionality and brand RBAC regressions pass |

Test unit normalization/state transitions; integration database constraints, auth, token lifecycle, ownership transaction and outbox; E2E mobile guest apply, agency review, destination acceptance, transfer; security IDOR, CSRF, XSS, token leakage, rate limiting, media access and tenant cache isolation; accessibility keyboard, focus, error feedback. Add privacy retention/deletion tests following existing policy. Load test public read/apply and paginated review using synthetic data.

## 14. Definition of done / pilot operations

- Repository mapping, schema migration notes, API docs, permission matrix, state diagram, test results and feature flag rollout documented.
- Existing CampBoard used by Plannity Agent/Upstify; no Super Admin duplicate campaign CRUD.
- Sourcing permission and actual hiring party shown correctly; real pilot Agency agrees to review outcomes.
- Support runbook: issue/revoke link, handle duplicate, follow up overdue, transfer preview/accept/execute, investigate failed transaction, privacy incident response.
- Pilot measure qualified incremental applicants, review completion, creator outcome resolution and Agency repeat use. Do not scale sourcing if Agencies routinely fail to respond or creator experience deteriorates.

## 15. Explicit assumptions / open implementation decisions

Current source code and database were not inspected for this spec. Existing auth providers, application states, notification delivery, media ownership, financial dependencies and exact route structure must be verified by coding agent. Defaults (7-day invite, recruitment-stage transfer, email verification, overlap manual first, three branches) are proposed implementation choices, not confirmed current behavior. Existing stricter security/privacy controls take precedence. Payment/escrow changes, scraping, automatic social metrics, full applicant import and automated claim/transfer are outside P0. Legal/privacy obligations and permission language must be validated for actual data handling before release.
