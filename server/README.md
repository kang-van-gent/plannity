# Plannity — API (Strapi 5)

Content types, owner-scoped controllers, and bootstrap for the Plannity frontend (`../app`).

## What's here

- **`src/api/*`** — collections from spec §16:
  - user-owned: `brand`, `content`, `content-revision`, `holiday`, `promotion-inquiry`, `feedback`, `generation-job`
  - internal (written only by services): `generation-item`, `credit-wallet`, `credit-ledger`, `payment-order`, `payment-event`
- **`src/utils/owner-scoped.js`** — tenant isolation for every user-owned collection:
  - Reads are always filtered to `ctx.state.user`.
  - Another user's record returns **404**, so IDs can't be probed.
  - `owner` is taken from the session, never from the request body.
  - Relations such as `brand` and `content` must point at the caller's own records.
  - Optional optimistic versioning (`409 VERSION_CONFLICT`) and business-rule validation, using the spec error envelope `{error:{code,message,fieldErrors,requestId}}`.
- **`src/api/content/controllers`** — status rules: `scheduled` needs a date, and `published` stamps `postedAt`. (`publishedAt` is reserved by Strapi; the frontend adapter maps between the two.)
- **`src/api/promotion-inquiry/controllers`** — consent is required; reference, status, and `contactConsentAt` are set by the server.
- **`src/index.js` bootstrap** (idempotent):
  - Grants the *authenticated* role only the actions the app uses.
  - Credit, payment, and generation tables are never exposed.
  - Seeds the curated Thai key dates from `src/seed/holidays.json`.

## Verified locally

A throwaway SQLite database was booted with two users. These all behaved correctly:

- isolation on list, get, update, and delete
- cross-tenant relation attach is blocked
- body `owner` spoofing is ignored
- version conflict returns 409
- the status rules are enforced
- the consent rule is enforced
- curated dates are shared and read-only
- anonymous access is rejected
- credit routes are not exposed

## Still to build (spec Phases C–D)

Custom routes the frontend adapter already calls:

- `GET /api/dashboard`
- `/api/generation/jobs` (create/get/list/cancel): reserve credits and enqueue in one transaction, BullMQ worker, outbox
- `POST /api/contents/:id/regenerate`
- `GET /api/contents/export`
- `/api/credits/balance`, `/api/credits/ledger`
- `/api/payments/orders`, `POST /api/payments/webhook` (signature verification, unique event id)
- `POST /api/auth/verify` (idempotent trial grant)
- `PUT /api/me`

Also needed: SQL migrations for the constraints the schema can't express:

- `CHECK (available >= 0 AND reserved >= 0)` on wallets
- unique `(job, ordinal)` on generation items
- the indexes from spec §16

## CampBoard & Creator Workspace

Spec: `plannity-campboard-spec.md`. **Switch it on in the admin: Content Manager → App settings → `campboardEnabled`** (applies within a minute, no restart or redeploy; the app shows or hides the CampBoard menu by itself). While off, the API answers `501 NOT_IMPLEMENTED` and nothing is deleted. `CAMPBOARD_ENABLED` in `.env` is only the fallback when the field is empty.

**8 collections** (admin → Content Manager; tables prefixed `cb_`):

| Collection | Holds | Staff |
|---|---|---|
| Campaign | the listing, current brief + `briefHistory` (every earlier revision) | view |
| Campaign Application | one creator's application **and its offer** (terms snapshot, pay, expiry; older offers in `offerHistory`) | view |
| Campaign Assignment | the shared workroom: `deliverables`, change requests (`amendments`), timeline (`events`) | view |
| Campaign Payment | transfers the brand reports, confirmed or disputed by the creator | view |
| Campaign Dispute | cases either side opens | **set status + outcome** |
| Creator Profile | creator profile + identity verification | **set identityStatus = VERIFIED** |
| Creator Social Account | accounts + bio-code ownership check | **set ownership = VERIFIED** (after seeing the code on the public profile) |
| Creator External Job | private self-reported work, with its payments and expenses | — |

Also: **Brand** has `campboardVerification` (staff set VERIFIED on the brand itself before it can publish), and the user has a private `campboardPrefs` (account types and hiring/creator view). Hooks in `src/services/campboard/bootstrap.js` fill in dates, method and the one-verified-owner key when staff approve.

