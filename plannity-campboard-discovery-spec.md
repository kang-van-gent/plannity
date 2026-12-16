# Plannity — CampBoard Activation & Creator Discovery

Version: 1.0 | Status: Proposed | Date: 2026-12-15

## 1. Context and objective

Feedback from an early Head of Marketing user indicates difficulty finding creators with relevant content niches and good engagement, especially for chemical/industrial products. The user wants to distinguish professional influencers from independent/local channel owners for communication and rate management. Earlier feedback also requested campaign templates, prefilled campaign guidance and a creator directory. These are qualitative findings from one user, not validated market-wide requirements.

Objective: reduce time to create a usable campaign, make eligible creators discoverable, and enable brands to invite relevant creators. Do not solve marketplace cold start by creating fake profiles or jobs.

## 2. Agent instructions / repository discovery

- Inspect existing frontend/backend, database, authentication, brand membership, creator profile, campaign lifecycle, applications, verification, notification and analytics modules before implementation.
- Reuse existing UI kit, routing, API conventions, authorization, migrations and test tooling. Logical schemas/routes below are contracts, not assumptions about framework or actual table names.
- Produce a mapping of existing entities to proposed changes, conflicts and migration steps before editing. Avoid duplicate creator or campaign entities. Preserve existing behavior and data.
- Implement incremental migrations, feature flags and separate PRs. No destructive migrations, no unrelated refactor. Existing payment, rewards, chat and super-admin modules remain authoritative.
- Branches: `feature/campboard-campaign-templates`, `feature/creator-profile-discovery`, `feature/campboard-direct-invitations`. Integrate shared contracts first; merge in dependency order. Use a feature flag per module.

## 3. Scope and priorities

| Priority | Module | Outcome |
|---|---|---|
| P0 | Campaign templates and guided creation | Brand can create meaningful draft without starting from scratch |
| P0 | Creator onboarding and discoverable profile | Creator can join and apply quickly, optionally appear in directory |
| P0 | Creator directory, filters, transparent metrics | Brand can shortlist relevant people |
| P1 | Shortlist and direct invitation | Brand can invite creator into an existing campaign |
| P1 | Admin taxonomy/template management | Operations can maintain categories and starter templates |
| Later | Verified metrics integrations, sophisticated ranking, automated rate recommendations | Require evidence and provider approval |

Out of scope: scraping social platforms, buying creator lists, AI content generation, new payment/escrow, fake seed profiles, automated mass outreach, new chat engine. Existing application/payment workflow must not be bypassed.

## 4. Campaign template and guided creation

### 4.1 UX

On Create Campaign, show template picker with category, purpose, description, estimated setup steps, preview and `Use template`; keep `Start from scratch`. Allow optional brand industry selection. Template dimensions are independent: campaign objective/type, industry, seasonal event. E.g. Double Date + Product Review + Stationery. Do not require seasonal choice.

Starter templates: Product Review, UGC Production, Product Seeding, Store Visit, Affiliate, Double Date promotion, Industrial/Technical Product Demonstration. Seasonal presets may include 1.1–12.12; dates are configurable, never assumed to be current. Product seeding can mean gifting without guaranteed positive review; make disclosure and honest opinion explicit.

Steps: (1) objective/product/audience; (2) creator requirements/platform/niche; (3) deliverables and content guidelines; (4) compensation/timeline; (5) preview and publish. Reuse existing campaign form. Autosave draft, show progress, preserve edits on navigation, show clear errors. Template values remain editable. Switching template after edits requires confirmation and preview of overwritten fields. Do not publish automatically.

### 4.2 Defaults

Populate starter objective, brief outline, suggested deliverables, suggested selection criteria, example timeline offsets, and disclosure checklist. Never invent budget, brand claims, product specifications, minimum follower/engagement requirements or confirmed dates. Example values are visibly marked; required terms must be confirmed before publishing. Compensation: paid / gifted / affiliate / hybrid; clearly show amount or range, currency, per deliverable vs total, payment party and timing; gifts are not represented as cash pay. For technical/chemical products require brand-approved claims and appropriate safety guidance when relevant; do not generate unverified safety claims or unsafe demonstration instructions.

### 4.3 Data contract

`campaign_template`: id, slug, title, description, campaign_type, optional industry_id, optional seasonal_tag, locale, version, schema_version, defaults_json (validated allowlist), status(draft/published/archived), sort_order, created_by, created_at, updated_at.

