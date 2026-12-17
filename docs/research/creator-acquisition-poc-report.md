# Creator acquisition PoC report (R1)

**Spec:** `plannity-creator-discovery-v2-spec.md` §3
**Date:** 2026-12-17 · **Branch:** `spike/creator-data-source-research` · **Environment:** local macOS, Node 22.23.2, no database, no network calls to providers
**Bottom line:** the PoC tooling and its contract tests are built and passing. **No live provider test was run**, because no source is approved and no provider credentials are configured. Every live result below is **NOT TESTED**. Nothing here is evidence that any source works or is permitted.

## 1. What was built

Isolated CLI at `server/scripts/creator-source-poc/` (no Strapi boot, no DB, writes no files):

| File | Purpose |
|---|---|
| `sources.json` | Source registry (spec §5 `creator_data_source`): mode, approval state, approved purposes, allowed fields, TTL, hosts, quota budget, credential env name (never the secret) |
| `lib/policy.js` | Fail-closed gate per source × operation (`search, lookup, store, display, refresh, combine, import`) and field allowlist projection |
| `lib/http.js` | Bounded client: https + host allowlist, no redirects, per-run call budget, timeout, exponential backoff with full jitter, honours `Retry-After`, stops on auth/permission/quota, aggregate stats only |
| `lib/youtube.js` | Spec §4 adapter contract (`capabilities, search, fetchAccounts, normalize, refresh, deleteOrExpire`). API key sent in the `X-Goog-Api-Key` header. No derived metrics, hidden counts → `null`, 30-day TTL |
| `lib/urls.js` | Canonicalizes known social URLs (YouTube/TikTok/Instagram/Facebook), rejects unknown hosts, unsafe schemes, credentials and ports; Thai handles supported |
| `lib/csv.js` | Spec §6 template: RFC 4180 parse, UTF-8/BOM, private-column file block, unknown-column report, row validation, in-file and namespace-exact dedupe, review candidates for handle/name resemblance, suppression digests, idempotency key, formula-injection-safe export |
| `lib/cost.js` | Call/quota/labour model for 100 / 500 / 5,000 references |
| `cli.js` | `sources`, `plan`, `url`, `csv-preview`, `youtube [--live]` |
| `fixtures/synthetic-import.csv` | Six **synthetic** rows (labelled SYNTHETIC / TEST-ONLY) to exercise validation |

Live mode needs **all** of: `--live`, the source APPROVED for that operation with a recorded approver and expiry, and the credential in the environment. Otherwise it exits with code 2 and `NOT TESTED`.

## 2. Reproduce

```bash
cd server
node --test test/creator-source-poc.test.js                       # 23 contract tests (mocked providers)
node scripts/creator-source-poc/cli.js sources                    # gate matrix per source/operation
node scripts/creator-source-poc/cli.js youtube --term "ช่างเชื่อม" --pages 2   # dry run: planned requests only
node scripts/creator-source-poc/cli.js youtube --live             # refuses until approved + YOUTUBE_API_KEY set
node scripts/creator-source-poc/cli.js csv-preview scripts/creator-source-poc/fixtures/synthetic-import.csv
node scripts/creator-source-poc/cli.js plan [--yield 0.1] [--review-min 2]
```

## 3. Results: documented capability vs observed result

| Candidate | Documented capability (see matrix) | Observed result on 2026-12-17 |
|---|---|---|
| YouTube Data API v3 | Channel keyword search with `regionCode`/`relevanceLanguage`; channel stats; 30-day storage cap; no derived metrics | **NOT TESTED.** `youtube --live` → `{"status":"BLOCKED","reason":"policy gate denied search: not_approved","liveTest":"NOT TESTED"}`, exit 2. No API key configured |
| Instagram Business Discovery | Username lookup only, Business/Creator accounts | NOT TESTED (NO-GO on policy; no adapter built) |
| TikTok Research API | Academic, non-commercial only | NOT TESTED (NO-GO) |
| TikTok Display API | Authorizing user only | NOT TESTED (claim-flow candidate, P1) |
| TikTok One partner access | No public API docs | NOT TESTED (BLOCKED on TikTok contact) |
| Facebook PPCA | App Review required | NOT TESTED (BLOCKED) |
| Licensed vendor | Unknown | NOT TESTED (no vendor) |
| Consented CSV pipeline | Spec §6 | **Run on synthetic data.** 6 rows → 2 new, 4 invalid, 0 update/duplicate/blocked; `note` column skipped; import gate `denied:not_approved` (preview only, commit would be refused) |

Dry-run evidence (YouTube, 2 terms × 2 pages): 0 network calls. The planned requests are `search` with `q`, `regionCode=TH`, `relevanceLanguage=th` for Thai terms, and each is marked `gate: denied:not_approved`.

### Contract tests (mocked, not live)

