<script setup lang="ts">
import { ArrowRight, Building2, ClipboardCheck, ShieldCheck, Wallet } from '@lucide/vue'

// /agencies — multi-brand, multi-creator use case (spec §6) in the landing style. Private campaigns,
// advanced reports and agency profitability aren't live, so they aren't mentioned.
const { t, tm } = useLocale()
const { mk, early, root } = useMarketingPage('agencies', { campboard: true })
const blocks = computed(() => tm<{ t: string; b: string }[]>('mk.pages.agencies.blocks').map((b, i) => ({ ...b, icon: [Building2, ShieldCheck, ClipboardCheck, Wallet][i]!, color: ['#6C4CF5', '#62C5F4', '#FF6FAE', '#FFB23F'][i]! })))
const marquee = computed(() => blocks.value.map((b) => b.t))
const faq = computed(() => mk.faq(['agencyBrands', 'early', 'postFee', 'needPlan', 'pay', 'chat', 'guarantee']))
</script>

<template>
  <div ref="root">
    <MarketingPageHero :eyebrow="t('mk.pages.agencies.eyebrow')" :title="t('mk.pages.agencies.title')" :sub="t('mk.pages.agencies.sub')" :early="early">
      <template #cta>
        <NuxtLink :to="mk.cta.value.brand" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'agency', location: 'agencies_hero' })">
          {{ early ? t('mk.cta.earlyBrand') : t('mk.cta.manageCampaigns') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
        </NuxtLink>
        <NuxtLink to="/pricing" class="btn-secondary btn-lg">{{ t('mk.cta.seePricing') }}</NuxtLink>
      </template>
      <template #visual><MarketingWorkflowTable /></template>
    </MarketingPageHero>

    <template v-if="!early">
      <MarketingMarquee :words="marquee" />
      <section class="mx-auto max-w-7xl px-5 py-16 sm:px-8">
        <MarketingStickers :items="blocks" :cols="4" />
      </section>
      <MarketingStatement :text="t('mk.statement.agencies')" />
      <MarketingManageShowcase />
    </template>

    <section class="mx-auto max-w-7xl px-5 py-16 sm:px-8">
      <div class="grid items-center gap-10" :class="!early && 'lg:grid-cols-[1fr_1.3fr]'">
        <div v-if="!early" v-anim="{ from: 'left' }"><MarketingFeeCard /></div>
        <MarketingSectionHead :eyebrow="t('mk.pricing.plans.eyebrow')" :title="t('mk.pricing.plans.title')" :sub="t('mk.pricing.plans.sub')">
          <NuxtLink v-anim="3" to="/pricing" class="btn-secondary btn-lg mt-6">{{ t('mk.cta.seePricing') }}<ArrowRight class="size-5" /></NuxtLink>
        </MarketingSectionHead>
      </div>
    </section>

    <MarketingFaq :items="faq" />
    <MarketingFinalCta location="agencies_final" />
  </div>
</template>
