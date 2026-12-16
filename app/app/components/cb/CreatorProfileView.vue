<script setup lang="ts">
import { BadgeCheck, ExternalLink, Fingerprint, Globe, MapPin } from '@lucide/vue'
import type { DirectoryCreator } from '~/types/discovery'

// One listed creator as brands see it (the server already removed contact details and private rates).
defineProps<{ c: DirectoryCreator }>()
const { t, locale } = useLocale()
const d = useDiscovery()
onMounted(() => { d.taxonomy().catch(() => null) })
const n = (v: number | null) => (v === null ? t('cbd.metric.na') : compactNumber(v, locale.value))
</script>

<template>
  <div class="space-y-5">
    <header class="flex items-start gap-4">
      <UiAvatar :name="c.displayName" :url="c.avatarUrl" :size="72" />
      <div class="min-w-0 flex-1">
        <h2 class="break-words font-display text-2xl font-bold leading-snug">{{ c.displayName }}</h2>
        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span v-if="c.primaryType" class="font-medium text-fg">{{ d.termLabel('creatorTypes', c.primaryType) }}</span>
          <span v-if="c.region" class="flex items-center gap-1"><MapPin class="size-3.5" />{{ t(`cb.region.${c.region}`) }}</span>
          <span v-if="c.identityVerified" class="flex items-center gap-1 text-success"><Fingerprint class="size-3.5" />{{ t('cbd.metric.idVerified') }}</span>
          <span v-if="c.languages.length" class="flex items-center gap-1 uppercase"><Globe class="size-3.5" />{{ c.languages.join(' · ') }}</span>
        </div>
        <div class="mt-2 flex flex-wrap gap-1.5">
          <span v-for="x in c.creatorTypes.filter((s) => s !== c.primaryType)" :key="x" class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ d.termLabel('creatorTypes', x) }}</span>
          <span v-for="x in c.categories" :key="x" class="chip bg-surface-2">{{ t(`cb.category.${x}`) }}</span>
        </div>
      </div>
    </header>

    <p v-if="c.bio" class="whitespace-pre-line text-sm leading-relaxed">{{ c.bio }}</p>
    <p class="text-sm"><span class="text-muted">{{ t('cbd.creator.availability') }}:</span> {{ t(`cb.profile.avail.${c.availability}`) }}</p>

    <section>
      <h3 class="section-label mb-2">{{ t('cbd.creator.accounts') }}</h3>
      <ul class="space-y-3">
        <li v-for="a in c.accounts" :key="a.id" class="rounded-2xl border border-line p-4">
          <div class="flex flex-wrap items-center gap-2">
            <UiPlatformBadge :platform="a.platform" />
            <a :href="a.profileUrl" target="_blank" rel="noopener noreferrer nofollow" class="flex items-center gap-1 font-semibold hover:underline">@{{ a.handle }}<ExternalLink class="size-3.5" /></a>
            <span v-if="a.ownershipVerified" v-tip="t('cbd.metric.ownershipVerified')" class="text-success"><BadgeCheck class="size-4" /></span>
          </div>
          <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><dt class="text-xs text-muted">{{ t('cbd.metric.followers') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ n(a.metrics.followers) }}</dd></div>
            <div><dt class="text-xs text-muted">{{ t('cbd.metric.avgViews') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ n(a.metrics.avgViews) }}</dd></div>
            <div>
              <dt class="text-xs text-muted">{{ t('cbd.metric.er') }}</dt>
              <dd class="font-display text-lg font-bold tabular-nums">{{ formatRatePct(a.metrics.engagementRate) ?? t('cbd.metric.na') }}</dd>
              <dd v-if="a.metrics.engagementFormula" class="text-[0.6875rem] text-muted">{{ t(`cbd.metric.formula.${a.metrics.engagementFormula}`) }}</dd>
            </div>
            <div>
              <dt class="text-xs text-muted">{{ t('cbd.metric.erViews') }}</dt>
              <dd class="font-display text-lg font-bold tabular-nums">{{ formatRatePct(a.metrics.viewsEngagementRate) ?? t('cbd.metric.na') }}</dd>
              <dd v-if="a.metrics.viewsEngagementFormula" class="text-[0.6875rem] text-muted">{{ t(`cbd.metric.formula.${a.metrics.viewsEngagementFormula}`) }}</dd>
            </div>
          </dl>
          <p v-if="a.metrics.sampleCount" class="mt-2 text-xs text-muted">{{ t('cbd.metric.sample', { n: a.metrics.sampleCount }) }}<template v-if="a.metrics.periodStart && a.metrics.periodEnd"> · {{ formatDate(a.metrics.periodStart, locale) }} – {{ formatDate(a.metrics.periodEnd, locale) }}</template></p>
          <div class="mt-2"><CbMetricSource :m="a.metrics" /></div>
        </li>
        <li v-if="!c.accounts.length" class="text-sm text-muted">{{ t('cbd.creator.noAccounts') }}</li>
      </ul>
    </section>

    <section>
      <h3 class="section-label mb-2">{{ t('cbd.creator.rates') }}</h3>
      <ul v-if="c.rateCards.length" class="space-y-2">
        <li v-for="r in c.rateCards" :key="r.id" class="rounded-2xl bg-surface-2 px-4 py-2.5 text-sm">
          <span class="font-semibold">{{ t(`cbd.service.${r.serviceType}`) }}</span> · {{ formatRate(r, t, locale) }}
          <span v-if="r.note" class="block text-muted">{{ r.note }}</span>
        </li>
      </ul>
      <p v-else class="text-sm text-muted">{{ t('cbd.creator.noRates') }}</p>
      <p class="mt-2 text-xs text-muted">{{ t('cbd.rate.disclaimer') }}</p>
    </section>

    <section v-if="c.portfolioLinks.length">
      <h3 class="section-label mb-2">{{ t('cbd.creator.portfolio') }}</h3>
      <ul class="space-y-1 text-sm">
        <li v-for="l in c.portfolioLinks" :key="l"><a :href="l" target="_blank" rel="noopener noreferrer nofollow" class="flex items-center gap-1 break-all text-brand-600 hover:underline dark:text-brand-300"><ExternalLink class="size-3.5 shrink-0" />{{ l }}</a></li>
      </ul>
    </section>
    <p class="text-xs text-muted">{{ t('cbd.creator.metricsDisclaimer') }}</p>
  </div>
</template>
