<script setup lang="ts">
import { ArrowRight, CheckCircle2, FileQuestion, Hourglass } from '@lucide/vue'
import type { OwnerTransfer } from '~/types/growth'

// Destination owner's side of a campaign transfer (growth spec Module D): read what moves and what
// doesn't, then accept or decline. Accepting does not move anything; Plannity executes afterwards.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const g = useGrowth()
const notify = useNotify()
const id = computed(() => String(route.params.id))
const q = useQuery(() => g.transfer(id.value), { watch: [id] })
const tr = computed<OwnerTransfer | null>(() => q.data.value ?? null)
const missing = computed(() => q.error.value?.status === 404 || q.error.value?.code === 'NOT_FOUND')
useSeoMeta({ title: () => t('cbg.transfer.title') })
const fmt = (d: string | null | undefined) => (d ? formatDate(d, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const terms = ref(false)
const busy = ref(false)
const termsError = ref(false)
const ITEMS = ['same', 'yours', 'access', 'money', 'notify'] as const
const STATUS_TONE: Record<string, string> = {
  PROPOSED: 'bg-warning/10 text-warning', ACCEPTED: 'bg-sky/10 text-sky', COMPLETED: 'bg-success/10 text-success',
  DECLINED: 'bg-surface-2 text-muted', EXPIRED: 'bg-surface-2 text-muted', CANCELLED: 'bg-surface-2 text-muted', FAILED: 'bg-danger/10 text-danger',
}

async function answer(action: 'accept' | 'decline') {
  if (!tr.value) return
  if (action === 'accept' && !terms.value) { termsError.value = true; return }
  if (action === 'decline' && !(await notify.confirm({ title: t('cbg.transfer.declineConfirm'), message: t('cbg.transfer.declineBody'), tone: 'warning', confirmLabel: t('cbg.transfer.decline') }))) return
  busy.value = true
  try {
    q.data.value = await g.answerTransfer(id.value, { action, campaignVersion: tr.value.campaignVersion, acceptTerms: action === 'accept' ? true : undefined })
    notify.success(action === 'accept' ? t('cbg.transfer.accepted') : t('cbg.transfer.declined'))
  } catch (e) { notify.fromError(e); q.refresh({ silent: true }) } finally { busy.value = false }
}
</script>

<template>
  <div class="mx-auto max-w-3xl">
    <UiEmptyState v-if="missing" :icon="FileQuestion" :title="t('cbg.transfer.notFound')" :message="t('cbg.transfer.notFoundBody')" />
    <UiErrorState v-else-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!tr" :rows="3" />
    <template v-else>
      <UiPageHeader :title="t('cbg.transfer.title')" />
      <section class="card card-pad space-y-5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <p class="font-display text-xl font-bold leading-snug">{{ t('cbg.transfer.lead', { title: tr.campaign?.title ?? '—', brand: tr.destinationBrandName }) }}</p>
          <span class="chip text-xs" :class="STATUS_TONE[tr.status]">{{ t(`cbg.transfer.status.${tr.status}`) }}</span>
        </div>
        <p v-if="tr.status === 'PROPOSED'" class="flex items-center gap-1.5 text-sm text-muted"><Hourglass class="size-4" />{{ t('cbg.transfer.expires', { date: fmt(tr.expiresAt) }) }}</p>

        <dl class="grid gap-3 sm:grid-cols-2">
          <div class="rounded-2xl bg-surface-2 p-3"><dt class="text-xs text-muted">{{ t('cbg.transfer.from') }}</dt><dd class="font-semibold">{{ tr.sourceBrandName }}</dd></div>
          <div class="rounded-2xl bg-surface-2 p-3"><dt class="text-xs text-muted">{{ t('cbg.transfer.to') }}</dt><dd class="font-semibold">{{ tr.destinationBrandName }}</dd></div>
          <div class="rounded-2xl bg-surface-2 p-3"><dt class="text-xs text-muted">{{ t('cbg.transfer.hiringParty') }}</dt><dd class="font-semibold">{{ tr.hiringParty ?? '—' }}</dd></div>
          <div class="rounded-2xl bg-surface-2 p-3"><dt class="text-xs text-muted">{{ t('cbg.transfer.payer') }}</dt><dd class="font-semibold">{{ tr.payer ? t(`cbg.payerShort.${tr.payer}`) : '—' }}</dd></div>
          <div v-if="tr.applicantCounts" class="rounded-2xl bg-surface-2 p-3 sm:col-span-2">
            <dt class="text-xs text-muted">{{ t('cbg.transfer.applicants') }}</dt>
            <dd class="font-semibold">{{ t('cbg.transfer.counts', { total: tr.applicantCounts.total, applied: tr.applicantCounts.applied, shortlisted: tr.applicantCounts.shortlisted, rejected: tr.applicantCounts.rejected }) }}</dd>
          </div>
        </dl>

        <div>
          <h2 class="mb-2 text-sm font-bold">{{ t('cbg.transfer.what') }}</h2>
          <ul class="space-y-1.5 text-sm">
            <li v-for="k in ITEMS" :key="k" class="flex gap-2"><CheckCircle2 class="mt-0.5 size-4 shrink-0 text-success" />{{ t(`cbg.transfer.items.${k}`) }}</li>
          </ul>
        </div>

        <p v-if="tr.stale && tr.status === 'PROPOSED'" class="rounded-xl bg-warning/10 px-4 py-3 text-sm text-warning">{{ t('cbg.transfer.stale') }}</p>

        <template v-if="tr.status === 'PROPOSED' && !tr.stale">
          <label class="flex items-start gap-3 rounded-2xl border border-line p-3 text-sm" :class="termsError && !terms && 'border-danger'">
            <input v-model="terms" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cbg.transfer.acceptTerms') }}</span>
          </label>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn-primary" :disabled="busy" @click="answer('accept')">{{ t('cbg.transfer.accept') }}</button>
            <button type="button" class="btn-ghost text-danger" :disabled="busy" @click="answer('decline')">{{ t('cbg.transfer.decline') }}</button>
          </div>
        </template>
        <p v-else-if="tr.status === 'ACCEPTED'" class="text-sm text-muted">{{ t('cbg.transfer.accepted') }}</p>
        <NuxtLink v-if="tr.status === 'COMPLETED' && tr.campaign" :to="`/app/campaigns/${tr.campaign.id}`" class="btn-primary w-fit">{{ t('cbg.transfer.open') }}<ArrowRight class="size-4" /></NuxtLink>
      </section>
    </template>
  </div>
</template>
