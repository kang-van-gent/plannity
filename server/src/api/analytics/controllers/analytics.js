'use strict';

/**
 * POST /api/analytics/events — browser telemetry batches (spec §4.4). Open to signed-in users
 * and anonymous visitors (public role); identity always comes from the session, never the body.
 * Answers 202 with counts only. While analytics is off it accepts nothing and says so, so the
 * client stops sending.
 */
const ingest = require('../../../analytics/ingest');
const { flag } = require('../../../platform/capabilities');

const body = (ctx) => ctx.request.body ?? {};

module.exports = {
  async ingest(ctx) {
    if (!flag('analytics_enabled')) { ctx.status = 202; ctx.body = { data: { accepted: 0, rejected: 0, enabled: false } }; return; }
    const input = body(ctx);
    const rawBytes = Number(ctx.request.length) || Buffer.byteLength(JSON.stringify(input ?? {}));
    let out;
    try {
      out = await ingest.ingestClient(strapi, { user: ctx.state.user ?? null, input, rawBytes, userAgent: ctx.request.headers['user-agent'] });
    } catch (e) {
      // Telemetry never surfaces internals or blocks the page.
      strapi.log.warn(`[analytics] ingest failed: ${e.message}`);
      out = { accepted: 0, rejected: Array.isArray(input?.events) ? input.events.length : 0, reasons: { server_error: 1 } };
    }
    ingest.countRejections(out.reasons);
    ctx.status = 202;
    ctx.body = { data: { accepted: out.accepted, rejected: out.rejected, duplicates: out.duplicates ?? 0, enabled: true } };
  },

  /** Is product analytics on? (the app reads it to decide whether to send anything) */
  status(ctx) {
    ctx.body = { data: { enabled: flag('analytics_enabled') } };
  },

};
