# Creator data-source matrix (R0)

**Spec:** `plannity-creator-discovery-v2-spec.md` §2
**Research date:** 2026-12-17 (all pages accessed that day)
**Use case assessed:** a **commercial** creator directory for signed-in **brand/agency workspaces** in Thailand. It stores references, shows approved metrics, links to the channel, and lets brands ask Plannity to contact the creator.
**Legal status:** none of this is legal advice. Every row needs founder approval per operation, and anything marked CONDITIONAL needs legal review before it is enabled.

Decision key: **GO** = permitted for this use with evidence; **CONDITIONAL** = possible but blocked on approval, legal reading, access or quality (stays disabled); **NO-GO** = terms prohibit this use, or the data cannot be governed; **NOT TESTED** = no live access was available. No score overrides a hard policy restriction.

## Summary

| # | Source / product | Policy decision for the directory | Live test | Recommended role |
|---|---|---|---|---|
| 1 | Opt-in creator registration (existing v1 listing) | **GO** | Existing feature (v1 tests) | Primary supply |
| 2 | Creator-consented / partner CSV | **CONDITIONAL**: needs a documented permission per record | Pipeline tested on synthetic data only | Pilot intake (30–50 references) |
| 3 | YouTube Data API v3 | **CONDITIONAL**: live lookup only, separate tab, no derived metrics, no cross-source ranking; III.E.2 needs a legal reading | **NOT TESTED** (no API key, source not approved) | Optional separate "YouTube lookup" tab, or outreach research only |
| 4 | Instagram Business Discovery (Meta) | **NO-GO** for an unconsented directory | NOT TESTED | None for discovery. Creator-authorized login only, in the P1 claim flow |
| 5 | TikTok Research API | **NO-GO** | NOT TESTED | None |
| 6 | TikTok Login Kit + Display API (`user.info.stats`) | **NO-GO** for discovery; **CONDITIONAL** for claim / verified metrics | NOT TESTED | P1 claim: the creator authorizes their own stats |
| 7 | TikTok One / Creator Marketplace partner access | **NOT TESTED / BLOCKED**: no public API documentation found | NOT TESTED | Ask TikTok in writing (partner programme, Thailand) |
| 8 | Facebook Pages: Page Public Content Access | **CONDITIONAL / BLOCKED**: App Review and business verification required | NOT TESTED | Not for the pilot. Revisit only if a Page-centric niche needs it |
| 9 | Licensed creator-data vendor | **NOT TESTED**: no vendor or quote yet | NOT TESTED | Get quotes using the checklist in §9 |

**Update 2026-12-17:** the owner chose to enable YouTube in `live_lookup_only` mode, switched in App settings (`creatorYoutubeLookupEnabled` + `youtubeApiKey`). It is built as a separate tab with nothing stored, raw stats only and no cross-source ranking (see `docs/campboard-discovery.md` → YouTube tab). The legal reading of III.E.2 and the privacy-policy line (III.A.2) are still open.

**Recommendation:** no external API source qualifies as GO today. Release member discovery plus opt-in and consented intake (rows 1–2), run the Request Creator pilot on that, and treat YouTube as an optional, clearly separated live-lookup tab only after a legal reading of III.E.2 and founder approval. This is the spec §3.2 fallback: *"If no GO source, release member discovery plus opt-in intake; do not fill empty states with unapproved data."*

---

## 1. Opt-in creator registration (existing)

| Field | Finding |
|---|---|
| Citations | Repo: `docs/campboard-discovery.md` (visibility rules, `DIRECTORY_CONSENT_VERSION = 2026-12-directory-v1`) |
| Use-case eligibility | Yes. The creator consents to directory display for brands |
| Auth / app review | None (first-party) |
| Discovery | Existing `/campboard/creators` search |
| Coverage | Whatever creators register; this is the supply gap the spec describes |
| Fields | Self-reported profile, socials, metrics (with formula), rate cards; staff can review |
| Quota / price | n/a; cost is outreach labour |
| TTL / deletion | Unlisting is immediate (existing) |
| Attribution | "Self-reported" label (existing) |
| Combination / ranking | Allowed (first-party) |
| Opt-in | Built in |
| Risk | Low |
| Test outcome | Existing v1 suite |
| **Decision** | **GO** |

