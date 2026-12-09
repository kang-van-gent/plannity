# Plannity — Shared Integration Contract

Version 1.0 | 2026-12-09 | Proposed implementation contract
Audience: Coding agents working in separate feature branches

## 0. Read first

This is a delta to the existing repository, not a new project. Inspect Nuxt/Strapi/PostgreSQL, authentication, tenant RBAC, migrations, credit ledger, billing/entitlements, calendar, media, existing workers and CampBoard before changes. Classify each requirement EXISTS / EXTEND / NEW / BLOCKED. Adapt logical names to actual conventions. Existing specs are design artifacts, not evidence that production functionality exists.

References: `plannity-spec.md`, `plannity-context-team-feature.md`, `plannity-context-slip2go.md`, `plannity-context-storage-quota.md`, `plannity-hybrid-media-spec.md`, `plannity-campboard-spec.md`, `plannity-marketing-landing-spec.md`. The subsequent product discussion proposes free CampBoard posting/application and capacity tiers (5 free, 20/10 credits, 50/20, 100/40). This supersedes the earlier *proposal* to charge 10 credits on publication, subject to explicit commercial activation. Do not silently change live pricing or enforce either proposal in these branches. Read actual pricing config; capacity reward integration remains blocked until capacity entitlement exists. Creator remuneration is direct, not Plannity wallet or escrow.

## 1. Ownership and merge strategy

| Branch | Owns | Does not own |
|---|---|---|
| `feature/super-admin-panel` | Platform staff authorization, operational admin shell, review cases, feedback, audit; shared foundation if missing | Reward business rules, notification delivery, chat messages, payment fulfillment |
| `feature/rewards-events` | Referral, marketing events, claim/grant, coupons, promotional credit lots, reward admin pages | Admin authentication, inbox, chat transport |
| `feature/notifications` | Notification inbox, preferences, recipient routing, delivery, reminder jobs, reusable realtime gateway | Campaign/reward/admin state transitions, chat data |
| `feature/realtime-chat` | Workroom conversations, memberships/access policy adapter, messages, read cursors, reports | Generic notification persistence, gateway duplication, dispute decisions |

Create the four branches; no fifth feature branch required. First make a small reviewed foundation commit on the admin branch (or reuse existing equivalent): shared event envelope, transactional outbox interface/table, consumer registration contract, platform staff permission namespace, safe resource link resolver, integration test helpers. Merge/cherry-pick that commit ONCE to integration base; then branch the four features from that same commit. Do not cherry-pick divergent copies of migrations. Admin UI, rewards, notifications and chat can progress independently; integrate in order Admin → Notifications → Rewards → Chat (rewards can merge earlier with notifications off). Rebase on latest integration base before merge. Use independent modules/plugins and route namespaces; shared navigation uses registry/flags, not four competing edits to root layout. One maintainer resolves shared schema/lockfile conflicts. Keep one migration owner per table and unique migration IDs. All features off by default in production until tested.

## 2. Domain boundaries

- Core owns User, Brand, BrandMembership, permission evaluator, session, Content, media, wallet, checkout, subscription, CampBoard campaigns, offers, assignments, deliverables, disputes and their state transitions.
- `accountTypes` are onboarding intents, never privileges. Brand Owner/Admin/Editor/Viewer permissions stay brand scoped. Platform staff roles use separate trusted authorization, never public registration or mutable profile fields.
- Admin orchestrates canonical service commands (verification decision, suspend, dispute decision, payment review); never direct generic table patch for money/status. Rewards controls its own event definition and grant APIs; admin shell consumes those APIs. Notifications consume facts; chat consumes shared authorization and emits facts. No module writes another module's tables except explicitly authorized service transaction.
- Use UTC timestamps, Asia/Bangkok for displayed dates and daily reward periods, integer satang/credits, stable public IDs, existing API envelope. Resolve identities and billing owners server-side. No user-supplied recipient list, actor ID, role, entitlement or reward amount trusted.

## 3. Event contract (internal only)

Use typed, immutable facts, not UI commands or marketing event definitions. The latter live under Rewards. Names are versioned and registered in one shared catalog; map existing names rather than emitting duplicates.

