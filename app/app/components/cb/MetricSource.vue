<script setup lang="ts">
import { Clock, ShieldCheck, UserRound } from '@lucide/vue'
import type { SocialMetrics } from '~/types/discovery'

// Where a number came from and how old it is (spec §7): never shown as verified unless it is.
const props = defineProps<{ m: SocialMetrics }>()
const { t, locale } = useLocale()
const tone = computed(() => (props.m.source === 'USER_REPORTED' ? 'bg-surface-2 text-muted' : 'bg-success/12 text-success'))
</script>

<template>
  <span class="inline-flex flex-wrap items-center gap-1.5 text-xs">
    <span class="chip" :class="tone"><component :is="m.source === 'USER_REPORTED' ? UserRound : ShieldCheck" class="size-3" />{{ t(`cbd.src.${m.source}`) }}</span>
    <span v-if="m.asOf" class="chip" :class="m.fresh ? 'bg-surface-2 text-muted' : 'bg-sun/15 text-amber-700 dark:text-sun'"><Clock class="size-3" />{{ m.fresh ? t('cbd.metric.asOf', { date: formatDate(m.asOf.slice(0, 10), locale) }) : t('cbd.metric.stale', { date: formatDate(m.asOf.slice(0, 10), locale) }) }}</span>
  </span>
</template>
