<script setup lang="ts">
import { ArrowRight, BadgeCheck, ClipboardCheck, Search, UserRound, Wallet } from '@lucide/vue'

// /creators — creator journey (spec §6) in the landing style: pinned steps track → members-only
// discovery → Creator Workspace → rewards (only when live) → FAQ → closing line.
const { t, tm } = useLocale()
const { mk, early, root } = useMarketingPage('creators', { campboard: true })
const META = [
  { icon: UserRound, color: '#6C4CF5', art: 'brand' }, { icon: BadgeCheck, color: '#A7E66B', art: 'goal' },
  { icon: Search, color: '#FF6FAE', art: 'plan' }, { icon: Wallet, color: '#FFB23F', art: 'calendar' },
]
const steps = computed(() => tm<{ t: string; b: string }[]>('mk.pages.creators.steps').map((s, i) => ({ ...s, ...META[i]! })))
const free = computed(() => tm<string[]>('mk.pricing.creator.includes'))
const faq = computed(() => mk.faq(['early', 'followers', 'applyFee', 'pay', 'verified', 'chat', 'credits']))
</script>

<template>
  <div ref="root">
    <MarketingPageHero :eyebrow="t('mk.pages.creators.eyebrow')" :title="t('mk.pages.creators.title')" :sub="t('mk.pages.creators.sub')" :early="early">
      <template #cta>
        <NuxtLink :to="mk.cta.value.creator" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'creators_hero' })">
          {{ early ? t('mk.cta.earlyCreator') : t('mk.cta.becomeCreator') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
        </NuxtLink>
        <NuxtLink v-if="!early" :to="mk.cta.value.jobs" class="btn-secondary btn-lg" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'creators_jobs' })">
          <Search class="size-5" />{{ mk.isLoggedIn.value ? t('mk.cta.browse') : t('mk.cta.loginToBrowse') }}
        </NuxtLink>
      </template>
      <template #visual><MarketingEarningsMock /></template>
    </MarketingPageHero>

    <template v-if="!early">
      <MarketingMarquee :words="[t('mk.pricing.creator.title'), ...free]" />
      <MarketingHowTrack :eyebrow="t('mk.home.how.eyebrow')" :title="t('mk.home.how.title')" :steps="steps">
        <template #end>
          <p class="flex items-start gap-3 font-display text-2xl font-bold lg:text-3xl">{{ t('mk.pages.creators.done') }}</p>
          <p class="mt-4 text-sm text-white/85">{{ t('mk.pay') }}</p>
          <NuxtLink :to="mk.cta.value.creator" class="mt-6 inline-flex w-fit items-center gap-2 rounded-2xl bg-white px-5 py-3 font-bold text-brand-600">{{ t('mk.cta.becomeCreator') }}<ArrowRight class="size-4" /></NuxtLink>
        </template>
      </MarketingHowTrack>
      <MarketingStatement :text="t('mk.statement.creators')" />
      <MarketingDiscover />
      <section class="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2" data-parallax-root>
        <MarketingPetals name="creator-ws" :count="2" />
        <MarketingSectionHead :eyebrow="t('mk.home.creatorWs.eyebrow')" :title="t('mk.home.creatorWs.title')" :sub="t('mk.home.creatorWs.body')" />
        <div v-anim="{ from: 'right' }" class="card card-pad relative overflow-hidden">
          <span class="absolute -right-8 -top-8 size-28 rounded-full bg-pink/20" aria-hidden="true" />
          <p class="relative font-display text-2xl font-bold">{{ t('mk.pricing.creator.title') }}</p>
          <ul class="relative mt-4 space-y-2.5">
            <li v-for="x in free" :key="x" class="flex gap-2.5"><span class="mt-2 size-2 shrink-0 rounded-full bg-brand-500" />{{ x }}</li>
          </ul>
          <p class="relative mt-5 rounded-2xl bg-surface-2 p-3 text-xs text-muted">{{ t('mk.pricing.creator.note') }}</p>
        </div>
      </section>
    </template>

    <section v-if="mk.features.rewards && mk.features.referrals" class="mx-auto max-w-5xl px-5 py-10 sm:px-8" data-parallax-root>
      <div v-anim class="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-sun/25 via-pink/15 to-brand-500/15 p-7 sm:p-10">
        <h2 class="font-display text-2xl font-bold sm:text-3xl"><MarketingPhrases :text="t('mk.home.rewards.title')" /></h2>
        <p class="mt-2 text-muted">{{ t('mk.home.rewards.referral') }}</p>
        <p class="mt-3 text-xs text-muted">{{ t('mk.home.rewards.terms') }}</p>
        <NuxtLink :to="mk.cta.value.rewards" class="btn-secondary mt-5">{{ t('mk.cta.rewards') }}</NuxtLink>
      </div>
    </section>

    <MarketingFaq :items="faq" />
    <MarketingFinalCta location="creators_final" />
  </div>
</template>
