#!/usr/bin/env node
'use strict';

/**
 * Creator data-source PoC (spec v2 §3). Sandbox only: no database, no files written, no
 * production writes. Dry-run by default. Live requests need ALL of:
 *   --live flag, the source APPROVED for that operation in sources.json (or --sources <file>),
 *   and the credential in the environment (never on the command line).
 * Output is aggregate only (counts, null-field counts, latency, error kinds); no record content.
 *
 *   node scripts/creator-source-poc/cli.js sources
 *   node scripts/creator-source-poc/cli.js plan [--yield 0.1] [--review-min 2]
 *   node scripts/creator-source-poc/cli.js url <account-url>
 *   node scripts/creator-source-poc/cli.js csv-preview <file.csv> [--source consented-csv]
 *   node scripts/creator-source-poc/cli.js youtube [--term <q>]... [--pages 1] [--live]
 */
const fs = require('node:fs');
const path = require('node:path');
const { gate, findSource, OPERATIONS } = require('../../src/creator-sources/policy');
const { canonicalize } = require('../../src/creator-sources/urls');
const { preview } = require('../../src/creator-sources/csv');
const { createClient } = require('../../src/creator-sources/http');
const { createYouTubeAdapter } = require('../../src/creator-sources/youtube');
const { youtubePlan } = require('./lib/cost');

const TERMS_TH = ['ช่างเชื่อม', 'งานช่าง', 'โรงงานอุตสาหกรรม', 'เกษตรกร', 'รีวิวเครื่องมือช่าง', 'วิทยาศาสตร์', 'รีวิวเครื่องเขียน', 'คาเฟ่', 'รีวิวสกินแคร์'];
const TERMS_EN = ['welding Thailand', 'industrial tools', 'agriculture Thailand', 'stationery review', 'beauty Thai'];

function args(argv) {
  const out = { _: [], term: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2);
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    if (k === 'term') out.term.push(v); else out[k] = v;
  }
  return out;
}

function loadRegistry(file) {
  return JSON.parse(fs.readFileSync(file ?? path.join(__dirname, 'sources.json'), 'utf8'));
}

const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

async function youtube(a, registry, log) {
  const source = findSource(registry, 'youtube-data-api-v3');
  const live = a.live === true;
  const terms = a.term.length ? a.term : [...TERMS_TH, ...TERMS_EN];
  const pages = Math.max(1, Math.min(3, Number(a.pages) || 1));
  if (live) {
    for (const op of ['search', 'lookup']) {
      const g = gate(source, op);
      if (!g.ok) { log({ status: 'BLOCKED', reason: `policy gate denied ${op}: ${g.reason}`, liveTest: 'NOT TESTED' }); return 2; }
    }
    if (!process.env[source.credential_env]) { log({ status: 'BLOCKED', reason: `missing env ${source.credential_env}`, liveTest: 'NOT TESTED' }); return 2; }
  }
  const client = createClient({ allowedHosts: source.allowed_hosts, maxCalls: source.quota?.max_live_calls_per_run ?? 20 });
  const yt = createYouTubeAdapter({ source, client, apiKey: live ? process.env[source.credential_env] : null, dryRun: !live });
  const perTerm = [];
  const allIds = new Set();
  for (const term of terms) {
    let cursor = null;
    const ids = new Set();
    try {
      for (let p = 0; p < pages; p++) {
        const r = await yt.search(term, { cursor, limit: 25, regionCode: 'TH', relevanceLanguage: /[฀-๿]/.test(term) ? 'th' : null });
        r.ids.forEach((id) => { ids.add(id); allIds.add(id); });
        cursor = r.nextCursor;
        if (!cursor) break;
      }
      perTerm.push({ termScript: /[฀-๿]/.test(term) ? 'th' : 'en', channelIds: ids.size });
    } catch (e) {
      perTerm.push({ termScript: /[฀-๿]/.test(term) ? 'th' : 'en', error: e.kind ?? 'error' });
      if (client.isStopped()) break;
    }
  }
  let records = [];
  try { records = await yt.fetchAccounts([...allIds]); } catch (e) { perTerm.push({ lookupError: e.kind ?? 'error' }); }
  const nulls = {};
  for (const r of records) for (const [k, v] of Object.entries(r)) if (v === null) nulls[k] = (nulls[k] ?? 0) + 1;
  log({
    mode: live ? 'LIVE' : 'DRY_RUN (no network)',
    testedAt: new Date().toISOString(),
    terms: terms.length,
    perTerm,
    uniqueChannelIds: allIds.size,
    recordsNormalized: records.length,
    nullFieldCounts: nulls,
    hiddenSubscriberCounts: records.filter((r) => r.hiddenSubscriberCount).length,
    http: { calls: client.stats.calls, ok: client.stats.ok, retries: client.stats.retries, errors: client.stats.errors, latencyP50Ms: pct(client.stats.latenciesMs, 50), latencyP95Ms: pct(client.stats.latenciesMs, 95) },
    plannedRequests: live ? undefined : yt.planned.map((r) => ({ op: r.op, path: r.path, q: r.params.q, regionCode: r.params.regionCode, relevanceLanguage: r.params.relevanceLanguage ?? null, gate: r.gate })),
    persisted: 'nothing (in-memory only)',
  });
  return 0;
}

