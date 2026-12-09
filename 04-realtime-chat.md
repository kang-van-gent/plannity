# Plannity — Real-time Workroom Chat

Version 1.0 | Branch `feature/realtime-chat` | Proposed delta
Read `00-shared-integration-contract.md` and `03-notifications.md`. Chat owns conversations/messages/read cursors and scoped access, not generic notification delivery or realtime infrastructure. Reuse existing gateway if available; REST and polling allow independent development and merge. This is work-related messaging, not a general social DM network.

## 1. Product scope and entry points

Enable brand/agency and creator to resolve issues about briefs, revisions, shipping, deadlines and payment inside a specific workroom. P0 one conversation per accepted assignment; participants are assigned creator and authorized hiring-side members. Add Chat tab in assignment detail, global `/app/messages` inbox, unread count and link back to original work. P1 optional pre-acceptance conversation for explicitly invited/shortlisted creator with consent (not all applicants), and dispute support thread through scoped staff assignment. P2 attachments, mentions, typing, read receipts improvements and additional brand internal channels if validated. Existing feedback ticket asynchronous replies remain separate. No mass broadcast, cold DM, public creator directory messaging, group chat of all campaign applicants, calls, auto-translated content or arbitrary admin access in P0. User can always report abuse and contact support. No requirement to install new server or video storage.

## 2. Conversation lifecycle and access

Conversation type `ASSIGNMENT` keyed by assignmentId, created idempotently when assignment exists after accepted offer (`campaign.assignment.created` canonical); if worker not ready, lazy ensure via authorized endpoint and unique constraint. Never create a room on generic campaign publish or application. Each assignment has independent conversation; creator A cannot view creator B in same campaign. Brand employees use current brand membership + `campaign.chat.read/send` permission + campaign assignment access; membership alone insufficient, Viewer no send unless explicitly granted. Creator must match assignment's creatorUserId; no membership grant to brand media or finance. If staff member joins mid-campaign, access to prior workroom history only if granted current assignment permission and business policy; explicitly display history visibility to participants. Membership removal revokes history, send and realtime access immediately; retain messages for remaining authorized parties. Active user can switch brand contexts without leaking other tenant messages. Staff can inspect only reported messages and limited case-related context via admin permission, reason and audit; no global message search or silent staff participation. If support needs to speak, use distinct disclosed support participant or dispute thread (P1).

States OPEN, READ_ONLY, ARCHIVED. Keep completed/cancelled assignments readable to authorized parties. Proposed keep chat open 30 days after closure for follow-ups; then read-only; unresolved dispute keeps thread available for authorized parties until resolved. Source lifecycle version revalidation. Suspended users cannot send; read-only access to obligations via documented support route if allowed by account policy. User can mute notifications without losing ability to report/resolve work. Block/report harassment can restrict new send while preserving formal dispute and support routes; moderation decision scoped, not automatic deletion of assignment. Feature off new writes, existing history remains safely available when required. Do not use chat messages to change agreement/fee, accept delivery or confirm payment: link to canonical action buttons in workroom. Chat is not proof that payment occurred.

## 3. UX

Inbox split list/thread desktop, stacked mobile. List: campaign/assignment title, counterparty display name, preview (safe plain text), unread count, last activity and status. Filters unread, campaign, creator/brand mode; pagination, archived toggle. Thread header links to assignment, work status and report action; clearly distinguish hiring side/creator/support. System events such as draft submitted or revision requested can appear as read-only typed timeline references (optional P1) generated only from trusted domain facts; not editable impersonation. Composer multiline text, keyboard send/shift-enter, pending/sent/failed with retry same clientMessageId, no pretend send before commit. Show connection status, reconnect and offline draft locally only if existing safe storage; no persist sensitive text in browser storage by default. P0 plain text + validated safe HTTPS external link rendered as text or sanitized link, no previews/fetch. Link to existing deliverable/media rather than duplicating files. No national IDs, bank credentials or passwords in chat guidance; payment proof remains restricted existing payment evidence flow. Report message with reason and optional comment; show submitted confirmation and support path. Read only after thread actually visible; do not mark read merely from socket receipt. Accessibility, localized dates and clear empty states.

