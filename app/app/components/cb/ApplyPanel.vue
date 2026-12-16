<script setup lang="ts">
import { Send } from '@lucide/vue'
import type { CreatorProfile, Eligibility, MarketCampaign } from '~/types/campboard'
import { isApiError } from '~/services/api/contract'

// Apply: pick verified accounts, optional pitch, acknowledge the exact brief revision and fee.
// With `invitationId` the same form answers a brand's invitation: accepting it IS this application (spec §9).
const props = defineProps<{ open: boolean; campaign: MarketCampaign; eligibility: Eligibility; profile: CreatorProfile | null; invitationId?: string | null }>()
const emit = defineEmits<{ close: []; applied: [] }>()
const { t, locale } = useLocale()
const api = useApi()
const discovery = useDiscovery()
const notify = useNotify()
const pitch = ref('')
const picked = ref<string[]>([])
const ack = ref(false)
const busy = ref(false)
const errors = ref<Record<string, string>>({})
const usable = computed(() => (props.profile?.socials ?? []).filter((s) => props.eligibility.usableSocialIds.includes(s.id)))
watch(() => props.open, (o) => { if (o) { picked.value = [...props.eligibility.usableSocialIds]; ack.value = false; errors.value = {} } })
function toggle(id: string) { picked.value = picked.value.includes(id) ? picked.value.filter((x) => x !== id) : [...picked.value, id] }
async function submit() {
  busy.value = true
  errors.value = {}
  try {
    const input = { briefRevision: props.campaign.briefRevision, selectedSocialIds: picked.value, pitch: pitch.value, acknowledgedFeeCredits: props.eligibility.feeCredits }
    if (props.invitationId) await discovery.accept(props.invitationId, input)
    else await api.campboard.apply(props.campaign.id, input)
    notify.success(t('cb.listing.applied'), t('cb.listing.appliedBody'))
    emit('applied')
  } catch (e) {
    if (isApiError(e)) errors.value = e.fieldErrors
    notify.fromError(e)
  } finally { busy.value = false }
}
</script>

<template>
  <SidePanel :open="open" :title="t('cb.listing.applyTitle')" :subtitle="campaign.title" @close="emit('close')">
    <div class="space-y-4">
      <div v-if="usable.length">
        <p class="label">{{ t('cb.listing.selectAccounts') }}</p>
        <div class="grid gap-2">
          <label v-for="s in usable" :key="s.id" class="flex cursor-pointer items-center gap-3 rounded-2xl border border-line p-3 has-[:checked]:border-brand-400 has-[:checked]:bg-brand-500/5">
            <input type="checkbox" class="size-4 accent-brand-500" :checked="picked.includes(s.id)" @change="toggle(s.id)">
            <CbPlatform :platform="s.platform" /><span class="font-semibold">@{{ s.handle }}</span>
            <span class="ml-auto text-xs text-muted">{{ s.followers !== null ? t('cb.common.followersReported', { n: compactNumber(s.followers, locale) }) : '' }}</span>
          </label>
        </div>
        <p v-if="errors.socials" class="field-error">{{ t(`cb.fieldErrors.${errors.socials}`) }}</p>
      </div>
      <CbField :label="t('cb.listing.pitch')" for="ap-pitch" :hint="t('cb.listing.pitchHint')" :error="errors.pitch" optional>
        <textarea id="ap-pitch" v-model="pitch" class="input" rows="4" maxlength="1500" />
      </CbField>
      <div class="flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3 text-sm">
        <span class="text-muted">{{ t('cb.listing.fee') }}</span>
        <b>{{ eligibility.feeCredits ? t('cb.common.credits', { n: eligibility.feeCredits }) : t('cb.listing.feeFree') }}</b>
      </div>
      <label class="flex cursor-pointer items-start gap-3 text-sm">
        <input v-model="ack" type="checkbox" class="mt-0.5 size-4 accent-brand-500">
        <span>{{ t('cb.listing.ack', { n: campaign.briefRevision }) }}</span>
      </label>
    </div>
    <template #footer="{ close }">
      <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
      <button type="button" class="btn-primary" :disabled="!ack || busy" @click="submit"><Send class="size-4" />{{ busy ? t('common.saving') : t('cb.listing.submit') }}</button>
    </template>
  </SidePanel>
</template>
