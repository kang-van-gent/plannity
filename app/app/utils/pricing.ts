// The built-in price list (pricing.md v0.2) for the demo backend and as a fallback.
// Live prices and tiers are staff-managed on the server (/admin/pricing): the app shows
// the public catalog (usePlans) and what /billing/me returns whenever it can.
import type { FeatureFlags, PlanCatalog, PlanKey, PricingConfig } from '~/types'

export const PLAN_KEYS: PlanKey[] = ['solo', 'team', 'studio']
export const PAID_PLANS = ['team', 'studio'] as const

/**
 * The built-in price list as a catalog (same text as the server's seed in
 * server/src/services/plan-catalog.js). Used by the demo backend, and until the
 * live catalog (GET /api/plans) has loaded.
 */
export const DEFAULT_CATALOG: PlanCatalog = {
  currency: 'THB',
  basePlan: 'solo',
  plans: [
    {
      key: 'solo', sortOrder: 0, status: 'active', highlight: false, monthlySatang: 0, includedBrands: 2, maxMembers: 1, collaboration: false,
      name: { th: 'Solo', en: 'Solo' },
      tagline: { th: 'เริ่มวางแผนคอนเทนต์ด้วยตัวเอง ฟรี 2 แบรนด์ จ่ายเฉพาะ AI ที่ใช้ และเพิ่มแบรนด์ได้เมื่อธุรกิจเติบโต', en: 'Plan content on your own, free on 2 brands. Pay only for the AI you use.' },
      cta: { th: 'เริ่มใช้ฟรี', en: 'Start free' },
      features: { th: ['ปฏิทิน คอนเทนต์ และรูปภาพโพสต์', 'พรีวิวโพสต์และคัดลอกแคปชัน', 'ซื้อเครดิต AI เฉพาะตอนที่ต้องใช้'], en: ['Calendar, content and post images', 'Post preview and copy caption', 'AI credits only when you need them'] },
    },
    {
      key: 'team', sortOrder: 10, status: 'active', highlight: true, monthlySatang: 34900, includedBrands: 2, maxMembers: 5, collaboration: true,
      name: { th: 'Team', en: 'Team' },
      tagline: { th: 'รวมทีม Content และ Graphic ไว้ในพื้นที่เดียวกัน สมาชิกสูงสุด 5 คนรวมเจ้าของ ทำงานร่วมกันได้ทุกแบรนด์ที่คุณเป็นเจ้าของ', en: 'Bring your content and graphic team into one workspace. Up to 5 people, owner included.' },
      cta: { th: 'เริ่มทำงานเป็นทีม', en: 'Start working as a team' },
      features: { th: ['เชิญคนเข้าทุกแบรนด์ที่คุณเป็นเจ้าของ', 'บทบาท ตำแหน่ง และบันทึกกิจกรรม', 'มอบหมายงาน งานของฉัน และการรีวิว'], en: ['Invite people to any brand you own', 'Roles, position tags and activity log', 'Task assignment, My Tasks and review'] },
    },
    {
      key: 'studio', sortOrder: 20, status: 'active', highlight: false, monthlySatang: 99900, includedBrands: null, maxMembers: 10, collaboration: true,
      name: { th: 'Studio', en: 'Studio' },
      tagline: { th: 'สำหรับเอเจนซีและทีมที่ดูแลหลายแบรนด์ เพิ่มแบรนด์ได้ไม่จำกัด พร้อมสมาชิกสูงสุด 10 คนรวมเจ้าของ', en: 'For agencies and studios running many brands. Unlimited brands, up to 10 people.' },
      cta: { th: 'ขยายพื้นที่ทำงาน', en: 'Grow your workspace' },
      features: { th: ['ทำงานร่วมกันได้ทุกแบรนด์', 'ทุกอย่างใน Team', 'AI จ่ายตามการใช้งานเหมือนเดิม'], en: ['Collaboration across all your brands', 'Everything in Team', 'AI stays pay-as-you-go'] },
    },
  ],
  names: { solo: { th: 'Solo', en: 'Solo' }, team: { th: 'Team', en: 'Team' }, studio: { th: 'Studio', en: 'Studio' } },
  additionalBrandMonthlySatang: 9900,
  aiContentCreditSatang: 1000,
  aiBriefCreditSatang: 1000,
}

