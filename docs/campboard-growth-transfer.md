# CampBoard growth & ownership transfer

Implements `plannity-campboard-growth-transfer-spec.md`: public campaign links (A), quick register & apply (B), the Agency review portal (C) and campaign ownership transfer (D). Everything is server-only (not in the mock API contract) and off by default.

## Feature flags & rollout

| Flag (capability) | App setting | Env fallback | Turns on |
|---|---|---|---|
| `campboard_public_apply` | `campboardPublicApplyEnabled` | `CAMPBOARD_PUBLIC_APPLY_ENABLED` | `/campaign/:slug`, quick apply, Share tab public-link panel, sourcing record, wizard screening questions, `/c/:id` → `/campaign/:slug` redirect |
| `campboard_external_review` | `campboardExternalReviewEnabled` | `CAMPBOARD_EXTERNAL_REVIEW_ENABLED` | Reviewer links, `/review/*` portal, brand screening box |
| `campboard_transfer` | `campboardTransferEnabled` | `CAMPBOARD_TRANSFER_ENABLED` | Staff page *Campaign transfers*, `/app/transfers/:id` |

| Setting | Env | Default |
|---|---|---|
| `campboardSourcingBrandIds` | `CAMPBOARD_SOURCING_BRAND_IDS` (comma-separated brand documentIds) | empty |
| — | `CAMPBOARD_REVIEW_INVITE_DAYS` | 7 (1–30) |
| — | `CAMPBOARD_REVIEW_SESSION_HOURS` | 12 (1–72) |
| — | `CAMPBOARD_TRANSFER_PROPOSAL_DAYS` | 7 (1–30) |

All three flags also need `CAMPBOARD_ENABLED`. The app reads them from `GET /api/campboard/growth/status` (via `server/api/features.get.ts`).

Suggested order: public apply for the sourcing brand only → external review → transfer. Each flag can be switched off on its own; existing data stays.

## Data model (additive)

New collections (`server/src/api/campboard/content-types/`):

- `cb_campaign_sources`: one per campaign (unique `campaign_id`). Holds the hiring party, payer, permission status (`PENDING`/`CONFIRMED`/`REVOKED`), an internal evidence reference, disclosures and `version`.
- `cb_campaign_review_grants`: one per invited reviewer. Stores the link only as `token_hash` (sha256, unique), plus the OTP hash, attempts, sends, scopes, expiry, revocation and claim request.
- `cb_campaign_review_sessions`: `session_hash` (unique), expiry and revocation.
- `cb_campaign_review_events`: append-only review history (actor type, action, from/to state, overlap, note changed).
- `cb_campaign_transfers`: proposal → accept → execute. Holds `campaignVersion` and a unique `completion_key`, plus the dependency snapshot and history.

New fields:

- On campaigns: `publicSlug` (unique partial index), `originalBrandId` (backfilled at boot), `resultDueOn` and `ownerChangedAt`.
- On applications: `quickApply`, `answers`, `socialSnapshot`, `noticeVersion`/`noticeAckAt`, `newCreator`, `flags`, `externalOverlap`, `outcome`, `reviewNote` (private), `overdueNotifiedAt`.
- On the brief: `questions` (max 5).
- On notification categories: `STAFF`. It was missing from the notification schema, which also broke in-app *and email* staff approval alerts. Fixed here.

Indexes and the backfill live in `server/src/campboard-growth/index.js`. Pure rules (slugs, secrets, OTP, criteria, review transitions, transfer blockers) live in `rules.js`. The service is `service.js`.

## A. Public campaign link

- `GET /api/campboard/public/c/:slug` (open):
  - **Open** campaign: the public listing plus `sourced`, `hiringParty`, `publisher`, `payer`, `notice` (who receives applicant data), `questions` and `requiredPlatforms`.
  - **Closed** campaign: a minimal card.
  - Anything else (draft, cancelled, hidden, archived brand, link off): 404.
- The slug is created the first time the brand turns the public link on, and never changes, including across transfers.
- The page is SSR for link previews (OG title/description) with `noindex, nofollow`. A missing slug returns HTTP 404.
- **Sourcing brands** (listed in `campboardSourcingBrandIds`) must record the hiring party and confirm permission with an evidence reference before publishing. Otherwise publish returns `409 SOURCE_PERMISSION_REQUIRED`.
  - A material change (hiring party or evidence) resets the status to `PENDING`.
  - The evidence reference is never public.

## B. Quick apply

Decided 2026-12-16: checks are deferred to the offer.

