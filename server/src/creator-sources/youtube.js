'use strict';

/**
 * YouTube Data API v3 adapter (spec v2 §4 contract) for the PoC only.
 *
 * Policy constraints baked in (YouTube API Services Developer Policies, read 2026-12-17):
 *  - III.E.4.b/d: Non-Authorized Data (e.g. subscriber counts, channel titles) at most 30 days -> ttl 30.
 *  - III.E.4.h: no new or derived metrics (no engagement rate from likes/views) -> none computed.
 *  - III.E.2.a/b and III.C.5: no combining data across content owners / with other sources -> combine denied.
 *  - subscriberCount is rounded to 3 significant figures; hidden counts come back null (never 0).
 * Thumbnails, descriptions and country are not requested into the record (not in allowed_fields).
 * The API key travels in the X-Goog-Api-Key header, never in the URL.
 */
const { gate, project } = require('./policy');

const BASE = 'https://www.googleapis.com/youtube/v3';
const MAX_IDS = 50;

/**
 * @param {object} o
 * @param {(op:string)=>{ok:boolean,reason:string|null}} [o.allow] approval check; defaults to the
 *   registry gate. The app passes one backed by the App settings switch (the owner's approval).
 */
function createYouTubeAdapter({ source, client, apiKey, dryRun = true, now = () => new Date(), allow = null }) {
  const planned = [];
  const headers = apiKey ? { 'X-Goog-Api-Key': apiKey, accept: 'application/json' } : { accept: 'application/json' };

  const require_ = (op) => {
    const g = allow ? allow(op) : gate(source, op, now());
    if (!g.ok && !dryRun) throw Object.assign(new Error(`policy gate: ${op} denied (${g.reason})`), { kind: 'policy', reason: g.reason });
    return g;
  };
  const call = async (path, params, op) => {
    const g = require_(op);
    const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
    if (dryRun) { planned.push({ op, path, params, gate: g.ok ? 'allowed' : `denied:${g.reason}` }); return null; }
    if (!apiKey) throw Object.assign(new Error('missing credential env'), { kind: 'auth' });
    return client.get(url, headers);
  };

  return {
    id: source.id,
    planned,
    capabilities: () => ({ search: true, fetchAccounts: true, refresh: true, deleteOrExpire: 'local_ttl_only', derivedMetrics: false, combine: false, maxIdsPerLookup: MAX_IDS, ttlDays: source.ttl_days ?? 30 }),

    /** Channel search. Returns IDs only; titles etc. come from fetchAccounts under the field allowlist. */
    async search(query, { cursor = null, limit = 25, regionCode = 'TH', relevanceLanguage = null } = {}) {
      const params = { part: 'snippet', type: 'channel', q: String(query).slice(0, 100), maxResults: String(Math.min(50, Math.max(1, limit))), regionCode };
      if (relevanceLanguage) params.relevanceLanguage = relevanceLanguage;
      if (cursor) params.pageToken = cursor;
      const body = await call('search', params, 'search');
      if (!body) return { ids: [], nextCursor: null, totalResultsHint: null };
      const ids = (body.items ?? []).map((i) => i?.id?.channelId ?? i?.snippet?.channelId).filter((x) => typeof x === 'string');
      return { ids: [...new Set(ids)], nextCursor: body.nextPageToken ?? null, totalResultsHint: body.pageInfo?.totalResults ?? null };
    },

    async fetchAccounts(ids) {
      const out = [];
      const unique = [...new Set(ids)].filter((id) => /^UC[A-Za-z0-9_-]{22}$/.test(id));
      for (let i = 0; i < unique.length; i += MAX_IDS) {
        const batch = unique.slice(i, i + MAX_IDS);
        const body = await call('channels', { part: 'snippet,statistics', id: batch.join(','), maxResults: String(MAX_IDS) }, 'lookup');
        if (body) for (const item of body.items ?? []) out.push(this.normalize(item));
      }
      return out;
    },

    normalize(item) {
      const st = item?.statistics ?? {};
      const num = (v) => (v === undefined || v === null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
      const hidden = st.hiddenSubscriberCount === true;
      return project(source, {
        providerAccountId: item?.id ?? null,
        title: item?.snippet?.title ?? null,
        customUrl: item?.snippet?.customUrl ?? null,
        subscriberCount: hidden ? null : num(st.subscriberCount),
        hiddenSubscriberCount: hidden,
        videoCount: num(st.videoCount),
        viewCount: num(st.viewCount),
        observedAt: now().toISOString(),
      });
    },

    refresh(ids) { return this.fetchAccounts(ids); },

    /** Local TTL enforcement: returns records that must be deleted or refreshed now. */
    deleteOrExpire(records) {
      const ttlMs = (source.ttl_days ?? 30) * 86400000;
      const t = now().getTime();
      return records.filter((r) => !r.observedAt || t - new Date(r.observedAt).getTime() >= ttlMs).map((r) => r.providerAccountId);
    },
  };
}

module.exports = { createYouTubeAdapter, BASE, MAX_IDS };
