module.exports = ({ env }) => ({
  proxy: { koa: env.bool('PLANNITY_TRUST_PROXY', false) },
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  // Public URL: social providers redirect back to <url>/api/connect/<provider>/callback.
  url: env('PUBLIC_URL', 'http://localhost:1337'),
  app: {
    keys: env.array('APP_KEYS'),
  },
  webhooks: {
    populateRelations: env.bool('WEBHOOKS_POPULATE_RELATIONS', false),
  },
});
