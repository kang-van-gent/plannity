<script setup lang="ts">
// Monthly cash received, stacked by source. Palette validated (dataviz validator, light + dark):
// CampBoard #6C4CF5 / #8B72FF, External #0E9F8E / #0FA898. The payment history below is the table view.
const props = defineProps<{ months: { month: string; marketplaceSatang: number; externalSatang: number }[] }>()
const { t, locale } = useLocale()

const totals = computed(() => props.months.map((m) => m.marketplaceSatang + m.externalSatang))
// "Nice" axis: 4 steps of 1/2/2.5/5 × 10^n baht, so gridlines land on round numbers.
const axis = computed(() => {
  const max = Math.max(...totals.value, 0) / 100
  if (!max) return { top: 100_000, ticks: [0, 250, 500, 750, 1000].map((b) => b * 100) }
  const raw = max / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((f) => f * pow >= raw) ?? 10) * pow
  const top = step * Math.ceil(max / step)
  const ticks: number[] = []
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100))
  return { top: top * 100, ticks }
})
const pct = (v: number) => `${(v / axis.value.top) * 100}%`
const compactTHB = (satang: number) => `฿${new Intl.NumberFormat(locale.value === 'th' ? 'th-TH' : 'en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(satang / 100)}`
const sumOf = (k: 'marketplaceSatang' | 'externalSatang') => props.months.reduce((a, m) => a + m[k], 0)
const hover = ref<number | null>(null)
const monthLabel = (m: string, long = false) => formatDate(`${m}-01`, locale.value, long ? { month: 'long', year: 'numeric' } : { month: 'short' })
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="relative mt-5 min-h-56 flex-1 pl-12" role="img" :aria-label="t('cb.earnings.trend')">
      <!-- gridlines + value labels -->
      <div class="pointer-events-none absolute inset-y-0 left-0 right-0" aria-hidden="true">
        <div v-for="tk in axis.ticks" :key="tk" class="absolute inset-x-0 flex translate-y-1/2 items-center" :style="{ bottom: pct(tk) }">
          <span class="w-12 pr-2 text-right text-[0.6875rem] tabular-nums text-muted">{{ compactTHB(tk) }}</span>
          <span class="flex-1 border-t" :class="tk === 0 ? 'border-line' : 'border-dashed border-line/70'" />
        </div>
      </div>
      <!-- bars -->
      <div class="relative flex h-full items-end gap-3 sm:gap-6">
        <div v-for="(m, i) in months" :key="m.month" tabindex="0" class="group relative flex h-full flex-1 flex-col items-center justify-end outline-none"
          @mouseenter="hover = i" @mouseleave="hover = null" @focus="hover = i" @blur="hover = null">
          <div class="relative flex w-full max-w-16 flex-col transition-opacity" :class="hover !== null && hover !== i && 'opacity-50'" :style="{ height: pct(totals[i]!) }">
            <span class="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap text-xs font-bold tabular-nums" :class="totals[i] ? 'text-fg' : 'text-muted'">{{ totals[i] ? compactTHB(totals[i]!) : '฿0' }}</span>
            <span v-if="m.externalSatang" class="block w-full rounded-t-md bg-[#0E9F8E] dark:bg-[#0FA898]" :style="{ height: `${(m.externalSatang / totals[i]!) * 100}%` }" />
            <span v-if="m.externalSatang && m.marketplaceSatang" class="block h-[2px] shrink-0 bg-surface" />
            <span v-if="m.marketplaceSatang" class="block w-full bg-[#6C4CF5] dark:bg-[#8B72FF]" :class="!m.externalSatang && 'rounded-t-md'" :style="{ height: `${(m.marketplaceSatang / totals[i]!) * 100}%` }" />
          </div>
          <span v-if="!totals[i]" class="h-1 w-full max-w-16 rounded-full bg-line" />
          <!-- tooltip -->
          <div v-if="hover === i" class="pointer-events-none absolute bottom-full z-10 mb-1 w-max rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-pop">
            <p class="mb-1 font-bold">{{ monthLabel(m.month, true) }}</p>
            <p class="flex items-center gap-2 tabular-nums"><span class="size-2 rounded-sm bg-[#6C4CF5] dark:bg-[#8B72FF]" />{{ t('cb.earnings.source.marketplace') }}<b class="ml-auto pl-3">{{ formatTHB(m.marketplaceSatang, locale) }}</b></p>
            <p class="flex items-center gap-2 tabular-nums"><span class="size-2 rounded-sm bg-[#0E9F8E] dark:bg-[#0FA898]" />{{ t('cb.earnings.source.external') }}<b class="ml-auto pl-3">{{ formatTHB(m.externalSatang, locale) }}</b></p>
          </div>
        </div>
      </div>
    </div>
    <div class="mt-2 flex gap-3 pl-12 text-center text-xs font-semibold text-muted sm:gap-6">
      <span v-for="m in months" :key="m.month" class="flex-1 truncate">{{ monthLabel(m.month) }}</span>
    </div>
    <!-- legend with period totals -->
    <div class="mt-4 grid gap-x-10 gap-y-2 border-t sm:grid-cols-2 border-line pt-4 text-sm">
      <div class="flex items-center gap-2"><span class="size-3 shrink-0 rounded bg-[#6C4CF5] dark:bg-[#8B72FF]" /><span class="truncate text-muted">{{ t('cb.earnings.source.marketplace') }}</span><b class="ml-auto tabular-nums">{{ formatTHB(sumOf('marketplaceSatang'), locale) }}</b></div>
      <div class="flex items-center gap-2"><span class="size-3 shrink-0 rounded bg-[#0E9F8E] dark:bg-[#0FA898]" /><span class="truncate text-muted">{{ t('cb.earnings.source.external') }}</span><b class="ml-auto tabular-nums">{{ formatTHB(sumOf('externalSatang'), locale) }}</b></div>
    </div>
  </div>
</template>
