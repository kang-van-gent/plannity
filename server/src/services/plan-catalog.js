'use strict';

/**
 * Workspace plan catalog: plan tiers and add-on/credit prices, managed by platform staff in
 * /admin/pricing (src/platform/pricing.js) and stored in api::pricing.plan-tier /
 * api::pricing.pricing-setting.
 *
 * Pricing checks run synchronously in many places (order amounts, entitlements, seat limits),
 * so the catalog lives in memory: loaded at bootstrap, reloaded right after every staff change,
 * and refreshed every REFRESH_MS so other server instances pick changes up within seconds.
 * Until the first load (and in unit tests) the built-in defaults apply: the exact prices the
 * platform used before tiers became data, including the old .env overrides.
 *
 * 'solo' is the free base plan: everyone without a running paid period is on it.
 */

const TIER = 'api::pricing.plan-tier';
const SETTING = 'api::pricing.pricing-setting';
const BASE_PLAN = 'solo';
const REFRESH_MS = 15_000;

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));

/** The pre-catalog price list (pricing.md v0.2), used to seed the tables and as the fallback. */
function defaults(env = process.env) {
  return {
    tiers: [
      {
        key: 'solo', sortOrder: 0, status: 'active', highlight: false, monthlySatang: 0, includedBrands: 2, maxMembers: 1, collaboration: false,
        nameTh: 'Solo', nameEn: 'Solo',
        taglineTh: 'เริ่มวางแผนคอนเทนต์ด้วยตัวเอง ฟรี 2 แบรนด์ จ่ายเฉพาะ AI ที่ใช้ และเพิ่มแบรนด์ได้เมื่อธุรกิจเติบโต',
        taglineEn: 'Plan content on your own, free on 2 brands. Pay only for the AI you use.',
        ctaTh: 'เริ่มใช้ฟรี', ctaEn: 'Start free',
        featuresTh: ['ปฏิทิน คอนเทนต์ และรูปภาพโพสต์', 'พรีวิวโพสต์และคัดลอกแคปชัน', 'ซื้อเครดิต AI เฉพาะตอนที่ต้องใช้'],
        featuresEn: ['Calendar, content and post images', 'Post preview and copy caption', 'AI credits only when you need them'],
      },
      {
        key: 'team', sortOrder: 10, status: 'active', highlight: true, monthlySatang: num(env.PLAN_TEAM_PRICE_SATANG, 34900), includedBrands: 2, maxMembers: 5, collaboration: true,
        nameTh: 'Team', nameEn: 'Team',
        taglineTh: 'รวมทีม Content และ Graphic ไว้ในพื้นที่เดียวกัน สมาชิกสูงสุด 5 คนรวมเจ้าของ ทำงานร่วมกันได้ทุกแบรนด์ที่คุณเป็นเจ้าของ',
        taglineEn: 'Bring your content and graphic team into one workspace. Up to 5 people, owner included.',
        ctaTh: 'เริ่มทำงานเป็นทีม', ctaEn: 'Start working as a team',
        featuresTh: ['เชิญคนเข้าทุกแบรนด์ที่คุณเป็นเจ้าของ', 'บทบาท ตำแหน่ง และบันทึกกิจกรรม', 'มอบหมายงาน งานของฉัน และการรีวิว'],
        featuresEn: ['Invite people to any brand you own', 'Roles, position tags and activity log', 'Task assignment, My Tasks and review'],
      },
      {
        key: 'studio', sortOrder: 20, status: 'active', highlight: false, monthlySatang: num(env.PLAN_STUDIO_PRICE_SATANG, 99900), includedBrands: null, maxMembers: 10, collaboration: true,
        nameTh: 'Studio', nameEn: 'Studio',
        taglineTh: 'สำหรับเอเจนซีและทีมที่ดูแลหลายแบรนด์ เพิ่มแบรนด์ได้ไม่จำกัด พร้อมสมาชิกสูงสุด 10 คนรวมเจ้าของ',
        taglineEn: 'For agencies and studios running many brands. Unlimited brands, up to 10 people.',
        ctaTh: 'ขยายพื้นที่ทำงาน', ctaEn: 'Grow your workspace',
        featuresTh: ['ทำงานร่วมกันได้ทุกแบรนด์', 'ทุกอย่างใน Team', 'AI จ่ายตามการใช้งานเหมือนเดิม'],
        featuresEn: ['Collaboration across all your brands', 'Everything in Team', 'AI stays pay-as-you-go'],
      },
    ],
    settings: {
      additionalBrandMonthlySatang: num(env.BRAND_ADDON_PRICE_SATANG, 9900),
      aiContentCreditSatang: num(env.CREDIT_PRICE_SATANG, 1000),
      aiBriefCreditSatang: num(env.CREDIT_PRICE_SATANG, 1000),
    },
  };
}