- **Code:** routes `src/api/campboard/`, service `src/services/campboard/index.js`, pure rules `src/utils/campboard-rules.js` (mirrored by `app/app/utils/campboard.ts`).
- **No generic REST:** these collections have no core routes, only `/api/campboard/*`, so private fields (addresses, payment proof, verification data) never leak through `populate`.
- **Authorization:** brand membership roles (`campaign.read / manage / review / payment_report / finance.read` in `src/utils/permissions.js`) or being the assigned creator; missing and foreign records both answer 404. Only the brand's billing owner can publish (it spends their credits).
- **Money and credits:** integer satang. Publishing charges `CAMPBOARD_PUBLISH_CREDITS` (10) once per campaign through the existing wallet and ledger (`operationKey campaign_publish:<id>`, `refType campaign`). Creator pay is never processed: the brand reports a transfer and the creator confirms it.
- **Concurrency:** capacity, budget, payment and credit changes run in one transaction under advisory locks taken in a fixed order; every change to an assignment is read and saved once under its lock. Postgres unique indexes back one application per creator and campaign, one assignment per application, one publish per campaign and one payment per idempotency key; CHECK constraints cover money. Offer expiry is checked on every request.
- **Test:** `node scripts/seed-test-accounts.js`, start with `CAMPBOARD_ENABLED=true`, then `CAMPBOARD_IT_API=http://localhost:1337/api node --test test/campboard.integration.test.js` (local only: it wipes the CampBoard tables).
- **Not built yet:** notifications, calendar entries for campaign deadlines, a dedicated moderation screen, manual performance metrics (P1), paid applications (flag stays off). Credit reversals stay a manual staff ledger adjustment.

## Platform foundation (events, staff permissions, flags)

Shared by the admin console, rewards, notifications and chat (`00-shared-integration-contract.md`). Code lives in `src/platform/`; import it as `require('./platform')`.

| Piece | File | What it does |
|---|---|---|
| Event catalog | `catalog.js` | Every allowed event type and the IDs its `data` must carry. Rejects unknown types/versions and sensitive keys (messages, tokens, addresses, slips…). |
| Outbox | `outbox.js` | `platform.events(strapi).append(event)` inside the source `strapi.db.transaction`, so the event exists only if the change committed. A dispatcher (every 3 s, `FOR UPDATE SKIP LOCKED`) hands events to registered consumers; one receipt per consumer+event, exponential backoff, quarantine after 8 failures, replay by original id. No Redis needed. |
| Staff permissions | `permissions.js` | `platform.*` permissions and role templates (SUPER_ADMIN, MODERATOR, SUPPORT, FINANCE_REVIEWER, GROWTH_MANAGER). Separate from brand roles. Default deny. |
| Flags | `capabilities.js` | `getModuleCapabilities()`; every flag off unless `"true"`. |
| Links | `links.js` | `resolveResourceLink(strapi, actor, {type,id})` → in-app path only if the actor can open it now, else `null`. |

Tables (Content Manager → *Platform · …*): `platform_domain_outbox`, `platform_consumer_receipts`, `platform_staff`. Unique indexes on event id, receipt key and staff user are created at boot. Tests: `node --test test/platform.test.js`.

## Staff console (`/admin`)

Platform operations for Plannity staff (`01-super-admin-panel.md`): review queue, users and brands, CampBoard reports and disputes, feedback and support, billing exceptions, audit log and staff. It is separate from the Strapi admin panel and from brand roles.

**Turn it on:** Content Manager → App settings → `platformAdminEnabled` (fallback: `PLATFORM_ADMIN_ENABLED=true`). While it is off, every `/api/admin/*` route answers 404, and user feedback keeps working.

**First staff member** (there is no sign-up path for staff):

```bash
npm run staff -- grant you@example.com SUPER_ADMIN --operator your-name   # account must exist with a confirmed email
npm run staff -- list
npm run staff -- revoke someone@example.com --operator your-name
npm run staff -- reset-mfa someone@example.com --operator your-name
```

Then the person opens `/admin` in the app, sets up an authenticator app (TOTP) and saves the 10 one-time recovery codes. Each visit unlocks a 30-minute staff session. Suspending users, billing reconciliation, staff changes, viewing restricted evidence and event replay also need a code from the last 5 minutes.

