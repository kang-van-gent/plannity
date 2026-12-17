# Plannity — Creator Discovery v2: External Data, Research & Conversion

**Date:** 2026-12-17 | **Version:** 2.0 | **Status:** proposed implementation and research brief
**Audience:** Coding Agent / Product / Operations | **UI:** Thai-first, mobile-responsive

## 0. Scope, precedence and agent mandate

Read `plannity-campboard-discovery-spec.md` (v1), `plannity-campboard-growth-transfer-spec.md`, `plannity-super-admin-analytics-announcements-spec.md` and `plannity-pricing-billing-spec-v2.md`. This v2 replaces the member-only discovery restriction and the blanket exclusion of *research into* external sources in v1 sections 3, 7–13. It does not remove opt-in for member listings, authorize unrestricted scraping, or replace campaign templates, Quick Apply, campaign review, transfer, billing, existing application state machines or notification contracts. Do not create campaigns in Super Admin; use Plannity Agent/Upstify's ordinary brand workspace. Super Admin is for external data governance and request operations here.

Inspect actual repo, framework, DB, search, profile schema, auth, RBAC, analytics, job scheduler, storage, secrets, provider credentials and feature flags. Mark requirements EXISTS / EXTEND / NEW / BLOCKED. Reuse canonical components/services. Produce a gap analysis before migrations. Names and paths below are logical proposals, not confirmed repository structures. No production imports, paid vendor orders, or provider credentials creation without founder approval. Do not treat this specification as evidence that external data can be licensed or collected.

**Problem:** Creator Discovery currently risks an empty state because few members have opted in. Early feedback from a marketing user highlights industrial/chemical niches, engagement and distinguishing professional influencers from independent/local creators. One interview is directional, not market-wide validation.

**Goal:** Build a useful discovery tool with legitimate, accurate and visibly distinct external references; convert real hiring demand into opt-in creator membership. Success is relevant discovery, confirmed matches and returning brands, not the number of scraped records.

## 1. Product and non-goals

| Priority | Module | Outcome |
|---|---|---|
| P0 | Source research and real PoC | Verified lawful/contractually permitted acquisition options and cost |
| P0 | External reference intake and moderation | Permission-aware records, CSV/manual import, provenance |
| P0 | Unified discovery and filters | Member and approved external results, honest empty states |
| P0 | Request Creator | Brand expresses demand; team can resolve and report outcomes |
| P0 | Admin data operations | Review, suppress, refresh/delete, audit, provider health |
| P1 | Claim profile | Secure verified social ownership, opt-in, deduplication |
| P1 | Approved provider adapters and refresh | Sustainable incremental synchronization |
| Later | Additional licensed sources, ranking experiments | Only after pilot evidence and approval |

No fabricated profiles, synthetic social metrics in production, fake user accounts, private contact harvesting, unsolicited mass messaging, bypassing platform controls, automated price guessing, paid access to applications or new commission model. No guaranteed response or employment. No raw provider payload warehouse by default. No automatic publication of imported data.

## 2. Phase R0 — Research spike (mandatory before connector implementation)

Coding Agent: actively research current official documentation, developer terms, API product-specific policies, commercial use, onward display, data protection, storage/refresh/deletion, derived metrics, aggregation/combination, discovery/directory and resale restrictions. Cite URLs, version/date accessed, exact relevant policy section and decision. If unclear, mark BLOCKED pending written permission or legal review. Public visibility alone is not permission to copy, index or commercialize data. A technically successful request does not equal approved use. Confirm whether the specific product is available in Thailand and to Plannity's account, not merely whether an API exists.

### 2.1 Sources to investigate (hypotheses, not verified availability)