Campaign additions (only if missing): template_id nullable, template_version nullable, industry_id nullable, creator_requirements (validated structured data), draft_revision. Applying a template copies its defaults into a draft; later changes to template must never mutate existing campaigns. Validate template JSON against the current campaign schema. Publish requires existing validation and membership permissions.

## 5. Creator onboarding

Public campaign details available without login for campaigns explicitly published publicly. Private/invite-only/expired campaigns follow existing visibility policies. On Apply: use existing auth (Google if supported, otherwise current sign-in), preserve safe return URL, create minimal creator profile, then resume application. Do not require creating a brand. Avoid duplicate accounts; allow existing brand users to add creator role if current authorization model permits.

Minimum: display name, at least one social channel URL/platform, content categories, and contact channel privately where required for application. Additional optional fields: bio, creator types, location/service area (coarse), portfolio, audience info, rate cards. Allow save/resume. Verification remains separate from signup and is enforced at existing risk-sensitive steps. Directory visibility is separate opt-in, default private; application is not implicit consent to public listing. Explain fields visible to brands. Provide preview and unlist controls.

States: incomplete / ready (eligible for application under current rules); verification state separate; visibility private / discoverable. Public profile sharing is optional and distinct from brand directory visibility. Existing profiles migrate to private unless prior explicit visibility permission is valid.

## 6. Creator classification and taxonomy

Do not equate influencer with follower count, or infer profession from demographic characteristics. Creator self-selects one or more types and optional primary type:
- Professional influencer / KOL
- Independent creator / local channel owner
- UGC producer
- Subject-matter expert / practitioner
- Affiliate creator

Thai UI labels must be neutral and clear. KOC may be a selectable tag/type; do not automatically label all independent creators KOC. Distinguish creator type from audience size, niche, platform and verification. Allow creators to update types and brands to filter by them. Validate terminology with early users before finalizing seed labels.

Niche taxonomy supports hierarchy and multi-select: industrial/manufacturing, chemical/science, construction/trades, agriculture, automotive, local/community, technology, beauty/lifestyle, food, education and other. Keep industry (brand) distinct from creator niche; optional admin-managed mappings provide discovery suggestions, not mandatory exclusions. Support Thai and English aliases, active/inactive status, sort order and stable IDs. No sensitive trait inference or filters.

## 7. Creator profile and metrics

Logical entities (reuse existing):
- `creator_profile`: user_id unique, display_name, bio, primary_type_id, visibility, status, consent_version, consented_at, updated_at.
- `creator_type`, `creator_category`: id, slug, parent_id where applicable, localized label, active, sort_order.
- creator_type_links / creator_category_links: composite unique keys.
- `creator_social_account`: creator_id, platform, handle, normalized_url, ownership_status, updated_at; unique creator+platform+normalized URL; do not claim ownership verification without proof.
- `creator_metric_snapshot`: social_account_id, followers nullable, average_views nullable, engagement_rate nullable, formula_key, sample_count nullable, period_start/end nullable, source(self_reported/authorized_api/admin_review), observed_at, verification_status.
- `creator_rate_card`: creator_id, optional social_account_id, service_type, min_amount/max_amount nullable, currency, unit, negotiable, visibility, updated_at.

Metrics initially self-reported or admin-reviewed with provenance and date. Unknown is null, not zero. Display badges for source and freshness; distinguish identity verification from metric verification. Do not present self-reported metrics as verified. No social scraping or API integration in MVP.

If calculating a metric from permitted inputs: follower-based engagement per post = average(likes + comments + shares for eligible posts) / follower_count * 100; specify period, sample, available interactions and denominator. If shares unavailable, use a distinct formula key and disclose omission. Views-based engagement uses a separate denominator and must not be mixed with follower-based rankings. Zero/missing denominator yields null. Compare only compatible platform/formula metrics. Followers are platform/account-specific, not automatically summed. Freshness threshold configurable (initial proposal 30 days); stale metrics remain visibly stale. Rate range optional, negotiable supported, no automatic price estimates; private rates must not leak through filters or exports.

## 8. Creator Discovery

Brand/agency workspace gets `Discover Creators` entry under CampBoard. Search across authorized discoverable profiles by display name, handle and niche aliases. Filters: platform, creator types (multi), categories (multi), follower band, compatible engagement threshold, rate range/currency/unit, verification status, coarse region if voluntarily provided. OR within group, AND across groups; account-level predicates must match the same social account when platform/metrics filters are combined. Unknown metrics excluded only when explicit numeric filter is applied; provide include-unknown option where useful. Rate range matching uses interval overlap for equivalent currency/unit only.

