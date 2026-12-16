<script setup lang="ts">
import { Send } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { Application, Campaign } from '~/types/campboard'

// Send an offer: an immutable snapshot of the current brief + exact pay, holding a slot until answered.
const props = defineProps<{ open: boolean; campaign: Campaign; application: Application | null }>()
const emit = defineEmits<{ close: []; sent: [] }>()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()
const gross = ref<number | null>(0)
const withholding = ref<number | null>(0)
const hours = ref<number>(CAMPBOARD_CONFIG.offerTtlHours)
const message = ref('')
const busy = ref(false)
const errors = ref<Record<string, string>>({})
watch(() => props.open, (o) => {
  if (!o) return
  gross.value = props.campaign.brief.cashPerCreatorSatang
  withholding.value = 0
  hours.value = CAMPBOARD_CONFIG.offerTtlHours
  message.value = ''
  errors.value = {}
})
const net = computed(() => (gross.value ?? 0) - (withholding.value ?? 0))
const openSlots = computed(() => props.campaign.slotLimit - props.campaign.slots.committed - props.campaign.slots.reserved)
const hourOpts = computed(() => [24, 48, 72, 168].map((h) => ({ value: h, label: t('cb.common.hours', { n: h }) })))
async function send() {
  if (!props.application) return
  busy.value = true
  errors.value = {}
  try {
    await api.campboard.sendOffer(props.application.id, { grossSatang: gross.value ?? 0, withholdingSatang: withholding.value ?? 0, expiresInHours: hours.value, message: message.value, version: props.application.version })
    notify.success(t('cb.offer.sent'))
    emit('sent')
  } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <SidePanel :open="open" :title="t('cb.offer.sendTitle', { name: application?.creator.displayName ?? '' })" :subtitle="campaign.brief.title" size="sm" @close="emit('close')">
    <div class="space-y-4">
      <p class="rounded-2xl bg-surface-2 px-4 py-3 text-sm">{{ t('cb.offer.sendBody') }}<br><span class="text-muted">{{ campaign.caps.finance ? t('cb.offer.remainingBudget', { amount: formatTHB(campaign.money.remainingSatang, locale), n: openSlots }) : '' }}</span></p>
      <CbField :label="t('cb.offer.gross')" for="of-gross" :error="errors.gross" :hint="campaign.brief.cashMaxPerCreatorSatang ? t('cb.offer.advertised', { range: formatCashRange(campaign.brief.cashPerCreatorSatang, campaign.brief.cashMaxPerCreatorSatang, locale) }) : undefined"><CbMoneyInput id="of-gross" v-model="gross" :invalid="!!errors.gross" /></CbField>
      <CbField :label="t('cb.offer.withholding')" for="of-wh" :error="errors.withholding" :hint="t('cb.offer.withholdingHint')"><CbMoneyInput id="of-wh" v-model="withholding" :invalid="!!errors.withholding" /></CbField>
      <div class="flex items-center justify-between rounded-2xl bg-brand-500/5 px-4 py-3"><span class="text-sm font-semibold">{{ t('cb.offer.net') }}</span><b class="font-display text-xl tabular-nums">{{ formatTHB(Math.max(0, net), locale) }}</b></div>
      <CbField :label="t('cb.offer.expiresIn')" for="of-exp" :error="errors.expires"><UiSelect id="of-exp" v-model="hours" :options="hourOpts" /></CbField>
      <CbField :label="t('cb.offer.message')" for="of-msg" optional :error="errors.message"><textarea id="of-msg" v-model="message" class="input" rows="3" maxlength="1000" /></CbField>
    </div>
    <template #footer="{ close }">
      <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
      <button type="button" class="btn-primary" :disabled="busy" @click="send"><Send class="size-4" />{{ t('cb.offer.send') }}</button>
    </template>
  </SidePanel>
</template>