| Candidate | Test question | Official starting point |
|---|---|---|
| YouTube Data API | Can keyword/channel search and channel stats serve the proposed directory under API policies? Can data be stored, ranked, combined, displayed or refreshed? | https://developers.google.com/youtube/v3 ; https://developers.google.com/youtube/terms/developer-policies |
| Instagram / Meta | Can Business Discovery or another approved product discover eligible professional accounts? What permissions, app review, account prerequisites and commercial display restrictions apply? | https://developers.facebook.com/docs/instagram-platform/ ; https://developers.facebook.com/terms/ |
| TikTok | Does an approved commercial discovery product permit this use? Distinguish creator-authorized Display API, TikTok One, and research-only access; do not repurpose academic research access. | https://developers.tiktok.com/ ; https://ads.tiktok.com/business/en-US/tiktok-one |
| Facebook Pages | Can approved Graph API access support relevant public Page discovery and metrics? | https://developers.facebook.com/docs/graph-api/ |
| Licensed data provider | Can vendor supply Thai creator coverage, exact source lineage, redistribution rights, deletion propagation and test access within budget? | Obtain current official product docs and written license |
| Opt-in registration / manual outreach | Can team recruit creators who authorize directory display with accurate self-reported data? | Existing Plannity onboarding, permission-based outreach |
| Creator-supplied CSV / partner data | Does uploader have documented authority for each record and its permitted visibility? | Existing partner agreement / data notice |

Do not use unofficial endpoints, harvested cookies, CAPTCHA bypass, rotating proxies, account farms, reverse-engineered private APIs or access-control workarounds. Browser/manual review may discover public channels for outreach where allowed; storing or displaying their data requires separate approval. Never assume social platform screenshots, avatars, email or bios may be republished. Prefer source links over copied assets, and opt-in over unclear external display rights.

### 2.2 Deliverables from research

Create `docs/research/creator-data-source-matrix.md` with one row per provider/API product: official citations, use-case eligibility, auth/scopes, app review, supported discovery method, country/language coverage, field availability, quota/rate limits, actual price or quote status, cache/storage TTL, deletion requirements, attribution/link requirements, combination/ranking restrictions, opt-in needs, risk, test outcome and GO / CONDITIONAL / NO-GO / NOT TESTED. Record evidence of approval and permitted purposes in the source registry. Do not use a score to override a hard policy restriction.

Create `docs/research/creator-acquisition-poc-report.md`: commands or reproducible script references, sanitized request/response examples where retention allowed, actual API errors, test date, environment, sample size, latency, costs, coverage, match accuracy, limitations, recommendation and unresolved blockers. Separate documented capability from observed result. If credentials missing, document exact required access and use mocks for contract tests only; label live test NOT TESTED, never claim success.

## 3. Phase R1 — Acquisition PoC

Build isolated CLI or sandbox worker on `spike/creator-data-source-research`; no production writes. Use official test credentials in secret manager/environment, not committed tokens. Use allowlisted provider hosts, bounded requests, budgets, timeouts and official SDK/API methods. Default dry-run; require explicit run flag and approved source configuration for live requests. Test opt-in manual/CSV path even if all external API sources fail. Never persist disallowed response data even in PoC logs.

### 3.1 Sample and experiments

- Thai-first search terms: ช่างเชื่อม, งานช่าง, โรงงานอุตสาหกรรม, เกษตรกร, รีวิวเครื่องมือช่าง, วิทยาศาสตร์, รีวิวเครื่องเขียน, คาเฟ่, รีวิวสกินแคร์. English aliases: welding Thailand, industrial tools, agriculture Thailand, stationery review, beauty Thai. Do not assume Thai nationality from language; label only content relevance.
- Target 20–50 permitted records per candidate across at least 3 niches (or smaller if quota/permission requires). Use approved test accounts or consenting creators for persistent records. For sources permitting transient lookup only, evaluate in-memory and retain only allowed aggregate findings.
- Compare keyword search, channel lookup, platform ID lookup, missing/null fields, pagination, localized queries, quota behavior, retry/backoff, expiry and deletion simulation. No exhaustive crawling.
- Check manually a small permitted sample for relevance, correct account identity, duplicate handles, follower accuracy/freshness and misleading classification. Record sample denominator, unknowns, review date and reviewer. Do not invent engagement rate when provider data or formula is unavailable.
- Test same channel via URL variants and multiple imports; test renamed handles and two distinct people with same name. Do not infer that similar profiles across platforms belong to one person.
- Model initial 100/500/5,000 eligible channel references and monthly refresh at policy-permitted interval; calculate calls = search pages + lookup batches + allowed refresh calls + retries; estimate quota and cost using documented current rates. Include labor, storage, vendor minimums and failed calls. Never present estimates as measured costs.

