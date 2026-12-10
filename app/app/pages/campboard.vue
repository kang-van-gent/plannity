<script setup lang="ts">
import { ArrowRight, ClipboardCheck, Megaphone, PenLine, UserCheck, UserRound } from '@lucide/vue'

// /campboard — CampBoard overview (spec §3) in the landing style. Public listing isn't available, so
// discovery is members-only. Early access: hero + FAQ only (no claims about a closed feature).
const { t, tm } = useLocale()
const { mk, early, root } = useMarketingPage('campboard', { campboard: true })
const META = [
  { icon: PenLine, color: '#6C4CF5', art: 'plan' }, { icon: Megaphone, color: '#FF6FAE', art: 'goal' },
  { icon: UserCheck, color: '#FFB23F', art: 'team' }, { icon: ClipboardCheck, color: '#62C5F4', art: 'calendar' },
]
const steps = computed(() => tm<{ t: string; b: string }[]>('mk.home.how.brand').map((s, i) => ({ ...s, ...META[i]! })))
const marquee = computed(() => ['CampBoard', ...['applicants', 'review', 'calendar', 'budget'].map((k) => t(`mk.home.manage.tiles.${k}.t`))])
const faq = computed(() => mk.faq(['what', 'early', 'postFee', 'applyFee', 'pay', 'verified', 'chat', 'guarantee']))
</script>

<template>
  <div ref="root">
    <MarketingPageHero :eyebrow="t('mk.pages.campboard.eyebrow')" :title="t('mk.pages.campboard.title')" :sub="t('mk.pages.campboard.sub')" :early="early">
      <template #cta>
        <NuxtLink :to="mk.cta.value.brand" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'brand', location: 'campboard_hero' })">
          {{ early ? t('mk.cta.earlyBrand') : t('mk.cta.startCampaign') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
        </NuxtLink>
        <NuxtLink :to="mk.cta.value.creator" class="btn-secondary btn-lg" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'campboard_hero' })">
          <UserRound class="size-5" />{{ early ? t('mk.cta.earlyCreator') : t('mk.cta.imCreator') }}
        </NuxtLink>
      </template>
      <template #visual><MarketingCampaignMock /></template>
    </MarketingPageHero>

    <template v-if="!early">
      <MarketingMarquee :words="marquee" />
      <MarketingDiscover />
      <MarketingStatement :text="t('mk.statement.campboard')" />
      <MarketingHowTrack :eyebrow="t('mk.home.how.eyebrow')" :title="t('mk.home.how.title')" :steps="steps">
        <template #end>
          <p class="flex items-start gap-3 font-display text-2xl font-bold lg:text-3xl">{{ t('mk.home.how.done') }}</p>
          <p class="mt-4 text-sm text-white/85">{{ t('mk.pay') }}</p>
          <NuxtLink :to="mk.cta.value.brand" class="mt-6 inline-flex w-fit items-center gap-2 rounded-2xl bg-white px-5 py-3 font-bold text-brand-600">{{ t('mk.cta.startCampaign') }}<ArrowRight class="size-4" /></NuxtLink>
        </template>
      </MarketingHowTrack>
      <MarketingManageShowcase />
      <section class="mx-auto max-w-3xl px-5 py-6 sm:px-8"><div v-anim><MarketingFeeCard /></div></section>
    </template>

    <MarketingFaq :items="faq" />
    <MarketingFinalCta location="campboard_final" />
  </div>
</template>