| Role | Can |
|---|---|
| SUPER_ADMIN | Everything below, plus staff management, audit, sensitive evidence and event replay |
| MODERATOR | Identity, social, business verification; campaign reports; disputes |
| SUPPORT | Feedback and support tickets; user and brand lookup |
| FINANCE_REVIEWER | Payment exceptions (reconcile through the transfer-claim path) |
| GROWTH_MANAGER | Rewards (slot only until the rewards module ships) |

How it works:
- **Access:** user JWT + active `platform_staff` row + MFA session token (HttpOnly cookie in the Nuxt BFF, sent as `x-staff-session` on `admin/*` calls only) + role permission + step-up where needed. Any role change, revocation or MFA reset bumps `sessionEpoch`, which ends that person's console session at once. Nobody can change their own role, and the last active super admin cannot be removed.
- **Review queue:** `platform_review_cases` only points at the real record (creator profile, social account, brand, campaign, dispute, payment order). Cases open from outbox events (`verification.requested`, `campaign.reported`, `campaign.dispute.opened`, `billing.purchase.review_requested`) and from a reconcile scan every 10 minutes. One case per `(caseType, subjectId, reviewCycle)`. A decision needs the case version and the submission version, and commits together with the change to the record, the decision row, the audit row and the canonical event. Staff cannot decide cases about themselves or their own brand or order.
- **Payment exceptions** are never approved from the queue. `/admin/billing` claims the bank transfer through `payment_claims` (one transfer pays one order), then marks the order paid; the existing paid → fulfil hook delivers it once.
- **Campaign reports** come in as `CAMPAIGN_ISSUE` feedback. Hiding a listing (`moderationHidden`) only removes it from discovery; assignments, the workroom and payment obligations are untouched.
- **Feedback:** the old `POST /feedbacks` rating payload still works. Older rows were backfilled to `GENERAL` / `NEW`. Users see their own tickets and `USER_VISIBLE` replies only; internal notes are never serialized to them.
- **Audit:** `platform_admin_audits` and `platform_review_decisions` are append-only; a database trigger refuses `UPDATE` and `DELETE`.

