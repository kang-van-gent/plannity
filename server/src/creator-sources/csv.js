'use strict';

/**
 * Consented / partner CSV intake (spec v2 §6): parse -> validate -> preview. Pure functions;
 * nothing is written. A file with a private-contact column is blocked whole (not retained).
 * Duplicates: exact match only inside the same namespace (stable ID preferred). Handle or
 * name resemblance is a review candidate, never a merge.
 */
const crypto = require('node:crypto');
const { canonicalize } = require('./urls');

const TEMPLATE = Object.freeze(['platform', 'account_url', 'provider_account_id', 'display_name', 'category_slugs', 'followers', 'observed_at', 'source_id', 'permission_ref']);
const REQUIRED = Object.freeze(['platform', 'account_url', 'observed_at', 'source_id', 'permission_ref']);
const PLATFORMS = Object.freeze(['youtube', 'tiktok', 'instagram', 'facebook']);
const PRIVATE = /(e-?mail|phone|tel|mobile|line(_?id)?$|whats|wechat|address|contact|password|passport|national|citizen|id_card|tax_id|birth|dob|^age$|gender|religion|health|bank)/i;
const LIMITS = Object.freeze({ maxBytes: 2 * 1024 * 1024, maxRows: 5000, maxCell: 500 });
const PROVIDER_ID = { youtube: /^UC[A-Za-z0-9_-]{22}$/, tiktok: /^[A-Za-z0-9_-]{1,64}$/, instagram: /^\d{1,30}$/, facebook: /^\d{5,20}$/ };

/** RFC 4180 parser (quotes, escaped quotes, CRLF, newlines inside quotes). */
function parse(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (q) throw new Error('unterminated_quote');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

/** Neutralises spreadsheet formulas when a value is written back out to CSV. */
function safeCell(v) {
  const s = v == null ? '' : String(v);
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** Keyed digest for suppression lists, so the raw identifier need not be kept. */
const suppressionDigest = (namespace, key) => crypto.createHmac('sha256', key).update(String(namespace)).digest('hex');

const normName = (s) => String(s ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * @param {string|Buffer} input file contents (UTF-8)
 * @param {object} ctx { sourceId, taxonomySlugs:Set, existing:Map(namespace->refId),
 *   existingNames:Map(normName->refId), suppressed:Set(digest), suppressionKey, now:Date, maxAgeDays }
 */
function preview(input, ctx) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  const report = { status: 'ok', idempotencyKey: null, totals: { rows: 0, new: 0, update: 0, possible_duplicate: 0, invalid: 0, blocked: 0 }, skippedColumns: [], rows: [] };
  const stop = (reason) => ({ ...report, status: 'blocked', reason, rows: [] });
  if (buf.length > LIMITS.maxBytes) return stop('file_too_large');
  const text = buf.toString('utf8').replace(/^﻿/, '').normalize('NFC');
  if (text.includes('�')) return stop('not_utf8');
  let table;
  try { table = parse(text); } catch (e) { return stop(e.message); }
  if (!table.length) return stop('empty_file');
  const header = table[0].map((h) => h.trim().toLowerCase());
  const privateCols = header.filter((h) => PRIVATE.test(h));
  if (privateCols.length) return { ...stop('private_contact_columns'), privateColumns: privateCols };
  const missing = REQUIRED.filter((h) => !header.includes(h));
  if (missing.length) return { ...stop('missing_required_columns'), missingColumns: missing };
  if (new Set(header).size !== header.length) return stop('duplicate_columns');
  report.skippedColumns = header.filter((h) => !TEMPLATE.includes(h));
  const body = table.slice(1);
  if (body.length > LIMITS.maxRows) return stop('too_many_rows');
  report.idempotencyKey = crypto.createHash('sha256').update(`${ctx.sourceId}\n`).update(buf).digest('hex');

  const now = ctx.now ?? new Date();
  const maxAgeMs = (ctx.maxAgeDays ?? 365) * 86400000;
  const seen = new Map();
  body.forEach((cells, idx) => {
    const line = idx + 2;
    const rec = Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()]));
    const errors = [];
    if (cells.length !== header.length) errors.push('column_count');
    if (Object.values(rec).some((v) => v.length > LIMITS.maxCell)) errors.push('cell_too_long');
    const platform = rec.platform.toLowerCase();
    if (!PLATFORMS.includes(platform)) errors.push('platform');
    const url = canonicalize(rec.account_url);
    if (!url.ok) errors.push(`account_url:${url.reason}`);
    else if (url.platform !== platform) errors.push('account_url:platform_mismatch');
    const pid = rec.provider_account_id || null;
    if (pid && PROVIDER_ID[platform] && !PROVIDER_ID[platform].test(pid)) errors.push('provider_account_id');
    const cats = rec.category_slugs ? rec.category_slugs.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [];
    const badCats = cats.filter((c) => !ctx.taxonomySlugs?.has(c));
    if (badCats.length) errors.push('category_slugs');
    let followers = null;
    if (rec.followers !== '' && rec.followers !== undefined) {
      if (!/^\d{1,12}$/.test(rec.followers)) errors.push('followers'); else followers = Number(rec.followers);
    }
    const observed = new Date(rec.observed_at);
    if (!/^\d{4}-\d{2}-\d{2}/.test(rec.observed_at) || Number.isNaN(observed.getTime())) errors.push('observed_at');
    else if (observed > now) errors.push('observed_at:future');
    else if (now - observed > maxAgeMs) errors.push('observed_at:too_old');
    if (rec.source_id !== ctx.sourceId) errors.push('source_id');
    if (!rec.permission_ref) errors.push('permission_ref');

    const out = { line, outcome: null, errors, namespace: null, matchRef: null };
    if (errors.length) { out.outcome = 'invalid'; report.rows.push(out); report.totals.invalid++; return; }

    const ns = pid ? `${platform}:id:${pid}` : url.namespace;
    out.namespace = ns;
    out.record = { platform, canonicalUrl: url.canonicalUrl, providerAccountId: pid, handle: url.kind === 'handle' ? url.key : null, displayName: rec.display_name || null, categorySlugs: cats, followers, observedAt: observed.toISOString(), permissionRef: rec.permission_ref };
    const urlNs = url.namespace;
    const firstLine = seen.get(ns) ?? seen.get(urlNs);
    if (firstLine === undefined) { seen.set(ns, line); seen.set(urlNs, line); }
    if (ctx.suppressed && ctx.suppressionKey && [ns, urlNs].some((n) => ctx.suppressed.has(suppressionDigest(n, ctx.suppressionKey)))) out.outcome = 'blocked';
    else if (firstLine !== undefined) { out.outcome = 'invalid'; out.errors.push(`duplicate_in_file:line_${firstLine}`); }
    else if (ctx.existing?.has(ns) && ns.includes(':id:')) { out.outcome = 'update'; out.matchRef = ctx.existing.get(ns); }
    else if (ctx.existing?.has(urlNs) && url.kind === 'id') { out.outcome = 'update'; out.matchRef = ctx.existing.get(urlNs); }
    else if (ctx.existing?.has(urlNs) || (out.record.displayName && ctx.existingNames?.has(normName(out.record.displayName)))) {
      out.outcome = 'possible_duplicate';
      out.matchRef = ctx.existing?.get(urlNs) ?? ctx.existingNames.get(normName(out.record.displayName));
    } else out.outcome = 'new';
    report.rows.push(out);
    report.totals[out.outcome]++;
  });
  report.totals.rows = body.length;
  return report;
}

module.exports = { TEMPLATE, REQUIRED, LIMITS, parse, safeCell, preview, suppressionDigest, normName };
