<script setup lang="ts">
import { Clock, Download, Info, RefreshCw, Wallet } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

// Income (staff console). Real payment orders only: money counts on the day it arrived (paidAt).
// Orders still waiting for a transfer or a slip check are shown apart and are never counted as income.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, tm, locale } = useLocale()
useSeoMeta({ title: () => t('adm.inc.title') })
const admin = useAdmin()
const plans = usePlans()

interface Group { key: string; amount: number; orders: number; payers: number; share: number | null }
interface Totals {
  gross: number; refunds: number; net: number; orders: number; refundedOrders: number; payers: number; newPayers: number; returningPayers: number
  averageOrder: number | null; averagePerPayer: number | null; discounts: number; byKind: Group[]; byPlan: Group[]; byMethod: Group[]
}
interface Order { reference: string; kind: string; plan: string | null; quantity: number | null; credits: number | null; amount: number; listAmount: number | null; discount: number; coupon: boolean; status: string; verifiedBy: string | null; paidAt: string }
interface Summary {
  as_of: string; timezone: string; from: string; to: string; days: number; internal_excluded: boolean; currency: string; mixedCurrencies: string[] | null; firstPaymentAt: string | null
  current: Totals & { series: { date: string; amount: number; orders: number }[] }; previous: Totals
  checkout: { started: number; paid: number; open: number; expired: number; rejected: number; conversion: number | null }
  pipeline: { waitingForTransfer: { orders: number; amount: number }; slipUnderReview: { orders: number; amount: number } }
  subscriptions: { active: number; payingAccounts: number; expiringIn7Days: number; byPlan: { plan: string; active: number; expiringIn7Days: number }[] }
  recent: Order[]
}

// ---- filters
const PRESETS = ['7', '30', '90', 'month', 'lastMonth', '365'] as const
const f = reactive({ preset: '30' as typeof PRESETS[number], tz: 'Asia/Bangkok', includeInternal: false })
const dateIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const range = computed(() => {
  const today = dateIn(f.tz)
  const tomorrow = addDays(today, 1)
  if (f.preset === 'month') return { from: `${today.slice(0, 8)}01`, to: tomorrow }
  if (f.preset === 'lastMonth') {
    const first = `${today.slice(0, 8)}01`
    const prev = addDays(first, -1)
    return { from: `${prev.slice(0, 8)}01`, to: first }
  }
  return { from: addDays(tomorrow, -Number(f.preset)), to: tomorrow }
})
const query = computed(() => ({ ...range.value, tz: f.tz, ...(f.includeInternal ? { includeInternal: 'true' } : {}) }))

const data = ref<Summary | null>(null)
const error = ref<ApiError | null>(null)
const loading = ref(false)
async function load() {
  error.value = null
  loading.value = true
  try { data.value = await admin.call<Summary>(`income?${new URLSearchParams(query.value)}`) } catch (e) { error.value = isApiError(e) ? e : toApiError(e); data.value = null } finally { loading.value = false }
}
watch(query, () => { data.value = null; void load() })
onMounted(load)