`node --test test/creator-source-poc.test.js` → **23 pass, 0 fail**. The full server suite (`npm test`) → 293 tests, 275 pass, 0 fail, 18 skipped (DB-backed integration tests).

Covered: every shipped source denied for every operation; approval needs approver, expiry, purpose and a compatible mode; combine is denied unless explicitly allowed; URL variants (tracking params, `m.`, `/videos`, case) map to one namespace; SSRF-style and non-account URLs are rejected; a private column blocks the file; Thai text is preserved; invalid rows are isolated and totals reconcile; the same stable ID via another URL form is a duplicate; a renamed handle with the same ID updates by ID; handle or name resemblance is only `possible_duplicate`; suppressed IDs are blocked; the idempotency key is stable; formula injection is neutralised; 429 `Retry-After` is honoured; 5xx retries are bounded; quota/permission/auth stop all further calls; budget is enforced; the API key never appears in URLs; only allowlisted fields are kept; hidden subscriber count is `null`, not 0; no ER/description/thumbnail fields; 50-ID batching; the 30-day TTL expires stale and unknown-date records; and the cost formula adds up, refusing refresh beyond 30 days.

## 4. Not measured (needs live access)

Sample size, latency, Thai niche relevance (target ≥80% of manually reviewed records), identity accuracy, follower freshness, duplicate handles, pagination depth, localized-query behaviour, real quota consumption and API error rates. None of these were measured, and no values are claimed for them.

## 5. Cost model: ESTIMATE ONLY

From `cli.js plan` with the default assumptions, all **unmeasured**: eligible yield 10% of search results, 5% retries, 2 review minutes per candidate, refresh every 30 days. Documented quota: 100 `search.list` calls/day and 10,000 units/day for other endpoints; `channels.list` costs 1 unit per call for up to 50 IDs.

| Eligible references | Candidates to review | Search pages | Lookup batches | Refresh calls / month | Retries | Total calls | Days of search quota | Lookup+refresh units (share of a day) | Review labour |
|---|---|---|---|---|---|---|---|---|---|
| 100 | 1,000 | 20 | 20 | 2 | 3 | 45 | 1 | 22 (0.2%) | ~33 h |
| 500 | 5,000 | 100 | 100 | 10 | 11 | 221 | 2 | 110 (1.1%) | ~167 h |
| 5,000 | 50,000 | 1,000 | 1,000 | 100 | 105 | 2,205 | 11 | 1,100 (11%) | ~1,667 h |

What this shows: API quota is not the constraint. **Manual review labour and policy limits are.** At a 10% yield, 5,000 references would need about 1,700 hours of review. The yield is the biggest unknown and can only be measured by a live, approved test. Storage, vendor minimums and the cost of failed calls are excluded, since there is no vendor and no measured failure rate. Google publishes no per-call price on the quota page, so confirm the price before assuming $0.

## 6. Go / no-go (spec §3.2)

| Gate item | Status |
|---|---|
| Documented permitted use for audience and storage mode | YouTube: partial (live lookup ≤30 days; aggregation clause unclear). Others: no |
| Approved account access | None |
| Representative successful live tests | None run |
| Provenance, expiry/deletion mechanism | Prototyped (registry, TTL, suppression); not run against real data |
| Founder-approved cost | Not requested |

**No source is GO.** YouTube is CONDITIONAL (kept disabled); Instagram Business Discovery and the TikTok Research API are NO-GO; the rest are NOT TESTED or BLOCKED.

**Recommendation:** ship member discovery plus opt-in and consented intake behind flags, and use the Request Creator workflow to measure real demand. Run the YouTube live test only after the items below are approved.

## 7. Unresolved blockers and exact prerequisites

1. **Founder:** approve or deny each source per operation (search, lookup, store, display, refresh, combine), with an expiry date, and approve the pilot budget.
2. **Legal:** read YouTube Developer Policies III.E.2 (aggregation across content owners) for a multi-channel directory view; PDPA lawful basis, indirect-collection notice, retention and the treatment of minors.
3. **YouTube live test:** a Google Cloud project with the YouTube Data API enabled and an API key restricted to that API, stored in the secret manager as `YOUTUBE_API_KEY`; then set `approval_status`, `approved_by`, `reviewed_at`, `expires_at` and `approved_purposes: ["search","lookup"]` in the registry and run `youtube --live` (budget 20 calls).
4. **TikTok:** written answer from TikTok on TikTok One / Creator Marketplace partner API eligibility in Thailand; read the Developer Terms and Data Sharing Agreement.
5. **Meta:** nothing to do for discovery (NO-GO). For the P1 claim flow, decide whether to add creator-authorized Instagram login.
6. **Vendor:** quotes against the checklist in matrix §9.
7. **CSV intake:** a consent/permission template that produces a `permission_ref`, and a privacy notice text (Thai + English).
8. **Missing doc:** `plannity-super-admin-analytics-announcements-spec.md` is not in the repo.
