<script setup lang="ts">
import { HardDrive } from '@lucide/vue'
import type { MediaUsage } from '~/types'

/**
 * The billing owner's pooled storage, shown in a brand's library: used (solid),
 * uploads in progress (light), what's left, and a warning at 80 % / 95 % / full
 * (plannity-context-backblaze-b2.md Appendix A §9).
 */
const props = defineProps<{ usage: MediaUsage; brandBytes?: number }>()
const { t } = useLocale()
const planLabel = usePlans().name
const pct = (n: number) => (props.usage.limitBytes ? Math.min(100, (n / props.usage.limitBytes) * 100) : 100)
const usedPct = computed(() => pct(props.usage.usedBytes))
const reservedPct = computed(() => Math.min(100 - usedPct.value, pct(props.usage.reservedBytes)))
const totalPct = computed(() => Math.round(pct(props.usage.usedBytes + props.usage.reservedBytes)))
const tone = computed(() => ({ ok: 'bg-brand-500', warning: 'bg-warning', critical: 'bg-danger', full: 'bg-danger' })[props.usage.level])
const plan = computed(() => planLabel(props.usage.planKey))
</script>

<template>
  <div class="min-w-0" data-test="storage" :data-level="usage.level">
    <div class="flex items-baseline gap-2 text-sm">
      <HardDrive class="size-4 shrink-0 self-center text-muted" />
      <span class="font-semibold">{{ t('media.storage') }}</span>
      <span class="ml-auto whitespace-nowrap tabular-nums text-muted">{{ t('media.storageOf', { used: formatStorage(usage.usedBytes + usage.reservedBytes), limit: formatStorage(usage.limitBytes) }) }}</span>
    </div>
    <div class="mt-2 flex h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" :aria-valuenow="totalPct" aria-valuemin="0" aria-valuemax="100" :aria-label="t('media.storage')">
      <span class="h-full transition-all duration-500" :class="tone" :style="{ width: `${Math.max(usedPct, usage.usedBytes ? 1.5 : 0)}%` }" />
      <span v-if="usage.reservedBytes" class="h-full opacity-40 transition-all duration-500" :class="tone" :style="{ width: `${reservedPct}%` }" />
    </div>
    <p class="mt-1.5 text-xs tabular-nums text-muted">
      {{ t('media.storageLeft', { n: formatStorage(usage.availableBytes) }) }}<template v-if="usage.reservedBytes"> · {{ t('media.storageUploading', { n: formatStorage(usage.reservedBytes) }) }}</template>
      <template v-if="brandBytes !== undefined"> · {{ t('media.brandUses', { n: formatStorage(brandBytes) }) }}</template>
    </p>
    <p v-if="usage.level !== 'ok'" class="mt-1 text-xs font-semibold" :class="usage.level === 'warning' ? 'text-warning' : 'text-danger'" data-test="storage-level">
      {{ usage.level === 'warning' ? t('media.levelWarning', { pct: totalPct }) : usage.level === 'critical' ? t('media.levelCritical') : t('media.levelFull') }}
      <template v-if="usage.overLimit"> {{ t('media.freeUp', { n: formatStorage(usage.overByBytes) }) }}</template>
    </p>
    <p class="mt-1 text-xs text-muted">
      {{ t('media.storageShared', { plan }) }} · <NuxtLink to="/app/settings#storage" class="font-semibold text-brand-600 hover:underline dark:text-brand-300">{{ t('media.manageStorage') }}</NuxtLink>
    </p>
  </div>
</template>
