<script setup lang="ts">
import { Activity, AlertTriangle, ClipboardList, CreditCard, Inbox, Scale } from '@lucide/vue'
import type { CaseType, Overview } from '~/types/admin'

// Counts come from live data on the server (no fabricated numbers); sections follow the staff role.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.overview.title') })
const admin = useAdmin()
const q = useQuery(() => admin.call<Overview>('overview'))
const o = computed(() => q.data.value)
const totalReviews = computed(() => Object.values(o.value?.reviews?.open ?? {}).reduce((a, b) => a + (b ?? 0), 0))
const byType = computed(() => Object.entries(o.value?.reviews?.open ?? {}).filter(([, n]) => (n ?? 0) > 0) as [CaseType, number][])
const eventsOk = computed(() => !o.value?.events || (!o.value.events.quarantined && !o.value.events.pendingOverTenMinutes && !o.value.events.failedReceipts))
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.overview.title')" :subtitle="t('adm.overview.subtitle')">
      <button type="button" class="btn-secondary" @click="q.refresh()">{{ t('adm.shell.refresh') }}</button>
    </UiPageHeader>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!o" grid :rows="4" />
    <template v-else>
      <div class="grid w-full grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <NuxtLink v-if="o.reviews" v-anim to="/admin/reviews"><UiStatCard :label="t('adm.overview.pendingReviews')" :value="totalReviews" :icon="ClipboardList" tint="#6C4CF5" :hint="o.reviews.oldestOpenHours ? t('adm.overview.oldest', { n: o.reviews.oldestOpenHours }) : undefined" /></NuxtLink>
        <NuxtLink v-if="o.feedback" v-anim to="/admin/feedback"><UiStatCard :label="t('adm.overview.newFeedback')" :value="o.feedback.new" :icon="Inbox" tint="#62C5F4" :hint="`${t('adm.overview.openTickets')} ${o.feedback.open}`" /></NuxtLink>
        <NuxtLink v-if="o.disputes" v-anim to="/admin/campboard?type=DISPUTE"><UiStatCard :label="t('adm.overview.disputes')" :value="o.disputes.open" :icon="Scale" tint="#FF6FAE" /></NuxtLink>
        <NuxtLink v-if="o.billing" v-anim to="/admin/billing"><UiStatCard :label="t('adm.overview.billing')" :value="o.billing.awaitingReview" :icon="CreditCard" tint="#FFB23F" /></NuxtLink>
      </div>

      <div class="mt-5 grid w-full gap-4 lg:grid-cols-2">
        <section v-if="o.reviews" v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.overview.pendingReviews') }}</h2>
          <p v-if="!byType.length" class="mt-2 text-sm text-muted">{{ t('adm.overview.nothing') }}</p>
          <ul v-else class="mt-3 grid gap-2">
            <li v-for="[type, n] in byType" :key="type" v-anim="{ from: 'left' }">
              <NuxtLink :to="`/admin/reviews?type=${type}`" class="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm font-semibold hover:bg-brand-500/10">
                {{ t(`adm.caseType.${type}`) }}<span class="tabular-nums">{{ n }}</span>
              </NuxtLink>
            </li>
          </ul>
        </section>
        <section v-if="o.events" v-anim class="card w-full p-5">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><component :is="eventsOk ? Activity : AlertTriangle" class="size-5" :class="eventsOk ? 'text-success' : 'text-warning'" />{{ t('adm.overview.events') }}</h2>
          <dl class="mt-3 grid grid-cols-2 gap-2 text-sm">
            <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{{ t('adm.overview.pending') }}</dt><dd class="font-semibold tabular-nums">{{ o.events.pending }}</dd></div>
            <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{{ t('adm.overview.stuck') }}</dt><dd class="font-semibold tabular-nums">{{ o.events.pendingOverTenMinutes }}</dd></div>
            <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{{ t('adm.overview.quarantined') }}</dt><dd class="font-semibold tabular-nums">{{ o.events.quarantined }}</dd></div>
            <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{{ t('adm.overview.failed') }}</dt><dd class="font-semibold tabular-nums">{{ o.events.failedReceipts }}</dd></div>
          </dl>
        </section>
        <section v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.overview.modules') }}</h2>
          <ul class="mt-3 flex flex-wrap gap-2">
            <li v-for="m in o.modules" :key="m.key" v-anim="{ from: 'pop' }" class="chip" :class="m.available ? 'bg-success/12 text-success' : 'bg-slate-500/10 text-muted'">{{ t(`adm.nav.${m.key}`) }} · {{ m.available ? t('adm.overview.available') : t('adm.overview.off') }}</li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>