List cards: avatar if permitted, display name, creator types, category tags, selected social account, followers and engagement with source/date, visible rate/negotiable, view profile, save, invite (when enabled). Detail: portfolio links, channel-level metrics and services, no private phone/email. Only eligible brand/agency users with workspace permissions can see brand-only fields.

Default sorting: deterministic relevance (explicit niche/platform matches), then profile completeness and stable ID tie-break. No opaque quality score; optional follower or engagement sorting scoped to compatible account metrics; null last. Server pagination with bounded page size (default 20, max 100), indexed search and filters, debounced search, URL filter state, mobile layout, loading/error/empty states.

Empty states: if no results, suggest relaxing filters; if directory empty, explain community is growing and offer existing campaign creation. No placeholder people presented as real. Demo data may exist only in explicit demo environments. Admin may review profiles and invite external creators with permission, but cannot publish a real person's profile without their opt-in.

## 9. Shortlist and direct invitation (P1)

`creator_shortlist`: brand_id, creator_id, created_by, created_at; unique brand+creator. Optional private brand notes only if existing permissions allow; not visible to creator. Prevent cross-brand access.

From creator profile: choose active campaign within permitted brand, preview deliverables and compensation, add optional message, send invitation. Invitation is not hiring, contract or payment commitment. Creator can accept (creates/resumes application through existing workflow), decline or ignore. Brand can withdraw pending invitation. Expire when campaign closes/deadline passes. Notify via existing notification service with preference settings. No bulk outreach in MVP; enforce configurable per-user and per-brand rate limits and block/report protections.

`campaign_invitation`: id, campaign_id, creator_id, invited_by, message, status(pending/accepted/declined/withdrawn/expired), expires_at, created_at, responded_at. Unique campaign+creator active invite; duplicate requests idempotent. Acceptance transaction checks campaign eligibility, creates at most one application and updates invitation atomically; handle concurrent acceptance, campaign closure and existing application. Use existing campaign lifecycle rules; do not automatically shortlist/hire an accepted invite. Log state changes with actor/time. Inaccessible/unlisted profiles cannot receive new directory invitations; existing invitations respect existing relationship and privacy rules.

## 10. Admin and integration

Super Admin can CRUD/version/publish/archive templates, manage taxonomy and aliases, moderate reported profiles, review metric provenance, inspect aggregate adoption. No unilateral public profile publishing. Audit all moderation and template changes. Reuse announcement board for genuine release notices, not unsolicited spam. Avoid duplicate analytics stores; integrate with existing first-party activity tracking specification and notification module.

## 11. API contracts (illustrative; adapt existing conventions)

| Method | Route | Authorization |
|---|---|---|
| GET | /campaign-templates | authenticated campaign creator |
| POST | /campaigns/drafts/from-template | brand campaign editor |
| GET | /creator-taxonomy | authenticated user / public safe taxonomy if needed |
| GET/PATCH | /me/creator-profile | profile owner |
| POST/PATCH/DELETE | /me/creator-social-accounts/:id? | owner |
| POST/PATCH/DELETE | /me/creator-rate-cards/:id? | owner |
| GET | /creators | authorized brand/agency |
| GET | /creators/:id | authorized visibility scope |
| POST/DELETE | /brands/:id/shortlist/:creatorId | permitted brand member |
| POST | /campaigns/:id/invitations | campaign editor |
| GET | /me/campaign-invitations | recipient |
| POST | /invitations/:id/accept or decline | recipient |
| POST | /invitations/:id/withdraw | authorized sender |
| CRUD | /admin/campaign-templates, /admin/creator-taxonomy | super admin |

Validate request bodies, enforce object-level authorization server-side, sanitize text and URLs, restrict external schemes to HTTPS/HTTP where appropriate, reject unsafe redirects, use consistent error envelope, rate limit, redact private data, use transactional changes and idempotency keys on creation/acceptance. Never trust client role, brand ID or claimed verification. Return 404/403 consistently to avoid private profile enumeration. Cache only permitted responses, invalidate visibility updates and purge search indexes when unlisted.

## 12. Analytics and success measurement