## 4. Logical data model

```text
Conversation(id, type, assignmentId?, contextType, contextId, state, nextSequence,
  lastMessageSeq, lastActivityAt, createdAt, archivedAt?, version)
ConversationAccess(id, conversationId, userId, sourceType, sourceId, state, createdAt, revokedAt?) # optional derived/cache, never authorization source
ChatMessage(id, conversationId, seq, senderUserId?, type TEXT|SYSTEM,
  clientMessageId?, bodyText?, systemEventId?, createdAt, moderatedAt?, moderationState)
ChatReadCursor(conversationId, userId, lastReadSeq, updatedAt)
ChatMute(conversationId, userId, mutedUntil?)
ChatReport(id, conversationId, messageId, reporterId, reasonCode, description?, status, createdAt, caseId?)
ChatAttachment(id, messageId, existingMediaRevisionRef?, scopedAttachmentRef?) # P1/P2 only
```

Unique `(type,contextId)` for one assignment thread, FK to assignment; `(conversationId,seq)`, `(conversationId,senderUserId,clientMessageId)` for user messages; unique system event per thread; read/mute unique conversation/user; report unique reporter/message for active report (support reopen policy). Index conversation context/last activity, messages conversation/seq, cursor user, report state/date. Use actual schema conventions; no generic public Strapi CRUD/populate. Do not store duplicate full brand/user profile or creator financial data. ConversationAccess if used is a projection/cache; current domain authorization required on every request. No automatic cascade deletion of messages when user membership changes. No user message edit/delete P0 to preserve work history; reported moderation can hide text with tombstone, retain restricted evidence per policy. Privacy/export/deletion and legal hold reviewed before launch; proposed retention 180 days after work closure subject to dispute/contract obligations and existing privacy policy. Clearly communicate retention; no end-to-end encryption claim; TLS transport, protected private DB/storage, least privilege and backups. Audit sensitive staff reads without logging raw message contents.

## 5. Send, read, retry and realtime

REST send is authoritative: validate auth/permission/context state, trim and validate plain text (config max 2,000 chars), reject empty and unsafe controls, rate limit (proposed 30 messages/min per user plus thread/IP limits), require random clientMessageId. In transaction lock conversation, recheck state/permission as feasible with canonical membership version/lock, assign next monotonic sequence, insert message, update last activity, append `chat.message.created` with IDs only. Return committed message and seq. Same idempotency key + same body returns original; same key different body conflict. Retry after network loss reuses key; no ghost message. No network in transaction. If conversation permissions revoked concurrently, serialize against source permission change where feasible or recheck version before commit; gateway invalidation and API read deny immediately. Never trust client senderId, timestamp or seq. No user-supplied system message. Cursor history `beforeSeq` older, `afterSeq` catch-up; sorted stable, page max 100. Read cursor only monotonic max(existing, validated visible seq ≤ lastMessageSeq); cannot advance another user's cursor. Unread counts only visible other-sender messages after cursor (system inclusion explicitly define; default actionable system messages only), avoid scanning unbounded history; compute indexed query, cache only measured need. Multiple tabs converge.

Use shared gateway: server-authorized `chat:conversation:{id}` subscription, verify current permission on join/delivery and invalidate on team/session change. After commit worker emits minimal `chat.message.changed` hint with conversationId/messageId/seq; client fetches scoped API and dedups by id/seq. Never broadcast message body to generic user channel or arbitrary room. Missing/out-of-order socket hints trigger catch-up using last seen seq; reconnect fetch history and unread counts, no gaps. Chat send remains REST and works when realtime disabled. Poll only active visible thread 3–5s and inbox slower (config), backoff/stop hidden; avoid excessive requests. Typing indicator P1 ephemeral, rate-limited, auto expiry, never stored or notified. Read receipts P1 show read status only to authorized conversation participants and follow privacy preference; no global online presence. Use existing gateway, do not introduce competing socket library or Redis cluster unless required. Notifications branch consumes `chat.message.created`, sends grouped alert to authorized recipients except sender, suppress toast for active visible conversation when possible but preserve durable unread; respect mute, no full message preview in email/push. Notification failure does not block chat.

