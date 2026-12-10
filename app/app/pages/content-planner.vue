<script setup lang="ts">
import { ArrowRight, CalendarDays, Info, Megaphone, Store, Users } from '@lucide/vue'

// /content-planner — the free planner (spec §6), live in both modes, in the landing style. AI is only
// "coming soon" while locked; auto-posting is never claimed; CampBoard is the next step when it's live.
const { t, tm } = useLocale()
const { mk, root } = useMarketingPage('planner')
const META = [
  { icon: Store, color: '#6C4CF5', art: 'brand' }, { icon: CalendarDays, color: '#62C5F4', art: 'calendar' },
  { icon: Users, color: '#FF6FAE', art: 'team' }, { icon: Megaphone, color: '#FFB23F', art: 'goal' },
]
// The last step points to CampBoard — only while it's live.
const steps = computed(() => tm<{ t: string; b: string }[]>('mk.pages.planner.steps').slice(0, mk.live.value ? 4 : 3).map((s, i) => ({ ...s, ...META[i]! })))
const faq = computed(() => mk.faq(['needPlan', 'credits']))
</script>

<template>
  <div ref="root">
    <MarketingPageHero :eyebrow="t('mk.pages.planner.eyebrow')" :title="t('mk.pages.planner.title')" :sub="t('mk.pages.planner.sub')">
      <template #cta>
        <NuxtLink :to="mk.cta.value.planner" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'planner', location: 'planner_hero' })">
          {{ t('mk.cta.planFree') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
        </NuxtLink>
        <NuxtLink to="/pricing" class="btn-secondary btn-lg">{{ t('mk.cta.seePricing') }}</NuxtLink>
      </template>
      <template #visual><MarketingPlannerMock /></template>
    </MarketingPageHero>

    <MarketingMarquee :words="[...tm<string[]>('mk.home.contentWs.labels'), 'Content Planner']" />

    <MarketingHowTrack :eyebrow="t('mk.home.how.eyebrow')" :title="t('mk.home.contentWs.title')" :steps="steps">
      <template #intro>
        <ul class="mt-5 space-y-2 text-sm text-muted">
          <li v-anim class="flex items-start gap-2"><Info class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('mk.pages.planner.postManual') }}</li>
          <li v-if="!mk.features.aiGenerate" v-anim="1" class="flex items-start gap-2"><Info class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('mk.pages.planner.aiSoon') }}</li>
        </ul>
      </template>
      <template #end>
        <div class="grid h-40 place-items-center rounded-2xl bg-white/90 p-4 lg:h-48">
          <img src="/illustrations/how-done.svg" alt="" aria-hidden="true" loading="lazy" decoding="async" class="h-full w-auto max-w-full object-contain">
        </div>
        <p class="mt-6 flex items-start gap-3 font-display text-2xl font-bold lg:text-3xl">{{ t('mk.pages.planner.done') }}</p>
        <NuxtLink :to="mk.cta.value.planner" class="mt-6 inline-flex w-fit items-center gap-2 rounded-2xl bg-white px-5 py-3 font-bold text-brand-600">{{ t('mk.cta.planFree') }}<ArrowRight class="size-4" /></NuxtLink>
      </template>
    </MarketingHowTrack>

    <MarketingStatement :text="t('mk.statement.planner')" />

    <section class="mx-auto max-w-7xl px-5 py-16 sm:px-8">
      <MarketingSectionHead :eyebrow="t('mk.pricing.plans.eyebrow')" :title="t('mk.pricing.plans.title')" :sub="t('mk.home.pricing.plansBody')" center />
      <div class="mt-12"><BillingPlanCards /></div>
    </section>

    <section v-if="mk.live.value" class="mx-auto max-w-4xl px-5 py-8 sm:px-8">
      <NuxtLink v-anim to="/campboard" class="card group flex items-center gap-4 p-5 transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-pop sm:p-6">
        <span class="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-500"><Megaphone class="size-6" /></span>
        <span class="min-w-0 flex-1">
          <span class="block font-display text-lg font-bold">{{ t('mk.pages.planner.nextTitle') }}</span>
          <span class="block text-sm text-muted">{{ t('mk.pages.planner.nextBody') }}</span>
        </span>
        <ArrowRight class="size-5 shrink-0 text-brand-500 transition group-hover:translate-x-1" />
      </NuxtLink>
    </section>

    <MarketingFaq :items="faq" />
  </div>
</template>
