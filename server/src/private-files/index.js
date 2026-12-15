'use strict';

/**
 * Private files: the staff file policy (seeded on boot) and creator documents' database guards.
 * Chat attachments live in the chat module; both store bytes through ./blob.
 */
const policy = require('./policy');
const { guards } = require('./documents');

async function bootstrap(strapi) {
  await guards(strapi);
  try { await policy.seed(strapi); } catch (e) { strapi.log.warn(`[files] policy seed: ${e.message}`); }
}

module.exports = { bootstrap };
