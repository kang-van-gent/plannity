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

## Media library storage (Cloudflare R2)

Spec: `plannity-context-cloudflare-r2.md`. Code: `src/services/media/`, routes in `src/api/media/`. Brand library images go **directly from the browser to a private bucket**: no image bytes pass through Nuxt or Strapi. They are verified, then shown and downloaded only through URLs that expire after 5 minutes. Existing post images, logos, avatars and payment slips are unchanged; they still use Strapi's upload plugin. Migrating them is a separate branch.

**How an upload works**

- `POST /brands/:brandId/media/uploads` reserves quota and returns a signed PUT URL. The signature covers Content-Type, Content-Length and `If-None-Match: *`.
- The browser PUTs the file straight to the quarantine bucket.
- `POST /media/uploads/:id/complete` queues a **durable** `verify` job in `storage_jobs`.
- The worker reads the real bytes, then checks:
  - exact size, magic bytes and a full decode with sharp;
  - pixel and side limits;
  - no animation or SVG.
- It then writes an immutable original and a WebP thumbnail with `If-None-Match`. Retries accept only an identical object.
- In one transaction it creates the asset and version rows and moves the reserved bytes to used.
- Staging files are deleted once their upload URL has expired.
- Abandoned uploads expire, and trash is purged after `MEDIA_TRASH_DAYS`.

**Folders** exist only in the database (`media_folders`). Renaming or moving a folder or file never touches storage keys. They can be nested up to 8 levels, and names are unique side by side regardless of case. Deleting a folder that still has files requires choosing to move them up one level or to the trash.

**Storage quota policy** (`plannity-context-storage-quota.md`, which replaces the 1/10/30 GB proposal):
- **Limits:** Solo 100 MB, Team 5 GB, Studio 20 GB. Each limit is pooled per billing owner (`brand.owner`) across all their brands and the people they invite. Extra brands add nothing.
- **Formula:** `limit = plan + active storage grants`. Grants are paid storage packs, or ones staff add in Content Manager → Storage grants. When a grant ends, capacity drops but files are never deleted. An account over its limit keeps read, download and delete access, but new uploads are blocked.
- **Storage packs** (1 / 5 / 10 / 50 GB, one month, no auto-renew) are sold through the normal PromptPay order flow as `kind: storage_addon`. Each order creates exactly one grant (`grantKey`). They stay off until *Media storage addons enabled* is turned on in App settings.
- **Platform guard:** modes `beta_free_guard` (never above the free 10 GB), `paid_capacity` (an explicit cap an operator approved) and `uploads_paused`. They're set in App settings; a change needs a reason and is recorded in *Storage control logs* with the admin's email. Reads, downloads, deletes and cleanup continue in every mode.
- **Alerts:** at 70% and 90% of the cap, and when it's full. An alert is sent once per rise (hysteresis), always to the log, and also to `MEDIA_ALERT_EMAIL` when set.
- **Reconciliation:** the worker checks counters every 6 h and lists the bucket daily. If a drift is confirmed, or the last check is older than 48 h, new uploads pause until `node scripts/media-reconcile.js --repair-usage` fixes the totals (through the ledger).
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

**Turning it on (operator)**

1. In Cloudflare, enable R2 (Standard). Create **private** buckets per environment, e.g. `plannity-media-prod` and `plannity-upload-quarantine-prod`. Keep r2.dev and public domains off.
2. Create a bucket-scoped *Object Read & Write* API token per environment.
3. CORS on the quarantine bucket, exact origin only:
   ```json
   [{"AllowedOrigins":["https://plannity.space"],"AllowedMethods":["PUT"],"AllowedHeaders":["Content-Type","If-None-Match"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]
   ```
   No CORS is needed on the media bucket: images are loaded with `<img>`, and downloads are navigations.
4. Add a lifecycle rule on the quarantine bucket, prefix `tmp/`: delete after 1 day. This is only a fallback; the worker cleans up itself. Turn on billing notifications.
5. Run the real-bucket checks against a **test** bucket:
   ```bash
   R2_TEST_ENDPOINT=… R2_TEST_ACCESS_KEY_ID=… R2_TEST_SECRET_ACCESS_KEY=… R2_TEST_BUCKET=… node --test test/r2.integration.test.js
   ```
6. In the Strapi admin, open **Content Manager → App settings** and fill in the fields below, then save. Changes apply at once, with no restart. Empty fields fall back to `server/.env` (see `.env.example`).
   - *Media storage provider*: `r2`
   - *R2 account id*, *R2 access key id* and *R2 secret access key*. The secret is encrypted on save, which needs `SOCIAL_TOKEN_KEY` in `.env`.
   - *R2 media bucket* and *R2 quarantine bucket*
   - Optional sizes: *media max image MB*, *media quota … GB*, *media global budget GB*, *media trash days*
   - *Media upload enabled*: turn it on last.

   The API log then says `[media] uploads on (r2: …)`. If something is missing, it names the field and uploads stay off; there is no local fallback.
7. Reconciliation runs by itself: counters every 6 h, the bucket listing daily. Run `node scripts/media-reconcile.js` to look, or `--repair-usage` to fix drifted totals through the ledger. It never deletes objects. Set *Media alert email* to get alerts.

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
