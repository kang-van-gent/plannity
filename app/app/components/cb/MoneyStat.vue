<script setup lang="ts">
import type { Component } from 'vue'
// A stat tile for money (satang) or plain counts. `null` shows N/A, never 0.
const props = defineProps<{ label: string; satang?: number | null; count?: number | null; text?: string; hint?: string; icon?: Component; tint?: string }>()
const { t, locale } = useLocale()
const shown = computed(() => {
  if (props.text !== undefined) return props.text
  if (props.satang !== undefined) return props.satang === null ? t('cb.common.na') : formatTHB(props.satang, locale.value)
  if (props.count !== undefined) return props.count === null ? t('cb.common.na') : formatNumber(props.count, locale.value)
  return '—'
})
</script>

<template>
  <div class="card relative overflow-hidden p-4 max-sm:p-3.5">
    <span class="pointer-events-none absolute -right-8 -top-8 size-20 rounded-full opacity-20 blur-xl" :style="{ background: tint ?? '#6C4CF5' }" />
    <div class="relative flex items-start justify-between gap-2">
      <p class="text-xs font-medium leading-snug text-muted sm:text-sm">{{ label }}</p>
      <span v-if="icon" class="grid size-8 shrink-0 place-items-center rounded-xl" :style="{ background: `${tint ?? '#6C4CF5'}22`, color: tint ?? '#6C4CF5' }"><component :is="icon" class="size-4" /></span>
    </div>
    <p class="relative mt-1.5 font-display text-xl font-bold leading-tight tabular-nums sm:text-2xl">{{ shown }}</p>
    <p v-if="hint" class="relative mt-1 text-[0.6875rem] leading-snug text-muted sm:text-xs">{{ hint }}</p>
  </div>
</template>
