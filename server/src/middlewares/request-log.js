'use strict';

/**
 * One log line per request, safe to keep, plus a trace id shared with the proxy.
 * Replaces strapi::logger, which logs ctx.url — query string included, so OAuth
 * codes, access tokens and confirmation tokens ended up in the logs.
 *
 *   http: GET /api/brands/:id 200 41ms rid=5f2c…
 *   warn: GET /api/social/callback/:provider 200 6681ms rid=5f2c… slow
 *
 * - Path: the matched route pattern (/api/brands/:id), so no ids or tokens. When no
 *   route matched (static files, 404s) the raw path is used, with any segment that
 *   doesn't look like a plain name replaced by ":x". Never the query string.
 * - rid: the proxy's X-Request-Id when it sends a sane one (nginx: $request_id),
 *   else a new one. Echoed in the X-Request-Id response header, so a proxy log
 *   line, a browser request and this line can be matched.
 * - Server-Timing: app;dur=<ms>, so the time spent in Strapi is visible to the
 *   proxy log ($upstream_http_server_timing) and in browser dev tools.
 * - Requests slower than SLOW_REQUEST_MS (default 2000) are logged at warn.
 */
const crypto = require('node:crypto');

const RID = /^[A-Za-z0-9._:-]{8,128}$/;
const PLAIN_SEGMENT = /^[a-z0-9_-]{1,40}$/;
const STATIC_FILE = /^[\w.-]{1,80}\.(?:js|mjs|css|map|json|txt|ico|png|jpe?g|webp|gif|svg|woff2?)$/i;

function safePath(ctx) {
  const route = ctx._matchedRoute;
  if (typeof route === 'string' && route && route !== '(.*)' && route !== '/(.*)') return route.slice(0, 200);
  const path = String(ctx.path || '/')
    .split('/')
    .map((seg) => (seg === '' || PLAIN_SEGMENT.test(seg) || STATIC_FILE.test(seg) ? seg : ':x'))
    .join('/');
  return path.slice(0, 200);
}

function requestId(ctx) {
  const incoming = ctx.get('x-request-id');
  return RID.test(incoming) ? incoming : crypto.randomUUID();
}

module.exports = (config, { strapi }) => {
  const slowMs = Number(process.env.SLOW_REQUEST_MS) > 0 ? Number(process.env.SLOW_REQUEST_MS) : 2000;
  return async (ctx, next) => {
    const start = process.hrtime.bigint();
    const rid = requestId(ctx);
    ctx.state.requestId = rid;
    ctx.set('X-Request-Id', rid);
    try {
      await next();
    } finally {
      const ms = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
      if (!ctx.headerSent) ctx.set('Server-Timing', `app;dur=${ms}`);
      const slow = ms >= slowMs;
      const line = `${ctx.method} ${safePath(ctx)} ${ctx.status} ${ms}ms rid=${rid}${slow ? ' slow' : ''}`;
      if (slow) strapi.log.warn(line);
      else strapi.log.http(line);
    }
  };
};

module.exports.safePath = safePath;
module.exports.requestId = requestId;
