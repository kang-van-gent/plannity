module.exports = [
  // Instead of strapi::logger (which logs query strings): route pattern, status, time,
  // request id shared with the proxy, slow requests at warn. See src/middlewares/request-log.js.
  'global::request-log',
  // Product analytics: login / server-error outcomes (src/analytics/producers.js). Off unless analyticsEnabled.
  'global::analytics-hook',
  'strapi::errors',
  'strapi::security',
  'strapi::cors',
  'strapi::poweredBy',
  'strapi::query',
  // JSON up to 4 MB: a 500-row content import with long captions is bigger than the 1 MB default.
  { name: 'strapi::body', config: { jsonLimit: '4mb' } },
  {
    // Sign in with Apple POSTs back from appleid.apple.com (form_post), a
    // cross-site request: the OAuth state cookie must be SameSite=None to
    // survive it. Browsers require Secure with None, so this applies over HTTPS
    // (production); local HTTP keeps the default.
    //
    // Social sign-in keeps the provider result in this session cookie, and the
    // app (plannity.space) has to forward it to finish the sign-in, so in
    // production it's set on the parent domain: SESSION_COOKIE_DOMAIN=plannity.space.
    name: 'strapi::session',
    //
    // Own cookie name (not the default koa.sess): browsers may still hold an old
    // host-only koa.sess on api.plannity.space, which would shadow the
    // parent-domain one and make the OAuth state check fail.
    config: {
      key: 'plannity.sess',
      ...(process.env.NODE_ENV === 'production' ? { sameSite: 'none', secure: true } : {}),
      ...(process.env.SESSION_COOKIE_DOMAIN ? { domain: process.env.SESSION_COOKIE_DOMAIN } : {}),
    },
  },
  'global::public-blog-cache',
  'strapi::favicon',
  'strapi::public',
];
