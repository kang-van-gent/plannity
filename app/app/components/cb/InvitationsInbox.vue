<script setup lang="ts">
import { ChevronRight, MailOpen } from '@lucide/vue'
import type { Invitation } from '~/types/discovery'

// Creator: brands that invited me to apply (pending first). Renders nothing when there are none
// or invitations are switched off, so it can sit on the creator home without empty boxes.
const props = defineProps<{ showAnswered?: boolean }>()
const { t, locale } = useLocale()
const d = useDiscovery()
const items = ref<Invitation[]>([])
onMounted(async () => {
  if (!d.invitationsOn.value) return
  try { items.value = await d.myInvitations() } catch { /* optional section */ }
})
const shown = computed(() => items.value.filter((i) => i.status === 'PENDING' || props.showAnswered).slice(0, 6))
const pending = computed(() => items.value.filter((i) => i.status === 'PENDING').length)
const TONE = { PENDING: 'brand', ACCEPTED: 'success', DECLINED: 'muted', WITHDRAWN: 'muted', EXPIRED: 'muted' } as const
</script>

<template>
  <section v-if="shown.length" class="card overflow-hidden">
    <h2 class="flex items-center gap-2 px-5 pt-5 font-display text-lg font-bold"><MailOpen class="size-5 text-brand-500" />{{ t('cbd.invitations.title') }}<span v-if="pending" class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ pending }}</span></h2>
    <ul class="mt-2 divide-y divide-line">
      <li v-for="i in shown" :key="i.id">
        <NuxtLink :to="`/app/campboard/${i.campaignId}?invite=${i.id}`" class="flex min-h-[4.5rem] items-center gap-3 px-5 py-3 transition hover:bg-surface-2/60">
          <UiBrandDot :name="i.campaign?.brandName ?? ''" :color="i.campaign?.brandColor ?? '#6C4CF5'" :logo="i.campaign?.brandLogoUrl ?? null" :size="40" />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-semibold">{{ i.campaign?.title ?? '—' }}</span>
            <span class="block truncate text-sm text-muted">{{ i.campaign?.brandName }}<template v-if="i.status === 'PENDING' && i.expiresAt"> · {{ t('cbd.invitations.expires', { date: formatDate(i.expiresAt.slice(0, 10), locale, { day: 'numeric', month: 'short' }) }) }}</template></span>
          </span>
          <CbBadge :tone="TONE[i.status]" :label="t(`cbd.invitations.status.${i.status}`)" small />
          <ChevronRight class="size-5 shrink-0 text-muted" />
        </NuxtLink>
      </li>
    </ul>
  </section>
</template>
