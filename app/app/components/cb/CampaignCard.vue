<script setup lang="ts">
import { CalendarClock, Gift, Package, Users } from '@lucide/vue'
import type { MarketCampaign } from '~/types/campboard'

// A CampBoard listing card. `preview` = the wizard's "what creators will see".
const props = defineProps<{ c: Pick<MarketCampaign, 'brandName' | 'brandColor' | 'brandLogoUrl' | 'brandVerified' | 'title' | 'type' | 'objective' | 'category' | 'description' | 'platforms' | 'cashPerCreatorSatang' | 'cashMaxPerCreatorSatang' | 'giftValueSatang' | 'shippingRequired' | 'dates' | 'slotLimit' | 'slotsOpen' | 'eligibility'> & Partial<Pick<MarketCampaign, 'id' | 'isOwnBrand' | 'myApplication'>>; preview?: boolean }>()
const { t, locale } = useLocale()
const today = todayISO()
const closesSoon = computed(() => diffDays(props.c.dates.applicationClosesAt, today) <= 3)
const NuxtLink = resolveComponent('NuxtLink')
const linked = computed(() => !props.preview && !!props.c.id)
</script>

<template>
  <component :is="linked ? NuxtLink : 'div'" :to="linked ? `/app/campboard/${c.id}` : undefined"
    class="card group flex h-full flex-col p-4 transition sm:p-5" :class="linked && 'pressable hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-pop'">
    <div class="flex items-start justify-between gap-2">
      <CbBrandMark :name="c.brandName" :color="c.brandColor" :logo="c.brandLogoUrl" :verified="c.brandVerified" class="text-sm" />
      <span class="flex shrink-0 items-center gap-1"><CbPlatform v-for="p in c.platforms" :key="p" :platform="p" size="xs" /></span>
    </div>
    <h3 class="mt-3 line-clamp-2 font-display text-lg font-bold leading-snug group-hover:text-brand-600 dark:group-hover:text-brand-300">{{ c.title || '—' }}</h3>
    <p class="mt-1 line-clamp-2 text-sm text-muted">{{ c.description }}</p>
    <div class="mt-3 flex flex-wrap gap-1.5 text-xs">
      <span class="chip bg-brand-500/10 py-0.5 text-brand-600 dark:text-brand-300">{{ t(`cb.type.${c.type}`) }}</span>
      <span class="chip bg-surface-2 py-0.5 text-muted">{{ t(`cb.objective.${c.objective}`) }}</span>
      <span class="chip bg-surface-2 py-0.5 text-muted">{{ t(`cb.category.${c.category}`) }}</span>
      <span v-if="c.eligibility.region" class="chip bg-surface-2 py-0.5 text-muted">{{ t(`cb.region.${c.eligibility.region}`) }}</span>
    </div>
    <div class="mt-auto pt-4">
      <div class="flex flex-wrap items-end justify-between gap-2 rounded-2xl bg-surface-2 px-3 py-2.5">
        <div>
          <p v-if="hasCash(c)" class="font-display text-xl font-bold tabular-nums">{{ formatCashRange(c.cashPerCreatorSatang, c.cashMaxPerCreatorSatang, locale) }}<span class="ml-1 text-xs font-medium text-muted">{{ t('cb.common.perCreator') }}</span></p>
          <p v-else class="font-display text-base font-bold text-amber-700 dark:text-sun">{{ t('cb.common.noCash') }}</p>
          <p v-if="c.giftValueSatang > 0" class="mt-0.5 flex items-center gap-1 text-xs text-muted"><Gift class="size-3.5 text-pink" />{{ t('cb.common.giftValue', { amount: formatTHB(c.giftValueSatang, locale) }) }}<Package v-if="c.shippingRequired" class="size-3.5" /></p>
        </div>
        <div class="text-right text-xs text-muted">
          <p class="flex items-center justify-end gap-1"><Users class="size-3.5" />{{ t('cb.common.slots', { open: c.slotsOpen, total: c.slotLimit }) }}</p>
          <p class="mt-0.5 flex items-center justify-end gap-1" :class="closesSoon && 'font-semibold text-danger'"><CalendarClock class="size-3.5" />{{ t('cb.common.closes', { date: formatDate(c.dates.applicationClosesAt, locale, { day: 'numeric', month: 'short' }) }) }}</p>
        </div>
      </div>
      <div v-if="c.myApplication || c.isOwnBrand" class="mt-2 flex flex-wrap gap-1.5">
        <CbBadge v-if="c.myApplication" :tone="APPLICATION_TONE[c.myApplication.status]" :label="t(`cb.appStatus.${c.myApplication.status}`)" small />
        <CbBadge v-if="c.isOwnBrand" tone="muted" :label="t('cb.board.ownBrand')" small />
      </div>
    </div>
  </component>
</template>
