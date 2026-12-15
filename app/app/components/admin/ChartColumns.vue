<script setup lang="ts">
// Single-series daily columns (dataviz: one validated hue — brand-500 light / brand-400 dark —
// no legend box (the title names the series), ≤24px columns with a 4px rounded cap and a square
// baseline, 2px surface gap, hairline grid, labels only on the peak and the last day, a hover
// readout per column and a table view).
const props = defineProps<{ title: string; points: { label: string; value: number }[]; unit?: string }>()
const { t, locale } = useLocale()
const W = 600
const H = 160
const PAD = { l: 34, r: 8, t: 18, b: 22 }
const max = computed(() => Math.max(1, ...props.points.map((p) => p.value)))
const nice = computed(() => {
  const m = max.value
  const step = m <= 4 ? 1 : m <= 10 ? 2 : m <= 20 ? 5 : 10 ** Math.floor(Math.log10(m)) * (m / 10 ** Math.floor(Math.log10(m)) > 5 ? 2 : 1)
  const top = Math.ceil(m / step) * step
  return { top, ticks: Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step) }
})
const band = computed(() => (W - PAD.l - PAD.r) / Math.max(1, props.points.length))
const bw = computed(() => Math.max(2, Math.min(24, band.value - 2)))
const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / nice.value.top)
const x = (i: number) => PAD.l + band.value * i + (band.value - bw.value) / 2
/** Column path: square at the baseline, 4px rounded data end. */
function col(i: number, v: number) {
  const x0 = x(i), x1 = x0 + bw.value, yb = y(0), yt = y(v)
  if (v <= 0) return ''
  const r = Math.min(4, bw.value / 2, yb - yt)
  return `M${x0},${yb} V${yt + r} Q${x0},${yt} ${x0 + r},${yt} H${x1 - r} Q${x1},${yt} ${x1},${yt + r} V${yb} Z`
}
const peak = computed(() => props.points.reduce((b, p, i) => (p.value > (props.points[b]?.value ?? -1) ? i : b), 0))
const labelled = computed(() => new Set([peak.value, props.points.length - 1]))
const hover = ref<number | null>(null)
const fmt = (n: number) => formatNumber(n, locale.value)
const tickFmt = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}K` : fmt(n))
const every = computed(() => Math.ceil(props.points.length / 8))
</script>

<template>
  <figure class="card p-4">
    <figcaption class="flex items-baseline justify-between gap-2">
      <span class="text-sm font-semibold">{{ title }}</span>
      <span class="text-xs tabular-nums text-muted" aria-live="polite">
        <template v-if="hover !== null && points[hover]">{{ points[hover]!.label }} · {{ fmt(points[hover]!.value) }}{{ unit ? ` ${unit}` : '' }}</template>
        <template v-else>{{ t('adm.an.chart.total', { n: fmt(points.reduce((s, p) => s + p.value, 0)) }) }}</template>
      </span>
    </figcaption>
    <svg :viewBox="`0 0 ${W} ${H}`" class="mt-2 w-full text-brand-500 dark:text-brand-400" role="img" :aria-label="title" @mouseleave="hover = null">
      <g class="text-line">
        <line v-for="tk in nice.ticks" :key="tk" :x1="PAD.l" :x2="W - PAD.r" :y1="y(tk)" :y2="y(tk)" stroke="currentColor" stroke-width="1" />
      </g>
      <text v-for="tk in nice.ticks" :key="`l${tk}`" :x="PAD.l - 6" :y="y(tk) + 3" text-anchor="end" class="fill-muted text-[10px] tabular-nums">{{ tickFmt(tk) }}</text>
      <g v-for="(p, i) in points" :key="p.label">
        <path :d="col(i, p.value)" fill="currentColor" :opacity="hover === null || hover === i ? 1 : 0.45" />
        <text v-if="labelled.has(i) && p.value > 0" :x="x(i) + bw / 2" :y="y(p.value) - 5" text-anchor="middle" class="fill-fg text-[10px] font-semibold tabular-nums">{{ fmt(p.value) }}</text>
        <text v-if="i % every === 0" :x="x(i) + bw / 2" :y="H - 6" text-anchor="middle" class="fill-muted text-[10px]">{{ p.label.slice(5) }}</text>
        <!-- hit target larger than the mark -->
        <rect :x="PAD.l + band * i" :y="PAD.t" :width="band" :height="H - PAD.t - PAD.b" fill="transparent" @mouseenter="hover = i" @focus="hover = i" />
      </g>
    </svg>
    <details class="mt-1 text-xs">
      <summary class="cursor-pointer text-muted">{{ t('adm.an.chart.table') }}</summary>
      <table class="mt-2 w-full tabular-nums">
        <tbody>
          <tr v-for="p in points" :key="p.label" class="border-t border-line"><td class="py-1 text-muted">{{ p.label }}</td><td class="py-1 text-right">{{ fmt(p.value) }}</td></tr>
        </tbody>
      </table>
    </details>
  </figure>
</template>