async function main(argv = process.argv.slice(2), log = (o) => console.log(typeof o === 'string' ? o : JSON.stringify(o, null, 2))) {
  const a = args(argv);
  const registry = loadRegistry(a.sources);
  const cmd = a._[0];
  if (cmd === 'sources') {
    log(registry.sources.map((s) => ({ id: s.id, mode: s.mode, approval: s.approval_status, gate: Object.fromEntries(OPERATIONS.map((op) => [op, gate(s, op).ok ? 'allowed' : gate(s, op).reason])) })));
    return 0;
  }
  if (cmd === 'plan') {
    const assumptions = {};
    if (a.yield) assumptions.eligibleYield = Number(a.yield);
    if (a['review-min']) assumptions.reviewMinutesPerCandidate = Number(a['review-min']);
    log({ note: 'ESTIMATE ONLY - not measured', plans: [100, 500, 5000].map((n) => youtubePlan(n, assumptions)) });
    return 0;
  }
  if (cmd === 'url') { log(canonicalize(a._[1])); return 0; }
  if (cmd === 'csv-preview') {
    const file = a._[1];
    if (!file) { log('usage: csv-preview <file.csv>'); return 1; }
    const sourceId = typeof a.source === 'string' ? a.source : 'consented-csv';
    const source = findSource(registry, sourceId);
    const { seedTerms } = require('../../src/campboard-discovery/rules');
    const slugs = new Set(seedTerms().filter((t) => t.kind === 'NICHE').map((t) => t.slug));
    const r = preview(fs.readFileSync(file), { sourceId, taxonomySlugs: slugs, existing: new Map(), existingNames: new Map(), maxAgeDays: source?.ttl_days ?? 180 });
    log({ importGate: gate(source, 'import').ok ? 'allowed' : `denied:${gate(source, 'import').reason} (preview only; commit would be refused)`, status: r.status, reason: r.reason, totals: r.totals, skippedColumns: r.skippedColumns, privateColumns: r.privateColumns, rows: r.rows.map(({ line, outcome, errors }) => ({ line, outcome, errors })) });
    return r.status === 'ok' ? 0 : 1;
  }
  if (cmd === 'youtube') return youtube(a, registry, log);
  log('commands: sources | plan | url <u> | csv-preview <file> | youtube [--term q] [--pages n] [--live]');
  return 1;
}

if (require.main === module) main().then((code) => { process.exitCode = code; }, (e) => { console.error(e.message); process.exitCode = 1; });

module.exports = { main, TERMS_TH, TERMS_EN };
