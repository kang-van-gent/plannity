'use strict';

// Cache only anonymous published-blog responses. Redis is optional: any failure
// falls through to Strapi, and short TTLs bound the age of published content.
const { createHash } = require('node:crypto');
const ALLOWED = /^(?:populate\[cover\]|sort\[0\]|pagination\[(?:page|pageSize)\]|fields\[[0-2]\]|filters\[slug\]\[\$(?:eq|ne)\])$/;

function cacheKey(ctx) {
  if (ctx.method !== 'GET' || ctx.path !== '/api/blog-posts') return null;
  const h = ctx.request.headers || {};
  if (h.authorization || h.cookie || h['x-api-key'] || /no-cache|no-store/i.test(h['cache-control'] || '')) return null;
  const url = ctx.originalUrl || '';
  if (url.length > 1024) return null;
  const q = new URLSearchParams(url.split('?')[1] || '');
  for (const [key, value] of q) if (!ALLOWED.test(key) || value.length > 160) return null;
  return 'plannity:public-blog:v1:' + createHash('sha256').update(url).digest('hex');
}

async function getWithTimeout(client, key, timeoutMs) {
  let timer;
  try {
    return await Promise.race([client.get(key), new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); })]);
  } finally { clearTimeout(timer); }
}

function createMiddleware(client, ttl = 30, timeoutMs = 100) {
  return async (ctx, next) => {
    const key = cacheKey(ctx);
    if (!key || !client?.isReady) return next();
    try {
      const hit = await getWithTimeout(client, key, timeoutMs);
      if (hit) {
        const result = JSON.parse(hit);
        ctx.status = 200;
        ctx.type = 'application/json';
        ctx.body = result;
        return;
      }
    } catch (_) { /* Availability is more important than cache hits. */ }
    await next();
    const hdr = ctx.response?.headers || {};
    const control = String(hdr['cache-control'] || '');
    if (ctx.status !== 200 || !ctx.body || hdr['set-cookie'] || /private|no-store/i.test(control)) return;
    try {
      const payload = JSON.stringify(ctx.body);
      if (payload && Buffer.byteLength(payload) <= 512 * 1024) {
        Promise.resolve(client.setEx(key, ttl, payload)).catch(() => {});
      }
    } catch (_) { /* An uncacheable response remains a normal response. */ }
  };
}

module.exports = (_config, { strapi }) => {
  if (!process.env.PLANNITY_REDIS_URL) return (_ctx, next) => next();
  const { createClient } = require('redis');
  const client = createClient({ url: process.env.PLANNITY_REDIS_URL, disableOfflineQueue: true, socket: { connectTimeout: 1000 } });
  client.on('error', () => {}); // Never log connection URLs or credentials.
  client.connect().catch(() => strapi.log.warn('[cache] Redis unavailable; using database'));
  return createMiddleware(client);
};
module.exports.cacheKey = cacheKey;
module.exports.createMiddleware = createMiddleware;
