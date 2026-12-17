'use strict';

/**
 * Live YouTube channel lookup for Discover Creators (plannity-creator-discovery-v2-spec.md §4 mode
 * `live_lookup_only`). Policy limits (docs/research/creator-data-source-matrix.md §3):
 *  - nothing is written to the database; a short in-memory cache (default 6 h, far under the
 *    30-day limit in YouTube Developer Policies III.E.4) only saves quota;
 *  - raw API stats only: no engagement rate or other derived metric (III.E.4.h);
 *  - never merged or ranked with Plannity members (III.E.2, III.C.5): YouTube's own order is kept;
 *  - results are labelled as YouTube data and link to the channel (III.F.2).
 * Quota guard: a per-day search budget (Pacific day, like Google's reset) and a per-user hourly cap.
 * Counters are per process; with several API processes set the daily budget accordingly.
 */
const { createClient, ProviderError } = require('./http');
const { createYouTubeAdapter } = require('./youtube');

const ENV = Object.freeze({
  enabled: 'CREATOR_YOUTUBE_LOOKUP_ENABLED',
  key: 'YOUTUBE_API_KEY',
  budget: 'CREATOR_YOUTUBE_SEARCH_BUDGET_PER_DAY',
  perUser: 'CREATOR_YOUTUBE_SEARCHES_PER_USER_PER_HOUR',
});
const SOURCE = Object.freeze({
  id: 'youtube-data-api-v3',
  mode: 'live_lookup_only',
  allowed_fields: ['providerAccountId', 'title', 'customUrl', 'subscriberCount', 'hiddenSubscriberCount', 'videoCount', 'viewCount', 'observedAt'],
  ttl_days: 30,
  allowed_hosts: ['www.googleapis.com'],
});
const LIVE_OPS = new Set(['search', 'lookup']);
const CURSOR = /^[A-Za-z0-9_-]{1,128}$/;
const THAI = /[฀-๿]/;

class LookupError extends Error {
  constructor(status, code, message, fieldErrors = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

const intEnv = (v, def, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : def; };
const pacificDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(d);

function createYouTubeLookup({ env = process.env, fetchImpl = globalThis.fetch, now = () => new Date(), cacheMs = 6 * 3600_000, maxCache = 500 } = {}) {
  const cache = new Map();
  const userHits = new Map();
  let day = { key: null, used: 0, exhausted: false };

  const configured = () => Boolean(String(env[ENV.key] ?? '').trim());
  const enabled = () => env[ENV.enabled] === 'true' && configured();
  const budget = () => intEnv(env[ENV.budget], 90, 1, 10000);
  const perUser = () => intEnv(env[ENV.perUser], 30, 1, 1000);
  const today = () => {
    const k = pacificDay(now());
    if (day.key !== k) day = { key: k, used: 0, exhausted: false };
    return day;
  };
  const searchesLeft = () => { const d = today(); return d.exhausted ? 0 : Math.max(0, budget() - d.used); };

  function takeUserSlot(userId) {
    const t = now().getTime();
    const hits = (userHits.get(userId) ?? []).filter((x) => t - x < 3600_000);
    if (hits.length >= perUser()) throw new LookupError(429, 'RATE_LIMITED', 'Too many YouTube searches. Please try again in a while.');
    hits.push(t);
    userHits.set(userId, hits);
  }

  const toItem = (r) => ({
    kind: 'external',
    source: 'youtube',
    id: r.providerAccountId,
    title: r.title,
    handle: r.customUrl,
    url: `https://www.youtube.com/channel/${r.providerAccountId}`,
    subscriberCount: r.subscriberCount,
    hiddenSubscriberCount: r.hiddenSubscriberCount === true,
    videoCount: r.videoCount,
    viewCount: r.viewCount,
    observedAt: r.observedAt,
  });

  /**
   * @param {string|number} userId caller (already checked to be on a brand team)
   * @param {{ q?: string, cursor?: string }} input
   */
  async function search(userId, input = {}) {
    if (!enabled()) throw new LookupError(409, 'MODULE_UNAVAILABLE', 'YouTube lookup is off (App settings → creatorYoutubeLookupEnabled and youtubeApiKey)');
    const q = String(input.q ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (q.length < 2 || q.length > 80) throw new LookupError(400, 'INVALID_INPUT', 'Type 2–80 characters to search YouTube', { q: 'length' });
    const cursor = input.cursor ? String(input.cursor) : null;
    if (cursor && !CURSOR.test(cursor)) throw new LookupError(400, 'INVALID_INPUT', 'Invalid page', { cursor: 'format' });

    const key = `${q.toLowerCase()}|${cursor ?? ''}`;
    const hit = cache.get(key);
    if (hit && now().getTime() - hit.at < cacheMs) return { ...hit.value, cached: true, searchesLeftToday: searchesLeft() };

    takeUserSlot(userId);
    if (searchesLeft() <= 0) throw new LookupError(503, 'YOUTUBE_QUOTA', "Today's YouTube search limit is used up. It resets at midnight Pacific time (15:00 Thai time).");

    const client = createClient({ allowedHosts: SOURCE.allowed_hosts, maxCalls: 4, timeoutMs: 8000, maxRetries: 1, fetchImpl });
    const yt = createYouTubeAdapter({
      source: SOURCE, client, apiKey: String(env[ENV.key]).trim(), dryRun: false, now,
      allow: (op) => (LIVE_OPS.has(op) && enabled() ? { ok: true, reason: null } : { ok: false, reason: 'not_allowed' }),
    });
    try {
      today().used++;
      const s = await yt.search(q, { cursor, limit: 24, regionCode: 'TH', relevanceLanguage: THAI.test(q) ? 'th' : null });
      const records = s.ids.length ? await yt.fetchAccounts(s.ids) : [];
      const byId = new Map(records.map((r) => [r.providerAccountId, r]));
      // YouTube's own relevance order; Plannity does not re-rank.
      const items = s.ids.map((id) => byId.get(id)).filter(Boolean).map(toItem);
      const value = { items, nextCursor: s.nextCursor, observedAt: now().toISOString(), source: { name: 'YouTube', url: 'https://www.youtube.com' } };
      if (cache.size >= maxCache) cache.delete(cache.keys().next().value);
      cache.set(key, { at: now().getTime(), value });
      return { ...value, cached: false, searchesLeftToday: searchesLeft() };
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      if (e.kind === 'quota') { today().exhausted = true; throw new LookupError(503, 'YOUTUBE_QUOTA', "Today's YouTube search limit is used up. It resets at midnight Pacific time (15:00 Thai time)."); }
      if (['auth', 'permission', 'bad_request'].includes(e.kind)) throw new LookupError(503, 'YOUTUBE_NOT_CONFIGURED', 'YouTube rejected the API key. Check App settings → youtubeApiKey.');
      if (e.kind === 'rate_limited') throw new LookupError(503, 'YOUTUBE_BUSY', 'YouTube is busy right now. Please try again shortly.');
      throw new LookupError(503, 'YOUTUBE_UNAVAILABLE', 'YouTube is not responding right now. Plannity member search still works.');
    }
  }

  return { enabled, configured, searchesLeft, search, _cache: cache };
}

let shared = null;
/** One per process (cache and counters); reads process.env live, so App settings saves apply at once. */
const sharedLookup = () => (shared ??= createYouTubeLookup());

module.exports = { createYouTubeLookup, sharedLookup, LookupError, ENV, SOURCE };