Tests: `node --test test/platform-admin.test.js` (unit). End-to-end (local only; it changes the `*.test` accounts' staff and verification state and creates test orders):

```bash
PLATFORM_ADMIN_ENABLED=true CAMPBOARD_ENABLED=true PORT=1338 npm run start
PLATFORM_IT_API=http://localhost:1338/api node --test test/platform-admin.integration.test.js
```

Rollback: switch `platformAdminEnabled` off. The tables are additive. With the console off, verification can still be done in the Strapi admin as before, and feedback submissions are kept.

## Media library storage (Backblaze B2)

Spec: `plannity-context-backblaze-b2.md` (quota policy: its Appendix A). Code: `src/services/media/`, routes in `src/api/media/`. Brand library images go **directly from the browser to a private bucket**: no image bytes pass through Nuxt or Strapi. They are verified, then shown and downloaded only through URLs that expire after 5 minutes. Existing post images, logos, avatars and payment slips are unchanged; they still use Strapi's upload plugin. Migrating them is a separate branch.

**How an upload works**

- `POST /brands/:brandId/media/uploads` reserves quota and returns a signed PUT URL. The signature covers Content-Type and Content-Length (plus `If-None-Match: *` only when `S3_CONDITIONAL_WRITES=true`). A presigned PUT is a bearer URL: it can be replayed until it expires (5 min) and isn't a hard ingress cap; see *Known limits* below.
- The browser PUTs the file straight to the quarantine bucket.
- `POST /media/uploads/:id/complete` queues a **durable** `verify` job in `storage_jobs`.
- The worker HEADs the staging object and reads exactly that **version** (B2 keeps every version, so a replayed PUT can't swap the bytes), then checks:
  - exact size, magic bytes and a full decode with sharp;
  - pixel and side limits;
  - no animation or SVG.
- It then writes an immutable stored copy and a WebP thumbnail under fresh UUID keys. It never overwrites: it HEADs first (or uses `If-None-Match` when proven), and retries accept only an identical object or a copy made from the same upload.
- The stored copy is optimized, not the exact upload (decided 2026-12 to fit the storage budget): upright, at most 2048 px on the long side (`MEDIA_STORE_MAX_SIDE`), never enlarged; opaque images as JPEG (mozjpeg, quality `MEDIA_STORE_JPEG_QUALITY`, default 82; Instagram's API takes JPEG only), images with real transparency as PNG; sRGB, no EXIF/GPS. The upload is kept as is only when it already is the right format and size and re-encoding wouldn't shrink it. Quota counts the stored bytes. Downloads give the stored copy (`.jpg`/`.png`).
- In one transaction it creates the asset and version rows and moves the reserved bytes to used.
- Staging files are deleted once their upload URL has expired — **every version**, by VersionId. On B2 a plain delete only adds a hide marker and the bytes stay billed, so all deletes (staging, trash purge) remove each version and check none remain before the quota is given back.
- Each version row records `storageProvider` and `bucket`. Reads, deletes and cleanup use the provider and bucket the object was stored in, not today's default, so legacy `local`/`r2` files stay readable while that provider's settings are kept.
- Abandoned uploads expire, and trash is purged after `MEDIA_TRASH_DAYS`.

**Folders** exist only in the database (`media_folders`). Renaming or moving a folder or file never touches storage keys. They can be nested up to 8 levels, and names are unique side by side regardless of case. Deleting a folder that still has files requires choosing to move them up one level or to the trash.

**Storage quota policy** (`plannity-context-storage-quota.md`, which replaces the 1/10/30 GB proposal):
- **Limits:** Solo 100 MB, Team 5 GB, Studio 20 GB. Each limit is pooled per billing owner (`brand.owner`) across all their brands and the people they invite. Extra brands add nothing.
- **Formula:** `limit = plan + active storage grants`. Grants are paid storage packs, or ones staff add in Content Manager → Storage grants. When a grant ends, capacity drops but files are never deleted. An account over its limit keeps read, download and delete access, but new uploads are blocked.
- **Storage packs** (1 / 5 / 10 / 50 GB, one month, no auto-renew) are sold through the normal PromptPay order flow as `kind: storage_addon`. Each order creates exactly one grant (`grantKey`). They stay off until *Media storage addons enabled* is turned on in App settings.
- **Platform guard:** modes `beta_free_guard` (never above 9 GB: the B2 free 10 GB minus 1 GB headroom; count every bucket/environment on the same B2 account), `paid_capacity` (an explicit cap an operator approved) and `uploads_paused`. They're set in App settings; a change needs a reason and is recorded in *Storage control logs* with the admin's email. Reads, downloads, deletes and cleanup continue in every mode.
- **Alerts:** in `beta_free_guard` at 7 GB and 8.5 GB, and when full (9 GB); in `paid_capacity` at 70% / 90% of the cap. Exposure = stored + reserved + unreferenced bytes (on B2 including hidden/old versions). An alert is sent once per rise (hysteresis), always to the log, and also to `MEDIA_ALERT_EMAIL` when set.
- **Reconciliation:** the worker checks counters every 6 h and lists the buckets daily (on B2 every version, so hidden/noncurrent bytes are reported). If a drift is confirmed, or the last check is older than 48 h, new uploads pause until `node scripts/media-reconcile.js --repair-usage` fixes the totals (through the ledger).
- **API:** `GET /account/storage` is the owner's pool: plan, packs, per-brand use, trash and upload availability. `GET /brands/:brandId/storage-usage` gives collaborators the upload status only; billing details are for the owner.
- **Error codes:** `QUOTA_EXCEEDED` (your pool is full), `GLOBAL_STORAGE_LIMIT` and `UPLOADS_PAUSED` (platform-wide), `UPLOADS_DISABLED`.

**Quota accounting**

- Quota is pooled per billing owner (`brand.owner`), plus one `global` budget row in `storage_accounts`.
- Every change is a conditional SQL update plus a `storage_ledger_entries` row with a unique `eventId`. Retries and repeated requests therefore settle exactly once.

**Routes** (all brand-role checked; ids from other brands return 404)

| Route | Notes |
|---|---|
| `GET /brands/:brandId/media` | `status`, `folder` (id \| `root` \| `all`), `platform`, `q`, `cursor`, `limit`; never includes URLs |
| `GET /brands/:brandId/storage-usage` | upload status for members; pooled numbers for the billing owner |
| `GET /account/storage` | the signed-in user's own pool (Settings → Storage) |
| `GET/POST /brands/:brandId/media/folders` | list / create folders |
| `PATCH /media/folders/:folderId` | rename / move (`revision` required) |
| `DELETE /media/folders/:folderId[?files=move\|trash]` | 409 `FOLDER_NOT_EMPTY` if files are inside and no choice was given |
| `POST /brands/:brandId/media/move` | move files into a folder (`folderId: null` = top level) |
| `POST /brands/:brandId/media/uploads` | |
| `GET /media/uploads/:id` | |
| `POST /media/uploads/:id/url` | |
| `POST /media/uploads/:id/complete` | |
| `DELETE /media/uploads/:id` | |
| `POST /media/read-urls` | |
| `PATCH /media/:assetId` | |
| `DELETE /media/:assetId[?permanent=true]` | |
| `POST /media/:assetId/restore` | |
| `GET /media/:assetId/versions/:versionId/read-url` | |
| `GET /media/:assetId/versions/:versionId/download` | |

For trusted backend code only (the publisher), `library.issueProviderReadUrl({ versionId, ttlSeconds })`.

**Roles**

| Who | Can do |
|---|---|
| Editors and up | upload, rename/tag, folders (create, rename, move, delete), move files, move to trash, restore |
| Owners and admins | delete for good |
| Billing owner | sees the pooled storage numbers, buys storage packs |
| Viewers | view and download |

**Turning it on (operator)** — feature flag stays off until every step passed (spec §3, §14 release gate)

1. Sign up for B2 Cloud Storage. In the console confirm the real free-account limits (storage, downloads, transactions, caps), the region, and the data-processing / cross-border terms. **Don't add a payment method or enable paid usage without owner approval.**
2. Create **private** buckets per environment with globally unique names, e.g. `plannity-media-prod-<suffix>` and `plannity-quarantine-prod-<suffix>` (and separate `…-staging-…` ones). Note the S3 endpoint shown on the bucket page.
3. Create one **application key per bucket** restricted to that bucket, with only `listBuckets, listFiles, readFiles, writeFiles, deleteFiles` (the master key doesn't work with the S3 API). Keys are server-only: never log them, rotate them.
4. CORS on the quarantine bucket, exact origin only. The B2 console's CORS presets ("share everything…") only allow downloads, so browser PUTs fail their preflight with 403. Set a custom rule with the `b2` CLI instead (`brew install b2-tools`; `b2 account authorize` with a key that can write bucket settings, e.g. the master key, used only here), then `b2 bucket update --cors-rules '<json>' <quarantine-bucket> allPrivate`:
   ```json
   [{"corsRuleName":"plannity-uploads","allowedOrigins":["https://plannity.space"],"allowedOperations":["s3_put","s3_head"],"allowedHeaders":["content-type"],"exposeHeaders":["etag"],"maxAgeSeconds":300}]
   ```
   Add `if-none-match` to `allowedHeaders` only if you turn on `S3_CONDITIONAL_WRITES`. No CORS is needed on the media bucket: images load with `<img>`, downloads are navigations. CORS is not authorization.
5. Lifecycle rules (B2 console): on the quarantine bucket, prefix `tmp/`, hide after 1 day and delete hidden versions after 1 day — a fallback only, the worker cleans up itself. On the media bucket keep "keep all versions" (never blanket-expire final media); the app deletes versions explicitly.
6. Caps & Alerts in the B2 console (storage, download, transactions). They supplement, but don't replace, the app's global guard.
7. Run the real-bucket checks against a **test** bucket (never production, no real client media):
   ```bash
   B2_TEST_ENDPOINT=https://s3.<region>.backblazeb2.com B2_TEST_REGION=<region> \
   B2_TEST_BUCKET=… B2_TEST_KEY_ID=… B2_TEST_APPLICATION_KEY=… B2_TEST_ORIGIN=https://<staging origin> \
   node --test test/b2.integration.test.js
   ```
   The `probe: If-None-Match` line says whether conditional PUT works on your account. Leave `S3_CONDITIONAL_WRITES` off unless it says SUPPORTED (re-run with `S3_CONDITIONAL_WRITES=true` to make it a hard check).
8. In the Strapi admin, open **Content Manager → App settings** and fill in, then save (applies at once, no restart; empty fields fall back to `server/.env`, see `.env.example`):
   - *Media storage provider*: `backblaze`
   - *S3 endpoint*, *S3 region*, *S3 media bucket*, *S3 quarantine bucket*
   - *S3 media access key id* / *secret* and *S3 quarantine access key id* / *secret*. Secrets are encrypted on save, which needs `SOCIAL_TOKEN_KEY` in `.env`.
   - Optional sizes: *media max image MB*, *media quota … GB*, *media global budget GB* (≤ 9 in beta), *media trash days*
   - *Media upload enabled*: turn it on last, after the release gate below.

   The API log then says `[media] uploads on (backblaze: …)`. If something is missing it names the field and uploads stay off; there is no local fallback.
9. Reconciliation runs by itself: counters every 6 h, bucket listing daily. Run `node scripts/media-reconcile.js` to look, or `--repair-usage` to fix drifted totals through the ledger. It never deletes objects. Set *Media alert email* to get alerts.

**Release gate (before turning uploads on for customers):** steps above done; `npm test` and `test/b2.integration.test.js` pass on staging; PostgreSQL backup restore tested off-host; pricing/terms and privacy policy name Backblaze as processor (location, retention, signed provider access); quota policy and grandfathering approved; rollback runbook verified (turning *Media upload enabled* off stops new uploads only — reads, downloads, deletes and cleanup continue).

**Known limits (documented, not prevented):** a signed PUT can be replayed or sent with a different body until it expires; the worker rejects anything that doesn't match exactly, and cleanup removes every staging version after the URL expires, but the bytes may be billed briefly. Short TTLs, per-user rate limits, the global guard and alerts reduce this; a bounded upload gateway is the option if a hard ingress cap is required before public launch. Signed read URLs can't be revoked before they expire (5 min).

**Legacy R2:** files already recorded with `storageProvider = r2` are read and deleted from R2 as long as the R2 fields in App settings stay filled in. New uploads only go to the provider set in *Media storage provider*. Nothing is migrated or deleted automatically.

**Local development:** in App settings set *Media storage provider* to `local` and turn on *Media upload enabled*. You can instead put `MEDIA_UPLOAD_ENABLED=true` and `MEDIA_STORAGE_PROVIDER=local` in `.env`. Files go to `server/.private/media` and are served through signed, expiring `/api/media/local/:token` URLs. This provider is refused when `NODE_ENV=production`.

---

# 🚀 Getting started with Strapi

Strapi comes with a full featured [Command Line Interface](https://docs.strapi.io/dev-docs/cli) (CLI) which lets you scaffold and manage your project in seconds.

### `develop`

Start your Strapi application with autoReload enabled. [Learn more](https://docs.strapi.io/dev-docs/cli#strapi-develop)

```
npm run develop
# or
yarn develop
```

### `start`

Start your Strapi application with autoReload disabled. [Learn more](https://docs.strapi.io/dev-docs/cli#strapi-start)

```
npm run start
# or
yarn start
```

### `build`

Build your admin panel. [Learn more](https://docs.strapi.io/dev-docs/cli#strapi-build)

```
npm run build
# or
yarn build
```

## ⚙️ Deployment

Strapi gives you many possible deployment options for your project including [Strapi Cloud](https://cloud.strapi.io). Browse the [deployment section of the documentation](https://docs.strapi.io/dev-docs/deployment) to find the best solution for your use case.

```
yarn strapi deploy
```

## 📚 Learn more

- [Resource center](https://strapi.io/resource-center) - Strapi resource center.
- [Strapi documentation](https://docs.strapi.io) - Official Strapi documentation.
- [Strapi tutorials](https://strapi.io/tutorials) - List of tutorials made by the core team and the community.
- [Strapi blog](https://strapi.io/blog) - Official Strapi blog containing articles made by the Strapi team and the community.
- [Changelog](https://strapi.io/changelog) - Find out about the Strapi product updates, new features and general improvements.

Feel free to check out the [Strapi GitHub repository](https://github.com/strapi/strapi). Your feedback and contributions are welcome!

## ✨ Community

- [Discord](https://discord.strapi.io) - Come chat with the Strapi community including the core team.
- [Forum](https://forum.strapi.io/) - Place to discuss, ask questions and find answers, show your Strapi project and get feedback or just talk with other Community members.
- [Awesome Strapi](https://github.com/strapi/awesome-strapi) - A curated list of awesome things related to Strapi.

---

<sub>🤫 Psst! [Strapi is hiring](https://strapi.io/careers).</sub>
