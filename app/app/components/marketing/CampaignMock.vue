<script setup lang="ts">
import { Check, Clock, Gift, Users, Wallet } from '@lucide/vue'

// Hero visual (spec §4.1): a faithful HTML mock-up of a campaign — brief, applicants and one
// creator's workflow. Everything is sample data and the frame is labelled as a sample screen.
// framed: inside a frame that already carries the sample label, so the card's own label is hidden.
// data-load hooks build the mock-up up on page load inside a [data-load-stage] (useScrollScenes).
withDefaults(defineProps<{ framed?: boolean }>(), { framed: false })
const { t, tm } = useLocale()
const creators = computed(() => tm<string[]>('mk.home.mock.creators'))
const niches = computed(() => tm<string[]>('mk.home.mock.niches'))
const steps = computed(() => tm<string[]>('mk.home.mock.steps'))
const tones = ['from-pink to-sun', 'from-brand-500 to-sky', 'from-lime to-sky']
const states = ['accept', 'shortlist', 'shortlist'] as const
</script>

<template>
  <figure class="relative" :aria-label="`${t('mk.demo')}: ${t('mk.home.mock.campaign')}`">
    <div class="relative grid gap-3 sm:grid-cols-[1.1fr_1fr] sm:gap-4">
      <!-- Brief -->
      <div data-load="card" class="card relative p-4 sm:p-5">
        <span v-if="!framed" class="absolute -top-3 left-4 rounded-full bg-sun px-2.5 py-0.5 text-[0.6875rem] font-bold text-ink shadow-soft">{{ t('mk.demo') }}</span>
        <div class="flex items-center gap-2">
          <span class="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-pink font-display text-sm font-bold text-white" aria-hidden="true">P</span>
          <div class="min-w-0">
            <p class="truncate text-xs text-muted">{{ t('mk.home.mock.brand') }}</p>
            <p class="truncate font-display font-bold leading-tight">{{ t('mk.home.mock.campaign') }}</p>
          </div>
          <span class="chip ml-auto shrink-0 bg-success/15 text-success">{{ t('mk.home.mock.recruiting') }}</span>
        </div>
        <ul class="mt-4 space-y-2 text-sm">
          <li class="flex items-center gap-2"><Check class="size-4 shrink-0 text-brand-500" />{{ t('mk.home.mock.deliverable') }}</li>
          <li class="flex items-center gap-2"><Gift class="size-4 shrink-0 text-pink" />{{ t('mk.home.mock.comp') }}</li>
          <li class="flex items-center gap-2"><Clock class="size-4 shrink-0 text-sky" />{{ t('mk.home.mock.deadline') }}</li>
        </ul>
        <div class="mt-4 flex flex-wrap gap-1.5">
          <UiPlatformBadge platform="tiktok" with-label /><UiPlatformBadge platform="instagram" with-label />
        </div>
      </div>

      <!-- Applicants -->
      <div data-load="card" class="card p-4 sm:p-5">
        <p class="flex items-center gap-2 text-sm font-bold"><Users class="size-4 text-brand-500" />{{ t('mk.home.mock.applicants') }}</p>
        <ul class="mt-3 space-y-2">
          <li v-for="(c, i) in creators" :key="c" data-load="row" class="flex items-center gap-2.5 rounded-2xl bg-surface-2 p-2">
            <span class="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br text-xs font-bold text-white" :class="tones[i % 3]" aria-hidden="true">{{ c.slice(-1) }}</span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-semibold">{{ c }}</span>
              <span class="block truncate text-xs text-muted">{{ niches[i] }}</span>
            </span>
            <span :data-load="states[i] === 'accept' ? 'pop' : undefined" class="chip shrink-0" :class="states[i] === 'accept' ? 'bg-brand-500 text-white' : 'bg-surface text-muted'">{{ t(`mk.home.mock.${states[i]}`) }}</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- One creator's workflow -->
    <div data-load="card" class="card relative mt-3 p-4 sm:mx-6 sm:-mt-2 sm:p-5">
      <p class="flex items-center gap-2 text-sm font-bold"><Wallet class="size-4 text-sun" />{{ t('mk.home.mock.workflow') }}: {{ creators[0] }}</p>
      <ol class="mt-3 grid grid-cols-4 gap-1.5">
        <li v-for="(s, i) in steps" :key="s" class="min-w-0">
          <span data-load="bar" class="block h-1.5 origin-left rounded-full" :class="i < 3 ? 'bg-brand-500' : 'bg-line'" />
          <span class="mt-1.5 block truncate text-[0.6875rem] font-semibold sm:text-xs" :class="i < 3 ? 'text-fg' : 'text-muted'">{{ s }}</span>
        </li>
      </ol>
    </div>
    <figcaption class="sr-only">{{ t('mk.demoNote') }}</figcaption>
  </figure>
</template>
