// Media storage reconciliation (plannity-context-backblaze-b2.md Appendix A §11). The API also runs this
// by itself (counters every 6 h, bucket listing daily); use the script to look or to repair:
//
//   cd server && node scripts/media-reconcile.js                 # report only (default)
//   cd server && node scripts/media-reconcile.js --repair-usage  # fix drifted totals through the ledger
//
// Repairs skip accounts with uploads in progress and are written to the ledger. It NEVER
// deletes objects: unreferenced files are only reported. Exit code: 0 ok, 2 drift, 3 missing files.
'use strict';

const { createStrapi, compileStrapi } = require('@strapi/strapi');

const REPAIR = process.argv.includes('--repair-usage');

async function main() {
  const strapi = await createStrapi(await compileStrapi()).load();
  try {
    const media = require('../src/services/media');
    const c = media.mediaConfig();
    if (!c.ready) throw new Error(`storage not configured: ${c.problems.join('; ')}`);
    const { reconcile } = media;

    const rows = await reconcile.diff(strapi);
    console.log('\nStorage accounts (stored → expected):');
    for (const r of rows) {
      const flag = r.usedDelta || r.reservedDelta ? `  ← DRIFT${r.active ? ' (uploads in progress)' : ''}` : '';
      console.log(`  ${r.ownerKey.padEnd(14)} used ${r.stored.used} → ${r.expected.used}   reserved ${r.stored.reserved} → ${r.expected.reserved}${flag}`);
    }
    let drift = rows.filter((r) => r.exists && (r.usedDelta || r.reservedDelta)).length;
    if (drift && REPAIR) {
      const { fixed, skipped } = await reconcile.repair(strapi);
      console.log(`\nRepaired ${fixed.length} account(s) through the ledger${skipped.length ? `; skipped ${skipped.length} with uploads in progress (run again later)` : ''}.`);
      drift = skipped.length;
    }
    const status = await reconcile.counters(strapi, { confirmDelayMs: 0 });
    console.log(`Platform accounting: ${status.status}${status.status === 'ok' ? ' — new uploads are not blocked by accounting' : ' — new uploads stay paused until repaired'}`);

    const inv = await reconcile.inventory(strapi);
    console.log(`\nObjects: ${inv.listed} listed, ${inv.missing.length} missing, ${inv.orphans.length} unreferenced older than 48h (${inv.orphanBytes} bytes)`);
    for (const k of inv.missing.slice(0, 50)) console.log(`  MISSING  ${k}`);
    for (const o of inv.orphans.slice(0, 50)) console.log(`  UNKNOWN  ${o.bucket}/${o.key}${o.versionId ? ` @${o.versionId}${o.current ? "" : " (hidden/old version)"}` : ""} (${o.bytes} bytes)`);
    if (inv.orphans.length) console.log('  → Review before removing anything (nothing was deleted).');
    process.exitCode = drift && !REPAIR ? 2 : inv.missing.length ? 3 : 0;
  } finally {
    await strapi.destroy();
  }
}

main().catch((e) => { console.error('media-reconcile failed:', e.message); process.exit(1); });
