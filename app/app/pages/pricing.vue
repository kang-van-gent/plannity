<script setup lang="ts">
import { ArrowRight, Check, Info, Minus, ShieldCheck, Store, Clock } from '@lucide/vue'
import { gsap } from 'gsap'
import type { PlanKey } from '~/types'

// Public pricing (pricing.md v0.2 §2, §7, §10). Numbers come from the shared
// price list; the server applies the same list to every order.
const { t, tm, locale } = useLocale()
const features = useFeatures()
const plans = usePlans()
// Staff-managed tiers (/admin/pricing): listed ones, lowest first.
const tiers = computed(() => plans.listed.value)
const keys = computed(() => tiers.value.map((p) => p.key))
const cfg = computed(() => plans.pricing.value)
const money = (satang: number) => formatTHB(satang, locale.value)
// Campaign pricing first, workspace plans second (landing-redesign-v2 §5). The campaign fee is the live
// server setting; the capacity-tier proposal is not published until approved and supported by billing.
const mk = useMarketing()
const root = ref<HTMLElement | null>(null)
useScrollScenes(root)
const marquee = computed(() => [...(mk.live.value ? [t('mk.pricing.campaign.title'), t('mk.pricing.creator.title')] : []), ...keys.value.map((k) => plans.name(k))])
const faq = computed(() => mk.faq(['postFee', 'applyFee', 'needPlan', 'pay', 'credits']))
onMounted(() => mk.track('pricing_viewed', { location: 'pricing' }))
useHead({ titleTemplate: '%s' }) // the title already ends in "Plannity"
useSeoMeta({ title: () => t('mk.pricing.seoTitle'), description: () => t('mk.pricing.seoDescription'), ogTitle: () => t('mk.pricing.seoTitle'), ogDescription: () => t('mk.pricing.seoDescription') })

// ---- monthly estimate ----------------------------------------------------------
const calc = reactive({ brands: 3, ai: 30, briefs: 0, team: true })
function monthly(k: PlanKey): number | null {
  const plan = cfg.value.plans[k]
  if (!plan || (calc.team && !plan.collaboration)) return null
  const inc = plan.includedBrands
  const extra = inc === null ? 0 : Math.max(0, calc.brands - inc)
  return plan.monthlySatang + extra * cfg.value.additionalBrandMonthlySatang + calc.ai * cfg.value.aiContentCreditSatang + calc.briefs * cfg.value.aiBriefCreditSatang
}
const best = computed<PlanKey>(() => keys.value.filter((k) => monthly(k) !== null).sort((a, b) => monthly(a)! - monthly(b)!)[0] ?? keys.value[keys.value.length - 1] ?? plans.base.value)
const total = computed(() => monthly(best.value) ?? 0)
const extraBrands = computed(() => { const inc = cfg.value.plans[best.value]?.includedBrands ?? null; return inc === null ? 0 : Math.max(0, calc.brands - inc) })
const shown = ref(total.value)
watch(total, (v) => {
  if (prefersReducedMotion()) { shown.value = v; return }
  const o = { n: shown.value }
  gsap.to(o, { n: v, duration: 0.5, ease: 'power2.out', onUpdate: () => { shown.value = Math.round(o.n / 100) * 100 } })
})

// ---- comparison table (pricing.md §2) ------------------------------------------
type Cell = string | boolean
// Every row is derived from each tier's numbers and switches, so the table stays true whatever staff change.
const rows = computed<{ key: string; cells: Cell[] }[]>(() => {
  const each = (fn: (p: (typeof tiers.value)[number]) => Cell) => tiers.value.map(fn)
  const collab = (yes: Cell, no: Cell) => each((p) => (p.collaboration ? yes : no))
  return [
    { key: 'price', cells: each((p) => (p.monthlySatang ? `${money(p.monthlySatang)}${t('plan.perMonth')}${planDiscount(p) ? ` (${t('plan.discount.off', { n: planDiscount(p)!.percent })})` : ''}` : t('pricing.free'))) },
    { key: 'brands', cells: each((p) => (p.includedBrands === null ? t('pricing.unlimited') : String(p.includedBrands))) },
    { key: 'addBrand', cells: each((p) => (p.includedBrands === null ? t('pricing.notNeeded') : t('pricing.perMonthEach', { price: money(cfg.value.additionalBrandMonthlySatang) }))) },
    { key: 'members', cells: each((p) => String(p.collaboration ? p.maxMembers : 1)) },
    { key: 'invite', cells: collab(true, false) },
    { key: 'roles', cells: collab(true, t('pricing.ownerOnly')) },
    { key: 'calendar', cells: each(() => true) },
    { key: 'images', cells: each(() => true) },
    { key: 'preview', cells: each(() => true) },
    { key: 'brief', cells: each(() => t('pricing.free')) },
    { key: 'positions', cells: collab(true, false) },
    { key: 'tasks', cells: collab(true, false) },
    { key: 'aiContent', cells: each(() => t('pricing.perItem', { price: money(cfg.value.aiContentCreditSatang) })) },
    { key: 'aiBrief', cells: each(() => t('pricing.perItem', { price: money(cfg.value.aiBriefCreditSatang) })) },
    { key: 'autopost', cells: each(() => false) },
  ]
})
</script>

