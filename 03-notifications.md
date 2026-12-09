# Plannity — Notification Center & Realtime Gateway

Version 1.0 | Branch `feature/notifications` | Proposed delta
Read `00-shared-integration-contract.md`. Extend existing notification primitives and outbox if available. Own shared delivery and realtime gateway; chat uses it rather than installing another gateway. Do not create domain status changes from notification actions.

## 1. Scope

P0 persistent in-app inbox, unread count, user-specific routing, read/all-read, settings, deadline reminders, reliable retries and generic realtime transport with polling fallback. P1 transactional email/digest using existing provider; P2 browser push and optional channels after demand/cost/security review. Do not send marketing email merely because user registered; respect consent and preferences. No SMS/LINE bot requirement. Do not implement chat storage. App users can have several account modes/brands; inbox is user-scoped, optional filters by workspace/context. Platform staff queues remain staff-only; user notifications never reveal internal audit or reviewer notes.

## 2. UI and interaction

Header bell shows exact or bounded unread count (99+ display only), dropdown latest 5–10, full `/app/notifications` with All/Unread, category, workspace filters. Group similar events visually (e.g. new applications) without losing underlying actionable facts. Each row shows localized safe title/body, timestamp, read state, context label and authorized action link. Keyboard navigation, responsive mobile, empty/error/loading, mark individual/all read, refresh fallback. Click marks read and navigates only through server-validated typed resource route; expired/missing/revoked access gets safe message. Do not execute offer acceptance/payment on clicking notification link. Separate inbox from chat unread count to avoid double counting; chat icon links inbox/conversations. Unread badge driven by durable state. Settings `/app/settings/notifications` category/channel toggles, digest frequency, optional quiet hours timezone. Mandatory essential service/security notices cannot be fully disabled where necessary; nonessential can mute. Internal campaign/task updates remain available on workroom even when alerts disabled.

## 3. Recipient and event matrix

Use shared event catalog, domain queries and canonical permission service. Resolve recipients server-side from actual actor, creator, membership, case, billing owner. Exclude actor by default (exceptions: own verification/payment receipt/reward). Deduplicate per user even if multiple roles. Resolve at event handling and recheck at read/send; no broadcast to every brand member or creator.

| Trigger | Recipients | Delivery default |
|---|---|---|
| Team invitation created | Existing invitee, or existing invite email flow | In-app + invitation email if existing service |
| Invitation accepted / membership change | Inviter/authorized team managers, affected member | In-app |
| Content task assigned / review requested | Assigned user / authorized reviewer | In-app |
| Content review decision | Submitter and current assignee | In-app |
| Verification requested | Assigned staff / queue, not public user broadcast | Admin queue |
| Verification decided/revoked | Affected creator or authorized business contact | In-app; essential email optional |
| Campaign application created | Authorized campaign hiring reviewers | In-app grouped/digest |
| Application decision / offer | Affected creator only | In-app; offer deadline email optional |
| Offer accepted/declined/expired | Counterparty and authorized assignment manager | In-app |
| Assignment/shipping update | Affected creator and relevant hiring assignee | In-app |
| Deliverable submitted | Assigned reviewer/hiring team permission | In-app |
| Revision requested / approved / accepted | Affected creator; relevant reviewer when appropriate | In-app |
| Deadline upcoming/overdue | Responsible party, optionally hiring manager | In-app; preference email |
| Amendment request/decision | Counterparty | In-app |
| Payment submitted | Assigned creator | In-app; no raw amount/bank data in email by default |
| Payment confirmed/disputed | Relevant finance/assignment manager; dispute staff queue | In-app |
| Dispute opened/updated/resolved | Authorized parties and assigned staff | In-app, important optional email |
| Billing fulfilled/expired | Billing owner, explicitly authorized finance contact | In-app; transactional email optional |
| Reward eligible/granted/expiring | Beneficiary/authorized billing owner | In-app; promotional email opt-in |
| Feedback reply/status | Feedback author | In-app |
| Chat message created | Authorized conversation participants except sender | In-app grouped unread; no email per message |

Use canonical event type per business transition to avoid double notifications from review case + verification, assignment created + offer accepted, etc. Map muted categories and exclusions; do not suppress required contractual notices. Respect sensitive subject visibility: names/amounts only in authorized app views, generic email and notification text if context sensitive. No message body, private draft links, slips, verification evidence in event payload or push/email previews.

## 4. Reminder jobs

Deadline candidates are read from canonical offers, assignment deliverables, payment due dates, approved amendments and reward expiry. Configurable schedule e.g. 24h and 2h before offer/delivery deadline, 1 overdue reminder/day max for 3 days, promo expiry 7/1 days (opt-in). Use persisted ReminderJob or existing scheduler with unique `(sourceType, sourceId, deadlineVersion, reminderKind, recipientId)`, dueAt UTC. Source change cancels/replaces pending jobs; before dispatch reload current state, due date, version, recipient permissions, completion/cancellation and quiet hour policy. Stale job becomes skipped, not sent. A reminder does not mutate domain deadlines. Do not send retrospective flood after downtime; coalesce to current overdue alert and record skipped jobs. For fixed-date local tasks respect timezone, use canonical UTC conversion. No per-user cron explosion; indexed due scan, bounded batch, worker lease and restart recovery.

## 5. Persistence and delivery