## 2. Creator-consented / partner CSV

| Field | Finding |
|---|---|
| Citations | Spec v2 §6 template; PDPA notes in §10 below |
| Use-case eligibility | Only for rows where the uploader holds documented authority for that record and its visibility (`permission_ref`) |
| Discovery | Staff import → review → approved display |
| Fields | `platform, account_url, provider_account_id, display_name, category_slugs, followers, observed_at, source_id, permission_ref`. Private contact columns block the whole file |
| TTL | Proposed 180 days before re-confirmation (founder decision) |
| Deletion | Suppression digest stops re-import (prototyped) |
| Risk | Medium: depends on the quality of the permission evidence |
| Test outcome | Validation/dedupe pipeline run on a **synthetic** 6-row fixture: 2 new, 4 invalid (duplicate stable ID via URL variant, non-account URL, missing permission, bad category/negative followers/future date/wrong source), 1 unknown column skipped. No real data imported |
| **Decision** | **CONDITIONAL**: needs a permission template (consent form / partner agreement clause), a privacy notice, and founder approval of the source |

## 3. YouTube Data API v3

| Field | Finding |
|---|---|
| Citations | Developer Policies https://developers.google.com/youtube/terms/developer-policies · Terms of Service https://developers.google.com/youtube/terms/api-services-terms-of-service · Quota https://developers.google.com/youtube/v3/determine_quota_cost · `search.list` https://developers.google.com/youtube/v3/docs/search/list · `channels` https://developers.google.com/youtube/v3/docs/channels. No revision date was shown on the pages; revision history at https://developers.google.com/youtube/terms/revision-history was not read |
| Auth / scopes | API key for public data (Non-Authorized Data). OAuth only for the channel owner's own data (claim flow) |
| App review | Not required for the default quota. A quota extension requires an **API Compliance Audit** (Policies III.D.3), and approved quota covers the approved use case only |
| Discovery method | `search.list` with `type=channel`, `q`, `regionCode` ("as seen by viewers in this country") and `relevanceLanguage`. Keyword discovery is possible, but relevance to a Thai niche is unmeasured |
| Coverage | Global; regionCode/relevanceLanguage bias results but do not establish nationality or location (spec: label content relevance only) |
| Fields | `snippet.title`, `snippet.customUrl`, `statistics.subscriberCount` ("rounded down to three significant figures"; hidden counts are returned only to the owner), `videoCount`, `viewCount` |
| Quota | Default "100 search.list calls … and 10,000 units per day combined for all other endpoints"; `channels.list` costs 1 unit per call for up to 50 IDs |
| Price | No per-call price on the quota page; quota-limited. Confirm with Google before assuming $0 |
| Storage TTL | **III.E.4.b**: "must not store statistics retrieved as Non-Authorized Data for more than 30 days" (example: a channel's subscriber count). **III.E.4.d**: other Non-Authorized Data only "temporarily … not longer than 30 calendar days". III.E.4.e/f: keep it consistent with current data and display the most updated data |
| Deletion | III.E.4.g: on user request "as soon as possible and within 7 calendar days". ToS 24.3: on termination, delete all API Data and certify in writing if asked |
| Attribution | III.F.2.a: make clear YouTube is the source, using YouTube Brand Features per the Branding Guidelines. III.F.2.b: non-YouTube content must not look as if it comes from YouTube. Branding Guidelines page not yet read |
| Derived metrics | **III.E.4.h(ii)**: must not "use API Data to create new or derived data or metrics". **III.E.4.h**: likes may not be used to calculate a percentage or "a score that factors in likes, total views, or any other API Data". → **no engagement rate for YouTube-sourced references** |
| Combination / ranking | **III.E.2.a**: "you may only aggregate API Data relating to YouTube channels that are under the same content owner"; **III.E.2.b**: "must not combine API Data from the different content owners". **III.C.5**: must not "merge or intermix results from sources other than YouTube and present them as YouTube search results". → A unified cross-source ranking is not supported. Whether showing many channels' stats side by side in one list counts as "aggregating" is unclear and **needs a legal reading** |
| Directory / resale | No explicit "no directory" clause was found in the parts read. III.G.1 forbids selling, redistributing or sublicensing the API Services; III.G.2 permits selling an API client and ad-enabled clients |
| Privacy policy | III.A.2: prominently displayed privacy policy that references the Google Privacy Policy |
| Opt-in | Not required by Google for public channel data; still subject to the PDPA (§10) |
| Risk | Medium–high: 30-day storage cap, no derived metrics, aggregation ambiguity, and only a self-declared location |
| Test outcome | **NOT TESTED live.** No `YOUTUBE_API_KEY` is configured and the source is NOT_APPROVED, so the PoC returned `BLOCKED: policy gate denied search: not_approved`. The adapter contract is verified with mocks only |
| **Decision** | **CONDITIONAL.** At most `live_lookup_only` in its own tab: raw API stats, YouTube attribution, data at most 30 days old, no ER, no mixing with member results, no ranking against other sources. Prerequisites: legal reading of III.E.2, API key in a secret manager, founder approval per operation, and (for scale) a compliance audit |

## 4. Instagram Business Discovery (Meta)

| Field | Finding |
|---|---|
| Citations | Business Discovery https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery (no date shown) · Meta Platform Terms https://developers.facebook.com/terms/ (last updated 3 Feb 2026; Thai rendering read, sections 10B–12 not read) · Developer Policies https://developers.facebook.com/devpolicy/ (3 Feb 2026) |
| Auth / scopes | Facebook User token with `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement` (+ `ads_management` or `ads_read` when the Page role comes via Business Manager). The current Plannity app requests publishing scopes only |
| App review | Not stated on the Business Discovery page; advanced-access review for these permissions is expected but **unverified** |
| Discovery method | **Requires the exact target username** (`business_discovery.username(<USERNAME>)`); there is no keyword or category search. It cannot discover new creators by niche |
| Account types | Business or Creator accounts only; age-gated accounts are not returned |
| Fields | `followers_count`, `media_count`, and per-media `like_count` / `comments_count` / `view_count` (sample) |
| Rate limits | Not stated on the page |
| Data restrictions | Platform Terms **3.a.v** (paraphrased from the Thai text): no processing of Platform Data to create or augment user profiles without the users' proper consent. **3.a.iv**: no selling, licensing or purchasing Platform Data. **3.a.viii**: only purposes permitted in Meta's docs. **3.d.i**: delete when no longer needed, on user request, and so on; provide a way to request deletion |
| **Decision** | **NO-GO** for an unconsented external directory (profile building under 3.a.v, and no discovery capability). Possible later use: a creator authorizes their **own** account in the P1 claim flow (consented) |

## 5. TikTok Research API

| Field | Finding |
|---|---|
| Citations | https://developers.tiktok.com/products/research-api/ · Research Tools Terms https://www.tiktok.com/legal/page/global/terms-of-service-research-api/en (effective 22 Jan 2026) |
| Eligibility | "Be independent of commercial interests …not-for-profit or non-commercial basis". Eligible regions listed: US, EEA, UK, Canada, Switzerland academic institutions; EU not-for-profits; Brazil for youth-safety research. **Thailand is not listed** |
| Restrictions | No use "for any commercial or unauthorized purpose"; no selling or transfer of research data; must "not use the TikTok Research Data to build profiles of individual users"; refresh every 30 days and delete unavailable data |
| **Decision** | **NO-GO**: commercial use is prohibited, Plannity is ineligible, and the spec forbids repurposing research access |

## 6. TikTok Login Kit + Display API

| Field | Finding |
|---|---|
| Citations | https://developers.tiktok.com/doc/display-api-overview (updated 26 Nov 2026) · https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info (updated 25 Nov 2026) · https://developers.tiktok.com/doc/tiktok-api-scopes · Developer Guidelines https://developers.tiktok.com/doc/our-guidelines-developer-guidelines (updated 30 Nov 2026) |
| Auth / scopes | `user.info.stats` (follower, following, likes, video counts), `user.info.profile` (username, bio, is_verified); scopes "to be authorized by the TikTok user through the authorization flow". The current app has `user.info.basic` and `video.publish` only |
| Discovery | None: it covers only the user who authorizes |
| Restrictions | Guidelines: "Don't share it with anyone without their proper consent." Developer Terms and Data Sharing Agreement **not yet read** (they may contain storage/deletion rules) |
| **Decision** | **NO-GO** for discovery. **CONDITIONAL** for P1 claim / verified metrics: needs scope approval and a reading of the Developer Terms |

## 7. TikTok One / Creator Marketplace partner access

| Field | Finding |
|---|---|
| Citations | https://ads.tiktok.com/business/en-US/tiktok-one (no API, eligibility or country text) · Scopes reference lists `smb.creator_data.read` ("read daily statistics for partner creators within the authorized scope") with no product page naming it |
| **Decision** | **NOT TESTED / BLOCKED**: no public documentation of a commercial creator-search API or of Thailand availability. Next step: ask TikTok in writing about partner programme eligibility, permitted onward display and storage, and Thailand availability |

## 8. Facebook Pages: Page Public Content Access (PPCA)

| Field | Finding |
|---|---|
| Citations | https://developers.facebook.com/docs/features-reference/page-public-content-access · https://developers.facebook.com/docs/features-reference/page-public-metadata-access (superseded by PPCA) |
| Allowed usage | "Analyze and/or display posts and engagement on Pages"; includes the Pages Search API |
| App review | "requires successful completion of the App Review process before your app can access live data"; business verification; possibly additional contracts |
| Restrictions | Platform Terms 3.a.v / 3.a.viii apply (see §4) |
| **Decision** | **CONDITIONAL / BLOCKED**: App Review outcome is uncertain, and Pages are not where Thai creators' audiences mainly are for most pilot niches. Not proposed for the pilot |

## 9. Licensed creator-data vendor

**NOT TESTED.** No vendor has been named or quoted. Get a written answer to each item below before any trial (spec §2.1):

1. Thai creator coverage per pilot niche (industrial, construction, agriculture), with a sample list for manual accuracy checks.
2. Exact lineage per field: which platform API or method, and whether that collection is permitted by the platform's terms.
3. A redistribution licence allowing display to Plannity's brand customers.
4. Storage, TTL and refresh rights; deletion propagation (vendor → Plannity) and creator opt-out handling.
5. Whether derived metrics (ER) are allowed, and the formula used.
6. PDPA role (controller/processor), cross-border transfer basis, and the indirect-collection notice.
7. Price, minimums, test access, and termination/deletion certification.

## 10. Thailand PDPA notes (needs legal review)

- The Act's English text is hosted by the regulator (PDPC): https://www.pdpc.or.th/en/23134/ (PDF https://www.pdpc.or.th/wp-content/uploads/2023/12/2_Personal-Data-Protection-Act-2019.pdf). **The section text could not be extracted in this spike, so no section numbers are quoted here.**
- Secondary source (Linklaters "Data Protected: Thailand", updated June 2026, https://www.linklaters.com/en/insights/data-protected/data-protected---thailand): collection/use/disclosure provisions in force since 1 June 2022. There is a lawful-basis list including consent and "legitimate interest", and a notice "before or at the time of collection". Where data comes "from a source other than the data subject, the controller must put in place certain data protection measures". There are rights to object and to erasure, and cross-border transfers are restricted.
- **No general exemption for publicly available (non-sensitive) personal data was found** in the sources read. Treat public channel data as personal data.
- PDPC notifications to read during legal review: Section 28 / 29 cross-border (https://www.pdpc.or.th/en/10545/, https://www.pdpc.or.th/en/10547/); erasure and de-identification criteria B.E. 2567 (https://www.pdpc.or.th/en/22864/).
- Open legal questions: the lawful basis for holding external references (legitimate interest vs consent); the indirect-collection notice and its timing; the retention period; the controller/processor split with any vendor; and the exclusion of minors.

## Evidence for the source registry

Prototype registry: `server/scripts/creator-source-poc/sources.json`. Every source is `NOT_APPROVED`. Approval needs `approved_by`, `reviewed_at`, `expires_at` and an explicit `approved_purposes` list; the gate (`lib/policy.js`) fails closed otherwise.
