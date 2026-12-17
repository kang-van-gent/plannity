'use strict';

/**
 * Bounded provider client (spec v2 §3/§4): host allowlist, per-run call budget, timeout,
 * exponential backoff with full jitter for transient errors, honours Retry-After (capped),
 * stops immediately on auth / permission / quota errors. Records aggregates only: never the
 * URL query, headers, or response body.
 */

class ProviderError extends Error {
  constructor(kind, status, detail) {
    super(`${kind}${status ? ` (${status})` : ''}${detail ? `: ${detail}` : ''}`);
    this.kind = kind;
    this.status = status ?? null;
    this.detail = detail ?? null;
  }
}

const STOP_KINDS = new Set(['auth', 'permission', 'quota', 'budget_exhausted', 'host_not_allowed', 'bad_request', 'not_found']);

/** Google style error bodies: { error: { code, errors: [{ reason }] } }. */
function classify(status, body) {
  const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? null;
  if (status === 401) return new ProviderError('auth', status, reason);
  if (status === 403 && /quota|dailyLimit|rateLimitExceeded/i.test(reason ?? '')) return new ProviderError(/rateLimit/i.test(reason) ? 'rate_limited' : 'quota', status, reason);
  if (status === 403) return new ProviderError('permission', status, reason);
  if (status === 400) return new ProviderError('bad_request', status, reason);
  if (status === 404) return new ProviderError('not_found', status, reason);
  if (status === 429) return new ProviderError('rate_limited', status, reason);
  if (status >= 500) return new ProviderError('transient', status, reason);
  return new ProviderError('unexpected', status, reason);
}

function createClient({ allowedHosts, maxCalls = 20, timeoutMs = 8000, maxRetries = 3, baseDelayMs = 500, maxDelayMs = 30000, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), random = Math.random } = {}) {
  const stats = { calls: 0, retries: 0, ok: 0, errors: {}, latenciesMs: [] };
  let stopped = null;

  async function get(url, headers = {}) {
    if (stopped) throw stopped;
    const u = new URL(url);
    if (u.protocol !== 'https:' || !allowedHosts.includes(u.hostname)) throw new ProviderError('host_not_allowed', null, u.hostname);
    for (let attempt = 0; ; attempt++) {
      if (stats.calls >= maxCalls) { stopped = new ProviderError('budget_exhausted', null, `${maxCalls} calls`); throw stopped; }
      stats.calls++;
      const t0 = Date.now();
      let res;
      let body = null;
      try {
        res = await fetchImpl(u.toString(), { method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
        body = await res.json().catch(() => null);
      } catch (e) {
        stats.latenciesMs.push(Date.now() - t0);
        const err = new ProviderError('transient', null, e.name === 'TimeoutError' ? 'timeout' : 'network');
        if (attempt >= maxRetries) { stats.errors[err.kind] = (stats.errors[err.kind] ?? 0) + 1; throw err; }
        stats.retries++;
        await sleep(Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) * random());
        continue;
      }
      stats.latenciesMs.push(Date.now() - t0);
      if (res.ok) { stats.ok++; return body; }
      const err = classify(res.status, body);
      if (STOP_KINDS.has(err.kind) || err.kind === 'unexpected' || attempt >= maxRetries) {
        stats.errors[err.kind] = (stats.errors[err.kind] ?? 0) + 1;
        if (STOP_KINDS.has(err.kind)) stopped = err;
        throw err;
      }
      stats.retries++;
      const ra = Number(res.headers?.get?.('retry-after'));
      const wait = Number.isFinite(ra) && ra >= 0 ? Math.min(maxDelayMs, ra * 1000) : Math.min(maxDelayMs, baseDelayMs * 2 ** attempt) * random();
      await sleep(wait);
    }
  }

  return { get, stats, isStopped: () => Boolean(stopped) };
}

module.exports = { ProviderError, classify, createClient, STOP_KINDS };