- `GET /public/c/:slug/apply` returns the prefill context. `POST` submits the application.
- Requires a confirmed account (Google, or a confirmed email). Not allowed for members of the owning brand.
- Creates a minimal profile (`HIDDEN` / `PRIVATE`; never listed) and self-reported channels (`UNVERIFIED`, `USER_REPORTED`).
- One application per creator and campaign. A repeat returns the same receipt (`existing: true`).
- If the same platform+handle is on another profile, the application is flagged `DUPLICATE_SOCIAL`. Accounts are never merged.
- `noticeVersion` (`2026-12-apply-v1`) and `briefRevision` must match, otherwise the response is `409 NOTICE_CHANGED` / `VERSION_CONFLICT`.
- **Offer gate:** `sendOffer` already required identity `VERIFIED`. For quick-apply applications every selected social must also be `VERIFIED`, otherwise `409 VERIFICATION_REQUIRED` with `fieldErrors.socials = verify_first`.
- **Return path:** `/campaign/<slug>/apply` is allowlisted in `safeNextPath`/`safeNext`, and the draft is kept in `sessionStorage` while the creator signs in.

## C. Agency review portal

Decided 2026-12-16: one-time email code, no Plannity account.

1. The brand calls `POST /campaigns/:id/review-invitations` with email, name, days and scopes (`read` is always included; optional `note`, `overlap`, `decide`).
   - The link `…/review/<43-char secret>` is returned **once** and emailed.
   - Only its hash is stored. A campaign can have at most 10 live links.
2. `/review/<token>`: the BFF calls `start` and moves the secret into an HttpOnly cookie (`path=/api/review`, 30 min). The address bar is replaced with `/review`.
   - A 6-digit code is sent: 10 min validity, 5 tries, 5 sends per hour.
   - With mail off, the code is printed by the dev mailer in the Strapi log (non-production only).
3. `verify` creates a session of up to 12 h (never past the grant expiry), stored in the HttpOnly cookie `plannity_review`.
4. Portal:
   - Summary counts, filters (state, platform, overlap, criteria) and paged applicants.
   - Criteria are pass/fail/unknown hints. Notes and overlap are internal.
   - Actions: shortlist, select, reject, and batch with a preview/confirm step.
   - Every change carries `expectedVersion`, otherwise `409 VERSION_CONFLICT`.
5. **Claim:** a reviewer signed in to Plannity with the *same email* can ask to move the campaign to a brand they own. This only records a request that staff see under *Requests*.

Security:

- Review responses are `no-store`, `no-referrer` and `noindex`, and `/review` is excluded from page telemetry.
- An unknown or revoked link gets a generic `410 LINK_INVALID`.
- Applicant emails are never exposed.

**States** (`rules.logicalState`):

| State | Applies when |
|---|---|
| `submitted` | `APPLIED` |
| `shortlisted` | `SHORTLISTED` |
| `selected` | `outcome = SELECTED` |
| `rejected` | `REJECTED` |
| `withdrawn` | `WITHDRAWN` |
| `offered` | `OFFERED` |
| `hired` | `ACCEPTED` |
| `result_unconfirmed` | Open application after `resultDueOn`. **Never shown as a rejection.** The creator gets “ยังไม่ได้รับผลจากผู้ว่าจ้าง” (`cb.result_overdue`). |

Permission matrix:

| Action | Reviewer | Brand (`campaign.review`) | Staff |
|---|---|---|---|
| read applicants | `read` | ✓ | — |
| note | `note` | ✓ | — |
| overlap | `overlap` | ✓ | — |
| shortlist/select/reject | `decide` | ✓ | — |
| reopen | ✗ | ✓ | ✓ |
| send offer | ✗ | ✓ (after verification) | — |

## D. Ownership transfer

The staff page `/admin/campboard-transfers` has transfer actions only; there is no campaign create or edit. It needs permission `platform.campaign.transfer` (SUPER_ADMIN).

```
PROPOSED ──accept (dest owner)──▶ ACCEPTED ──execute (staff, step-up)──▶ COMPLETED
   │  └─decline──▶ DECLINED            │ └─blocked/changed──▶ FAILED
   ├─cancel (staff)──▶ CANCELLED ◀─────┘
   └─expiry──▶ EXPIRED
```

**Propose** requires:

- an `authorizationRef`;
- a check that the destination is the hiring party;
- no blockers.

**Blockers:**

- Campaign and source: not a sourcing brand; permission not confirmed; not in a recruitment stage; moderation hold.
- Work already started: open offers, hires, assignments, payments or disputes.
- Another transfer: one is already in progress.
- Destination brand: missing, the same brand, archived, unverified, no owner, or a sourcing brand.

