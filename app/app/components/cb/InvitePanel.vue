<script setup lang="ts">
import { Send } from '@lucide/vue'
import type { Campaign } from '~/types/campboard'
import type { DirectoryCreator } from '~/types/discovery'

// Invite one listed creator to apply to an open campaign (spec §9). An invitation is a request to
// apply, never a hire: the creator still sees the full brief and applies through the normal flow.
const props = defineProps<{ open: boolean; creator: DirectoryCreator; brandId: string | null }>()
const emit = defineEmits<{ close: []; sent: [campaignId: string] }>()
const { t, locale } = useLocale()
const api = useApi()
const d = useDiscovery()
const notify = useNotify()

const campaigns = ref<Campaign[]>([])
const loading = ref(false)
const campaignId = ref('')
const message = ref('')
const busy = ref(false)
const error = ref<string | null>(null)
const today = todayISO()
const isOpen = (c: Campaign) => (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE') && c.recruitmentState === 'OPEN' && c.brief.dates.applicationClosesAt >= today && c.caps.manage

watch(() => props.open, async (o) => {
  if (!o) return
  error.value = null
  message.value = ''
  loading.value = true
  try {
    campaigns.value = (await api.campboard.campaigns(props.brandId)).filter(isOpen)
    const pending = new Set((props.creator.pendingInvitations ?? []).map((p) => p.campaignId))
    campaignId.value = campaigns.value.find((c) => !pending.has(c.id))?.id ?? ''
  } catch (e) { notify.fromError(e) } finally { loading.value = false }
}, { immediate: true })

const pendingIds = computed(() => new Set((props.creator.pendingInvitations ?? []).map((p) => p.campaignId)))
const options = computed(() => campaigns.value.map((c) => ({ value: c.id, label: `${c.brief.title}${pendingIds.value.has(c.id) ? ` · ${t('cbd.invite.alreadyInvited')}` : ''}` })))
const selected = computed(() => campaigns.value.find((c) => c.id === campaignId.value) ?? null)

async function send(close: () => void) {
  if (!campaignId.value) return
  busy.value = true
  error.value = null
  try {
    const r = await d.invite(campaignId.value, props.creator.id, message.value.trim())
    notify.success(r.duplicate ? t('cbd.invite.duplicate') : t('cbd.invite.sent', { name: props.creator.displayName }))
    emit('sent', campaignId.value)
    close()
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <SidePanel :open="open" size="md" :title="t('cbd.invite.title', { name: creator.displayName })" :subtitle="t('cbd.invite.subtitle')" @close="emit('close')">
    <div v-if="loading" class="skeleton h-40" />
    <UiEmptyState v-else-if="!campaigns.length" :title="t('cbd.invite.noOpen')" :message="t('cbd.invite.noOpenBody')">
      <NuxtLink to="/app/campaigns/new" class="btn-secondary">{{ t('cbd.invite.create') }}</NuxtLink>
    </UiEmptyState>
    <form v-else class="space-y-4" novalidate @submit.prevent>
      <CbField :label="t('cbd.invite.campaign')" for="inv-c"><UiSelect id="inv-c" v-model="campaignId" :options="options" /></CbField>
      <div v-if="selected" class="rounded-2xl bg-surface-2 p-3 text-sm">
        <p class="font-semibold">{{ selected.brief.title }}</p>
        <p class="text-muted">{{ hasCash(selected.brief) ? formatCashRange(selected.brief.cashPerCreatorSatang, selected.brief.cashMaxPerCreatorSatang, locale) : t('cb.common.noCash') }} · {{ t('cb.common.closes', { date: formatDate(selected.brief.dates.applicationClosesAt, locale) }) }}</p>
      </div>
      <p v-if="selected && pendingIds.has(selected.id)" class="rounded-2xl bg-sun/10 p-3 text-sm">{{ t('cbd.invite.alreadyInvitedBody') }}</p>
      <CbField :label="t('cbd.invite.message')" for="inv-m" :hint="`${message.length}/500`" :error="error" optional>
        <textarea id="inv-m" v-model="message" class="input" rows="5" maxlength="500" :placeholder="t('cbd.invite.messageHint')" />
      </CbField>
      <p class="text-xs text-muted">{{ t('cbd.invite.note') }}</p>
    </form>
    <template #footer="{ close }">
      <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
      <button v-if="campaigns.length" type="button" class="btn-primary min-h-11" :disabled="busy || !campaignId || (selected ? pendingIds.has(selected.id) : true)" @click="send(close)"><Send class="size-4" />{{ t('cbd.invite.send') }}</button>
    </template>
  </SidePanel>
</template>
