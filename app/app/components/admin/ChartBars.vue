<script setup lang="ts">
// Single-series horizontal bars (funnel steps, adoption, channels, roles). One validated hue,
// ≤24px bars with a 4px rounded end, value at the tip (one number), extra detail in the hover
// readout and the row's `note`. Bars scale to `max` (default: largest value).
const props = defineProps<{ title?: string; rows: { key: string; label: string; value: number; display?: string; note?: string; muted?: boolean }[]; max?: number }>()
const { locale } = useLocale()
const top = computed(() => Math.max(1, props.max ?? Math.max(0, ...props.rows.map((r) => r.value))))
const hover = ref<string | null>(null)
</script>

<template>
  <figure>
    <figcaption v-if="title" class="mb-2 text-sm font-semibold">{{ title }}</figcaption>
    <ul class="space-y-2.5" role="list">
      <li v-for="r in rows" :key="r.key" class="group" @mouseenter="hover = r.key" @mouseleave="hover = null">
        <div class="flex items-baseline justify-between gap-3 text-sm">
          <span class="min-w-0 truncate" :class="r.muted && 'text-muted'">{{ r.label }}</span>
          <span class="shrink-0 tabular-nums font-semibold">{{ r.display ?? formatNumber(r.value, locale) }}</span>
        </div>
        <div class="mt-1 h-3.5 rounded-r bg-surface-2" aria-hidden="true">
          <div class="h-full rounded-r-[4px] text-brand-500 transition-[width] duration-500 dark:text-brand-400" :class="r.muted ? 'opacity-40' : hover && hover !== r.key ? 'opacity-60' : ''" :style="{ width: `${Math.max(r.value > 0 ? 1.5 : 0, (r.value / top) * 100)}%`, background: 'currentColor' }" />
        </div>
        <p v-if="r.note" class="mt-0.5 text-xs text-muted">{{ r.note }}</p>
      </li>
    </ul>
  </figure>
</template>