/** The price list a catalog describes, in the shape /billing/me returns. */
export function catalogPricing(c: PlanCatalog): PricingConfig {
  return {
    currency: 'THB',
    plans: Object.fromEntries(c.plans.map((p) => [p.key, { key: p.key, monthlySatang: p.monthlySatang, listMonthlySatang: p.listMonthlySatang, discountEndsAt: p.discountEndsAt ?? null, includedBrands: p.includedBrands, maxMembers: p.maxMembers, collaboration: p.collaboration, status: p.status, sortOrder: p.sortOrder }])),
    order: c.plans.map((p) => p.key),
    additionalBrandMonthlySatang: c.additionalBrandMonthlySatang,
    aiContentCreditSatang: c.aiContentCreditSatang,
    aiBriefCreditSatang: c.aiBriefCreditSatang,
  }
}

/** The running discount of a plan, if any: regular price, percent off and end date. */
export function planDiscount(p: { monthlySatang: number; listMonthlySatang?: number; discountEndsAt?: string | null } | undefined) {
  if (!p?.listMonthlySatang || p.listMonthlySatang <= p.monthlySatang) return null
  return { listSatang: p.listMonthlySatang, percent: Math.round((1 - p.monthlySatang / p.listMonthlySatang) * 100), endsAt: p.discountEndsAt ?? null }
}

/** The built-in price list (demo backend, fallback). */
export const DEFAULT_PRICING: PricingConfig = catalogPricing(DEFAULT_CATALOG)

/** Plan keys of a price list, lowest first. */
export const planOrder = (cfg: PricingConfig): PlanKey[] => cfg.order ?? Object.values(cfg.plans).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((p) => p.key)
/** The plan covers every owned brand while it runs. */
export const isUnlimitedPlan = (cfg: PricingConfig, k: PlanKey | null | undefined) => !!k && k !== 'solo' && cfg.plans[k]?.includedBrands === null

const rank = (k: PlanKey) => PLAN_KEYS.indexOf(k)

/** Demo backend only: the live server derives entitlements from the plan's data. */
export function featureFlags(planKey: PlanKey): FeatureFlags {
  const collab = !!DEFAULT_PRICING.plans[planKey]?.collaboration
  return { collaboration: collab, memberPositions: collab, taskAssignment: collab, taskReview: collab, postPreview: true, creativeBrief: true, socialConnections: collab }
}

interface Period { planKey: PlanKey; status: 'active' | 'cancelled'; periodStart: string; periodEnd: string }
interface AddonPeriod { quantity: number; status: 'active' | 'cancelled'; periodStart: string; periodEnd: string }
const covers = (r: { status: string; periodStart: string; periodEnd: string }, now: string) => r.status === 'active' && r.periodStart <= now && now < r.periodEnd

export function activePlan(subs: Period[], now: string): { planKey: PlanKey; periodEnd: string | null } {
  let best: { planKey: PlanKey; periodEnd: string | null } = { planKey: 'solo', periodEnd: null }
  for (const s of subs) {
    if (!covers(s, now) || s.planKey === 'solo') continue
    if (rank(s.planKey) > rank(best.planKey) || (s.planKey === best.planKey && s.periodEnd > (best.periodEnd ?? ''))) best = { planKey: s.planKey, periodEnd: s.periodEnd }
  }
  if (best.periodEnd) {
    let end = best.periodEnd
    for (let moved = true; moved;) {
      moved = false
      for (const s of subs) if (s.status === 'active' && s.planKey === best.planKey && s.periodStart <= end && s.periodEnd > end) { end = s.periodEnd; moved = true }
    }
    best.periodEnd = end
  }
  return best
}

export const activeAddonUnits = (addons: AddonPeriod[], now: string) => addons.filter((a) => covers(a, now)).reduce((n, a) => n + a.quantity, 0)

export function brandCapacity(planKey: PlanKey, addonUnits: number, cfg = DEFAULT_PRICING): number | null {
  const inc = (cfg.plans[planKey] ?? cfg.plans.solo)!.includedBrands
  return inc === null ? null : inc + addonUnits
}

