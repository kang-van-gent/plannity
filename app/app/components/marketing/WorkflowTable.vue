<script setup lang="ts">
// Campaign management showcase (spec §4.6): sample table of creator / deliverable / due / status.
// Columns carry data-field so the matching feature tile can flash them while scrolling (useScrollScenes).
const { t, tm } = useLocale()
const rows = computed(() => tm<{ d: string; due: string; s: 'brief' | 'progress' | 'review' | 'done' }[]>('mk.home.manage.rows'))
const names = computed(() => [...tm<string[]>('mk.home.mock.creators'), 'Creator D'])
const TONE = { brief: 'bg-sky/15 text-sky', progress: 'bg-sun/20 text-amber-700 dark:text-sun', review: 'bg-pink/15 text-pink', done: 'bg-success/15 text-success' } as const
const tones = ['from-pink to-sun', 'from-brand-500 to-sky', 'from-lime to-sky', 'from-sun to-pink']
</script>

<template>
  <figure class="card relative overflow-hidden p-2 sm:p-3">
    <div class="flex items-center gap-2 px-2 pb-2 pt-1">
      <span class="size-2.5 rounded-full bg-pink" /><span class="size-2.5 rounded-full bg-sun" /><span class="size-2.5 rounded-full bg-lime" />
      <span class="ml-2 rounded-full bg-sun px-2.5 py-0.5 text-[0.6875rem] font-bold text-ink">{{ t('mk.demo') }}</span>
      <span class="ml-auto truncate text-xs font-semibold text-muted">{{ t('mk.home.mock.campaign') }}</span>
    </div>
    <div class="overflow-x-auto rounded-2xl bg-surface-2">
      <table class="w-full min-w-[30rem] text-left text-sm">
        <thead class="text-xs text-muted">
          <tr>
            <th scope="col" class="px-4 py-3 font-semibold">{{ t('mk.home.manage.cols.creator') }}</th>
            <th scope="col" class="px-4 py-3 font-semibold">{{ t('mk.home.manage.cols.deliverable') }}</th>
            <th scope="col" class="px-4 py-3 font-semibold">{{ t('mk.home.manage.cols.due') }}</th>
            <th scope="col" class="px-4 py-3 font-semibold">{{ t('mk.home.manage.cols.status') }}</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-line">
          <tr v-for="(r, i) in rows" :key="i" class="bg-surface/60">
            <td data-field="applicants" class="px-4 py-3 transition-colors">
              <span class="flex items-center gap-2 font-semibold">
                <span class="grid size-7 shrink-0 place-items-center rounded-full bg-gradient-to-br text-[0.6875rem] font-bold text-white" :class="tones[i % 4]" aria-hidden="true">{{ names[i]?.slice(-1) }}</span>{{ names[i] }}
              </span>
            </td>
            <td data-field="review" class="px-4 py-3 transition-colors">{{ r.d }}</td>
            <td data-field="calendar" class="px-4 py-3 tabular-nums text-muted transition-colors">{{ r.due }}</td>
            <td data-field="budget" class="px-4 py-3 transition-colors"><span class="chip" :class="TONE[r.s]">{{ t(`mk.home.manage.status.${r.s}`) }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
    <figcaption class="sr-only">{{ t('mk.demoNote') }}</figcaption>
  </figure>
</template>
