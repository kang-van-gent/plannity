<script setup lang="ts">
import { Bookmark, BookmarkCheck, Fingerprint, MapPin } from '@lucide/vue'
import type { DirectoryCard } from '~/types/discovery'

// Directory result card: the matched account's numbers with source + freshness, unknown as N/A.
const props = defineProps<{ c: DirectoryCard; canSave?: boolean; saving?: boolean; to: string }>()
const emit = defineEmits<{ toggleSave: [] }>()
const { t, locale } = useLocale()
const d = useDiscovery()
const a = computed(() => props.c.account)
const n = (v: number | null | undefined) => (v === null || v === undefined ? t('cbd.metric.na') : compactNumber(v, locale.value))
</script>

<template>
  <article class="card relative flex h-full flex-col gap-3 p-4 transition hover:border-brand-300">
    <div class="flex items-start gap-3">
      <UiAvatar :name="c.displayName" :url="c.avatarUrl" :size="48" />
      <div class="min-w-0 flex-1">
        <NuxtLink :to="to" class="block truncate font-semibold after:absolute after:inset-0 hover:underline">{{ c.displayName }}</NuxtLink>
        <p class="truncate text-xs text-muted">
          <template v-if="c.primaryType">{{ d.termLabel('creatorTypes', c.primaryType) }}</template>
          <template v-if="c.region"><MapPin class="mx-0.5 inline size-3" />{{ t(`cb.region.${c.region}`) }}</template>
        </p>
      </div>
      <button v-if="canSave" v-tip="c.shortlisted ? t('cbd.shortlist.remove') : t('cbd.shortlist.save')" type="button" class="btn-ghost btn-icon relative z-10" :aria-pressed="c.shortlisted" :aria-label="c.shortlisted ? t('cbd.shortlist.remove') : t('cbd.shortlist.save')" :disabled="saving" @click="emit('toggleSave')">
        <component :is="c.shortlisted ? BookmarkCheck : Bookmark" class="size-5" :class="c.shortlisted && 'text-brand-500'" />
      </button>
    </div>
    <div class="flex flex-wrap gap-1.5">
      <span v-for="x in c.categories.slice(0, 3)" :key="x" class="chip bg-surface-2 text-xs">{{ t(`cb.category.${x}`) }}</span>
      <span v-if="c.identityVerified" class="chip bg-success/12 text-xs text-success"><Fingerprint class="size-3" />{{ t('cbd.metric.idVerified') }}</span>
    </div>
    <div v-if="a" class="rounded-2xl bg-surface-2 p-3">
      <p class="mb-2 flex items-center gap-1.5 text-xs text-muted"><UiPlatformBadge :platform="a.platform" />@{{ a.handle }}<span v-if="c.accountCount > 1">· +{{ c.accountCount - 1 }}</span></p>
      <dl class="grid grid-cols-3 gap-2 text-center">
        <div><dt class="text-[0.6875rem] text-muted">{{ t('cbd.metric.followers') }}</dt><dd class="font-bold tabular-nums">{{ n(a.metrics.followers) }}</dd></div>
        <div><dt class="text-[0.6875rem] text-muted">{{ t('cbd.metric.avgViewsShort') }}</dt><dd class="font-bold tabular-nums">{{ n(a.metrics.avgViews) }}</dd></div>
        <div><dt class="text-[0.6875rem] text-muted">{{ t('cbd.metric.erShort') }}</dt><dd v-tip="a.metrics.engagementFormula ? t(`cbd.metric.formula.${a.metrics.engagementFormula}`) : undefined" class="font-bold tabular-nums">{{ formatRatePct(a.metrics.engagementRate) ?? t('cbd.metric.na') }}</dd></div>
      </dl>
      <div class="mt-2"><CbMetricSource :m="a.metrics" /></div>
    </div>
    <p v-else class="rounded-2xl bg-surface-2 p-3 text-xs text-muted">{{ t('cbd.creator.noAccounts') }}</p>
    <p class="mt-auto text-sm">
      <template v-if="c.rate"><span class="text-muted">{{ t(`cbd.service.${c.rate.serviceType}`) }}:</span> {{ formatRate(c.rate, t, locale) }}</template>
      <span v-else class="text-muted">{{ t('cbd.rate.askRate') }}</span>
    </p>
  </article>
</template>