// ---- formatting (amounts arrive in satang)
const baht = (satang: number | null | undefined) => {
  if (satang === null || satang === undefined) return t('adm.an.na')
  const v = satang / 100
  return new Intl.NumberFormat(locale.value === 'th' ? 'th-TH' : 'en-GB', { style: 'currency', currency: data.value?.currency ?? 'THB', minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v)
}
const n = (v: number | null | undefined) => (v === null || v === undefined ? t('adm.an.na') : formatNumber(v, locale.value))
const pctText = (v: number | null | undefined) => (v === null || v === undefined ? t('adm.an.na') : `${v}%`)
const when = (iso: string | null) => (iso ? formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const delta = (cur: number | null | undefined, prev: number | null | undefined) => {
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null
  if (prev === 0) return cur === 0 ? null : { text: t('adm.an.newVsZero'), up: true }
  const d = Math.round(((cur - prev) / prev) * 100)
  return { text: `${d > 0 ? '+' : ''}${d}%`, up: d >= 0 }
}
const kindLabel = (k: string) => { const key = `adm.inc.kind.${k}`; const s = t(key); return s === key ? k : s }
const methodLabel = (k: string) => { const key = `adm.inc.method.${k}`; const s = t(key); return s === key ? k : s }
const planLabel = (k: string | null) => (k ? plans.name(k as never) || k : '—')

const kpis = computed(() => {
  const c = data.value?.current, p = data.value?.previous
  if (!c || !p) return []
  return [
    { key: 'net', value: baht(c.net), d: delta(c.net, p.net), hint: t('adm.inc.kpi.netHint', { g: baht(c.gross), r: baht(c.refunds) }), hero: true },
    { key: 'orders', value: n(c.orders), d: delta(c.orders, p.orders), hint: c.refundedOrders ? t('adm.inc.kpi.refundedN', { n: c.refundedOrders }) : t('adm.inc.kpi.noRefunds') },
    { key: 'payers', value: n(c.payers), d: delta(c.payers, p.payers), hint: t('adm.inc.kpi.payersHint', { n: c.newPayers, r: c.returningPayers }) },
    { key: 'averageOrder', value: baht(c.averageOrder), d: delta(c.averageOrder, p.averageOrder), hint: t('adm.inc.kpi.perPayer', { v: baht(c.averagePerPayer) }) },
    { key: 'discounts', value: baht(c.discounts), d: null, hint: t('adm.inc.kpi.discountsHint') },
  ]
})
const series = computed(() => (data.value?.current.series ?? []).map((d) => ({ label: d.date, value: Math.round(d.amount / 100) })))
const bars = (groups: Group[], label: (k: string) => string) => groups.map((g) => ({ key: g.key, label: label(g.key), value: g.amount, display: baht(g.amount), note: t('adm.inc.groupNote', { o: n(g.orders), p: n(g.payers), s: pctText(g.share) }) }))

// ---- export (paid orders in range; references and amounts only)
const canExport = computed(() => admin.can('platform.income.read'))
const exporting = ref(false)
async function exportCsv() {
  exporting.value = true
  try {
    const r = await admin.call<{ filename: string; csv: string }>('income/exports', { method: 'POST', body: { filters: query.value } })
    const url = URL.createObjectURL(new Blob([`﻿${r.csv}`], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = r.filename; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) { admin.explain(e) } finally { exporting.value = false }
}
</script>

<template>
  <div class="w-full max-w-6xl">
    <UiPageHeader :title="t('adm.inc.title')" :subtitle="t('adm.inc.subtitle')">
      <button v-if="canExport" type="button" class="btn-secondary btn-sm" :disabled="exporting || !data?.current.orders" @click="exportCsv"><Download class="size-4" />{{ t('adm.inc.export') }}</button>
      <button type="button" class="btn-ghost btn-icon" :aria-label="t('adm.an.refresh')" v-tip="t('adm.an.refresh')" @click="load"><RefreshCw class="size-4" :class="loading && 'animate-spin'" /></button>
    </UiPageHeader>

    <!-- filters: one row above the charts -->
    <div class="card mb-4 flex flex-wrap items-end gap-3 p-3">
      <div class="h-scroll" role="group" :aria-label="t('adm.an.f.range')">
        <button v-for="p in PRESETS" :key="p" type="button" class="chip-toggle" :aria-pressed="f.preset === p" @click="f.preset = p">{{ t(`adm.inc.preset.${p}`) }}</button>
      </div>
      <label class="text-xs font-semibold text-muted">{{ t('adm.an.f.tz') }}
        <select v-model="f.tz" class="input mt-1 py-1.5 text-sm"><option value="Asia/Bangkok">Asia/Bangkok</option><option value="UTC">UTC</option></select>
      </label>
      <label class="flex items-center gap-2 pb-2 text-sm"><input v-model="f.includeInternal" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.an.f.internal') }}</label>
    </div>

    <p v-if="data" class="mb-4 flex flex-wrap items-start gap-x-3 gap-y-1 rounded-2xl bg-surface-2 p-3 text-xs text-muted">
      <Info class="size-4 shrink-0" />
      <span>{{ t('adm.inc.range', { from: data.from, to: addDays(data.to, -1), tz: data.timezone }) }}</span>
      <span>· {{ t('adm.an.asOf', { t: when(data.as_of) }) }}</span>
      <span>· {{ data.firstPaymentAt ? t('adm.inc.firstPayment', { t: when(data.firstPaymentAt) }) : t('adm.inc.noPayments') }}</span>
      <span v-if="data.internal_excluded">· {{ t('adm.an.internalExcluded') }}</span>
      <span v-if="data.mixedCurrencies" class="font-semibold text-warning">· {{ t('adm.inc.mixed', { c: data.mixedCurrencies.join(', ') }) }}</span>
    </p>

    <UiErrorState v-if="error" :error="error" @retry="load" />
    <UiSkeletonList v-else-if="!data" :rows="4" />
    <template v-else>
      <!-- headline numbers -->
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div v-for="k in kpis" :key="k.key" class="card p-4" :class="k.hero && 'col-span-2 lg:col-span-1'">
          <p class="text-xs font-medium text-muted">{{ t(`adm.inc.kpi.${k.key}`) }}</p>
          <p class="mt-1 font-display text-2xl font-bold tabular-nums">{{ k.value }}</p>
          <p v-if="k.d" class="text-xs tabular-nums" :class="k.d.up ? 'text-success' : 'text-danger'">{{ t('adm.an.vsPrev', { d: k.d.text }) }}</p>
          <p class="mt-1 text-[0.6875rem] leading-snug text-muted">{{ k.hint }}</p>
        </div>
      </div>

      <UiEmptyState v-if="!data.current.orders" class="mt-4" :icon="Wallet" :title="t('adm.inc.empty')" :message="t('adm.inc.emptyHint')" />
      <template v-else>
        <div class="mt-4">
          <AdminChartColumns :title="t('adm.inc.chart')" :points="series" :unit="t('adm.inc.bahtUnit')" />
        </div>
        <div class="mt-4 grid gap-3 lg:grid-cols-3">
          <div class="card p-4"><AdminChartBars :title="t('adm.inc.byKind')" :rows="bars(data.current.byKind, kindLabel)" /></div>
          <div class="card p-4">
            <AdminChartBars :title="t('adm.inc.byPlan')" :rows="bars(data.current.byPlan, planLabel)" />
            <p v-if="!data.current.byPlan.length" class="text-sm text-muted">{{ t('adm.inc.noPlanIncome') }}</p>
          </div>
          <div class="card p-4"><AdminChartBars :title="t('adm.inc.byMethod')" :rows="bars(data.current.byMethod, methodLabel)" /></div>
        </div>
      </template>

      <!-- not income yet / who pays now -->
      <div class="mt-4 grid gap-3 lg:grid-cols-3">
        <div class="card p-4 text-sm">
          <p class="flex items-center gap-1.5 font-semibold"><Clock class="size-4 text-muted" />{{ t('adm.inc.pipeline') }}</p>
          <dl class="mt-2 space-y-2">
            <div class="flex justify-between gap-2"><dt class="text-muted">{{ t('adm.inc.slipReview') }}</dt><dd class="tabular-nums">{{ baht(data.pipeline.slipUnderReview.amount) }} · {{ n(data.pipeline.slipUnderReview.orders) }}</dd></div>
            <div class="flex justify-between gap-2"><dt class="text-muted">{{ t('adm.inc.waiting') }}</dt><dd class="tabular-nums">{{ baht(data.pipeline.waitingForTransfer.amount) }} · {{ n(data.pipeline.waitingForTransfer.orders) }}</dd></div>
          </dl>
          <p class="mt-2 text-[0.6875rem] text-muted">{{ t('adm.inc.pipelineHint') }}</p>
          <NuxtLink v-if="admin.can('platform.billing.review') && data.pipeline.slipUnderReview.orders" to="/admin/billing" class="btn-secondary btn-sm mt-3">{{ t('adm.inc.openBilling') }}</NuxtLink>
        </div>
        <div class="card p-4 text-sm">
          <p class="font-semibold">{{ t('adm.inc.checkout') }}</p>
          <p class="mt-1 font-display text-2xl font-bold tabular-nums">{{ pctText(data.checkout.conversion) }}</p>
          <p class="text-xs text-muted">{{ t('adm.inc.checkoutLine', { s: n(data.checkout.started), p: n(data.checkout.paid), e: n(data.checkout.expired), r: n(data.checkout.rejected), o: n(data.checkout.open) }) }}</p>
          <p class="mt-2 text-[0.6875rem] text-muted">{{ t('adm.inc.checkoutHint') }}</p>
        </div>
        <div class="card p-4 text-sm">
          <p class="font-semibold">{{ t('adm.inc.subs') }}</p>
          <p class="mt-1 font-display text-2xl font-bold tabular-nums">{{ n(data.subscriptions.payingAccounts) }}</p>
          <p class="text-xs text-muted">{{ t('adm.inc.subsLine', { n: n(data.subscriptions.active), e: n(data.subscriptions.expiringIn7Days) }) }}</p>
          <ul class="mt-2 space-y-1 text-xs">
            <li v-for="p in data.subscriptions.byPlan" :key="p.plan" class="flex justify-between gap-2"><span>{{ planLabel(p.plan) }}</span><span class="tabular-nums">{{ n(p.active) }}<template v-if="p.expiringIn7Days"> · {{ t('adm.inc.expiringN', { n: p.expiringIn7Days }) }}</template></span></li>
          </ul>
        </div>
      </div>

      <!-- latest payments -->
      <div v-if="data.recent.length" class="card mt-4 overflow-x-auto">
        <p class="p-4 pb-0 text-sm font-semibold">{{ t('adm.inc.recent') }}</p>
        <table class="w-full min-w-[640px] text-sm">
          <thead class="text-left text-xs text-muted"><tr>
            <th v-for="h in ['paidAt', 'reference', 'what', 'amount', 'method']" :key="h" class="p-3 font-semibold">{{ t(`adm.inc.cols.${h}`) }}</th>
          </tr></thead>
          <tbody>
            <tr v-for="o in data.recent" :key="o.reference" class="border-t border-line">
              <td class="p-3 text-xs">{{ when(o.paidAt) }}</td>
              <td class="p-3 font-mono text-xs">{{ o.reference }}</td>
              <td class="p-3">{{ kindLabel(o.kind) }}<template v-if="o.plan"> · {{ planLabel(o.plan) }}</template><template v-if="o.kind === 'credits' && o.credits"> · {{ t('adm.inc.creditsN', { n: n(o.credits) }) }}</template></td>
              <td class="p-3 tabular-nums">
                {{ baht(o.amount) }}
                <span v-if="o.discount" class="ml-1 text-xs text-muted">({{ t('adm.inc.discountOff', { v: baht(o.discount) }) }})</span>
                <span v-if="o.status === 'refunded'" class="ml-1 rounded-full bg-danger/12 px-2 py-0.5 text-xs font-semibold text-danger">{{ t('adm.inc.refunded') }}</span>
              </td>
              <td class="p-3 text-xs">{{ methodLabel(o.verifiedBy ?? 'unknown') }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <details class="card mt-4 p-4 text-sm">
        <summary class="cursor-pointer font-semibold">{{ t('adm.an.definitions') }}</summary>
        <ul class="mt-2 list-disc space-y-1 pl-5 text-muted"><li v-for="(d, i) in tm<string[]>('adm.inc.defs')" :key="i">{{ d }}</li></ul>
      </details>
    </template>
  </div>
</template>
