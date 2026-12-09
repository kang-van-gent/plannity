<script setup lang="ts">
import { BadgeCheck, Coins, LoaderCircle, Rocket, ShieldAlert } from '@lucide/vue'
import type { Campaign, VerificationStatus } from '~/types/campboard'

// Publish = the only paid step: show the exact charge and balance, then charge once (spec §4.1, §9).
const props = defineProps<{ open: boolean; campaign: Campaign }>()
const emit = defineEmits<{ close: []; published: [Campaign] }>()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()
const { refresh: refreshWallet } = useWallet()
const quote = ref<{ feeCredits: number; available: number; payerIsMe: boolean } | null>(null)
const verif = ref<{ status: VerificationStatus; requestedAt: string | null } | null>(null)
const busy = ref(false)
// One key per attempt: a double click or a retry after a timeout replays instead of charging twice.
let idemKey = ''

async function load() {
  quote.value = null; verif.value = null
  idemKey = uid('pub_')
  try {
    const [q, v] = await Promise.all([api.campboard.publishQuote(props.campaign.id), api.campboard.brandVerification(props.campaign.brandId)])
    quote.value = q; verif.value = v
  } catch (e) { notify.fromError(e) }
}
watch(() => props.open, (o) => { if (o) load() })

async function requestVerify() {
  busy.value = true
  try { verif.value = await api.campboard.requestBrandVerification(props.campaign.brandId); notify.success(t('cb.publish.verifyRequested')) } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
async function publish() {
  if (!quote.value) return
  busy.value = true
  try {
    const c = await api.campboard.publish(props.campaign.id, { expectedVersion: props.campaign.version, acknowledgedFeeCredits: quote.value.feeCredits, idempotencyKey: idemKey })
    refreshWallet()
    notify.success(t('cb.publish.done'))
    emit('published', c)
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
const enough = computed(() => !!quote.value && quote.value.available >= quote.value.feeCredits)
</script>

<template>
  <SidePanel :open="open" :title="t('cb.publish.title')" :subtitle="campaign.brief.title" size="sm" @close="emit('close')">
    <div v-if="!quote || !verif" class="skeleton h-48" />
    <div v-else class="space-y-4">
      <!-- brand verification gate -->
      <div v-if="verif.status !== 'VERIFIED'" class="space-y-3 rounded-2xl border border-sun/50 bg-sun/10 p-4">
        <p class="flex items-center gap-2 font-bold"><ShieldAlert class="size-5 text-amber-600" />{{ verif.status === 'PENDING' ? t('cb.publish.verifyPending') : t('cb.publish.verifyFirst') }}</p>
        <p class="text-sm text-muted">{{ t('cb.publish.verifyBody') }}</p>
        <button v-if="verif.status !== 'PENDING' && campaign.caps.payment" type="button" class="btn-primary btn-sm w-full" :disabled="busy" @click="requestVerify"><BadgeCheck class="size-4" />{{ t('cb.publish.requestVerify') }}</button>
        <CbDemoPanel v-if="verif.status === 'PENDING'" compact :target="{ kind: 'brand', id: campaign.brandId }" @done="load" />
      </div>
      <p v-else class="flex items-center gap-2 rounded-2xl bg-success/10 px-4 py-2.5 text-sm font-semibold text-success"><BadgeCheck class="size-4" />{{ t('cb.common.brandVerified') }}</p>

      <p v-if="!quote.payerIsMe" class="rounded-2xl bg-surface-2 px-4 py-3 text-sm">{{ t('cb.publish.notOwner') }}</p>
      <template v-else>
        <p class="text-sm">{{ t('cb.publish.body', { date: formatDate(campaign.brief.dates.applicationClosesAt, locale) }) }}</p>
        <dl class="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface-2 text-sm">
          <div class="flex justify-between px-4 py-3"><dt>{{ t('cb.publish.fee') }}</dt><dd class="font-bold">{{ t('cb.common.credits', { n: quote.feeCredits }) }}</dd></div>
          <div class="flex justify-between px-4 py-3"><dt>{{ t('cb.publish.balance') }}</dt><dd>{{ t('cb.common.credits', { n: quote.available }) }}</dd></div>
          <div class="flex justify-between px-4 py-3"><dt>{{ t('cb.publish.after') }}</dt><dd class="font-bold" :class="!enough && 'text-danger'">{{ t('cb.common.credits', { n: quote.available - quote.feeCredits }) }}</dd></div>
        </dl>
        <p class="text-xs text-muted">{{ t('cb.publish.once') }}</p>
        <NuxtLink v-if="!enough" to="/app/credits" class="btn-secondary w-full"><Coins class="size-4" />{{ t('cb.publish.topUp') }}</NuxtLink>
      </template>
    </div>
    <template #footer="{ close }">
      <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
      <button type="button" class="btn-primary" :disabled="busy || !quote?.payerIsMe || verif?.status !== 'VERIFIED' || !enough" @click="publish">
        <LoaderCircle v-if="busy" class="size-4 animate-spin" /><Rocket v-else class="size-4" />{{ t('cb.publish.confirm', { n: quote?.feeCredits ?? CAMPBOARD_CONFIG.publishCredits }) }}
      </button>
    </template>
  </SidePanel>
</template>
