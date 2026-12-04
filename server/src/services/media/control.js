'use strict';

/**
 * Audit for the platform storage guard (plannity-context-backblaze-b2.md Appendix A §7):
 * changing the global mode, the global cap or the upload switch in Content
 * Manager → App settings needs a reason, and every change is kept in Storage
 * control logs with the admin's email and the time.
 */
const { errors } = require('@strapi/utils');

const SETTINGS = 'api::app-setting.app-setting';
const LOG = 'api::media.storage-control-log';
const CONTROL_FIELDS = ['mediaGlobalMode', 'mediaGlobalBudgetGb', 'mediaUploadEnabled'];

const norm = (v) => (v === null || v === undefined || v === '' ? null : typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(String(v)) ? String(Number(v)) : String(v));

/** The control fields this save changes: [{ field, from, to }]. */
function changesOf(before, data) {
  return CONTROL_FIELDS.filter((f) => f in (data ?? {}) && norm(data[f]) !== norm(before?.[f])).map((f) => ({ field: f, from: norm(before?.[f]), to: norm(data[f]) }));
}

function adminEmail(strapi) {
  try { return strapi.requestContext.get()?.state?.user?.email ?? 'system'; } catch { return 'system'; }
}

/** Lifecycle beforeCreate/beforeUpdate: refuse a control change without a (new) reason. */
async function beforeSave(strapi, event) {
  const data = event.params?.data;
  if (!data) return;
  const before = await strapi.db.query(SETTINGS).findOne({});
  const changes = changesOf(before, data);
  if (!changes.length) return;
  const reason = String(data.mediaControlReason ?? '').trim();
  if (!reason || reason === String(before?.mediaControlReason ?? '').trim()) {
    throw new errors.ValidationError('Write in "Media control reason" why you are changing the storage mode, global budget or upload switch (it is kept in Storage control logs).');
  }
  if (event.state) event.state.mediaControl = { changes, reason }; // shared with the after-hook (same object)
}

/** Lifecycle afterCreate/afterUpdate: write the audit entries. */
async function afterSave(strapi, event) {
  const pending = event.state?.mediaControl;
  if (!pending) return;
  const by = adminEmail(strapi);
  for (const ch of pending.changes) {
    await strapi.documents(LOG).create({ data: { field: ch.field, fromValue: ch.from, toValue: ch.to, reason: pending.reason, changedBy: by } });
  }
  strapi.log.warn(`[media] storage control changed by ${by}: ${pending.changes.map((c) => `${c.field} ${c.from ?? '∅'} → ${c.to ?? '∅'}`).join(', ')} — "${pending.reason}"`);
}

module.exports = { beforeSave, afterSave, changesOf, CONTROL_FIELDS };