export function seatCount(members: { userId: string; email: string | null }[], pendingEmails: string[]): number {
  const ids = new Set(members.map((m) => m.userId))
  const emails = new Set(members.map((m) => (m.email ?? '').toLowerCase()).filter(Boolean))
  const extra = new Set(pendingEmails.map((e) => e.toLowerCase()).filter((e) => !emails.has(e)))
  return ids.size + extra.size
}

export function addBillingMonths(iso: string, n: number): string {
  const d = new Date(iso)
  const day = d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth() + n)
  if (d.getUTCDate() < day) d.setUTCDate(0)
  return d.toISOString()
}

/** Same plan → renews from its end; higher → starts now; lower while higher runs → starts when it ends. */
export function nextPeriod(planKey: PlanKey, subs: Period[], now: string) {
  const current = activePlan(subs, now)
  let start = now
  if (current.planKey === planKey && current.periodEnd) start = current.periodEnd
  else if (current.periodEnd && rank(current.planKey) > rank(planKey)) start = current.periodEnd
  for (const s of subs) if (s.status === 'active' && s.planKey === planKey && s.periodEnd > start && s.periodStart <= start) start = s.periodEnd
  return { periodStart: start, periodEnd: addBillingMonths(start, 1) }
}

// ---- Per-brand cover (mirrors server/src/utils/pricing.js) ---------------------
// The 2 oldest owned brands are free forever; others need Studio (while it runs)
// or their own monthly slot. Uncovered brands are locked (read-only) until renewed.
export const FREE_BRANDS = 2
export interface SlotRow { id: string; brandId: string | null; quantity: number; status: 'active' | 'cancelled'; periodStart: string; periodEnd: string }
const slotCovers = (r: SlotRow, now: string) => r.status === 'active' && r.periodStart <= now && now < r.periodEnd

export function coveredUntil(rows: SlotRow[], now: string): string | null {
  let end: string | null = null
  for (const r of rows) if (slotCovers(r, now) && (!end || r.periodEnd > end)) end = r.periodEnd
  if (!end) return null
  for (let moved = true; moved;) {
    moved = false
    for (const r of rows) if (r.status === 'active' && r.periodStart <= end && r.periodEnd > end) { end = r.periodEnd; moved = true }
  }
  return end
}

export function brandCoverage(brands: { id: string; createdAt: string }[], planKey: PlanKey, planEnd: string | null, slots: SlotRow[], now: string) {
  const studio = planKey === 'studio'
  const list = [...brands].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).map((b, i) => {
    if (i < FREE_BRANDS) return { id: b.id, kind: 'included' as const, until: null, paidUntil: null, locked: false }
    const paidUntil = coveredUntil(slots.filter((s) => s.brandId === b.id), now)
    if (studio) return { id: b.id, kind: 'plan' as const, until: paidUntil && planEnd && paidUntil > planEnd ? paidUntil : planEnd, paidUntil, locked: false }
    if (paidUntil) return { id: b.id, kind: 'slot' as const, until: paidUntil, paidUntil, locked: false }
    return { id: b.id, kind: 'none' as const, until: null, paidUntil: null, locked: true }
  })
  const freeSlots = slots.filter((s) => !s.brandId && slotCovers(s, now)).reduce((n, s) => n + s.quantity, 0)
  return { brands: list, freeSlots }
}

export function slotAssignments(cov: ReturnType<typeof brandCoverage>, slots: SlotRow[], now: string) {
  const free = slots.filter((s) => !s.brandId && slotCovers(s, now)).sort((a, b) => b.periodEnd.localeCompare(a.periodEnd)).flatMap((s) => Array<string>(s.quantity).fill(s.id))
  return cov.brands.filter((b) => b.locked).slice(0, free.length).map((b, i) => ({ slotId: free[i]!, brandId: b.id }))
}

export const brandCreateErrorFor = (cov: ReturnType<typeof brandCoverage>, planKey: PlanKey) =>
  planKey === 'studio' || cov.brands.length < FREE_BRANDS || cov.freeSlots > 0 ? null : 'brand_limit'

export const renewalStart = (until: string | null, now: string) => (until && until > now ? until : now)

/** Expiring soon = cover ends within this many days. */
export const RENEW_SOON_DAYS = 7