Integrate existing analytics event catalog. Use server events for committed actions, client events for views/interactions; deduplicate by event ID. Common properties: actor pseudonymous ID, session ID, role, brand ID when allowed, timestamp, source, feature version. Never store raw campaign briefs, contact details, private notes, raw search strings or tokens in analytics.

Events: `campaign_template_viewed`, `campaign_template_selected`, `campaign_draft_created`, `campaign_published`, `creator_onboarding_started`, `creator_profile_completed`, `creator_directory_opted_in`, `creator_directory_viewed`, `creator_search_performed` (filter keys/count buckets only), `creator_search_no_results`, `creator_profile_viewed`, `creator_shortlisted`, `creator_invitation_sent`, `creator_invitation_accepted`, `creator_invitation_declined`, `campaign_application_submitted`, `campaign_creator_selected` (reuse existing event where present).

Funnel A: template picker → draft → published (unique authorized campaign creators/cohort). Funnel B: onboarding start → eligible profile → application (unique creators/cohort). Funnel C: directory visit → results → profile view → shortlist/invite → acceptance → selection. Track no-result rate, median time to first draft/published campaign, time to first application/qualified creator, relevant applicants per campaign, return usage and actual selections. Report denominators and cohort windows; exclude demos/internal tests; avoid interpreting low-volume changes as causal. Initial pilot: 1 real campaign, measure against manual process; confirm usefulness with Jen and additional brands. Do not treat signups alone as success.

## 13. Security/privacy/performance

Data minimization, explicit visibility opt-in, revoke and delete/export according to existing privacy workflow; no private contact discovery, no analytics session capture of input text. Respect platform terms for social data. Protect against XSS, CSRF where applicable, IDOR, query injection, enumeration, invite spam and malicious links. Use existing storage/asset quotas. Index visibility/status, taxonomy links, campaign/invitation status and social metrics lookups; inspect query plans and avoid N+1. Set provisional directory API p95 target < 500 ms on representative seeded load (document environment, revise after baseline). Do not expose staging fixtures to production.

## 14. Acceptance criteria and tests

- Existing campaigns continue to load/edit/publish; blank creation works unchanged. Template drafts are editable; switching warns; archived templates disappear from picker; existing drafts unaffected by template changes.
- Unauthorized user cannot create campaign for another brand or edit templates. Budget and requirements must pass existing publish validation; examples cannot silently become commitments.
- Creator can sign in from public campaign and resume application without creating brand; no duplicate profile/account on retries. Private profile not discoverable; unlisting removes results immediately or within documented cache SLA.
- Multi-platform filters match same account; unknown metrics not displayed as zero; incompatible formulas not ranked together; self-report source visible; private rate never returned or inferred from filters.
- Directory returns correct results with combined filters, stable pagination, zero-result state and mobile view. No fake profiles in production.
- Shortlist isolated per brand; invitation duplicate/retry/concurrent acceptance yields one application; decline/withdraw/expiry transitions authorized; campaign closure prevents acceptance; notifications sent once.
- Audit log and analytics emitted once for successful mutations; errors not counted as success; no private content captured. Unit tests for defaults, formula and filtering; integration tests for auth, migrations, concurrency, state machine; E2E for brand and creator journeys; regression tests for legacy workflow.
- Migration rehearsal with existing data, rollback via flags (retain data), no destructive downgrade. Document API/schema changes, admin guide, test results and known limitations.

## 15. Delivery order / definition of done

1. Repository discovery and shared contracts; analytics compatibility and taxonomy seeds.
2. Campaign template picker + validated draft flow + basic admin maintenance.
3. Minimal creator onboarding + profile consent + taxonomy/metrics/rates.
4. Creator directory + filters + empty states + telemetry.
5. Shortlist/invitations after existing application and notification contract verified.
6. Pilot release behind flags; monitor errors and funnel; collect user feedback before expanding features.

Each PR: migrations, tests, authorization, localized UI, analytics, docs, feature flag and rollback note. Do not silently implement speculative advanced features. Report what was implemented, deviations from this spec, and remaining blockers.

## 16. Product decisions to validate

Creator labels and exact taxonomy, rate visibility policy, metrics formula preferences, campaign required fields, existing social sign-in availability, existing payment and application constraints. Defaults in this spec are proposals, not statements about the current repository. Business owner must validate with real users. No directory design can replace acquisition of real consenting creators; run the agency/creator pilot in parallel.
