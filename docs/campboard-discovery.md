# CampBoard activation & creator discovery

Implements `plannity-campboard-discovery-spec.md`: campaign templates with guided creation, a
discoverable creator listing, a brand-side creator directory with open metrics, a shortlist, direct
invitations, and staff tools for templates and taxonomy.

## Feature flags

Each module is off unless its flag is on **and** CampBoard itself is on (`campboardEnabled`).
Turn them on in Strapi → Content Manager → **App settings**. The env vars are only fallbacks for
when the App settings field is empty.

| App setting | Env fallback | Turns on |
|---|---|---|
| `campboardTemplatesEnabled` | `CAMPBOARD_TEMPLATES_ENABLED` | Template picker, prefill, examples check, draft autosave, checklist |
| `creatorDiscoveryEnabled` | `CREATOR_DISCOVERY_ENABLED` | Creator listing (opt-in), `/app/creators` directory, shortlist, public campaign link `/c/:id` |
| `campboardInvitationsEnabled` | `CAMPBOARD_INVITATIONS_ENABLED` | Direct invitations (brand panel, creator inbox, apply-by-invite). Needs discovery on to find creators. |
| `creatorYoutubeLookupEnabled` + `youtubeApiKey` | `CREATOR_YOUTUBE_LOOKUP_ENABLED`, `YOUTUBE_API_KEY` | **YouTube tab** in `/app/creators` (creator discovery v2): live search of public YouTube channels. Needs discovery on. See below. |

### YouTube tab (creator discovery v2)

Set it up in App settings: paste `youtubeApiKey` (encrypted on save; needs `SOCIAL_TOKEN_KEY`), then turn on
`creatorYoutubeLookupEnabled`. Optional: `creatorYoutubeSearchBudgetPerDay` (default 90).

- `GET /api/campboard/creators/youtube?q=&cursor=` is for brand teams only. Nothing is written to the database.
  Results are cached in memory for 6 hours to save quota.
- These rules follow the YouTube API policies (see `docs/research/creator-data-source-matrix.md` §3):
  - Channels are shown in a separate tab and are never mixed with or ranked against Plannity members. YouTube's own order is kept.
  - Only YouTube's raw numbers are shown (subscribers, videos, views). Hidden subscriber counts show as "hidden", not 0.
  - No engagement rate, rate card, availability or verified badge is shown. Cards are labelled
    "ข้อมูลจากภายนอก · ยังไม่เป็นสมาชิก" and link out to the channel.
- Quota: 1 search uses 1 of Google's 100 daily `search.list` calls (resets at midnight Pacific, 15:00 Thai time).
  Each user can run at most 30 searches per hour (`CREATOR_YOUTUBE_SEARCHES_PER_USER_PER_HOUR`).
  Counters are per process, so lower the budget if several API processes run.
- Errors are honest: quota used up, key rejected, YouTube down. Member search keeps working.
- Analytics: `external_creator_search_performed` (source and result bucket only, never the query) and `external_source_link_clicked`.
- Still to do before a public launch: the privacy policy must mention the YouTube API Services and link to the
  Google Privacy Policy (YouTube Developer Policies III.A.2).

The Nuxt `/api/features` response exposes `campboardTemplates`, `creatorDiscovery` and
`campboardInvitations` (its cache key is `v7`). `/app/creators` is route-gated by `creatorDiscovery`.
In mock mode (`useIsMock()`) every discovery UI is hidden.

Other settings:

| Env | Default | Meaning |
|---|---|---|
| `CREATOR_METRICS_FRESH_DAYS` | 30 | Metrics older than this are labelled stale (1–365) |
| `CAMPBOARD_INVITES_PER_USER_PER_DAY` | 20 | Invitations one brand member can send per rolling 24 h |
| `CAMPBOARD_INVITES_PER_BRAND_PER_DAY` | 50 | Invitations per brand per rolling 24 h |

## Data model (all additive)

New collection types (`server/src/api/campboard/content-types/`):

- **campaign-template**: slug, `language`, title/summary, industry/season keys, versioned JSON
  `defaults` (prefill), `exampleFields`, status DRAFT/PUBLISHED/ARCHIVED, `version`, `authorRef`, `editorRef`.
  On first boot, `seed-templates.js` seeds 7 Thai and 7 English templates. Their money fields are
  left empty on purpose, and example text is marked as an example.
- **taxonomy-term**: kind (industry, season, creator type, niche, platform service, …), slug,
  Thai/English labels, order, active, `meta` (for example `claimsRequired` on regulated industries).
  41 terms are seeded.
- **creator-rate-card**: profile, optional social account, service type, min/max in minor units,
  currency, unit, negotiable, visibility, note.
- **creator-shortlist**: brand + profile + `savedBy`; one row per brand/profile pair.
- **campaign-invitation**: campaign, brand, profile, creator user, inviter, message, status
  (PENDING/ACCEPTED/DECLINED/WITHDRAWN/EXPIRED), `expiresAt` (end of the campaign's closing day,
  Bangkok time), `activeKey` (blocks duplicate pending invitations), `history`, `version`, `applicationId`.

New fields on existing types:

- **campaign**: `templateId`, `templateVersion`, `industryKey`, `seasonalTag`, `claimsRequired`, `publicLink`.
- **creator-profile**: `creatorTypes`, `primaryType`, `directoryVisibility` (PRIVATE by default),
  `directoryConsentVersion`, `directoryConsentedAt`, `directoryHidden`, `directoryHiddenReason`,
  `completeness`, `invitationBlocks`.
- **creator-social-account**: average views/likes/comments/shares, sample count, period, computed
  engagement rate and views-based rate (the formula is stored next to each value), and staff review fields.
- **app-setting**: the three flags above.