### 3.2 Go/no-go gate

GO requires documented permitted use for the intended audience and storage mode; approved account access; representative successful live tests; sufficient provenance; compliant expiry/deletion mechanism; and founder-approved cost. Suggested pilot quality goals (not provider promises): ≥80% relevant among manually reviewed records, zero confirmed false merges, 100% published records with approved source/visibility/provenance, and no missing required attribution. Report measured values and denominator. CONDITIONAL if live access, license, approval or quality is unresolved; keep disabled. NO-GO if terms prohibit use or data cannot be governed. Founder approves per source and per operation (search, store, display, refresh, combine). If no GO source, release member discovery plus opt-in intake; do not fill empty states with unapproved data.

## 4. Data acquisition modes and architecture

Provider adapter contract: `capabilities()`, `search(query, cursor, limit)`, `fetchAccounts(ids)`, `normalize(record)`, `refresh(ids)`, `deleteOrExpire(ids)` only where explicitly allowed. Modes: `disabled`, `live_lookup_only`, `approved_cache`, `consented_import`. Each source has field allowlist, display scope, TTL, refresh schedule, attribution policy, permitted purposes, quota budget, approval state. Fail closed on missing/expired approval; source-specific policy takes precedence over global defaults. If source prohibits combined search/ranking, show separate provider tab or exclude it; do not force unified persistence.

Flow: source -> policy gate -> adapter/manual/CSV -> normalization -> dedupe -> staging/review -> approved display -> expiry/refresh/suppression. No direct provider-to-public write. Use existing background queue or scheduler, bounded batch size, checkpoints, exponential backoff with jitter for transient errors, honor Retry-After, stop on auth/permission/quota errors; circuit breaker and kill switch per source. Idempotent jobs and per-record results; no endless retries. Keep operational aggregate logs only; redact payload/PII/credentials.

## 5. Logical data model

Reuse existing member profile/social-account/metric/taxonomy/rate entities. Do not convert imported people into user records. Store external references separately.

| Entity | Key fields / constraints |
|---|---|
| `creator_data_source` | id, provider, product, mode, policy_url, policy_version, reviewed_at, approval_status, approved_by, approved_purposes, allowed_fields, visibility_scope, TTL, quota_config, attribution_rules, expires_at; no secrets |
| `external_creator_reference` | id, display_name nullable, status(staged/approved/hidden/expired/removed), visibility_scope, review_status, lawful_basis_or_permission_ref, source_id, observed_at, expires_at, created_by, updated_at; no user_id requirement |
| `external_social_account` | id, external_reference_id, platform, provider_account_id nullable, normalized_url, handle nullable, source_id, observed_at, expires_at; unique stable platform ID when available, canonical URL fallback |
| `external_metric_snapshot` | account_id, source_id, followers nullable, average_views nullable, engagement nullable, formula_key nullable, sample_count, observation_window, observed_at, expires_at, verification_status; only allowed fields |
| `external_category_link` | reference_id, taxonomy_id, assignment_source, review_status, confidence nullable; no sensitive trait inference |
| `creator_import_job` | id, source_id, actor, status, totals, result summary, file expiry, idempotency_key, timestamps |
| `creator_request` | id, brand_id, campaign_id nullable, external_reference_id, requested_by, reason, status, assigned_operator, outcome_code, next_update_at, created_at, resolved_at |
| `creator_claim` | id, reference_id, claimant_user_id, proof_method, proof_status, status, expires_at, reviewer, timestamps; no raw credentials |
| `creator_reference_link` | external_reference_id, member_profile_id, verified_account_id, linked_at, approved_by; explicit ownership verification required |
| `creator_suppression` | minimal permitted stable identifier or keyed digest, reason, scope, expiry if applicable; prevents accidental reimport; access restricted |

