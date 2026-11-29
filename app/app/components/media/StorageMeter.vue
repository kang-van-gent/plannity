<script setup lang="ts">
import { HardDrive } from '@lucide/vue'
import type { MediaUsage } from '~/types'

// Pooled storage of the brand's billing owner (owners/admins only).
const props = defineProps<{ usage: MediaUsage }>()
const { t } = useLocale()
const total = computed(() => props.usage.usedBytes + props.usage.reservedBytes)
const pct = computed(() => (props.usage.limitBytes ? Math.min(100, (total.value / props.usage.limitBytes) * 100) : 100))
const tone = computed(() => (pct.value >= 100 ? 'bg-danger' : pct.value >= 90 ? 'bg-warning' : 'bg-brand-500'))
</script>

<template>
  <div class="min-w-0" data-test="storage">
    <div class="flex items-baseline gap-2 text-sm">
      <HardDrive class="size-4 shrink-0 self-center text-muted" />
      <span class="font-semibold">{{ t('media.storage') }}</span>
      <span class="ml-auto whitespace-nowrap tabular-nums text-muted">{{ t('media.storageOf', { used: formatStorage(total), limit: formatStorage(usage.limitBytes) }) }}</span>
    </div>
    <div class="mt-2 h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" :aria-valuenow="Math.round(pct)" aria-valuemin="0" aria-valuemax="100" :aria-label="t('media.storage')">
      <span class="block h-full rounded-full transition-all duration-500" :class="tone" :style="{ width: `${Math.max(pct, total ? 1.5 : 0)}%` }" />
    </div>
    <p class="mt-1.5 text-xs" :class="pct >= 100 ? 'font-semibold text-danger' : 'text-muted'">
      {{ pct >= 100 ? t('media.storageFull') : pct >= 90 ? `${t('media.storageAlmost')} · ${t('media.storageShared', { plan: t(`plan.names.${usage.planKey}`) })}` : t('media.storageShared', { plan: t(`plan.names.${usage.planKey}`) }) }}
    </p>
  </div>
</template>
