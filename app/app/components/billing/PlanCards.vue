<script setup lang="ts">
import { ArrowRight, Building2, Check, Crown, Gem, Rocket, User, Users } from '@lucide/vue'
import type { CatalogPlan, PlanKey, PricingConfig } from '~/types'

/**
 * Plan cards for every tier platform staff list (/admin/pricing). Public pages link to
 * sign-up; inside the app each paid card buys / renews / switches the plan. In the app the
 * account's price list from /billing/me (`pricing`) is authoritative; the account's own tier is
 * shown even when it is no longer listed, so it can still be renewed.
 */
const props = withDefaults(defineProps<{
  pricing?: PricingConfig
  mode?: 'public' | 'app'
  current?: PlanKey
  busy?: PlanKey | null
}>(), { pricing: undefined, mode: 'public', current: undefined, busy: null })
const emit = defineEmits<{ choose: [PlanKey] }>()
const { t, locale } = useLocale()
const plans = usePlans()

const cfg = computed(() => props.pricing ?? plans.pricing.value)
const ICONS = [User, Users, Crown, Building2, Rocket, Gem]
const ACCENTS = ['text-sky', 'text-sun', 'text-pink', 'text-lime', 'text-brand-500', 'text-sky']

/** Listed tiers, plus the account's own tier when it is hidden (renewable), in upgrade order. */
const tiers = computed<CatalogPlan[]>(() => {
  const list = plans.listed.value.filter((p) => !props.pricing || props.pricing.plans[p.key])
  const own = props.current && !list.some((p) => p.key === props.current) ? props.pricing?.plans[props.current] : null
  if (own && own.status !== 'archived') {
    list.push({ key: own.key, name: { th: plans.name(own.key), en: plans.name(own.key) }, tagline: { th: '', en: '' }, cta: { th: '', en: '' }, features: { th: [], en: [] },
      monthlySatang: own.monthlySatang, includedBrands: own.includedBrands, maxMembers: own.maxMembers, collaboration: own.collaboration, highlight: false, status: own.status ?? 'hidden', sortOrder: own.sortOrder ?? 0 })
  }
  return list.sort((a, b) => a.sortOrder - b.sortOrder)
})
const live = (p: CatalogPlan) => cfg.value.plans[p.key] ?? p
const rank = (k: PlanKey | undefined) => tiers.value.findIndex((p) => p.key === (k ?? plans.base.value))
const price = (p: CatalogPlan) => formatTHB(live(p).monthlySatang, locale.value)
const isBase = (p: CatalogPlan) => p.key === plans.base.value
const cols = computed(() => ({ 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-2 xl:grid-cols-4' }[Math.min(tiers.value.length, 4)] ?? 'md:grid-cols-2 xl:grid-cols-3'))

function cta(p: CatalogPlan): string {
  if (props.mode === 'public') return plans.cta(p.key)
  if (p.key === props.current) return t('plan.renew')
  return rank(p.key) > rank(props.current) ? t('plan.upgrade', { plan: plans.name(p.key) }) : t('plan.downgrade', { plan: plans.name(p.key) })
}
</script>

<template>
  <div class="grid items-stretch gap-5" :class="cols">
    <article v-for="(p, i) in tiers" :key="p.key" v-anim="i"
      class="relative flex flex-col overflow-hidden rounded-3xl p-6 sm:p-7"
      :class="p.highlight ? 'bg-ink text-white shadow-pop md:-my-3 md:py-9' : 'card'">
      <div class="flex items-center gap-2">
        <component :is="ICONS[i % ICONS.length]" class="size-7" :class="p.highlight ? 'text-sun' : ACCENTS[i % ACCENTS.length]" />
        <span v-if="mode === 'app' && current === p.key" class="chip ml-auto py-0.5 text-xs" :class="p.highlight ? 'bg-white/15 text-white' : 'bg-brand-500/10 text-brand-600 dark:text-brand-300'">{{ t('plan.currentBadge') }}</span>
        <span v-else-if="p.highlight" class="chip ml-auto bg-sun/20 py-0.5 text-xs text-sun">{{ t('plan.popular') }}</span>
      </div>
      <h3 class="mt-4 font-display text-2xl font-bold">{{ plans.name(p.key) }}</h3>
      <p class="mt-1 font-display text-4xl font-bold tabular-nums">
        {{ live(p).monthlySatang ? price(p) : t('pricing.free') }}<span v-if="live(p).monthlySatang" class="text-base font-medium opacity-60">{{ t('plan.perMonth') }}</span>
      </p>
      <p v-if="planDiscount(live(p))" class="mt-1 flex flex-wrap items-center gap-2 text-sm">
        <s class="tabular-nums opacity-60">{{ formatTHB(planDiscount(live(p))!.listSatang, locale) }}</s>
        <span class="chip py-0.5 text-xs" :class="p.highlight ? 'bg-lime/20 text-lime' : 'bg-success/12 text-success'">{{ t('plan.discount.off', { n: planDiscount(live(p))!.percent }) }}</span>
        <span v-if="planDiscount(live(p))!.endsAt" class="text-xs opacity-70">{{ t('plan.discount.until', { date: formatDateTime(planDiscount(live(p))!.endsAt!, locale, { day: 'numeric', month: 'short' }) }) }}</span>
      </p>
      <p v-if="plans.tagline(p.key)" class="mt-3 text-sm" :class="p.highlight ? 'text-white/75' : 'text-muted'">{{ plans.tagline(p.key) }}</p>
      <ul class="mt-5 flex-1 space-y-2.5 text-sm">
        <li v-for="(f, j) in plans.features(live(p), cfg)" :key="j" class="flex gap-2">
          <Check class="mt-0.5 size-4 shrink-0" :class="p.highlight ? 'text-lime' : 'text-success'" />{{ f }}
        </li>
      </ul>
      <NuxtLink v-if="mode === 'public'" to="/register"
        class="mt-6 inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition hover:-translate-y-0.5"
        :class="p.highlight ? 'bg-white text-ink' : 'bg-brand-500 text-white'">{{ cta(p) }}<ArrowRight class="size-4" /></NuxtLink>
      <template v-else-if="!isBase(p)">
        <button type="button" class="mt-6 inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition hover:-translate-y-0.5 disabled:opacity-60"
          :class="p.highlight ? 'bg-white text-ink' : 'bg-brand-500 text-white'" :disabled="!!busy" @click="emit('choose', p.key)">{{ cta(p) }}, {{ price(p) }}</button>
        <p v-if="rank(p.key) < rank(current)" class="mt-2 text-xs" :class="p.highlight ? 'text-white/60' : 'text-muted'">{{ t('plan.downgradeNote', { plan: plans.name(current) }) }}</p>
      </template>
      <p v-else-if="mode === 'app'" class="mt-6 text-xs text-muted">{{ t('plan.soloNote') }}</p>
    </article>
  </div>
</template>