## 6. Abuse, attachments and admin integration

Report creates scoped ChatReport and outbox event → Admin review queue. Author cannot report non-visible message. Staff sees reported message plus minimal surrounding context needed for case, records reason, no unrelated conversations. Moderator may hide message, restrict send or escalate account via canonical service; preserve original restricted evidence and audit. Inform parties as appropriate without disclosing reporter private details. Support case/dispute reference links only authorized resources. No AI scanning/private content sharing with external providers by default. P0 external HTTPS link allowlist following existing media spec; no backend URL fetch/redirect preview/proxy, XSS escaping, noreferrer. Attachments disabled initially. If later enabled: reuse private media adapter and quotas, explicit chat-scoped ACL not brand library access, small file types and max bytes configurable, validation/quarantine/malware review, signed URL after current permission check, no executable archives/raw video, cross-tenant attachment permission tested, sender billing owner resolved by canonical policy. No new public bucket, no automatic screenshot or slip collection. Report attachments separately scoped.

## 7. API delta

```http
GET /chat/conversations?cursor=&context=&unread=
POST /assignments/:id/conversation/ensure  # optional lazy creation, authorized
GET /chat/conversations/:id
GET /chat/conversations/:id/messages?beforeSeq=&afterSeq=&limit=
POST /chat/conversations/:id/messages      # clientMessageId, bodyText
POST /chat/conversations/:id/read           # throughSeq
PATCH /chat/conversations/:id/mute
POST /chat/conversations/:id/messages/:messageId/report
GET /chat/unread-count
GET /admin/chat-reports/:id/context         # case-bound permission/audit
POST /admin/chat-reports/:id/decision       # adapter to canonical moderation
```

Use auth, CSRF, error envelope, scoped field serialization; return `CHAT_READ_ONLY`, `MESSAGE_TOO_LONG`, `RATE_LIMITED`, `IDEMPOTENCY_CONFLICT`, safe 403/404 for unauthorized. No client join by arbitrary user ID or create arbitrary recipient list. Register gateway hooks and admin slot only if corresponding module available. Event names and schemas from shared catalog. No double implementation of notification delivery or dispute/payment transitions.

## 8. Tests, rollout and definition of done

- Accepted assignment creates one conversation despite duplicate events/lazy ensure race. Pending/rejected applicant has no access; creator A cannot see creator B; unrelated brand, viewer and removed member denied both REST and socket.
- Two concurrent sends get distinct ordered seq; retry after response loss no duplicate; same key different body rejected. Read cursor monotonic; unread counts consistent across tabs.
- Offline/reconnect catches missed messages; polling works without notifications gateway; active thread doesn't flood alerts. Stop worker, send messages, restart and recover events exactly once in effects.
- Permission revocation invalidates subscriptions immediately; suspended user cannot send; archived/closed work retains authorized history; no unauthorized stale notification links.
- XSS payload renders text; rate limits and message bounds enforced; malicious URLs not fetched; attachment flags off; no full chat body in logs or outbox.
- Report appears in admin case queue; staff only reported context with audit; ordinary support/brand owner cannot inspect others. Moderation tombstone and dispute source state correct.
- User can resolve work revision issue through chat then use formal deliverable/payment action; chat alone cannot mark payment confirmed or change brief. Existing CampBoard flows remain green.
- Load test representative concurrent conversations, memory, DB query time, connection count, polling and reconnection; keep VPS budgets measured; feature flag staged rollout and rollback without lost messages.

P0 order: access adapter + schema → REST send/history/read → assignment integration and inbox UI → gateway adapter + notification event → report/admin adapter → regression. P1 pre-acceptance/dispute/typing only after consent, abuse and authorization tests. P2 attachments after storage policy readiness.
