'use strict';

/**
 * Pooled storage quota (spec §2, §6). One storage account per billing owner
 * (`user:<id>`) and one `global` account for the operational budget.
 *
 *  - Reservations are conditional UPDATEs (`used + reserved + n <= limit`), so
 *    concurrent uploads can never reserve past the limit — on Postgres and SQLite.
 *  - Every change writes a ledger entry with a unique eventId in the same
 *    transaction. Callers first move the session/version to its next state with
 *    a conditional update, so a retried job or double request changes nothing.
 *  - Bytes are only "used" once the final object exists, and only given back
 *    once it is really deleted.
 */
const ACCOUNT = 'api::media.storage-account';
const LEDGER = 'api::media.storage-ledger';
const GLOBAL = 'global';

const ownerKeyOf = (ownerId) => `user:${ownerId}`;
const n = (v) => Number(v ?? 0) || 0;

function columns(strapi, uid) {
  const meta = strapi.db.metadata.get(uid);
  return { table: meta.tableName, col: (attr) => meta.attributes[attr].columnName };
}

/** The account row (created on first use) with the limit kept up to date. */
async function ensureAccount(strapi, ownerKey, limitBytes, policyVersion) {
  const docs = strapi.documents(ACCOUNT);
  let row = await docs.findFirst({ filters: { ownerKey } });
  if (!row) {
    try {
      row = await docs.create({ data: { ownerKey, limitBytes: String(limitBytes), usedBytes: '0', reservedBytes: '0', policyVersion } });
    } catch {
      row = await docs.findFirst({ filters: { ownerKey } }); // created by a concurrent request
    }
  } else if (n(row.limitBytes) !== limitBytes || row.policyVersion !== policyVersion) {
    row = await docs.update({ documentId: row.documentId, data: { limitBytes: String(limitBytes), policyVersion } });
  }
  return { ownerKey, limitBytes: n(row.limitBytes), usedBytes: n(row.usedBytes), reservedBytes: n(row.reservedBytes) };
}

async function readAccount(strapi, ownerKey) {
  const row = await strapi.documents(ACCOUNT).findFirst({ filters: { ownerKey } });
  return row ? { ownerKey, limitBytes: n(row.limitBytes), usedBytes: n(row.usedBytes), reservedBytes: n(row.reservedBytes) } : null;
}

/**
 * Applies one ledger event to one account. Must run inside strapi.db.transaction.
 * With `withinLimit`, the update only happens if the account stays within its limit.
 * @returns {Promise<'applied' | 'duplicate' | 'over_limit'>}
 */
async function applyDelta(strapi, trx, { ownerKey, usedDelta = 0, reservedDelta = 0, eventId, reason, ref, withinLimit = false }) {
  if (await strapi.db.query(LEDGER).findOne({ where: { eventId }, select: ['id'] })) return 'duplicate';
  const { table, col } = columns(strapi, ACCOUNT);
  const knex = strapi.db.connection;
  const used = col('usedBytes');
  const reserved = col('reservedBytes');
  let q = knex(table).transacting(trx).where(col('ownerKey'), ownerKey);
  if (withinLimit) q = q.andWhereRaw('?? + ?? + ? <= ??', [used, reserved, usedDelta + reservedDelta, col('limitBytes')]);
  const count = await q.update({
    [used]: knex.raw('?? + ?', [used, usedDelta]),
    [reserved]: knex.raw('?? + ?', [reserved, reservedDelta]),
    [col('updatedAt')]: new Date(),
  });
  if (!count) return 'over_limit';
  await strapi.documents(LEDGER).create({
    data: { eventId, ownerKey, usedDelta: String(usedDelta), reservedDelta: String(reservedDelta), reason, ref: ref ?? null },
  });
  return 'applied';
}

module.exports = { ACCOUNT, LEDGER, GLOBAL, ownerKeyOf, ensureAccount, readAccount, applyDelta, columns };
