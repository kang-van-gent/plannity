# Creator Discovery v2: repository audit and gap analysis

**Spec:** `plannity-creator-discovery-v2-spec.md` §0 (audit required before migrations)
**Audited:** 2026-12-17, branch `spike/creator-data-source-research` (from `main` @ `25c2e3e`)
**Status key:** EXISTS (reuse as is) · EXTEND (add to an existing component) · NEW · BLOCKED (needs a decision or access outside the repo)

No migrations, content types or UI were added in this spike. Everything below that is EXTEND or NEW is a proposal for the feature branches in spec §14.

## Stack, as found

| Area | Finding |
|---|---|
| Backend | Strapi 5.63 (`server/`), Node ≥22, Postgres via knex; tests use `node --test` (`npm test`) |
| Frontend | Nuxt (`app/`), brand pages under `app/app/pages/app/`, staff console under `app/app/pages/admin/` |
| Search | Postgres `ilike` on display name/handle plus JSONB `?|` niche matching (`server/src/campboard-discovery/service.js`); there is no external search index, so cache/index invalidation means DB visibility rules only |
| Jobs | Process-wide timers with idempotent steps (`analytics/jobs.js` pattern) plus the transactional outbox dispatcher (`platform/outbox.js`). The outbox comment says no Redis/BullMQ queue is running today |
| Secrets | Environment variables only. **No Meta, TikTok, YouTube or Google credentials are set in the local `server/.env`** (checked by key name, values not read) |

## Requirement → status

| Spec requirement | Status | Existing asset / gap |
|---|---|---|
| Feature flags, off by default (§14) | EXTEND | `platform/capabilities.js` `FLAGS` + `services/app-settings.js`. Add `creator_external_intake`, `creator_external_discovery`, `creator_requests`, `creator_claims`, `creator_provider_sync`, each nested under `creator_discovery_enabled` |
| Staff RBAC roles: source approver, data operator, request operator, privacy admin (§10) | EXTEND | `platform/permissions.js` (default-deny, role templates, `STEP_UP`). Add `platform.creator_sources.approve`, `platform.creator_data.operate`, `platform.creator_requests.operate`, `platform.creator_privacy.manage`. Approval and bulk suppression should require step-up |
| Admin audit trail (§10) | EXISTS | `api::platform.admin-audit` and its admin controller pattern |
| Notifications / outbox (§8) | EXTEND | `platform/outbox.js` + `platform/catalog.js` envelope validation. New event types: `creator.request.status_changed`, `creator.claim.status_changed` |
| Safe link resolution / IDOR (§6, §11) | EXTEND | `platform/links.js`. Add `external_reference` and `creator_request` resolvers |
| Brand workspace authorization (§11) | EXISTS | `utils/brand-access.js` `roleFor` + `utils/permissions.js` `roleCan` (`campaign.read` / `campaign.manage`) |
| Member directory search and filters (§7) | EXTEND | `campboard-discovery/service.js` + `rules.js`. Add a `scope=all/member/external` param and a `kind: member \| external` discriminated union; keep member visibility rules untouched |
| Taxonomy incl. industrial/chemical niches (§1 problem, §5) | EXISTS | Seeded niches already include `industrial`, `chemical`, `construction`, `agriculture`, `local`, and creator types `professional` / `independent`. External category links should reference these slugs |
| Thai/English alias search (§7) | EXISTS | `rules.js` niche alias match (`labelTh`, `labelEn`, `aliases`) |
| Metric semantics (formula stored with value, null ≠ 0) (§7) | EXISTS | `creator-social-account` stores `engagementFormula` next to each rate. External snapshots must follow this, and YouTube cannot compute ER at all (see matrix) |
| Social ownership verification for claim (§9) | EXISTS / EXTEND | `creator-social-account.ownership` with `BIO_CHALLENGE` / `OAUTH`, challenge expiry and count. Claim flow reuses it; `creator_reference_link` is NEW |
| `creator_data_source`, `external_creator_reference`, `external_social_account`, `external_metric_snapshot`, `external_category_link`, `creator_import_job`, `creator_request`, `creator_claim`, `creator_reference_link`, `creator_suppression` (§5) | NEW | None exist. Put them in a new `api::creator-external.*` namespace, kept separate from member profiles and user accounts. Strapi reserves `createdBy` / `updatedBy` / `locale`, so use `actorRef` / `editorRef` (same lesson as v1) |
| CSV import: validate → preview → commit (§6) | NEW (PoC done) | Logic prototyped in `server/scripts/creator-source-poc/lib/csv.js` with tests. `services/content-import.js` parses in the browser and is not reusable for server-side validation |
| Temporary upload storage with expiry (§6) | EXTEND / verify | `private-files/documents.js` and `platform/files.js` exist; no per-file TTL was found. Simplest compliant option: parse the upload in memory and keep only the result summary (no file retention) |
| Rate limits on request/claim/privacy endpoints (§8, §11) | EXTEND | Rate limiting is per feature (e.g. invitations `CAMPBOARD_INVITES_PER_*`, chat, feedback); there is no shared middleware. Reuse the invitation limiter pattern |
| Analytics events (§13) | EXTEND | `analytics/catalog.js` already has `creator_directory_viewed`, `creator_search_performed`, `creator_search_no_results`, `creator_directory_opted_in`, `creator_invitation_sent`, `campaign_application_submitted`. NEW: `external_creator_viewed`, `external_source_link_clicked`, `creator_request_submitted`, `creator_request_outreach_recorded`, `creator_request_resolved`, `creator_claim_started`, `creator_claim_verified`, `external_creator_linked`. `campaign_creator_selected` should map to the existing `campaign_application_status_changed` (ACCEPTED) rather than duplicate it. `creator_search_performed` needs a `scope` prop |
| Provider adapter contract + bounded sync (§4) | NEW (PoC done) | Prototyped in `server/scripts/creator-source-poc/lib/{policy,http,youtube}.js` |
| Staff console screens (§10) | NEW | Next to `admin/campboard-setup.vue`; add `admin/creator-data.vue` (sources, imports, review, requests, privacy) |
| Brand UI tabs `ทั้งหมด / สมาชิก Plannity / ข้อมูลจากภายนอก` (§7) | EXTEND | `app/app/pages/app/creators/index.vue` and `[id].vue` |
| Provider credentials (§2, §3) | BLOCKED | None configured. Existing Meta/TikTok apps are scoped for **publishing** (`pages_manage_posts`, `instagram_content_publish`, `video.publish`), not discovery |
| Referenced spec `plannity-super-admin-analytics-announcements-spec.md` | BLOCKED (doc) | Not in the repository. Only referenced from code comments in `permissions.js`. Its rules were inferred from the implemented analytics/announcements code |
| Privacy notice, lawful basis, legal review (§12) | BLOCKED | Not a code task. See the PDPA notes in the source matrix |

## Things that must not change (spec §14, §15 regression list)

Member onboarding, campaign templates, invitations, Quick Apply, agency review, campaign transfer and billing. v2 adds a parallel external namespace and extends the directory response; it does not change any existing state machine.
