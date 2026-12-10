<script setup lang="ts">
import { Check, Info, Users } from '@lucide/vue'

/**
 * CampBoard campaign fee (spec §4.10 / §5.1) — the LIVE fee reported by the server, never the
 * capacity-tier proposal. The proposal stays unpublished until it is approved and the billing /
 * capacity service supports it. With no fee reported, the card says the fee is shown in-app.
 */
withDefaults(defineProps<{ detailed?: boolean }>(), { detailed: false })
const { t, tm } = useLocale()
const mk = useMarketing()
const fee = mk.publishFee
</script>

<template>
  <div class="card relative overflow-hidden p-6 sm:p-8">
    <span class="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-brand-500/10" aria-hidden="true" />
    <h3 class="font-display text-2xl font-bold"><MarketingPhrases :text="t('mk.pricing.campaign.title')" /></h3>
    <template v-if="fee">
      <p class="mt-4 flex flex-wrap items-baseline gap-x-2">
        <span class="font-display text-5xl font-bold tabular-nums">{{ fee.free ? t('mk.pricing.creator.price') : fee.credits }}</span>
        <span v-if="!fee.free" class="font-display text-xl font-bold">{{ t('credits.unit') }}</span>
        <span class="text-sm text-muted">{{ t('mk.pricing.campaign.perCampaign') }}</span>
      </p>
      <p v-if="!fee.free && fee.baht" class="mt-1 text-sm text-muted">{{ t('mk.fee.approx', { baht: fee.baht }) }}</p>
    </template>
    <p v-else class="mt-4 text-muted">{{ t('mk.pricing.campaign.unknown') }}</p>

    <ul class="mt-5 space-y-2 text-sm">
      <li class="flex items-start gap-2 font-semibold"><Check class="mt-0.5 size-4 shrink-0 text-success" />{{ t('mk.fee.draftFree') }}</li>
      <li v-if="mk.applyFree.value" class="flex items-start gap-2 font-semibold"><Check class="mt-0.5 size-4 shrink-0 text-success" />{{ t('mk.fee.applyFree') }}</li>
      <li class="flex items-start gap-2 font-semibold"><Check class="mt-0.5 size-4 shrink-0 text-success" />{{ t('mk.fee.noSub') }}</li>
      <template v-if="detailed">
        <li v-for="x in tm<string[]>('mk.pricing.campaign.includes')" :key="x" class="flex items-start gap-2"><Check class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ x }}</li>
        <li v-if="mk.fees.value" class="flex items-start gap-2"><Users class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('mk.fee.upTo', { n: mk.fees.value.maxSlots }) }}</li>
      </template>
    </ul>
    <p class="mt-5 flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-xs text-muted">
      <Info class="mt-0.5 size-3.5 shrink-0" /><span>{{ t('mk.fee.separate') }}<template v-if="fee && !fee.free"> {{ t('mk.fee.confirm') }}</template><template v-if="detailed"> {{ t('mk.pricing.campaign.buyCredits') }}</template></span>
    </p>
  </div>
</template>
