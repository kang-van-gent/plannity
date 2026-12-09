'use strict';

/**
 * fact(strapi, input): appends a domain event to the outbox in the CURRENT transaction, from
 * the core write that caused it (00-shared-integration-contract.md §3). A payload that fails
 * catalog validation is a programming error: it is logged and dropped rather than failing the
 * user's action (validation runs before any SQL, so the transaction is untouched). Database
 * errors still propagate, so the fact and the change commit or roll back together.
 */
const { EventError } = require('./outbox');

async function fact(strapi, input) {
  try {
    return await require('./index').events(strapi).append(input);
  } catch (e) {
    if (!(e instanceof EventError)) throw e;
    strapi.log.error(`[platform] dropped ${input?.type}: ${e.message}`);
    return null;
  }
}

module.exports = { fact };