<template>
  <div ref="root" class="relative mx-auto max-w-6xl px-5 pb-10 pt-10 sm:px-8 sm:pt-16" data-parallax-root>
    <div class="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[38rem]"><MarketingPetals name="hero" big /></div>
    <div class="relative text-center">
      <h1 v-anim="1" class="text-balance font-display text-4xl font-bold sm:text-6xl"><MarketingPhrases :text="t('mk.pricing.title')" /></h1>
      <Doodle data-underline variant="underline" class="mx-auto mt-3 h-4 w-44 text-sun sm:w-64" />
      <p v-anim="2" class="mx-auto mt-4 max-w-2xl text-lg text-muted">{{ t('mk.pricing.sub') }}</p>
    </div>

    <!-- 1. CampBoard: campaign fee + free for creators (only while CampBoard is live) -->
    <section v-if="mk.live.value" class="mt-12 grid gap-5 lg:grid-cols-2">
      <div v-anim><MarketingFeeCard detailed /></div>
      <div v-anim="1" class="card relative overflow-hidden p-6 sm:p-8">
        <span class="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-pink/10" aria-hidden="true" />
        <h2 class="font-display text-2xl font-bold"><MarketingPhrases :text="t('mk.pricing.creator.title')" /></h2>
        <p class="mt-4 font-display text-5xl font-bold">{{ t('mk.pricing.creator.price') }}</p>
        <ul class="mt-5 space-y-2 text-sm">
          <li v-for="x in tm<string[]>('mk.pricing.creator.includes')" :key="x" class="flex items-start gap-2"><Check class="mt-0.5 size-4 shrink-0 text-success" />{{ x }}</li>
        </ul>
        <p class="mt-5 rounded-2xl bg-surface-2 p-3 text-xs text-muted">{{ t('mk.pricing.creator.note') }}</p>
        <NuxtLink :to="mk.cta.value.creator" class="btn-primary mt-6" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'pricing' })">{{ t('mk.cta.signupFree') }}<ArrowRight class="size-4" /></NuxtLink>
      </div>
    </section>

    <MarketingStatement :text="t(mk.live.value ? 'mk.statement.pricing' : 'mk.statement.plans')" />
    <div class="relative left-1/2 w-screen -translate-x-1/2"><MarketingMarquee :words="marquee" /></div>

    <!-- 2. Workspace plans (secondary) -->
    <div class="mt-16 text-center">
      <h2 v-anim="1" class="font-display text-3xl font-bold sm:text-4xl"><MarketingPhrases :text="t('mk.pricing.plans.title')" /></h2>
      <p v-anim="2" class="mx-auto mt-3 max-w-2xl text-muted">{{ t('mk.pricing.plans.sub') }}</p>
    </div>
    <div class="mt-10"><BillingPlanCards /></div>
    <p v-anim class="mt-6 text-center text-sm text-muted">{{ t('plan.sharedNote', { price: money(cfg.aiContentCreditSatang), addon: money(cfg.additionalBrandMonthlySatang) }) }}</p>

    <!-- AI credits: separate from plans, on every plan -->
    <section v-anim class="mt-12 grid items-center gap-6 rounded-[2rem] bg-surface-2 p-6 sm:p-10 lg:grid-cols-[1.2fr_1fr]">
      <div>
        <h2 class="font-display text-2xl font-bold sm:text-3xl"><MarketingPhrases :text="t('pricing.aiTitle')" /></h2>
        <p class="mt-2 text-muted">{{ t('pricing.aiBody') }}</p>
        <p v-if="!features.aiGenerate" class="mt-3 inline-flex items-center gap-1.5 rounded-full bg-sun/20 px-3 py-1 text-xs font-bold text-amber-700 dark:text-sun"><Clock class="size-3.5" />{{ t('pricing.aiSoon') }}</p>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div class="card card-pad text-center">
          <p class="text-sm font-semibold text-muted">{{ t('pricing.aiContent') }}</p>
          <p class="mt-1 font-display text-4xl font-bold">{{ money(cfg.aiContentCreditSatang) }}</p>
          <p class="text-sm text-muted">{{ t('pricing.perPiece') }}</p>
        </div>
        <div class="card card-pad text-center">
          <p class="text-sm font-semibold text-muted">{{ t('pricing.aiBrief') }}</p>
          <p class="mt-1 font-display text-4xl font-bold">{{ money(cfg.aiBriefCreditSatang) }}</p>
          <p class="text-sm text-muted">{{ t('pricing.perBrief') }}</p>
        </div>
      </div>
    </section>

    <!-- Monthly estimate -->
    <section v-anim class="card mt-10 overflow-hidden p-6 sm:p-10">
      <div class="grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
        <div class="space-y-5">
          <h2 class="font-display text-2xl font-bold sm:text-3xl"><MarketingPhrases :text="t('pricing.calcTitle')" /></h2>
          <div v-for="f in ([['brands', 1, 15], ['ai', 0, 100], ['briefs', 0, 100]] as const)" :key="f[0]">
            <label :for="`calc-${f[0]}`" class="flex items-baseline justify-between text-sm font-semibold">
              {{ t(`pricing.calc${f[0] === 'brands' ? 'Brands' : f[0] === 'ai' ? 'Ai' : 'Briefs'}`) }}<span class="font-display text-2xl font-bold text-brand-500">{{ calc[f[0]] }}</span>
            </label>
            <input :id="`calc-${f[0]}`" v-model.number="calc[f[0]]" type="range" :min="f[1]" :max="f[2]" class="mt-2 w-full accent-brand-500">
          </div>
          <label class="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2 p-3 text-sm font-semibold">
            <input v-model="calc.team" type="checkbox" class="size-5 accent-brand-500">{{ t('pricing.calcTeam') }}
          </label>
        </div>
        <div class="rounded-3xl bg-gradient-to-br from-brand-500 to-pink p-6 text-white" aria-live="polite">
          <p class="text-sm text-white/80">{{ t('pricing.calcTotal') }}</p>
          <p class="font-display text-5xl font-bold tabular-nums">{{ money(shown) }}</p>
          <p class="mt-2 inline-flex rounded-full bg-white/20 px-3 py-1 text-sm font-bold">{{ t('pricing.calcBest', { plan: plans.name(best) }) }}</p>
          <p class="mt-3 text-sm text-white/85">{{ t('pricing.calcBreakdown', {
            plan: plans.name(best), planPrice: money(cfg.plans[best]?.monthlySatang ?? 0), n: extraBrands,
            addons: money(extraBrands * cfg.additionalBrandMonthlySatang), ai: money((calc.ai * cfg.aiContentCreditSatang) + (calc.briefs * cfg.aiBriefCreditSatang)),
          }) }}</p>
          <p class="mt-1 text-xs text-white/70">{{ t('pricing.beforeTax') }}</p>
          <NuxtLink to="/register" class="mt-5 inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-bold text-brand-600">{{ plans.cta(best) }}</NuxtLink>
        </div>
      </div>
    </section>

    <!-- Compare -->
    <section class="mt-12">
      <h2 v-anim class="font-display text-2xl font-bold sm:text-3xl"><MarketingPhrases :text="t('pricing.compareTitle')" /></h2>
      <div v-anim class="card mt-5 overflow-x-auto">
        <table class="w-full min-w-[560px] text-sm">
          <thead>
            <tr class="border-b border-line text-left">
              <th class="p-4 font-semibold text-muted" scope="col"><span class="sr-only">{{ t('pricing.compareTitle') }}</span></th>
              <th v-for="p in tiers" :key="p.key" scope="col" class="p-4 text-center font-display text-lg font-bold" :class="p.highlight && 'bg-brand-500/5'">{{ plans.name(p.key) }}</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-line">
            <tr v-for="r in rows" :key="r.key">
              <th scope="row" class="p-4 text-left font-medium">{{ t(`pricing.rows.${r.key}`) }}</th>
              <td v-for="(c, i) in r.cells" :key="i" class="p-4 text-center" :class="tiers[i]?.highlight && 'bg-brand-500/5'">
                <Check v-if="c === true" class="mx-auto size-5 text-success" :aria-label="t('pricing.yes')" />
                <Minus v-else-if="c === false" class="mx-auto size-5 text-muted/60" :aria-label="t('pricing.no')" />
                <span v-else class="font-semibold">{{ c }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-anim class="mt-5 flex items-start gap-3 rounded-2xl bg-surface-2 p-4 text-sm text-muted">
        <Store class="mt-0.5 size-4 shrink-0 text-sky" /><span>{{ t('plan.addonBody', { price: money(cfg.additionalBrandMonthlySatang) }) }}</span>
      </div>
      <ul v-anim class="mt-6 grid gap-2 text-sm text-muted sm:grid-cols-2">
        <li v-for="(c, i) in tm<string[]>('pricing.notes')" :key="i" class="flex gap-2"><ShieldCheck class="mt-0.5 size-4 shrink-0 text-success" />{{ c }}</li>
      </ul>
      <p v-anim class="mt-4 flex items-start gap-2 text-xs text-muted"><Info class="mt-0.5 size-3.5 shrink-0" />{{ t('plan.billingNote') }}</p>
    </section>
    <MarketingFaq :items="faq" />
    <MarketingFinalCta location="pricing_final" />
  </div>
</template>