Strapi 5 reserves `createdBy`, `updatedBy` and `locale` as attribute names. That is why templates use
`language`/`authorRef`/`editorRef` and shortlists use `savedBy`.

## Visibility rules

A creator appears in the directory, on shortlists and in search only when **all** of these hold:
`directoryVisibility = DISCOVERABLE`, consent given for the current `DIRECTORY_CONSENT_VERSION`
(`2026-12-directory-v1`), profile ACTIVE, not hidden by staff, and the user isn't blocked.

- Unlisting takes effect immediately. Saved shortlist entries for that creator disappear from the brand's view.
- Raising the consent version hides everyone until they consent again.
- Email and other private fields are never returned. Unknown metrics are shown as "N/A", never as 0.
- Directory access needs a brand membership. A creator-only account gets 403.

## API

Public (no sign-in):

- `GET /api/campboard/discovery/status`: the module flags
- `GET /api/campboard/taxonomy`: active terms
- `GET /api/campboard/public/campaigns/:id`: only published, recruiting campaigns with `publicLink` on. Served as `noindex`.

Signed in:

| Area | Routes |
|---|---|
| Templates | `GET /campboard/templates`, `GET /campboard/templates/:id/prefill?industry&season` |
| Creator listing | `GET/PATCH /campboard/creator/listing`, `POST /campboard/creator/listing/directory` (opt in/out with consent version), `GET /campboard/creator/listing/preview`, `PUT /campboard/creator/socials/:id/metrics`, `POST/PUT/DELETE /campboard/creator/rate-cards[/:id]` |
| Directory | `GET /campboard/creators` (filters: q, platform, type, niche, follower band, min ER, max rate, service, region, verified, includeUnknown; sort; page), `GET /campboard/creators/:id?brandId` |
| Shortlist | `GET /campboard/brands/:brandId/shortlist`, `PUT/DELETE /campboard/brands/:brandId/shortlist/:profileId` (idempotent) |
| Invitations | `POST/GET /campboard/campaigns/:id/invitations`, `GET /campboard/invitations/mine`, `POST /campboard/invitations/:id/accept` (body = the normal application input), `POST /campboard/invitations/:id/decline` (`blockBrand` optional), `POST /campboard/invitations/:id/withdraw` |

The campaign create endpoint also accepts `templateId`, `templateVersion`, `examplesConfirmed`,
`industryKey`, `seasonalTag` and `publicLink`. A draft from a template is refused unless
`examplesConfirmed` is true, and refused if the template version has changed since prefill.

Staff console (`/api/admin/campboard/*`, behind the staff session):
templates (list/create/update/status with `expectedVersion`), taxonomy (list/create/update),
creators (search, hide/restore with reason), `socials/:id/metrics-review` (REVIEWED/RESET), adoption counts.

### Invitation behaviour

- One pending invitation per campaign and creator. Sending again returns the existing one.
- Only open campaigns that the sender can manage. Respects creator blocks and the daily rate limits.
- Accepting creates the application in the same step. Two concurrent accepts produce one application.
- Declining is final for that invitation. `blockBrand` stops further invitations from that brand.
- Invitations past `expiresAt`, or on a campaign that stops recruiting, become EXPIRED.

### Notifications

Outbox events `campaign.invitation.created` and `campaign.invitation.responded` produce in-app
notices `cb.invited` (to the creator) and `cb.invite_accepted` / `cb.invite_declined` (to the inviter).
Locale keys: `nt.tpl.cb_invited`, `cb_invite_accepted`, `cb_invite_declined`.

## Analytics events

campaign_template_viewed, campaign_template_selected, campaign_draft_created, campaign_created,
creator_onboarding_started, creator_directory_opted_in, creator_directory_viewed,
creator_search_performed, creator_search_no_results, creator_profile_viewed,
creator_invitation_sent, creator_invitation_accepted, creator_invitation_declined.
Search events record only filter keys and a result bucket, never the search text.

## Staff guide

Staff console → **Campaign setup** (`/admin/campboard-setup`):

- **Templates**: edit defaults as JSON, publish/unpublish/archive. Every save bumps the version.
  Drafts started from an older version must be prefilled again.
- **Taxonomy**: add or rename terms. Deactivate a term instead of deleting it. Set `claimsRequired`
  on regulated industries (health, finance, …). Campaigns in those industries must then list permitted claims.
- **Creators**: hide a listing (a reason is required) or restore it. Mark self-reported metrics as
  REVIEWED, or RESET them to clear numbers that don't look right.
- **Adoption**: flag states, campaigns created from templates, listed and hidden creators, invitations by status and the acceptance rate.

## UI map

- Brand: `/app/campaigns/new` (template picker → wizard with checklist, autosave, examples check),
  `/app/creators` (directory and Saved tab), `/app/creators/:id` (profile, save, invite),
  campaign page → **Invitations** tab (public link, statuses, withdraw).
- Creator: profile page → **Directory listing** (types, metrics, rate cards, consent, brand-view
  preview); home and profile → invitation inbox; campaign page → invitation banner (apply / decline).
- Public: `/c/:id` campaign page with sign-up / log-in that returns to the campaign.

## Tests

- `server/test/discovery.test.js` (19 tests) covers rules, ER formula, filters, consent, invitation
  states, seeds and notification routing. Run with `npm test` in `server/`.
- The flows were also run end to end against a local Postgres database. That run caught and fixed
  three bugs: reserved attribute names, a shortlist leak of unlisted creators, and a notification
  lookup name clash.

## Known limitations

- Draft autosave is per browser (localStorage, 7 days), not synced across devices.
- Metrics keep only the latest snapshot per social account (no history).
- Affiliate commission is a free-text field.
- Directory filters in the UI are single-select. The API accepts lists.
- Metrics are self-reported unless staff review them. The source is always shown next to the numbers.