```text
Notification(id, userId, category, templateKey, templateVersion, sourceEventId?,
  semanticKey, resourceType?, resourceId?, brandId?, safeParams, priority,
  createdAt, readAt?, hiddenAt?, groupKey?)
NotificationPreference(userId, category, channel, enabled, digestMode, quietStart?, quietEnd?, timezone)
NotificationDelivery(id, notificationId, channel, status, attempts, providerRef?, nextAttemptAt?, leaseUntil?, errorCode?)
NotificationReminder(id, sourceType, sourceId, sourceVersion, recipientId, kind, dueAt, state)
```

Unique `(userId, semanticKey)`; semantic key from canonical fact/recipient/category (same replay stable, separate revisions distinct); delivery unique `(notificationId,channel)`; reminder composite unique above. Index `(userId,createdAt,id)`, partial unread `(userId,createdAt)` and delivery/reminder due indexes. Paginate stable cursor. Avoid global counters; compute indexed unread initially, cache only if needed and reconcile. Mark-read scoped owner only, idempotent, `read-all` uses cutoff snapshot (new arrivals remain unread); mark group read explicitly with cutoff. Hide revoked resources at list/read or render generic no access without sensitive params; recompute count consistently. Notification is not audit/event source. Proposed retention 90 days for read routine notices, longer for unread essential if policy permits; implement configurable policy and preserve source data. Delete user notifications on appropriate account deletion subject to necessary obligations. Do not store raw PII in templates, logs or delivery errors.

Consumer creates notification and delivery intents atomically with receipt, not network. Retry transient email/provider errors bounded exponential with jitter, permanent invalid address/bounce skip and record; provider idempotency if available; ambiguous timeout reconcile instead of blindly resending critical mail. In-app persists even if email fails. Staff health page aggregated queue/backlog/failure counts, sanitized errors, authorized replay of delivery only, not business event. Digest groups by user/category/period, revalidate at send. Existing security/email verification and invitation transport stays authoritative; avoid duplicate mail. No mandatory new provider; email flag off until configured.

## 6. Shared realtime gateway

Use actual repository-compatible transport (existing gateway preferred; otherwise authenticated WebSocket/Socket.IO adapter). Single gateway for notifications and chat; low VPS footprint. HTTP persistent writes remain source of truth, socket only change hints/read cursor and optional ephemeral signals. Session handshake checks current identity, origin allowlist, cookie CSRF/token rules; do not pass long-lived secrets in query/logs. Server joins own `user:{id}` channel; never allow arbitrary room join. For chat use registered authorizeRoom callback (chat branch) on subscription and send, revoke on membership/suspension/session invalidation. Recheck authorization per delivery or use immediate invalidation plus periodic short lease; stale permission fail closed. No cross-tenant broadcast. Rate limit connections/reconnects, messages per user/IP, max subscriptions, heartbeat and idle timeout; set payload size/backpressure limits. Horizontal Redis adapter only when needed; existing single VPS first. Socket outage fallback cursor polling: notifications latest every 30–60s while active, chat active thread 3–5s configurable with exponential backoff and visibility awareness; stop when hidden/offline/terminal and avoid duplicate poll across tabs where practical. On reconnect fetch unread count and changes from durable API; socket delivery not guaranteed. Keep payload hint `{type, resourceId, version?}`; fetch content via scoped REST. No ephemeral signals persisted in generic notifications. Gateway interfaces register handler/authorize/publish, no chat module import in core transport; if chat off reject chat subscriptions. Monitor connection count, queue lag, reconnects and CPU/RAM; load test on staging matching actual VPS. Feature flag gateway off still supports entire inbox.

## 7. API delta

```http
GET /notifications?cursor=&category=&brandId=&unread=
GET /notifications/unread-count
POST /notifications/:id/read
POST /notifications/read-all         # cutoff returned from list/count
GET /notifications/preferences
PATCH /notifications/preferences
GET /admin/notifications/health
GET /admin/notifications/failures
POST /admin/notifications/deliveries/:id/retry
```

No client create/send endpoint. Resolve user from session, not query body. Return safe resource descriptors and route from resolver; never arbitrary redirect URL. Respect canonical error format, CSRF, rate limits and auth. Emit no marketing rewards for notification reads. Realtime client receives `notification.changed`, `notification.unread.changed`, and after chat integration `chat.message.changed`, `chat.read.changed` hints, no full sensitive payload. Use existing i18n th-TH and template fallback; escape all dynamic content, plain text not arbitrary HTML.

## 8. Acceptance / rollout

- Two user types, several brand memberships; correct recipients, sender excluded and duplicates removed. Invite unknown user uses existing email path only.
- Replay source event 10 times → one notice per intended recipient; source commit succeeds while worker down, catches up later. Out-of-order events do not resurrect outdated action.
- Mark read/all-read race preserves newly created unread; unauthorized ID denied; old notification inaccessible after removal.
- Reminder reschedule/completion/cancellation prevents stale send; timezone/quiet hours/downtime tested.
- Socket connection from unauthorized origin, invalid session, guessed room, revoked membership fails. Reconnect sync from DB; no duplicate UI; polling works with gateway off.
- Email opt-out, bounce/retry, digest grouping and redacted payload tested; email failure never blocks source.
- Chat/rewards/admin flags individually off: no import crash; admin health safe; notifications delivered for existing core features.
- Benchmark pagination, unread query, queue throughput and gateway memory; no unbounded list, timer or room. Regression suite and migration/rollback notes.

P0 order: reuse/add inbox schema → consumer/recipient registry → UI and read/preferences → reminders → gateway + fallback → integration. P1 email/digest; P2 push only after explicit consent design.
