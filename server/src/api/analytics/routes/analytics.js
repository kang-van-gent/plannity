'use strict';

// Product analytics ingestion (spec §7). Granted to the public AND authenticated roles in
// src/index.js, so a signed-in browser is identified by its JWT and a visitor is anonymous.
module.exports = {
  routes: [
    { method: 'POST', path: '/analytics/events', handler: 'analytics.ingest' },
    { method: 'GET', path: '/analytics/status', handler: 'analytics.status', config: { auth: false } },
  ],
};
