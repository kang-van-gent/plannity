'use strict';
/**
 * Promotional credit lots inside the canonical wallet (02-rewards-events.md §5 CREDIT), against a
 * small in-memory stand-in for Strapi's documents service: spend order, SKU limits, expiry that
 * never touches purchased credits, idempotent operation keys, and the purchased/promo split.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const credits = require('../src/services/credits');

function fakeStrapi() {
  const tables = new Map();
  let seq = 0;
  const rows = (uid) => { if (!tables.has(uid)) tables.set(uid, []); return tables.get(uid); };
  const match = (row, filters = {}) => Object.entries(filters).every(([k, v]) => {
    if (k === 'user') return String(row.user) === String(v.id);
    if (v && typeof v === 'object' && '$lte' in v) return row[k] && row[k] <= v.$lte;
    return row[k] === v;
  });
  const sortBy = (list, sort) => {
    if (!sort) return list;
    const keys = [].concat(sort).map((s) => s.split(':'));
    return [...list].sort((a, b) => {
      for (const [k, dir] of keys) {
        const av = a[k] ?? '￿'; const bv = b[k] ?? '￿'; // nulls last
        if (av < bv) return dir === 'desc' ? 1 : -1;
        if (av > bv) return dir === 'desc' ? -1 : 1;
      }
      return 0;
    });
  };
  const documents = (uid) => ({
    async findFirst({ filters }) { return rows(uid).find((r) => match(r, filters)) ?? null; },
    async findMany({ filters, sort, limit = 1000 }) { return sortBy(rows(uid).filter((r) => match(r, filters)), sort).slice(0, limit).map((r) => ({ ...r })); },
    async findOne({ documentId }) { const r = rows(uid).find((x) => x.documentId === documentId); return r ? { ...r } : null; },
    async create({ data }) {
      if (uid === credits.LEDGER && data.operationKey && rows(uid).some((r) => r.operationKey === data.operationKey)) throw Object.assign(new Error('duplicate key'), { code: '23505' });
      const r = { id: ++seq, documentId: `d${seq}`, createdAt: new Date().toISOString(), ...data };
      rows(uid).push(r);
      return { ...r };
    },
    async update({ documentId, data }) { const r = rows(uid).find((x) => x.documentId === documentId); Object.assign(r, data); return { ...r }; },
  });
  return {
    tables, rows,
    documents,
    db: { config: { connection: { client: 'sqlite' } }, transaction: async (fn) => fn({ trx: null }) },
    log: { info() {}, warn() {}, error() {} },
  };
}

const ledger = (s) => s.rows(credits.LEDGER);
const wallet = (s) => s.rows(credits.WALLET)[0];
const past = new Date(Date.now() - 1000).toISOString();
const in10 = new Date(Date.now() + 10 * 864e5).toISOString();
const in40 = new Date(Date.now() + 40 * 864e5).toISOString();

async function setup() {
  const s = fakeStrapi();
  const w = await credits.walletFor(s, 7);
  await s.documents(credits.WALLET).update({ documentId: w.documentId, data: { available: 5 } }); // 5 purchased credits
  return s;
}

test('promotional credits are spent first, earliest expiry first, then purchased', async () => {
  const s = await setup();
  await credits.grantPromoLot(s, { userId: 7, amount: 2, expiresAt: in40, skus: ['campaign_publish'], sourceRef: 'g-late' });
  await credits.grantPromoLot(s, { userId: 7, amount: 3, expiresAt: in10, skus: ['campaign_publish'], sourceRef: 'g-soon' });
  assert.equal(wallet(s).available, 10);
  let b = await credits.breakdown(s, 7);
  assert.deepEqual([b.purchasedAvailable, b.promoAvailable], [5, 5]);

  const r = await credits.spend(s, { userId: 7, amount: 4, operationKey: 'campaign_publish:c1', refType: 'campaign', refId: 'c1', sku: 'campaign_publish' });
  assert.deepEqual(r, { charged: true, fromPromo: 4, fromPurchased: 0 });
  const lots = Object.fromEntries(s.rows(credits.LOT).map((l) => [l.sourceRef, l]));
  assert.equal(lots['g-soon'].available, 0);
  assert.equal(lots['g-soon'].status, 'SPENT');
  assert.equal(lots['g-late'].available, 1);
  b = await credits.breakdown(s, 7);
  assert.deepEqual([b.available, b.purchasedAvailable, b.promoAvailable], [6, 5, 1]);
  assert.equal(s.rows(credits.LOT_USE).reduce((a, u) => a + u.amount, 0), 4);

  // Same operation again: no second charge.
  assert.equal((await credits.spend(s, { userId: 7, amount: 4, operationKey: 'campaign_publish:c1', refType: 'campaign', refId: 'c1', sku: 'campaign_publish' })).charged, false);
  assert.equal(wallet(s).available, 6);

  // 1 promo + 2 purchased.
  assert.deepEqual(await credits.spend(s, { userId: 7, amount: 3, operationKey: 'campaign_publish:c2', refType: 'campaign', refId: 'c2', sku: 'campaign_publish' }), { charged: true, fromPromo: 1, fromPurchased: 2 });
  assert.equal(wallet(s).available, 3);
});

test('a lot only pays for its eligible SKUs', async () => {
  const s = await setup();
  await credits.grantPromoLot(s, { userId: 7, amount: 3, expiresAt: in10, skus: ['ai_generation'], sourceRef: 'g-ai' });
  const r = await credits.spend(s, { userId: 7, amount: 2, operationKey: 'campaign_publish:c3', refType: 'campaign', refId: 'c3', sku: 'campaign_publish' });
  assert.deepEqual(r, { charged: true, fromPromo: 0, fromPurchased: 2 });
  assert.equal(s.rows(credits.LOT)[0].available, 3);
});

test('expired promotional credits vanish without touching purchased ones, and cannot be spent', async () => {
  const s = await setup();
  await credits.grantPromoLot(s, { userId: 7, amount: 4, expiresAt: past, skus: ['campaign_publish'], sourceRef: 'g-old' });
  assert.equal(wallet(s).available, 9);
  // 9 on the wallet but 4 of them expired: only the 5 purchased can pay.
  await assert.rejects(credits.spend(s, { userId: 7, amount: 6, operationKey: 'campaign_publish:c4', refType: 'campaign', refId: 'c4', sku: 'campaign_publish' }), (e) => e.code === 'INSUFFICIENT_CREDITS');
  assert.equal(wallet(s).available, 5, 'expiry ran inside the spend transaction');
  assert.equal(s.rows(credits.LOT)[0].status, 'EXPIRED');
  assert.equal(ledger(s).filter((l) => l.type === 'promo_expire').length, 1);
  // Sweeping again changes nothing (idempotent per lot).
  await credits.expireLotsSweep(s);
  assert.equal(wallet(s).available, 5);
  assert.equal(ledger(s).filter((l) => l.type === 'promo_expire').length, 1);
  const b = await credits.breakdown(s, 7);
  assert.deepEqual([b.purchasedAvailable, b.promoAvailable], [5, 0]);
});

test('grant is idempotent per source and revoke removes only the unspent remainder', async () => {
  const s = await setup();
  const a = await credits.grantPromoLot(s, { userId: 7, amount: 3, expiresAt: in10, skus: ['campaign_publish'], sourceRef: 'g-x' });
  const b = await credits.grantPromoLot(s, { userId: 7, amount: 3, expiresAt: in10, skus: ['campaign_publish'], sourceRef: 'g-x' });
  assert.equal(a.documentId, b.documentId);
  assert.equal(wallet(s).available, 8);
  await credits.spend(s, { userId: 7, amount: 2, operationKey: 'campaign_publish:c5', refType: 'campaign', refId: 'c5', sku: 'campaign_publish' });
  const r = await credits.revokeLot(s, a.documentId);
  assert.deepEqual(r, { removed: 1, spent: 2 });
  assert.equal(wallet(s).available, 5, 'purchased credits untouched; spent promo is not clawed back');
  await assert.rejects(credits.grantPromoLot(s, { userId: 7, amount: 0, sourceRef: 'g-zero' }), (e) => e.code === 'INVALID_AMOUNT');
});
