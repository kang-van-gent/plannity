'use strict';

/**
 * Source policy gate (spec v2 §4). Fails closed: a source may perform an operation only when it
 * is APPROVED, not expired, not disabled, and that exact operation is in approved_purposes.
 * Source-specific rules (no derived metrics, no combining) override any global default.
 */

const OPERATIONS = Object.freeze(['search', 'lookup', 'store', 'display', 'refresh', 'combine', 'import']);
const MODES = Object.freeze(['disabled', 'live_lookup_only', 'approved_cache', 'consented_import']);
/** Operations each mode can ever allow, even when approved. */
const MODE_OPS = Object.freeze({
  disabled: [],
  live_lookup_only: ['search', 'lookup', 'display'],
  approved_cache: ['search', 'lookup', 'store', 'display', 'refresh'],
  consented_import: ['import', 'store', 'display'],
});

function gate(source, operation, now = new Date()) {
  const deny = (reason) => ({ ok: false, reason });
  if (!source || typeof source !== 'object') return deny('unknown_source');
  if (!OPERATIONS.includes(operation)) return deny('unknown_operation');
  if (!MODES.includes(source.mode)) return deny('unknown_mode');
  if (source.mode === 'disabled') return deny('source_disabled');
  if (source.approval_status !== 'APPROVED') return deny('not_approved');
  if (!source.approved_by || !source.reviewed_at) return deny('approval_unrecorded');
  if (!source.expires_at) return deny('approval_without_expiry');
  const exp = new Date(source.expires_at);
  if (Number.isNaN(exp.getTime()) || exp <= now) return deny('approval_expired');
  if (!MODE_OPS[source.mode].includes(operation)) return deny('operation_outside_mode');
  if (operation === 'combine' && source.combine_with_other_sources !== true) return deny('combine_prohibited');
  if (!Array.isArray(source.approved_purposes) || !source.approved_purposes.includes(operation)) return deny('operation_not_approved');
  return { ok: true, reason: null };
}

/** Keeps only allowlisted fields. Unknown or missing values stay null; nothing is invented. */
function project(source, record) {
  const out = {};
  for (const f of source.allowed_fields ?? []) out[f] = record[f] ?? null;
  return out;
}

function findSource(registry, id) {
  return (registry.sources ?? []).find((s) => s.id === id) ?? null;
}

module.exports = { OPERATIONS, MODES, MODE_OPS, gate, project, findSource };
