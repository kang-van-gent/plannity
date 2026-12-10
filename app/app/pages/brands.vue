<script setup lang="ts">
import { ArrowRight, ClipboardCheck, FileStack, Megaphone, MessageCircleQuestion, PenLine, Scale, Sheet, UserCheck } from '@lucide/vue'

// /brands — brand / SME journey (spec §6) in the landing style: problem stickers → pinned how-it-works
// track → features lighting up against the sample table → fee + direct payment → FAQ → closing line.
const { t, tm } = useLocale()
const { mk, early, root } = useMarketingPage('brands', { campboard: true })
const problems = computed(() => tm<{ t: string; b: string }[]>('mk.pages.brands.problems').map((p, i) => ({ ...p, icon: [FileStack, MessageCircleQuestion, Sheet][i]!, color: ['#FF6FAE', '#FFB23F', '#62C5F4'][i]! })))
const META = [
  { icon: PenLine, color: '#6C4CF5', art: 'plan' }, { icon: Megaphone, color: '#FF6FAE', art: 'goal' },
  { icon: UserCheck, color: '#FFB23F', art: 'team' }, { icon: ClipboardCheck, color: '#62C5F4', art: 'calendar' },
]
const steps = computed(() => tm<{ t: string; b: string }[]>('mk.home.how.brand').map((s, i) => ({ ...s, ...META[i]! })))
const marquee = computed(() => steps.value.map((s) => s.t))
const faq = computed(() => mk.faq(['what', 'early', 'postFee', 'needPlan', 'pay', 'verified', 'chat', 'guarantee']))
</script>

<template>
  <div ref="root">
    <MarketingPageHero :eyebrow="t('mk.pages.brands.eyebrow')" :title="t('mk.pages.brands.title')" :sub="t('mk.pages.brands.sub')" :early="early">
      <template #cta>
        <NuxtLink :to="mk.cta.value.brand" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'brand', location: 'brands_hero' })">
          {{ early ? t('mk.cta.earlyBrand') : t('mk.cta.startCampaign') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
        </NuxtLink>
        <NuxtLink to="/pricing" class="btn-secondary btn-lg">{{ t('mk.cta.seePricing') }}</NuxtLink>
      </template>
      <template #visual><MarketingCampaignMock /></template>
    </MarketingPageHero>

    <MarketingMarquee v-if="!early" :words="marquee" />

    <section class="mx-auto max-w-7xl px-5 py-16 sm:px-8">
      <MarketingSectionHead :eyebrow="t('mk.home.problem.eyebrow')" :title="t('mk.home.problem.title')" :sub="t('mk.home.problem.sub')" />
      <div class="mt-10"><MarketingStickers :items="problems" /></div>
    </section>
    <MarketingStatement :text="t('mk.statement.brands')" />

    <template v-if="!early">
      <MarketingHowTrack :eyebrow="t('mk.home.how.eyebrow')" :title="t('mk.home.how.title')" :steps="steps">
        <template #end>
          <p class="flex items-start gap-3 font-display text-2xl font-bold lg:text-3xl">{{ t('mk.home.how.done') }}</p>
          <NuxtLink :to="mk.cta.value.brand" class="mt-6 inline-flex w-fit items-center gap-2 rounded-2xl bg-white px-5 py-3 font-bold text-brand-600">{{ t('mk.cta.startCampaign') }}<ArrowRight class="size-4" /></NuxtLink>
        </template>
      </MarketingHowTrack>
      <MarketingManageShowcase />
      <section class="mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-2">
        <div v-anim="{ from: 'left' }"><MarketingFeeCard /></div>
        <MarketingSectionHead :eyebrow="t('mk.home.trust.eyebrow')" :title="t('mk.home.trust.title')">
          <p v-anim="2" class="mt-4 flex items-start gap-2 text-lg text-muted"><Scale class="mt-1 size-5 shrink-0 text-brand-500" />{{ t('mk.pay') }}</p>
        </MarketingSectionHead>
      </section>
    </template>

    <MarketingFaq :items="faq" />
    <MarketingFinalCta location="brands_final" />
  </div>
</template>
