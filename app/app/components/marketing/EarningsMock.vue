<script setup lang="ts">
import { Briefcase, CircleCheck, Hourglass, Link2 } from '@lucide/vue'

// Creator Workspace visual (spec §4.7): sample earnings, explicitly labelled — not a promise.
const { t, locale } = useLocale()
const money = (baht: number) => formatTHB(baht * 100, locale.value)
const bars = [38, 55, 42, 70, 61, 84]
</script>

<template>
  <figure class="card relative p-4 sm:p-6">
    <span class="absolute -top-3 left-5 rounded-full bg-sun px-2.5 py-0.5 text-[0.6875rem] font-bold text-ink shadow-soft">{{ t('mk.demo') }}</span>
    <div class="grid grid-cols-2 gap-3">
      <div class="rounded-2xl bg-success/10 p-3">
        <p class="flex items-center gap-1.5 text-xs font-semibold text-success"><CircleCheck class="size-3.5" />{{ t('mk.home.creatorWs.earnings') }}</p>
        <p class="mt-1 font-display text-2xl font-bold tabular-nums">{{ money(12500) }}</p>
      </div>
      <div class="rounded-2xl bg-sun/15 p-3">
        <p class="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-sun"><Hourglass class="size-3.5" />{{ t('mk.home.creatorWs.pending') }}</p>
        <p class="mt-1 font-display text-2xl font-bold tabular-nums">{{ money(3000) }}</p>
      </div>
    </div>
    <div class="mt-4 flex h-24 items-end gap-2 rounded-2xl bg-surface-2 p-3" aria-hidden="true">
      <span v-for="(h, i) in bars" :key="i" class="flex-1 rounded-t-lg bg-gradient-to-t from-brand-500 to-pink" :style="{ height: `${h}%`, opacity: 0.45 + i * 0.1 }" />
    </div>
    <div class="mt-4 grid grid-cols-2 gap-2 text-sm">
      <p class="flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-2"><Briefcase class="size-4 text-brand-500" />{{ t('mk.home.creatorWs.jobs') }} <b class="ml-auto tabular-nums">3</b></p>
      <p class="flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-2"><Link2 class="size-4 text-sky" />{{ t('mk.home.creatorWs.external') }} <b class="ml-auto tabular-nums">2</b></p>
    </div>
    <figcaption class="mt-3 text-xs text-muted">{{ t('mk.home.creatorWs.noPromise') }}</figcaption>
  </figure>
</template>
