<script setup lang="ts">
import { ArrowRight, Tickets } from '@lucide/vue'

// Dashboard summary (spec §3): small cards next to the existing dashboard, not a replacement.
const { t, locale } = useLocale()
const api = useApi()
const cb = useCampboard()
const q = useQuery(() => api.campboard.summary(), { immediate: cb.enabled.value })
watch(() => cb.view.value, () => q.refresh({ silent: true }))
const s = computed(() => q.data.value)
const view = computed(() => (cb.view.value === 'creator' && s.value?.creator ? 'creator' : s.value?.hiring ? 'hiring' : s.value?.creator ? 'creator' : null))
</script>

<template>
  <section v-if="cb.enabled.value && s" v-anim class="card card-pad">
    <div class="flex items-center justify-between gap-2">
      <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Tickets class="size-5 text-brand-500" />{{ t('cb.dash.title') }}<span v-if="view" class="text-sm font-medium text-muted">· {{ t(`cb.dash.${view}`) }}</span></h2>
      <NuxtLink :to="view ? '/app/campaigns' : '/app/campboard'" class="btn-ghost btn-sm">{{ view ? t('cb.dash.open') : t('cb.dash.browse') }}<ArrowRight class="size-3.5" /></NuxtLink>
    </div>
    <dl v-if="view === 'hiring' && s.hiring" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div v-for="k in (['recruiting', 'applicants', 'toReview', 'awaitingPayment'] as const)" :key="k" class="rounded-2xl bg-surface-2 px-3 py-2.5">
        <dt class="text-xs text-muted">{{ t(`cb.dash.${k}`) }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ s.hiring[k] }}</dd>
      </div>
    </dl>
    <dl v-else-if="view === 'creator' && s.creator" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div class="rounded-2xl bg-surface-2 px-3 py-2.5"><dt class="text-xs text-muted">{{ t('cb.dash.applied') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ s.creator.applied }}</dd></div>
      <div class="rounded-2xl bg-surface-2 px-3 py-2.5"><dt class="text-xs text-muted">{{ t('cb.dash.offers') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ s.creator.offers }}</dd></div>
      <div class="rounded-2xl bg-surface-2 px-3 py-2.5"><dt class="text-xs text-muted">{{ t('cb.dash.active') }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ s.creator.active }}</dd></div>
      <div class="rounded-2xl bg-surface-2 px-3 py-2.5"><dt class="text-xs text-muted">{{ t('cb.dash.awaitingMoney') }}</dt><dd class="font-display text-xl font-bold tabular-nums">{{ formatTHB(s.creator.awaitingSatang, locale) }}</dd></div>
    </dl>
    <p v-else class="mt-2 text-sm text-muted">{{ t('cb.board.subtitle') }}</p>
  </section>
</template>