Keep provenance per field/snapshot if multiple sources; do not overwrite creator-entered values with provider data silently. Unknown values null. Avoid storing private contact details, raw comments, demographic inference, location beyond voluntarily supplied coarse service area, profile pictures or bios unless explicitly licensed and needed. Store evidence references privately with access controls and retention limits. Separate data-source policy from creator visibility consent; both must pass where applicable.

## 6. Import, normalization and duplicate detection

CSV template: `platform,account_url,provider_account_id,display_name,category_slugs,followers,observed_at,source_id,permission_ref`. Optional fields only if approved. Reject unknown columns or report skipped columns; prohibit private contact fields in external import. Admin upload -> validate -> preview counts/new/update/possible duplicate/invalid/blocked -> confirm -> transactional batches -> report; row-level failures do not corrupt accepted data. Limits on file size/rows, CSV formula injection on export, UTF-8 Thai, safe parsing, temporary file expiry. No file containing disallowed data retained. Manual entry shares same validation and moderation.

Canonicalize only known platform URLs (strip tracking, validate host/scheme, normalize supported channel URL forms; do not assume handles immutable). Prefer verified stable provider account ID. Exact match only within correct namespace. Weak name/handle similarity yields review candidate, not merge. Cross-platform identity requires owner confirmation or approved reliable evidence. Never merge external and member automatically because names/URLs resemble each other; suppress conflicting external result from display until reviewed. Maintain alias and history where allowed; prevent reimport after deletion/suppression. Preserve campaign application IDs and shortlist links; if reference later linked, resolve stable alias without duplicating cards or rewriting historical applications. Protect link resolution from IDOR.

## 7. Unified Creator Discovery UX

Keep existing CampBoard menu and member search. Add tabs `ทั้งหมด`, `สมาชิก Plannity`, `ข้อมูลจากภายนอก` where source permissions allow mixed view; otherwise separate search. Show meaningful counts only for accessible records. Member: existing opt-in and brand permissions, profile, rate, portfolio, verified state as applicable, save and invite to campaign. External: `ข้อมูลจากภายนอก · ยังไม่เป็นสมาชิก`, source and observed date, channel link, approved public metrics/category only, `ขอให้ทีมช่วยติดต่อ` (Request Creator). Never show ready-for-work, member/verified badge or estimated rate for an unclaimed reference. External links open safely; no copied avatars unless approved. Explain no guaranteed availability or response.

Search Thai/English aliases, name/handle, category, platform, creator type (self-declared for members; external unknown unless reliable permitted evidence), follower range and compatible engagement formula, member/external status; rate/verification filters apply only to appropriate known data, never infer external prices. OR within filter group, AND across groups; platform+metrics match same account. Unknown excluded only by explicit numeric filter; null last. No mixing incompatible metrics. Show formula, sample/window, source, observed date and stale indicator where permitted. Use v1 metrics semantics; compute derived metrics only if provider permits. No AI-generated quality scores.

Server authorization, pagination default 20 max 100, stable relevance + ID sorting, no priority manipulation pretending to be organic, debounced search, URL filter state, mobile, accessible loading/error/empty states. If source unavailable, render member results with honest provider notice; avoid blocking whole page. No-result suggestions and `ขอให้ช่วยหา Creator` with niche/campaign brief, no required external reference. Show opt-in registration CTA. Do not make unapproved data searchable via cache, exports, filters, counts, API or search indexes. Default external results limited to authorized brand/agency workspaces, not SEO/public profiles.