```ts
interface DomainEvent<T> {
  id: string;                 // stable unique event id
  type: string;               // e.g. campaign.offer.accepted
  schemaVersion: 1;
  occurredAt: string;         // UTC ISO
  aggregateType: string;
  aggregateId: string;
  aggregateVersion?: number;
  actorUserId?: string;       // absent for system
  brandId?: string;           // validated context, not universal tenancy
  correlationId: string;
  causationId?: string;
  data: T;                    // IDs + minimal non-sensitive metadata only
}
interface EventPublisher {
  append(tx: DbTransaction, event: DomainEvent<unknown>): Promise<void>;
}
```

Publish in same DB transaction as source state change via existing outbox or additive `DomainOutbox(id UNIQUE, type, schemaVersion, envelope, createdAt, availableAt, status, attempts, leaseUntil, lastErrorCode)`. No network calls inside transaction. Dispatch committed records using existing worker/Redis/BullMQ where available; DB remains source of truth. Deterministic per-event/per-consumer job IDs; at-least-once processing. Durable `ConsumerReceipt(consumerKey,eventId UNIQUE pair, status, attempts, processedAt)` or equivalent; commit receipt + effects together where possible. Separate consumers, each independent retry/backoff, poison event quarantine/dead-letter, staff replay using original ID, bounded retries and backlog alerts. Consumer failure cannot roll back committed source changes. If broker unavailable, outbox retains work; do not silently drop. Register enabled consumers at deploy; features enabling later do not replay historical grants automatically. Explicit bounded backfill with dry-run. Unknown version quarantine; tolerate additive fields. Handle out-of-order events by reading current aggregate or comparing versions; never infer payment or completion from a chat message or notification. Avoid event loops (reward grants do not count as purchases; notification deliveries do not count as login). Keep payloads free of raw messages, national ID, bank slips, private URLs, auth tokens, addresses, or financial details not needed for routing. Resolve details with permission checks.

### Catalog v1 (logical; use existing equivalents)

| Type | Required data IDs | Producer | Consumers |
|---|---|---|---|
| `user.registered`, `user.email.verified` | userId | auth | rewards |
| `user.account.suspended`, `user.account.restored` | userId, caseId | account/admin | chat, notifications, rewards |
| `brand.invitation.created/accepted/declined/expired` | invitationId, brandId, inviteeUserId if known | team | notifications |
| `brand.membership.changed` | brandId, userId | team | chat, notifications |
| `creator.profile.completed` | creatorUserId, profileId | creator | rewards |
| `verification.requested/decided/revoked` | verificationId, subjectType, subjectId | verification | admin, notifications, rewards |
| `content.created`, `content.task.assigned`, `content.review.requested/decided` | contentId, optional taskId | content | notifications, rewards |
| `campaign.published/paused/cancelled/completed` | campaignId | CampBoard | notifications, rewards, admin |
| `campaign.application.created/decided/withdrawn` | campaignId, applicationId | CampBoard | notifications |
| `campaign.offer.created/accepted/declined/expired/revoked` | offerId, applicationId, campaignId | CampBoard | notifications, chat |
| `campaign.assignment.created/changed/completed` | assignmentId, campaignId | CampBoard | chat, notifications, rewards |
| `campaign.shipping.changed` | assignmentId | CampBoard | notifications |
| `campaign.deliverable.submitted/revision_requested/approved/accepted` | assignmentId, deliverableId, revisionId | CampBoard | notifications |
| `campaign.amendment.requested/decided` | assignmentId, amendmentId | CampBoard | notifications |
| `campaign.payment.submitted/confirmed/disputed` | assignmentId, paymentId | CampBoard | notifications, rewards (confirmed only), admin |
| `campaign.dispute.opened/updated/resolved` | assignmentId, disputeId | CampBoard | admin, chat, notifications |
| `campaign.capacity.upgraded` | campaignId, entitlementId | CampBoard | notifications, rewards |
| `billing.purchase.fulfilled/refunded` | orderId, billingOwnerId | billing | notifications, rewards |
| `billing.subscription.activated/expired` | entitlementId, billingOwnerId | billing | notifications |
| `wallet.balance.changed` | walletId | wallet | notifications (selected cases only) |
| `feedback.submitted/updated/replied` | feedbackId, userId | admin/feedback | admin, notifications |
| `admin.case.decided` | caseId, subjectType, subjectId | admin | notifications if no canonical equivalent |
| `reward.eligible/claimed/granted/redeemed/expired/revoked` | userId, eventDefinitionId, grantId when available | rewards | notifications |
| `reward.referral.qualified` | referralId | rewards | rewards, notifications |
| `chat.message.created` | conversationId, messageId, senderId | chat | realtime, notifications |
| `chat.message.reported` | reportId, conversationId | chat | admin |

