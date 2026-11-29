// Media storage reconciliation (plannity-context-cloudflare-r2.md §10). Run daily or by hand:
//
//   cd server && node scripts/media-reconcile.js                 # report only (default)
//   cd server && node scripts/media-reconcile.js --repair-usage  # also fix storage-account totals
//
// 1. Recomputes every owner's used/reserved bytes from versions and open upload
//    sessions and compares them with the storage accounts (and the ledger).
// 2. Lists the bucket in pages and compares it with the keys the database expects:
//    missing objects, and objects nobody references (older than 48h).
// It NEVER deletes objects: unknown files are only reported, for an operator to
// check against active sessions and the migration manifest. Repairs go through
// the ledger like every other change.
'use strict';

const { createStrapi, compileStrapi } = require('@strapi/strapi');

const REPAIR = process.argv.includes('--repair-usage');
const MIN_AGE_MS = 48 * 3600_000;
const n = (v) => Number(v ?? 0) || 0;

async function main() {
  const app = await createStrapi(await compileStrapi()).load();
  const strapi = app;
  try {
    const media = require('../src/services/media');
    const quota = require('../src/services/media/quota');
    const c = media.mediaConfig();
    if (!c.ready) throw new Error(`storage not configured: ${c.problems.join('; ')}`);

    // ---- usage
    const versions = await strapi.db.query('api::media.media-version').findMany({
      where: { status: { $in: ['ready', 'deleting'] } },
      select: ['uuid', 'bytes', 'thumbnailBytes', 'objectKey', 'thumbnailKey'],
      populate: { asset: { select: ['ownerId', 'uuid', 'status'] } },
    });
    const sessions = await strapi.db.query('api::media.media-upload').findMany({
      where: { state: { $in: ['reserved', 'uploading', 'verifying'] } },
      select: ['uuid', 'ownerId', 'reservedBytes', 'stagingKey', 'state'],
    });
    const staging = await strapi.db.query('api::media.media-upload').findMany({
      where: { stagingReleasedAt: { $null: true } },
      select: ['reservedBytes', 'stagingKey'],
    });
    const expected = new Map(); // ownerKey → { used, reserved }
    const add = (key, field, v) => { const e = expected.get(key) ?? { used: 0, reserved: 0 }; e[field] += v; expected.set(key, e); };
    for (const v of versions) if (v.asset) { const b = n(v.bytes) + n(v.thumbnailBytes); add(quota.ownerKeyOf(v.asset.ownerId), 'used', b); add(quota.GLOBAL, 'used', b); }
    for (const s of sessions) add(quota.ownerKeyOf(s.ownerId), 'reserved', n(s.reservedBytes));
    for (const s of staging) add(quota.GLOBAL, 'reserved', n(s.reservedBytes));

    const accounts = await strapi.db.query(quota.ACCOUNT).findMany({ select: ['ownerKey', 'usedBytes', 'reservedBytes'] });
    for (const a of accounts) if (!expected.has(a.ownerKey)) expected.set(a.ownerKey, { used: 0, reserved: 0 });
    let drift = 0;
    console.log('\nStorage accounts (stored → expected):');
    for (const [ownerKey, e] of expected) {
      const a = accounts.find((x) => x.ownerKey === ownerKey);
      const du = e.used - n(a?.usedBytes);
      const dr = e.reserved - n(a?.reservedBytes);
      const flag = du || dr ? '  ← DRIFT' : '';
      if (du || dr) drift++;
      console.log(`  ${ownerKey.padEnd(14)} used ${n(a?.usedBytes)} → ${e.used}   reserved ${n(a?.reservedBytes)} → ${e.reserved}${flag}`);
      if ((du || dr) && REPAIR && a) {
        await strapi.db.transaction(async ({ trx }) => {
          await quota.applyDelta(strapi, trx, { ownerKey, usedDelta: du, reservedDelta: dr, eventId: `reconcile:${ownerKey}:${Date.now()}`, reason: 'reconcile', ref: null });
        });
        console.log('    repaired');
      }
    }

    // ---- objects
    const st = media.storage(strapi);
    const known = new Set();
    for (const v of versions) { known.add(v.objectKey); if (v.thumbnailKey) known.add(v.thumbnailKey); }
    const live = new Set(staging.map((s) => s.stagingKey));
    const found = new Set();
    const unknown = [];
    for (const [bucket, prefix, keep] of [[st.media, 'owners/', known], [st.quarantine, 'tmp/', live]]) {
      let cursor = null;
      do {
        const page = await bucket.list({ prefix, cursor, limit: 1000 });
        for (const o of page.items) {
          found.add(o.key);
          const old = o.modifiedAt && Date.now() - Date.parse(o.modifiedAt) > MIN_AGE_MS;
          if (!keep.has(o.key) && old) unknown.push({ bucket: bucket.name, key: o.key, bytes: o.bytes });
        }
        cursor = page.cursor;
      } while (cursor);
    }
    const missing = [...known].filter((k) => !found.has(k));
    console.log(`\nObjects: ${found.size} listed, ${missing.length} missing, ${unknown.length} unreferenced (older than 48h)`);
    for (const k of missing.slice(0, 50)) console.log(`  MISSING  ${k}`);
    for (const o of unknown.slice(0, 50)) console.log(`  UNKNOWN  ${o.bucket}/${o.key} (${o.bytes} bytes)`);
    if (unknown.length) console.log(`  → ${unknown.reduce((s, o) => s + o.bytes, 0)} bytes in unreferenced objects. Review before removing anything (nothing was deleted).`);
    console.log(drift ? `\n${drift} account(s) drifted${REPAIR ? ' (repaired)' : ' — run with --repair-usage to fix'}` : '\nAll storage accounts match.');
    process.exitCode = drift && !REPAIR ? 2 : missing.length ? 3 : 0;
  } finally {
    await app.destroy();
  }
}

main().catch((e) => { console.error('media-reconcile failed:', e.message); process.exit(1); });