**Accept** (`/app/transfers/:id`, destination owner only) needs the terms checkbox and must match the proposed `campaignVersion`.

**Execute** is one transaction under the `campaign:<id>` advisory lock:

1. The owner is set to the destination. `originalBrandId` and `ownerChangedAt` are set, and the source content link is cleared.
2. Review grants and sessions are revoked. The old team's document requests are cancelled (pending) or revoked (approved).
3. Pre-hire chats move to the destination brand. Pending invitations are re-addressed to the new owner.
4. The transfer is marked `COMPLETED` with a unique `completionKey`, and the audit and outbox facts are written.

What does not change:

- The campaign ID, slug, applications and history.
- Money: credits, fees and payments never move.

Retries and failures:

- Replaying a completed transfer returns the same result.
- `TRANSFER_BLOCKED`, `REAPPROVAL_REQUIRED` and `STATE_CHANGED` roll everything back and record `FAILED` with an audit row.

## Notifications (`nt.tpl`)

| Template | Sent to |
|---|---|
| `cb.application_selected` | Creator |
| `cb.result_overdue` | Creator, once |
| `cb.transfer_proposed` | Destination owner |
| `cb.transfer_accepted` / `cb.transfer_declined` | Proposing staff member (category STAFF) |
| `cb.transfer_received` | New team |
| `cb.transfer_sent` | Old team (no link) |
| `cb.campaign_owner_changed` | Applicants |

Reviewer emails (invite, code, reminder before and after the result date, max 2) go through `services/mail`.

## Analytics

| Event | Source |
|---|---|
| `campaign_public_viewed` | Client |
| `campaign_apply_started` | Client |
| `quick_auth_completed` | Client |
| `campaign_application_submitted` (`quick_apply`, `new_creator`) | Server |
| `agency_review_opened` | Server |
| `agency_applicant_reviewed` | Server |
| `applicant_overlap_marked` | Server |
| `application_result_resolved` | Server |
| `campaign_transfer_proposed` / `_accepted` / `_completed` / `_failed` | Server |
| `agency_repeat_campaign_published` | Server |

Funnel `campboard_public_apply`: viewed → started → submitted.

## UI map

| Route / component | Purpose |
|---|---|
| `pages/campaign/[slug]/index.vue` | Public page (SSR, sticky apply on mobile, share) |
| `pages/campaign/[slug]/apply.vue` | Sign in → form → receipt |
| `pages/review/[token].vue`, `pages/review/index.vue` | Reviewer code entry + portal (layout-less) |
| `components/cbg/CampaignShare.vue` | Campaign page tab **Share & review** (public link, result date, sourcing record, reviewer links) |
| `components/cbg/ScreeningBox.vue` | On each applicant card (quick-apply badge, duplicate flag, answers, overlap, note, select/reopen) |
| `components/cbg/QuestionsEditor.vue` | Wizard eligibility step |
| `pages/app/transfers/[id].vue` | Destination owner accept/decline |
| `pages/admin/campboard-transfers.vue` | Staff: propose / history / requests |
| `server/api/review/[...path].ts` | Review BFF (cookies, CSRF header, secret never in page JS) |

Locales: `locales/growth.{th,en}.ts` (`cbg.*`), plus the new `cb.errors` / `cb.fieldErrors` codes and `nt.tpl` keys.

## Tests

- `server/test/growth.test.js`: rules (slugs, secrets/OTP, scopes, questions/answers, criteria, review transitions, logical state, transfer blockers).
- `server/test/platform.test.js`: capabilities.
- End-to-end run (2026-12-16): a temporary Strapi with flags on and mail off, using `@plannity.test` accounts; all test data was removed afterwards. It covered:
  - the sourcing publish gate;
  - the public page (no leaks) and quick apply (idempotent, duplicate flag, hidden profile);
  - the review link (hash only, OTP from the dev mail log, wrong code, no session);
  - select, notes, overlap, batch, stale version and the offer gate;
  - the full transfer path (not accepted, accept, execute, replay, slug and ID kept, access revoked, link still works);
  - notifications and outbox.

## Deviations / not done

- Work stayed on the current branch with no separate PRs (the spec suggests per-module branches).
- A review link can be reused until it expires; each visit needs a fresh email code.
- Not implemented:
  - Reviewer CSV export.
  - CSV import of external applicants (P1).
  - The transfer banner on the dashboard (the notification links to the proposal instead).
- `under_review` is not a separate state; it maps to `submitted`.
- Reviewer claims show brand and campaign IDs to staff, not names.