Slash suffixes above denote individual registered event types, not wildcard strings. Each payload validates against its schema. Multiple domain facts from one transaction may be appropriate, but recipients must not get duplicate alerts for equivalent business facts; choose canonical notifications per transition. Do not emit one fake event per UI click. Reminder scheduling is notification-owned, with source deadline/version and revalidation on dispatch.

## 4. Shared interfaces and feature-off behavior

```ts
can(actor, permission, resourceRef): Promise<boolean>
canPlatform(actor, permission, caseRef?): Promise<boolean>
resolveResourceLink(actor, resourceRef): Promise<string | null>
// optional service ports; typed "unavailable" when not implemented
getModuleCapabilities(): {admin:boolean,rewards:boolean,notifications:boolean,realtime:boolean,chat:boolean}
```

- Chat sends durable messages even if socket or notifications unavailable; REST history and cursor polling fallback. Notifications work without chat/rewards; consumers skip unknown disabled domain capabilities rather than crashing. Admin page shows unavailable module instead of broken navigation. Rewards claims work without notification delivery. Source domains emit committed events regardless of UI module flags where feasible, but disabled consumers are skipped or intentionally buffered according to documented cutover policy; no indefinite unbounded backlog.
- Feature flags: `platform_admin_enabled`, `rewards_enabled`, `reward_referrals_enabled`, `reward_checkin_enabled`, `reward_capacity_enabled`, `notifications_enabled`, `notification_email_enabled`, `realtime_enabled`, `chat_enabled`, `chat_attachments_enabled`. Separate flags for new writes and existing read access if obligations exist. Disable marketing grants without revoking earned rights. Security fixes are not optional flags.
- Realtime transport owned by Notifications branch (reuse existing if present), chat registers authorized subscriptions after merge. Prefer authenticated WebSocket/Socket.IO only if compatible with repo; no new provider required. REST/polling remains baseline. Redis adapter only if multiple instances; no requirement to deploy a second VPS. Validate session/origin on connection, per-resource subscriptions and every write; invalidate subscriptions on membership/session changes. Reconnect reconciles from DB, not assumed guaranteed delivery.

## 5. Cross-feature acceptance suite

1. Existing users, content, plans, wallets, media and team flows remain intact; all flags off yields original workflow.
2. Verification request appears in admin, authorized decision changes canonical state, user gets one correct notification and any eligible reward once.
3. Accepted offer creates one assignment conversation; creator/hiring staff can exchange messages, third party denied, notification recipient excludes sender, no duplicates on retries.
4. Removed brand member or suspended account loses live and REST access immediately; historic records retained according to policy. Old notification link never bypasses access.
5. Feedback submit routes to unified inbox; staff reply appears in user's own ticket and notification; internal notes never exposed.
6. Referral qualification consumes real backend facts; replay and concurrent claim do not mint duplicate credits; reward lot expiry cannot touch purchased balance.
7. Coupon checkout / campaign reward uses canonical billing or capacity service; retries, payment failures, quota exhaustion and refund/reversal are safe; no reward treated as cash revenue.
8. Stop worker/socket, commit business action, restart; durable outbox recovers; no duplicate side effects. Test mixed-version deployment and flags disabled.
9. Load test inbox/chat with representative beta volume, record CPU/RAM/DB/queue latency; establish budgets from actual VPS measurements before rollout. Test backup/restore, privacy export/deletion and audit visibility.

## 6. Delivery checklist for every agent

Read this file and its branch spec, inspect actual code, list missing/extension work and conflicts, agree on any shared contract change before editing. Add migration, unit/integration/E2E tests, env example (no secrets), feature flag, API schemas, and rollout/rollback notes. No destructive migration. No fake production data. Run existing lint/typecheck/build/tests. Report exact files, migrations, commands and unresolved blockers in PR; never claim successful tests not run. Keep locale and existing design system. Do not implement future phases automatically.
