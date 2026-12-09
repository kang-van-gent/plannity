<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Coins, Hourglass, PiggyBank, Users, Wallet } from '@lucide/vue'
import type { HiringOverview } from '~/types/campboard'

// Brand investment & delivery (spec §11.1). Cash and credits are never added together;
// unknown/zero denominators read N/A.
defineProps<{ o: HiringOverview }>()
const { t, locale } = useLocale()
const pct = (v: number | null) => (v === null ? t('cb.common.na') : `${Math.round(v * 100)}%`)
</script>

<template>
  <div class="space-y-4">
    <section>
      <h3 class="section-label">{{ t('cb.report.budget') }}</h3>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <CbMoneyStat :label="t('cb.campaign.money.budget')" :satang="o.money.plannedSatang" :icon="Wallet" tint="#6C4CF5" />
        <CbMoneyStat :label="t('cb.campaign.money.reserved')" :satang="o.money.reservedSatang" :icon="Hourglass" tint="#FFB23F" />
        <CbMoneyStat :label="t('cb.campaign.money.committed')" :satang="o.money.committedSatang" :icon="Users" tint="#62C5F4" />
        <CbMoneyStat :label="t('cb.campaign.money.paid')" :satang="o.money.paidNetSatang" :icon="CheckCircle2" tint="#2FA86A" :hint="`${t('cb.campaign.money.withholding')} ${formatTHB(o.money.withholdingSatang, locale)}`" />
        <CbMoneyStat :label="t('cb.campaign.money.remaining')" :satang="o.money.remainingSatang" :icon="PiggyBank" tint="#FF6FAE" />
        <CbMoneyStat :label="t('cb.report.credits')" :text="t('cb.common.credits', { n: o.creditsConsumed })" :icon="Coins" tint="#FFB23F" :hint="t('cb.report.creditsNote')" />
      </div>
    </section>
    <div class="grid gap-4 xl:grid-cols-2">
      <section class="card card-pad">
        <h3 class="font-display text-lg font-bold">{{ t('cb.report.recruiting') }}</h3>
        <dl class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div><dt class="text-xs text-muted">{{ t('cb.report.applicants') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ o.recruiting.applicants }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('cb.report.offered') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ o.recruiting.offered }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('cb.report.accepted') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ o.recruiting.accepted }}/{{ o.recruiting.slotLimit }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('cb.report.fill') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ pct(o.recruiting.fillRate) }}</dd></div>
        </dl>
      </section>
      <section class="card card-pad">
        <h3 class="font-display text-lg font-bold">{{ t('cb.report.delivery') }}</h3>
        <dl class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div><dt class="text-xs text-muted">{{ t('cb.report.approved') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ o.delivery.deliverablesApproved }}/{{ o.delivery.deliverablesTotal }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('cb.report.overdue') }}</dt><dd class="font-display text-2xl font-bold tabular-nums" :class="o.delivery.overdue > 0 && 'text-danger'">{{ o.delivery.overdue }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('cb.report.completed') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ o.delivery.completed }}/{{ o.delivery.assignments }}</dd></div>
          <div><dt class="text-xs text-muted">{{ t('cb.report.outstanding') }}</dt><dd class="font-display text-xl font-bold tabular-nums">{{ formatTHB(o.delivery.outstandingSatang, locale) }}</dd></div>
        </dl>
        <p v-if="o.delivery.disputes" class="mt-3 flex items-center gap-2 text-sm font-semibold text-danger"><AlertTriangle class="size-4" />{{ t('cb.report.disputes') }}: {{ o.delivery.disputes }}</p>
      </section>
    </div>
    <section class="card card-pad grid gap-4 md:grid-cols-2">
      <div>
        <p class="text-sm font-bold">{{ t('cb.report.costPerAsset') }}</p>
        <p class="font-display text-2xl font-bold tabular-nums">{{ o.costPerAssetSatang === null ? t('cb.common.na') : formatTHB(o.costPerAssetSatang, locale) }}</p>
        <p class="text-xs text-muted">{{ t('cb.report.costPerAssetNote') }}</p>
      </div>
      <div>
        <p class="text-sm font-bold">{{ t('cb.report.performance') }}</p>
        <p class="font-display text-2xl font-bold">{{ t('cb.common.na') }}</p>
        <p class="text-xs text-muted">{{ t('cb.report.performanceNote') }}</p>
      </div>
    </section>
  </div>
</template>
