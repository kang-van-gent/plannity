<script setup lang="ts">
import { BadgeInfo, CalendarDays, FileVideo, Gift, Megaphone, Package, ScrollText, ShieldCheck, Wallet } from '@lucide/vue'
import type { CampaignBrief } from '~/types/campboard'

// The full brief: what to make, by when, for what, under which rights.
defineProps<{ brief: Pick<CampaignBrief, 'description' | 'deliverables' | 'eligibility' | 'cashPerCreatorSatang' | 'cashMaxPerCreatorSatang' | 'giftValueSatang' | 'giftDescription' | 'paymentTermDays' | 'withholdingNote' | 'shippingRequired' | 'rights' | 'disclosure' | 'permittedClaims' | 'dates'>; compact?: boolean }>()
const { t, locale } = useLocale()
const d = (iso: string | null) => (iso ? formatDate(iso, locale.value) : '—')
</script>

<template>
  <div class="grid gap-4" :class="!compact && 'lg:grid-cols-2'">
    <section class="space-y-2" :class="!compact && 'lg:col-span-2'">
      <h3 class="flex items-center gap-2 text-sm font-bold"><ScrollText class="size-4 text-brand-500" />{{ t('cb.listing.about') }}</h3>
      <p class="whitespace-pre-line text-sm leading-relaxed">{{ brief.description }}</p>
    </section>

    <section class="space-y-2">
      <h3 class="flex items-center gap-2 text-sm font-bold"><FileVideo class="size-4 text-pink" />{{ t('cb.listing.deliverables') }}</h3>
      <ul class="space-y-2">
        <li v-for="x in brief.deliverables" :key="x.key" class="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">
          <p class="flex flex-wrap items-center gap-2 font-semibold"><CbPlatform :platform="x.platform" with-label />· {{ t(`cb.format.${x.format}`) }} {{ t('cb.listing.quantity', { n: x.quantity }) }}</p>
          <p class="mt-0.5 text-xs text-muted">{{ x.requiresDraft ? t('cb.listing.revisions', { n: x.revisionLimit }) : t('cb.listing.noDraft') }}</p>
          <p v-if="x.guidance" class="mt-1 text-xs">{{ x.guidance }}</p>
        </li>
      </ul>
    </section>

    <section class="space-y-2">
      <h3 class="flex items-center gap-2 text-sm font-bold"><Wallet class="size-4 text-success" />{{ t('cb.listing.compensation') }}</h3>
      <div class="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">
        <p v-if="hasCash(brief)" class="font-display text-xl font-bold tabular-nums">{{ formatCashRange(brief.cashPerCreatorSatang, brief.cashMaxPerCreatorSatang, locale) }} <span class="text-xs font-medium text-muted">{{ t('cb.common.perCreator') }}</span></p>
        <p v-else class="font-bold text-amber-700 dark:text-sun">{{ t('cb.common.noCash') }}</p>
        <p v-if="brief.giftValueSatang" class="mt-1 flex items-center gap-1.5 text-xs"><Gift class="size-3.5 text-pink" />{{ brief.giftDescription }} · {{ t('cb.common.giftValue', { amount: formatTHB(brief.giftValueSatang, locale) }) }}</p>
        <p v-if="brief.shippingRequired" class="mt-1 flex items-center gap-1.5 text-xs text-muted"><Package class="size-3.5" />{{ t('cb.listing.shipping') }}</p>
        <p v-if="hasCash(brief)" class="mt-1 text-xs text-muted">{{ t('cb.listing.paymentTerms', { n: brief.paymentTermDays }) }}</p>
        <p v-if="brief.withholdingNote" class="mt-1 text-xs text-muted">{{ t('cb.listing.withholding') }}: {{ brief.withholdingNote }}</p>
      </div>
    </section>

    <section class="space-y-2">
      <h3 class="flex items-center gap-2 text-sm font-bold"><CalendarDays class="size-4 text-sky" />{{ t('cb.listing.timeline') }}</h3>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">
        <dt class="text-muted">{{ t('cb.listing.closes') }}</dt><dd class="font-semibold">{{ d(brief.dates.applicationClosesAt) }}</dd>
        <template v-if="brief.dates.draftDueDate"><dt class="text-muted">{{ t('cb.listing.draftDue') }}</dt><dd class="font-semibold">{{ d(brief.dates.draftDueDate) }}</dd></template>
        <dt class="text-muted">{{ t('cb.listing.publishDue') }}</dt><dd class="font-semibold">{{ d(brief.dates.publishDueDate) }}</dd>
      </dl>
    </section>

    <section class="space-y-2">
      <h3 class="flex items-center gap-2 text-sm font-bold"><BadgeInfo class="size-4 text-brand-500" />{{ t('cb.listing.eligibility') }}</h3>
      <div class="flex flex-wrap gap-1.5 rounded-2xl bg-surface-2 px-3 py-2.5 text-xs">
        <span v-for="c in brief.eligibility.categories" :key="c" class="chip bg-surface py-0.5">{{ t(`cb.category.${c}`) }}</span>
        <span class="chip bg-surface py-0.5">{{ brief.eligibility.region ? t(`cb.region.${brief.eligibility.region}`) : t('cb.wizard.anyRegion') }}</span>
        <span v-if="brief.eligibility.minFollowers" class="chip bg-surface py-0.5">{{ t('cb.board.minFollowers', { n: formatNumber(brief.eligibility.minFollowers, locale) }) }}</span>
      </div>
    </section>

    <section class="space-y-2">
      <h3 class="flex items-center gap-2 text-sm font-bold"><ShieldCheck class="size-4 text-success" />{{ t('cb.listing.rights') }}</h3>
      <p class="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">{{ brief.rights.scope === 'NONE' ? t('cb.rights.NONE') : t('cb.rightsTerm', { scope: t(`cb.rights.${brief.rights.scope}`), days: brief.rights.termDays, channels: brief.rights.channels || '—' }) }}</p>
    </section>

    <section class="space-y-2">
      <h3 class="flex items-center gap-2 text-sm font-bold"><Megaphone class="size-4 text-sun" />{{ t('cb.listing.disclosure') }}</h3>
      <p class="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm">{{ brief.disclosure }}</p>
      <p v-if="brief.permittedClaims" class="text-xs text-muted"><b>{{ t('cb.listing.permittedClaims') }}:</b> {{ brief.permittedClaims }}</p>
    </section>
  </div>
</template>