## 8. Request Creator and operations

Brand member chooses external reference and optional active campaign owned by same brand; specify type of work, timeframe, compensation if known, purpose. Request is expression of interest, not invitation acceptance or hire. Create idempotently, rate-limit and prevent spam. Status: submitted -> reviewing -> outreach_pending -> outreach_sent -> interested / declined / no_response / unavailable / cancelled -> resolved. Only operator can mark actual outreach/result; user sees clear status and last update, no internal notes. Allow cancel before resolution. Define update SLA with operations; overdue displays truthful `ยังไม่ได้รับการตอบกลับ` not rejection. No automatic mass outreach. Use appropriate public business contact channel or consent-based invitation, respect opt-out, do not expose contact to brand without permission. If real creator joins, proceed with existing invitation/application flow. Do not charge for discovery/request in this MVP unless later approved pricing change.

Super Admin queue: filter by request age, category, source, campaign and assigned operator; record verified interest, duplicate request grouping within authorized scope, next follow-up, outcome; no campaign creation. Notify brand of status and creator only through permitted contact; reuse notifications/outbox. No claim of guaranteed response. For missing categories use aggregated requests/no-result filters to guide acquisition. Do not place private request details in analytics.

## 9. Claim profile (P1)

Creator can start claim from invitation or authenticated profile UI. Authenticate existing user, preserve safe return path, explicit directory opt-in separate from applying for work. Verify actual control of platform account using supported OAuth with least scopes or approved manual ownership challenge (e.g. unique code placed temporarily on channel if acceptable); never ask for password or session cookie. Handle expiry, replay, account changes, multiple claimants and disputes. A link click/email match is not proof of channel ownership. Operator approval only with recorded evidence; don't store unnecessary proof content. Transaction verifies unique ownership, links member and external reference, suppresses duplicate external display, imports only permitted fields with creator review, preserves existing member data and request history. Claim does not transfer agency campaign ownership or hire creator. Disputed claim freezes linkage, revokes invalid grants and goes to moderation; user may unlist/delete according to policy. Notify relevant parties without exposing identity proof. Provide correction/removal path even to nonmembers.

## 10. Super Admin — External Creator Operations

Screens: sources and approval matrix; data health/quota/last refresh/error; imports with dry-run/preview; staged references review; duplicate review; approved list with provenance/expiry; requests queue; claim disputes; privacy/removal queue; audit trail. Roles: source approver, data operator, request operator and privacy admin using existing RBAC; separate approval from bulk import if possible. Source approval requires explicit scope and date; publish/refresh denied if expired or disabled. Admin cannot bypass consent/source terms or fabricate member accounts. Audit actor, operation, timestamp, record IDs and safe outcome, no raw tokens/private data. Bulk suppress with confirmation and reindex/cache invalidation. Operational reports aggregate metrics; export only permitted scope and fields. No new Super Admin campaign creation workflow.

## 11. Illustrative API contracts

| Method | Logical route | Access |
|---|---|---|
| GET | /creators?scope=all/member/external | eligible brand workspace |
| GET | /creators/external/:id | authorized and approved visibility |
| POST | /brands/:brandId/creator-requests | permitted member; campaign ownership checked |
| GET | /brands/:brandId/creator-requests | scoped brand |
| POST | /creator-requests/:id/cancel | request owner/authorized brand |
| GET/POST/PATCH | /admin/creator-sources | source policy admins |
| POST | /admin/creator-imports/preview | data operator |
| POST | /admin/creator-imports/:id/commit | data operator, approved policy |
| GET/PATCH | /admin/external-creators/:id | authorized operator |
| POST | /admin/external-creators/:id/suppress | privacy/admin role |
| GET/PATCH | /admin/creator-requests/:id | assigned/authorized operator |
| POST | /creator-claims | authenticated creator |
| POST | /creator-claims/:id/verify | authorized claim flow |
| POST | /privacy/creator-reference-request | rate-limited correction/removal channel |

