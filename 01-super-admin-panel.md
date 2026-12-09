# Plannity — Super Admin & Operations Console

Version 1.0 | Branch `feature/super-admin-panel` | Proposed delta
Read `00-shared-integration-contract.md` first. Own shared foundation commit if missing; do not rebuild Strapi Admin or public authentication. Existing V0.1 used Strapi Admin for support and `POST /feedback`; this feature extends operations into a unified platform console. User submission still comes from user workspace, but staff handling moves to this console; do not require users to access admin.

## 1. Objective and scope

A private Nuxt platform staff console at `/admin` (adapt route to repo) with overview, review queue, users/brands, CampBoard moderation, feedback/support, billing review, rewards management entry, notification health, chat reports, audit and settings. P0: operational workflow, approvals, feedback, staff access/audit. P1: analytics, scoped delegation, bulk actions with preview. No generic superuser CRUD, no bank transfer to creator, no replacing public user dashboard, no automatic approval of every content item. Brand's own content/deliverable approval remains brand-level; staff only platform verification/moderation or exceptional dispute handling.

## 2. Staff authorization

Use existing platform admin authentication if secure; otherwise separate PlatformStaff membership linked to existing account with explicitly provisioned role. Never grant via account type, email domain, client claim or brand role. Bootstrap first staff via audited deployment CLI/seed from secure env (not public API); no hardcoded password. Require MFA (existing provider, or block production access until supported), short session, step-up for high-risk actions, session revocation and rate limits. Staff can be a normal user in separate context; admin namespace explicitly checks staff session and permission on every endpoint, including websocket. Do not expose Strapi admin token to Nuxt browser. Default deny, no impersonation P0, no arbitrary customer password/reset or raw secret views. Keep at least one active super admin; protect against self-escalation/last admin removal. Staff removal revokes sessions immediately.

| Role template | Permissions |
|---|---|
| SUPER_ADMIN | Staff provisioning, configuration, all authorized operations with audit and sensitive access gates |
| MODERATOR | Creator/social/business verification, campaign reports/moderation, assigned disputes |
| SUPPORT | Feedback, tickets, user/brand lookup, assigned cases, no balance writes |
| FINANCE_REVIEWER | Payment exception reconciliation via billing service, read limited finance, no direct balance edits |
| GROWTH_MANAGER | Event/coupon configuration via rewards service, budget limits; no staff or billing override |
| AUDITOR (P1) | Read sanitized audit/metrics only |

Logical permissions `platform.users.read`, `platform.users.suspend`, `platform.verification.review`, `platform.campaign.moderate`, `platform.dispute.review`, `platform.feedback.manage`, `platform.billing.review`, `platform.rewards.manage`, `platform.chat.report.review`, `platform.audit.read`, `platform.staff.manage`. Separate `platform.sensitive.read` with case reference and reason. MVP can provision only SUPER_ADMIN plus support/moderator if team small, but permission boundaries required now. Financial or bulk high-impact actions require explicit confirmation, reason and step-up; configure optional second approval. Staff cannot approve own identity/reward/payment exception; independent reviewer required.

## 3. Pages and UX

| Route | Contents |
|---|---|
| `/admin` | Pending reviews by type, SLA age, new feedback, active disputes, operational errors; date/period filters |
| `/admin/reviews` | Unified queue, tabs verification/business/social/campaign/report/payment exception, priority, owner, age, status |
| `/admin/reviews/:id` | Subject summary, evidence (restricted), history, assign, approve/reject/request changes/escalate |
| `/admin/users`, `/admin/brands` | Search safe fields, status, account modes, memberships summary, activity counts; suspend/restore via canonical service |
| `/admin/campboard` | Campaign listings, reported content, linked assignment/dispute details scoped to case |
| `/admin/feedback`, `/admin/feedback/:id` | User requests, bug reports, feature ideas, replies, internal notes, tags, status |
| `/admin/billing` | Existing order status/attempt references, exception queue and reconciliation action |
| `/admin/rewards` | Module slot registered by rewards branch; unavailable before enabled |
| `/admin/notifications` | Delivery health, failed jobs, safe retry (notification module slot) |
| `/admin/chat-reports` | Reports with case-scoped message context, actions via chat adapter |
| `/admin/audit`, `/admin/staff` | Audit filter, staff status and roles |

Use existing CI, responsive table/card UI, pagination cursor or current convention, empty/loading/error, no raw JSON dump. Sensitive evidence only on authorized explicit click, short-lived signed links, redacted by default. Dashboard counts are calculated from data, not fabricated. Avoid full table scans; filter indexes. Use generic module slot registry; rewards branch contributes pages inside shell, not second admin panel.

## 4. Unified review queue

`ReviewCase` is a pointer/work queue, NOT source of truth for domain status. Use existing VerificationRecord, CampaignDispute, PaymentOrder/Attempt, chat report etc. Register case types and adapters. Verification decisions use exact revision/challenge; reject stale evidence. Public CampBoard publication review: configurable risk-based/manual first listing or reports; do not mandate staff approval of every routine assignment. If existing policy requires verification before publish, keep it. A report can hide listing from discovery while preserving existing assignments. Request changes includes user-safe reason and next steps. Disputes may record outcome based on evidence but cannot fabricate payment confirmation, move funds or delete obligations.

Case states: OPEN → IN_REVIEW → NEEDS_INFORMATION → IN_REVIEW → RESOLVED / REJECTED; optional ESCALATED and CLOSED. Each decision uses expected version, staff reason code, optional public explanation and private note. Reopen only via explicit action and new version. Assignment lease/optimistic lock prevents two staff deciding concurrently. Source update + case decision + audit + outbox in same transaction where possible; for async domain command record PENDING_ACTION, idempotent reconcile before showing final. Source failure does not mark approved. Duplicate events upsert case via unique `(caseType, subjectId, reviewCycle)`. Reconcile queue against canonical source if events missing; use paginated backfill, no duplicate or repeated approvals. Staff access to evidence is need-to-know; business badge is not guarantee of identity or payment.

