'use strict';

/**
 * Staff console: file policy (/admin/files). How long chat attachments stay available, how long
 * creators' approved documents stay downloadable, and the per-file size limit.
 * Every change needs a reason, an Idempotency-Key and the current version, and commits with its
 * audit row. New values apply to files sent and requests approved after the save.
 */
const { AdminError } = require('./admin');
const policy = require('../private-files/policy');

const AUDIT = 'api::platform.admin-audit';
const PERMISSION = 'platform.files.manage';
const err = (status, code, message, fieldErrors) => { throw new AdminError(status, code, message, fieldErrors); };

function reasonOf(input) {
  const reasonCode = String(input?.reasonCode ?? '').trim().slice(0, 60);
  const reason = String(input?.reason ?? '').trim().slice(0, 500);
  if (!reasonCode || reason.length < 5) err(400, 'INVALID_INPUT', 'Give a reason code and a short reason', { reason: 'required' });
  return { reasonCode, reason };
}

function createFilesAdmin(strapi) {
  const docs = (uid) => strapi.documents(uid);

  async function overview() {
    const row = await docs(policy.UID).findFirst({});
    const knex = strapi.db.connection;
    const count = async (q) => Number((await q.count('* as n').first())?.n ?? 0);
    return {
      policy: policy.normalize(row),
      limits: policy.LIMITS,
      usage: {
        liveAttachments: await count(knex('chat_attachments').whereNull('purged_at').whereNotNull('message_id')),
        creatorDocuments: await count(knex('creator_documents').whereNull('deleted_at')),
        pendingRequests: await count(knex('creator_document_requests').where({ status: 'PENDING' })),
      },
    };
  }

  async function update(who, input = {}, meta) {
    const r = reasonOf(input);
    const { values, fieldErrors } = policy.validate(input);
    if (Object.keys(fieldErrors).length) err(400, 'INVALID_INPUT', 'Check the highlighted fields', fieldErrors);
    const out = await strapi.db.transaction(async () => {
      const row = await docs(policy.UID).findFirst({});
      if (!row) err(409, 'CONFLICT', 'The file policy is not set up yet. Restart the server once.');
      const version = Number(row.version ?? 1);
      if (input.expectedVersion === undefined || Number(input.expectedVersion) !== version) err(409, 'STALE', 'The policy was changed by someone else. Reload.');
      const diff = Object.fromEntries(policy.FIELDS.filter((f) => Number(row[f]) !== values[f]).map((f) => [f, [row[f] ?? null, values[f]]]));
      if (!Object.keys(diff).length) return { ...policy.normalize(row) };
      const saved = await docs(policy.UID).update({ documentId: row.documentId, data: { ...values, version: version + 1 } });
      await docs(AUDIT).create({ data: {
        actorUserId: String(who.user.id), staffRole: who.staff?.roleKey ?? null, permission: PERMISSION, occurredAt: new Date().toISOString(),
        requestId: meta?.requestId ?? null, idempotencyKey: meta?.idempotencyKey ?? null,
        action: 'files.policy.update', targetType: 'file_policy', targetId: 'files', ...r, sanitizedDiff: diff, result: { version: saved.version },
      } });
      return policy.normalize(saved);
    });
    policy.reset();
    return out;
  }

  return { overview, update };
}

module.exports = { createFilesAdmin, PERMISSION };