const TIER_FIELDS = ['key', 'sortOrder', 'status', 'highlight', 'monthlySatang', 'discountSatang', 'discountEndsAt', 'includedBrands', 'maxMembers', 'collaboration', 'storageMb', 'nameTh', 'nameEn', 'taglineTh', 'taglineEn', 'ctaTh', 'ctaEn', 'featuresTh', 'featuresEn', 'version'];
const SETTING_FIELDS = ['additionalBrandMonthlySatang', 'aiContentCreditSatang', 'aiBriefCreditSatang', 'version'];

/** The sale price when a discount is running at `now`, else null. */
function activeDiscount(t, now = Date.now()) {
  if (t.discountSatang === null || t.discountSatang === undefined || t.discountSatang >= t.monthlySatang) return null;
  if (t.discountEndsAt && Date.parse(t.discountEndsAt) <= now) return null;
  return t.discountSatang;
}
/** What a new order pays for one month of the tier right now. */
const effectivePrice = (t, now = Date.now()) => activeDiscount(t, now) ?? t.monthlySatang;

const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
function normalizeTier(row) {
  return {
    key: row.key, sortOrder: Number(row.sortOrder ?? 0), status: row.status || 'active', highlight: Boolean(row.highlight),
    monthlySatang: Number(row.monthlySatang ?? 0),
    discountSatang: row.discountSatang === null || row.discountSatang === undefined ? null : Number(row.discountSatang),
    discountEndsAt: row.discountEndsAt ? new Date(row.discountEndsAt).toISOString() : null,
    includedBrands: row.includedBrands === null || row.includedBrands === undefined ? null : Number(row.includedBrands),
    maxMembers: Number(row.maxMembers ?? 1), collaboration: Boolean(row.collaboration),
    storageMb: row.storageMb === null || row.storageMb === undefined ? null : Number(row.storageMb),
    nameTh: row.nameTh || row.key, nameEn: row.nameEn || row.key, taglineTh: row.taglineTh || '', taglineEn: row.taglineEn || '',
    ctaTh: row.ctaTh || '', ctaEn: row.ctaEn || '', featuresTh: strings(row.featuresTh), featuresEn: strings(row.featuresEn),
    version: Number(row.version ?? 1),
  };
}

function build(tiers, settings, source) {
  const sorted = [...tiers].map(normalizeTier).sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
  return { tiers: sorted, byKey: new Map(sorted.map((t) => [t.key, t])), settings: { ...settings }, source, loadedAt: Date.now() };
}

let state = null; // null = not loaded: defaults apply
let timer = null;
const listeners = new Set();

/** The current catalog (sync). */
function snapshot() {
  if (state) return state;
  const d = defaults();
  return build(d.tiers, d.settings, 'defaults');
}

/** First start: write the built-in price list so staff edit what customers already pay. */
async function seed(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const d = defaults();
  if ((await docs(TIER).count({})) === 0) {
    for (const t of d.tiers) await docs(TIER).create({ data: { ...t, version: 1 } });
    strapi.log.info('[pricing] plan tiers seeded from the built-in price list');
  }
  const setting = await docs(SETTING).findFirst({});
  if (!setting) await docs(SETTING).create({ data: { ...d.settings, version: 1 } });
}

async function load(strapi) {
  const [rows, setting] = await Promise.all([
    strapi.documents(TIER).findMany({ fields: TIER_FIELDS, limit: 200 }),
    strapi.documents(SETTING).findFirst({ fields: SETTING_FIELDS }),
  ]);
  const d = defaults();
  // A catalog without its base plan would put every free account on nothing: keep the defaults then.
  if (!rows.some((r) => r.key === BASE_PLAN)) {
    strapi.log.error('[pricing] plan tiers have no "solo" base plan; using the built-in price list');
    state = build(d.tiers, d.settings, 'defaults');
  } else {
    state = build(rows, setting ? { additionalBrandMonthlySatang: setting.additionalBrandMonthlySatang, aiContentCreditSatang: setting.aiContentCreditSatang, aiBriefCreditSatang: setting.aiBriefCreditSatang, version: setting.version } : { ...d.settings, version: 0 }, 'database');
  }
  for (const fn of listeners) { try { fn(state); } catch { /* listener errors never block pricing */ } }
  return state;
}

/** Re-read after a staff change (this instance) — other instances follow on their next refresh. */
async function reload(strapi) {
  return load(strapi);
}

async function bootstrap(strapi) {
  try {
    await seed(strapi);
    await load(strapi);
  } catch (e) {
    strapi.log.error(`[pricing] catalog load failed, using the built-in price list: ${e.message}`);
  }
  if (!timer) {
    timer = setInterval(() => { load(strapi).catch((e) => strapi.log.warn(`[pricing] catalog refresh failed: ${e.message}`)); }, REFRESH_MS);
    timer.unref?.();
  }
}

/** Called with the new catalog after every load (e.g. to drop cached entitlements). */
function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Tests only. */
function _set(next) { state = next ? build(next.tiers, next.settings, 'test') : null; }

module.exports = { activeDiscount, effectivePrice, TIER, SETTING, BASE_PLAN, defaults, snapshot, seed, load, reload, bootstrap, onChange, normalizeTier, _set };