## 5. Feedback and support

Reuse existing `Feedback` entity and `POST /feedback` if present. Add `type` BUG / FEATURE / GENERAL / SUPPORT / CAMPAIGN_ISSUE, subject, description, optional route/context IDs, priority (staff), status NEW / TRIAGED / IN_PROGRESS / WAITING_USER / RESOLVED / CLOSED, assignedStaffId, createdBy, timestamps. Existing rating/comment preserved; migrate nullable fields/backfill without losing records. User can submit from app Feedback modal/help center, see own requests and public replies; no anonymous abuse unless legacy endpoint requires and rate limits. Add optional approved media screenshot via existing private storage, no automatic capture of cookies/page HTML/PII. Context supplied is sanitized; no secret tokens in diagnostics. Campaign issue may link existing dispute or open through canonical action only with consent; support ticket does not alter assignment state. Feedback is not public, no automatic forwarding to Upstify. Staff notes separate from public replies. User reply changes WAITING_USER back to IN_PROGRESS; reopening window configurable. Closure doesn't erase history. No need for real-time support chat in P0; asynchronous thread handles feedback. Notify on staff public reply/status changes, not internal notes; when notifications disabled user can still see updates in My Feedback.

## 6. Logical data model (reuse equivalents)

```text
PlatformStaff(userId UNIQUE, roleKey, status, provisionedBy, version, createdAt, revokedAt?)
ReviewCase(id, type, subjectType, subjectId, reviewCycle, status, priority, assignedStaffId?, version, createdAt, resolvedAt?)
ReviewDecision(id, caseId, action, actorId, reasonCode, publicReason?, privateNote?, sourceVersion, occurredAt)
Feedback (extend existing)
FeedbackReply(id, feedbackId, actorId, visibility USER_VISIBLE|INTERNAL, body, createdAt)
AdminAudit(id, actorId, permission, action, targetType, targetId, caseId?, reasonCode, sanitizedDiff, requestId, occurredAt)
```

Unique review subject/cycle; index case status/type/priority/createdAt/assignee; feedback user/time/status and staff/status; append-only audit, restricted DB permissions, no raw secrets, slips, evidence contents or chat body. Record sensitive reads, staff grants, suspensions, decisions, config and retries; retention policy and access logs, no hard delete through UI. Redact exports; explicit reason and permissions for export. Staff actions do not become editable by customer.

## 7. API delta

Follow actual API prefix and existing `{data,meta}`/error format. All `/admin/*` API routes staff only; user endpoints normal session.

```http
GET /admin/me
GET /admin/overview
GET /admin/reviews?type=&status=&cursor=
GET /admin/reviews/:id
POST /admin/reviews/:id/assign
POST /admin/reviews/:id/decision
GET /admin/users
GET /admin/users/:id
POST /admin/users/:id/suspend
POST /admin/users/:id/restore
GET /admin/brands
GET /admin/campboard/cases
GET /admin/feedback
POST /admin/feedback/:id/replies
POST /admin/feedback/:id/transition
GET /admin/billing/exceptions
POST /admin/billing/exceptions/:id/reconcile
GET /admin/audit
GET /admin/staff
POST /admin/staff/:id/roles
POST /feedback                     # preserve existing
GET /feedback/me
GET /feedback/:id
POST /feedback/:id/replies
```

Require idempotency keys for decisions, suspend, financial commands; expectedVersion for transitions; 409 stale, 403 missing staff scope, 404 safe hidden resources. Billing reconciliation calls existing verified Slip2Go/payment claim workflow; never grant paid credits solely by uploaded screenshot or admin click; canonical transfer dedupe preserved. Growth manager invokes rewards API, no direct wallet edits. Notifications retry via delivery service; never replay business action. Chat report adapter only exposes minimal reported context, not arbitrary inbox search.

## 8. Integration and flags

Emit canonical `verification.decided`, `user.account.suspended`, `feedback.replied`, `campaign.dispute.resolved` etc from owning transaction. Admin queue consumes requests/report events. `admin.case.decided` only if canonical event absent or needed internally, not duplicate user notification. Rewards/notification/chat modules register nav entries and permission-protected APIs independently. Feature off: staff console unavailable; preserve legacy feedback submissions, Strapi operations access and urgent manual support; do not expose cases to normal users. Source domain still works if console down.

## 9. Acceptance / test plan

- Existing registration cannot produce staff; brand Owner cannot enter `/admin` even via API; MFA/step-up and revocation tested.
- Review queue deduplicates replays; two decisions race → one accepted, other conflict; stale evidence rejected; source and case agree.
- Verification approved/rejected sends safe reason; only intended subject can see it; raw identity evidence unavailable to brand and unrelated staff.
- Reported campaign can be moderated without losing workroom or payment obligation; no direct payment changes from case.
- Feedback legacy submission works; own ticket/history and user replies; internal notes never serialized; old records migrated.
- Finance reconciliation cannot double-credit; audit records immutable; staff cannot approve own case or remove last admin.
- Rewards module absent shows disabled entry; present only authorized roles manage; chat report exposes scoped context; no global message browsing.
- Test filters, pagination, error states, mobile, CSRF, XSS, IDOR, rate limits, log redaction, rollback flags and integration suite.

P0 implement in order: foundation → staff/auth → review adapters and UI → feedback migration/workflow → module registry + audit/health. P1 delegated SLA/bulk operations after safe P0. Do not deploy production admin until MFA, audit and authorization tested.