Return discriminated union `kind: member | external`; distinct typed ID; sanitized public projection. Never return source secrets, raw evidence, private contact, admin notes or private profiles. Use existing error envelopes; 409 on conflicting claim/duplicate with safe message; 429 rate limits; 503 provider unavailable only if relevant. No trust in client-provided brand role, approval, metric verification or source fields. Validate URL against known hosts; avoid SSRF, unsafe redirects, XSS, IDOR, CSRF and search injection. Credential storage server-only. All write endpoints idempotent where retries possible.

## 12. Privacy, source lifecycle and security

Before production, document applicable privacy lawful basis, purpose limitation, notice (including indirect collection when applicable), retention, controller/processor roles, access/correction/deletion/objection process, vendor terms and cross-border handling. Obtain legal review where unclear. No sensitive profiling or targeting; exclude minors from pilot unless separately approved safeguards exist. Data minimization and default nonpublic workspace visibility. Provider license is not a substitute for privacy assessment; consent from creator does not override provider terms. Record creator opt-outs and remove from search/cache immediately (or documented strict SLA), propagate deletions to indexes, exports under control, jobs and backup lifecycle. Source expiry/disable makes records undiscoverable; purge or refresh within applicable source rules; fail closed when validity unknown. Do not retain expired records merely because metrics remain useful. Use per-source retention configuration and deletion tests. Security threat model includes bulk enumeration, scraping our directory, malicious import, token theft, false claims and cross-tenant data leaks. Apply rate limits, audit access, least privilege, encryption and monitoring. No external provider payload in analytics/session replay.

## 13. Analytics and pilot measurement

Reuse first-party tracking. Events: `creator_directory_viewed`, `creator_search_performed`, `creator_search_no_results`, `external_creator_viewed`, `external_source_link_clicked`, `creator_request_submitted`, `creator_request_outreach_recorded`, `creator_request_resolved`, `creator_claim_started`, `creator_claim_verified`, `external_creator_linked`, `creator_directory_opted_in`, `creator_invitation_sent`, `campaign_application_submitted`, `campaign_creator_selected`; reuse canonical events and server-authoritative outcomes. Track source type, source ID if permitted, taxonomy IDs, counts/buckets, safe outcome, pseudonymous actor/workspace; no raw query/contact/free text/tokens. Operational metrics: permitted records count by source/niche, freshness coverage, duplicate review rate, provider success/error/quota/cost, qualified requests, verified claim conversion, actual selections/hiring (not just interests), repeat brand searches. Distinguish total external records from member count everywhere; exclude internal demos and tests.

Pilot target proposal: recruit 30–50 consenting/approved niche references initially (industrial, construction, agriculture), expand toward 100–500 only if useful and licensed. Invite early marketing feedback user plus 2–3 other brands to try finding creators for genuine jobs; record time to relevant shortlist, no-result rate, qualified request resolution, willingness to reuse and actual hires. Do not assert target as existing supply. Compare manual effort/cost with current process; stop expansion if low quality or no demand.

## 14. Delivery order and branch boundaries

1. `spike/creator-data-source-research`: repository audit + source matrix + reproducible PoC + recommendation; founder gate. Research can run alongside member UX work; no production data.
2. `feature/creator-external-intake`: source registry, moderation, opt-in/manual/CSV, dedupe, privacy and admin controls. Default feature flags off. Only approved sources ingest.
3. `feature/creator-unified-discovery`: extend v1 member search, external projection, filters, source labels, empty states and events. Depends on approved intake contracts.
4. `feature/creator-request-workflow`: request queue, status, notification and pilot.
5. `feature/creator-profile-claim`: ownership verification/linking and dispute workflow.
6. `feature/creator-provider-sync`: only GO sources, budgets, adapters and lifecycle jobs; can be omitted entirely if no compliant source.

