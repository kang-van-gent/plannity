<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { Link2, Search, Undo2, UserPlus } from '@lucide/vue'
import type { Campaign } from '~/types/campboard'
import type { Invitation } from '~/types/discovery'

// Hiring side: who this campaign invited from Discover Creators, their answers, and withdraw (spec §9).
const props = defineProps<{ campaign: Campaign }>()
const { t, locale } = useLocale()
const d = useDiscovery()
const notify = useNotify()
const items = ref<Invitation[] | null>(null)
const error = ref<ApiError | null>(null)
async function load() {
  error.value = null
  try { items.value = await d.campaignInvitations(props.campaign.id) } catch (e) { error.value = asApiError(e) }
}
onMounted(load)
const busy = ref<string | null>(null)
async function withdraw(i: Invitation) {
  const ok = await notify.confirm({ title: t('cbd.invitations.withdrawTitle'), message: t('cbd.invitations.withdrawBody', { name: i.creator?.displayName ?? '' }), confirmLabel: t('cbd.invitations.withdraw'), tone: 'warning' })
  if (!ok) return
  busy.value = i.id
  try {
    const r = await d.withdraw(i.id)
    items.value = (items.value ?? []).map((x) => (x.id === i.id ? { ...x, ...r, creator: x.creator } : x))
    notify.success(t('cbd.invitations.withdrawn'))
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}
const TONE = { PENDING: 'brand', ACCEPTED: 'success', DECLINED: 'muted', WITHDRAWN: 'muted', EXPIRED: 'muted' } as const
const counts = computed(() => {
  const list = items.value ?? []
  return { sent: list.length, accepted: list.filter((i) => i.status === 'ACCEPTED').length, pending: list.filter((i) => i.status === 'PENDING').length }
})
const publicUrl = computed(() => (import.meta.client ? `${window.location.origin}/c/${props.campaign.id}` : `/c/${props.campaign.id}`))
async function copyLink() {
  try { await navigator.clipboard.writeText(publicUrl.value); notify.success(t('cbd.public.copied')) } catch { notify.info(publicUrl.value) }
}
</script>

<template>
  <div class="space-y-4">
    <section v-if="campaign.publicLink" class="card card-pad flex flex-col gap-3 text-sm sm:flex-row sm:items-center">
      <Link2 class="size-5 shrink-0 text-brand-500" />
      <div class="min-w-0 flex-1"><p class="font-semibold">{{ t('cbd.public.linkTitle') }}</p><p class="truncate text-muted">{{ publicUrl }}</p></div>
      <button type="button" class="btn-secondary btn-sm" @click="copyLink">{{ t('cbd.public.copy') }}</button>
    </section>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-sm text-muted">{{ t('cbd.invitations.summary', counts) }}</p>
      <NuxtLink v-if="campaign.caps.manage" to="/app/creators?from=campaign" class="btn-primary btn-sm"><Search class="size-4" />{{ t('cbd.invitations.find') }}</NuxtLink>
    </div>
    <UiErrorState v-if="error" :error="error" @retry="load" />
    <UiSkeletonList v-else-if="!items" :rows="2" />
    <UiEmptyState v-else-if="!items.length" :icon="UserPlus" :title="t('cbd.invitations.none')" :message="t('cbd.invitations.noneBody')" />
    <ul v-else class="grid gap-3 xl:grid-cols-2">
      <li v-for="(i, n) in items" :key="i.id" v-anim="n" class="card flex items-center gap-3 p-4">
        <UiAvatar :name="i.creator?.displayName ?? '?'" :url="i.creator?.avatarUrl ?? null" :size="40" />
        <div class="min-w-0 flex-1">
          <NuxtLink v-if="i.creator" :to="`/app/creators/${i.creator.id}?from=campaign`" class="block truncate font-semibold hover:underline">{{ i.creator.displayName }}</NuxtLink>
          <p v-else class="truncate font-semibold text-muted">{{ t('cbd.shortlist.gone') }}</p>
          <p class="text-xs text-muted">{{ t('cbd.invitations.sentOn', { date: formatDate(i.createdAt.slice(0, 10), locale) }) }}<template v-if="i.respondedAt"> · {{ formatDate(i.respondedAt.slice(0, 10), locale) }}</template></p>
        </div>
        <CbBadge :tone="TONE[i.status]" :label="t(`cbd.invitations.status.${i.status}`)" small />
        <button v-if="i.status === 'PENDING' && campaign.caps.manage" v-tip="t('cbd.invitations.withdraw')" type="button" class="btn-ghost btn-icon" :aria-label="t('cbd.invitations.withdraw')" :disabled="busy === i.id" @click="withdraw(i)"><Undo2 class="size-4" /></button>
      </li>
    </ul>
  </div>
</template>
