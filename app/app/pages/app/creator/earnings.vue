<script setup lang="ts">
import { ArrowRight, BriefcaseBusiness, CalendarClock, ClipboardList, Hourglass, Info, Plus, Receipt, Sparkles, Wallet } from '@lucide/vue'
import type { EarningsSource } from '~/types/campboard'

// Creator earnings (spec §10.2): CampBoard (creator-confirmed) and external (self-reported) kept apart.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cb.earnings.title') })
const api = useApi()

const today = todayISO()
type Range = 'month' | 'quarter' | 'year' | 'custom'
const range = ref<Range>('quarter')
const source = ref<EarningsSource>('all')
const customFrom = ref<string | null>(addDays(today, -90))
const customTo = ref<string | null>(today)
const bounds = computed(() => {
  if (range.value === 'month') return { from: startOfMonth(today), to: endOfMonth(today) }
  if (range.value === 'quarter') { const m = Number(today.slice(5, 7)); const qs = String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0'); const from = `${today.slice(0, 4)}-${qs}-01`; return { from, to: endOfMonth(addMonths(from, 2)) } }
  if (range.value === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }
  return { from: customFrom.value ?? today, to: customTo.value ?? today }
})
const q = useQuery(() => api.campboard.earnings({ ...bounds.value, source: source.value }), { watch: [bounds, source] })
const jobs = useQuery(() => api.campboard.externalJobs())
const e = computed(() => q.data.value)
const money = (v: number) => formatTHB(v, locale.value)
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cb.earnings.title')" :subtitle="t('cb.earnings.subtitle')">
      <NuxtLink to="/app/creator/external-jobs/new" class="btn-primary"><Plus class="size-4" />{{ t('cb.jobs.new') }}</NuxtLink>
    </UiPageHeader>

    <!-- filters: one row above the charts -->
    <div v-anim class="mb-5 flex flex-wrap items-center gap-2">
      <div class="segmented max-sm:w-full" role="group" :aria-label="t('cb.common.date')">
        <button v-for="r in (['month', 'quarter', 'year', 'custom'] as const)" :key="r" type="button" :aria-pressed="range === r" @click="range = r">{{ t(`cb.earnings.range.${r}`) }}</button>
      </div>
      <template v-if="range === 'custom'">
        <UiDatePicker v-model="customFrom" size="pill" :max="customTo ?? undefined" :clearable="false" :aria-label="t('cb.earnings.from')" />
        <UiDatePicker v-model="customTo" size="pill" :min="customFrom ?? undefined" :clearable="false" :aria-label="t('cb.earnings.to')" />
      </template>
      <div class="segmented max-sm:w-full" role="group" :aria-label="t('cb.board.type')">
        <button v-for="s in (['all', 'marketplace', 'external'] as const)" :key="s" type="button" :aria-pressed="source === s" @click="source = s">{{ t(`cb.earnings.source.${s}`) }}</button>
      </div>
    </div>

    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <div v-else-if="!e || !q.ready.value" class="grid grid-cols-2 gap-3 xl:grid-cols-4"><div v-for="i in 4" :key="i" class="skeleton h-28" /></div>
    <template v-else>
      <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <CbMoneyStat v-anim="0" :label="t('cb.earnings.received')" :satang="e.received.totalSatang" :icon="Wallet" tint="#2FA86A" :hint="t('cb.earnings.receivedHint', { m: money(e.received.marketplaceSatang), e: money(e.received.externalSatang) })" />
        <CbMoneyStat v-anim="1" :label="t('cb.earnings.awaiting')" :satang="e.awaiting.totalSatang" :icon="Hourglass" tint="#FFB23F" :hint="[t('cb.earnings.awaitingHint', { overdue: money(e.awaiting.overdueSatang) }), e.awaiting.disputedSatang ? t('cb.earnings.disputed', { amount: money(e.awaiting.disputedSatang) }) : ''].filter(Boolean).join(' · ')" />
        <CbMoneyStat v-anim="2" :label="t('cb.earnings.wip')" :satang="e.wipSatang" :icon="BriefcaseBusiness" tint="#6C4CF5" :hint="t('cb.earnings.wipHint')" />
        <CbMoneyStat v-anim="3" :label="t('cb.earnings.pipeline')" :count="e.pipeline.applications + e.pipeline.offers" :icon="Sparkles" tint="#FF6FAE" :hint="t('cb.earnings.pipelineHint', { apps: e.pipeline.applications, offers: e.pipeline.offers, amount: money(e.pipeline.offerValueSatang) })" />
      </div>

      <div class="mt-4 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <section v-anim class="card card-pad flex flex-col">
          <h2 class="font-display text-lg font-bold">{{ t('cb.earnings.trend') }}</h2>
          <div class="mt-4 flex-1"><CbIncomeChart :months="e.byMonth" /></div>
        </section>
        <section v-anim class="card card-pad">
          <h2 class="font-display text-lg font-bold">{{ t('cb.earnings.breakdown') }}</h2>
          <dl class="mt-3 divide-y divide-line text-sm">
            <div class="flex justify-between py-2"><dt class="text-muted">{{ t('cb.earnings.gross') }}</dt><dd class="tabular-nums">{{ money(e.grossAgreedSatang) }}</dd></div>
            <div class="flex justify-between py-2"><dt class="text-muted">{{ t('cb.earnings.withholding') }}</dt><dd class="tabular-nums">{{ money(e.withholdingSatang) }}</dd></div>
            <div class="flex justify-between py-2"><dt class="text-muted">{{ t('cb.earnings.received') }}</dt><dd class="tabular-nums">{{ money(e.received.totalSatang) }}</dd></div>
            <div class="flex justify-between py-2"><dt class="text-muted">{{ t('cb.earnings.expenses') }}</dt><dd class="tabular-nums">− {{ money(e.expensesSatang) }}</dd></div>
            <div class="flex justify-between py-2"><dt class="font-semibold">{{ t('cb.earnings.cashNet') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ money(e.cashNetSatang) }}</dd></div>
          </dl>
          <p class="mt-2 text-xs text-muted">{{ t('cb.earnings.cashNetNote') }}</p>
          <h3 class="mt-4 text-sm font-bold">{{ t('cb.earnings.stages') }}</h3>
          <div class="mt-2 grid grid-cols-3 gap-2">
            <div v-for="s in e.stages" :key="s.key" class="rounded-xl bg-surface-2 px-2 py-2 text-center">
              <p class="font-display text-xl font-bold tabular-nums">{{ s.count }}</p>
              <p class="truncate text-[0.6875rem] text-muted">{{ t(`cb.campaigns.creatorTabs.${s.key}`) }}</p>
            </div>
          </div>
        </section>
      </div>

      <div class="mt-4 grid gap-4 xl:grid-cols-2">
        <section v-anim class="card card-pad">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><CalendarClock class="size-5 text-sky" />{{ t('cb.earnings.upcoming') }}</h2>
          <ul v-if="e.upcoming.length" class="mt-3 divide-y divide-line">
            <li v-for="u in e.upcoming" :key="`${u.link}-${u.date}-${u.title}`">
              <NuxtLink :to="u.link" class="pressable -mx-2 flex items-center gap-3 rounded-2xl px-2 py-2.5 hover:bg-surface-2">
                <span class="w-16 shrink-0 text-xs font-semibold" :class="u.overdue ? 'text-danger' : 'text-muted'">{{ formatDate(u.date, locale, { day: 'numeric', month: 'short' }) }}</span>
                <span class="min-w-0 flex-1 truncate text-sm font-medium">{{ u.title }}</span>
                <span class="chip bg-surface-2 py-0.5 text-[0.625rem] text-muted">{{ t(`cb.earnings.kind.${u.kind}`) }}</span>
              </NuxtLink>
            </li>
          </ul>
          <p v-else class="mt-3 text-sm text-muted">{{ t('cb.earnings.noUpcoming') }}</p>
        </section>
        <section v-anim class="card card-pad">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Receipt class="size-5 text-success" />{{ t('cb.earnings.history') }}</h2>
          <table v-if="e.history.length" class="mt-3 w-full text-sm">
            <caption class="sr-only">{{ t('cb.earnings.history') }}</caption>
            <tbody class="divide-y divide-line">
              <tr v-for="h in e.history" :key="`${h.link}-${h.date}-${h.amountSatang}`">
                <td class="py-2 pr-2 text-xs text-muted">{{ formatDate(h.date, locale, { day: 'numeric', month: 'short' }) }}</td>
                <td class="py-2 pr-2"><NuxtLink :to="h.link" class="block truncate font-medium hover:underline">{{ h.title }}</NuxtLink><span class="text-xs text-muted">{{ h.counterparty }} · {{ t(`cb.earnings.origin.${h.origin}`) }}</span></td>
                <td class="py-2 text-right font-semibold tabular-nums">{{ money(h.amountSatang) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else class="mt-3 text-sm text-muted">{{ t('cb.earnings.noHistory') }}</p>
          <p class="mt-3 flex items-center gap-1.5 text-xs text-muted"><Info class="size-3.5" />{{ t('cb.earnings.notBank') }}</p>
        </section>
      </div>

      <section v-anim class="card card-pad mt-4">
        <div class="flex items-center justify-between gap-2">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ClipboardList class="size-5 text-brand-500" />{{ t('cb.earnings.externalJobs') }}</h2>
          <NuxtLink to="/app/creator/external-jobs/new" class="btn-secondary btn-sm"><Plus class="size-4" />{{ t('cb.jobs.new') }}</NuxtLink>
        </div>
        <p class="mt-1 text-xs text-muted">{{ t('cb.jobs.selfReportedNote') }}</p>
        <ul v-if="jobs.data.value?.length" class="mt-3 grid gap-2 lg:grid-cols-2">
          <li v-for="j in jobs.data.value" :key="j.id">
            <NuxtLink :to="`/app/creator/external-jobs/${j.id}`" class="pressable flex items-center gap-3 rounded-2xl border border-line px-3 py-2.5 hover:border-brand-300">
              <div class="min-w-0 flex-1"><p class="truncate text-sm font-semibold">{{ j.title }}</p><p class="text-xs text-muted">{{ j.clientName }} · {{ t(`cb.source.${j.source}`) }}</p></div>
              <div class="text-right"><p v-if="j.netDueSatang !== null" class="text-sm font-bold tabular-nums">{{ money(j.receivedSatang) }} / {{ money(j.netDueSatang) }}</p><CbBadge small :tone="j.status === 'PAID' ? 'success' : j.status === 'DELIVERED' ? 'sun' : j.status === 'CANCELLED' ? 'muted' : 'brand'" :label="t(`cb.jobStatus.${j.status}`)" /></div>
              <ArrowRight class="size-4 text-muted" />
            </NuxtLink>
          </li>
        </ul>
        <p v-else-if="jobs.loaded.value" class="mt-3 text-sm text-muted">{{ t('cb.earnings.noJobsBody') }}</p>
      </section>
    </template>
  </div>
</template>