Merge common schemas once, deploy additive migrations before flags. No destructive rollback; disable external discovery/import/sync/request independently and preserve existing member functionality; suppression/deletion remains available even when flags off. No change to payment, capacity, quick apply or campaign transfer semantics. Document rollback, source kill switches, retention workers and on-call runbook.

## 15. Acceptance criteria / test matrix

- [ ] Research matrix includes official citations, dated policy/access assessment, documented vs measured capabilities; blocked providers explicitly marked, no fake live test.
- [ ] PoC reproducible in sandbox; actual response evidence sanitized, cost and quota reported, no production writes, no prohibited collection.
- [ ] Disabled/unapproved/expired source cannot ingest or expose a record through UI, API, cache, index, counts or export.
- [ ] Manual/CSV imports validate permission and fields; duplicate retry idempotent; invalid rows isolated; preview and commit counts reconcile; Thai text preserved.
- [ ] Same stable social ID cannot duplicate; renamed handle does not merge different account; ambiguous cross-platform matches require review; suppressed records cannot be silently reimported.
- [ ] No imported record creates a user account, member badge, fake rate, availability or verified status.
- [ ] Existing private/member visibility respected; source and date displayed; unknown metric null; same-account filters and compatible formula ranking correct; unsupported fields not leaked.
- [ ] Search works on mobile and for Thai aliases; pagination stable; honest no-results; provider failure does not break member search. Benchmark p95 against existing directory target (v1 provisional 500ms for local indexed queries; external live lookup measured separately).
- [ ] Unauthorized brand cannot access another brand's requests/shortlists/campaigns; external reference cannot be directly hired or invited as member.
- [ ] Request duplicate submission and notification retry are idempotent; actual status and overdue shown; private notes never leaked; opt-outs honored.
- [ ] Claim proof validated, expired/replayed proof rejected, concurrent conflicting claims safe, no false merge, existing applications unaffected; unlist/delete propagates.
- [ ] Refresh honors quota/TTL, source disabled stops jobs, 429/backoff bounded, permission errors stop retry; deletion tested including search cache and suppression.
- [ ] Analytics excludes raw PII/queries; external/member counts separate; events deduped; genuine hire distinct from request/claim.
- [ ] RBAC, SSRF, CSV injection, XSS, enumeration, secrets and audit tested; privacy/source approval signed off before public display.
- [ ] Regression tests pass for v1 member onboarding, campaign templates, invitations, Quick Apply, agency review, campaign transfer and billing; no duplicated campaign or creator account system.

## 16. Coding Agent handoff (execute, do not merely restate)

```text
Read this spec and the four referenced Plannity specs. Inspect the repository.
Deliver R0/R1 first: source research matrix and actual sandbox PoC results.
For each candidate, verify official policy for our exact commercial directory use,
then test only approved access. If credentials/permission are missing, report
NOT TESTED/BLOCKED and the specific prerequisite; do not bypass or invent results.
Compare sources on Thai niche relevance, permitted fields, accuracy, quota,
retention, onward display, costs, and operational effort. Recommend a GO source
only with evidence, otherwise recommend opt-in/manual intake. Stop before any
production ingestion or paid commitment until founder approves.
In parallel, implement safe member/external contracts and opt-in/manual intake
behind flags, reusing existing auth/RBAC/taxonomy/analytics. Keep external
references distinct from real members. Add request workflow and later claim.
Do not create campaigns in Super Admin or alter billing. Deliver tests,
migration/rollback notes, screenshots, source matrix, PoC report and blockers.
```

Open decisions requiring founder confirmation: actual provider credentials and budget; legal/source permissions; display scope; approval roles; refresh/retention intervals per source; operations SLA and staffing; exact taxonomy and pilot size. These are proposals, not evidence of implemented capabilities. No production data collection is authorized by this document alone.
