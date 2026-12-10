<script setup lang="ts">
// Content Workspace visual: the month calendar from the previous landing page, labelled as a sample.
const { t } = useLocale()
const days = Array.from({ length: 35 }, (_, i) => i - 1)
const chips: Record<number, { c: string; w: string }[]> = {
  2: [{ c: '#6C4CF5', w: '70%' }], 4: [{ c: '#FF6FAE', w: '85%' }, { c: '#62C5F4', w: '50%' }], 8: [{ c: '#FFB23F', w: '75%' }],
  10: [{ c: '#A7E66B', w: '60%' }], 12: [{ c: '#6C4CF5', w: '90%' }], 15: [{ c: '#FF6FAE', w: '65%' }], 17: [{ c: '#62C5F4', w: '80%' }, { c: '#FFB23F', w: '55%' }],
  19: [{ c: '#6C4CF5', w: '70%' }], 22: [{ c: '#A7E66B', w: '85%' }], 24: [{ c: '#FF6FAE', w: '60%' }], 26: [{ c: '#FFB23F', w: '75%' }], 29: [{ c: '#6C4CF5', w: '65%' }],
}
</script>

<template>
  <figure class="card relative p-3 sm:p-4">
    <span class="absolute -top-3 left-5 rounded-full bg-sun px-2.5 py-0.5 text-[0.6875rem] font-bold text-ink shadow-soft">{{ t('mk.demo') }}</span>
    <div class="rounded-2xl bg-surface-2 p-3 sm:p-4">
      <div class="mb-3 flex items-center justify-between">
        <p class="font-display font-bold">{{ t('mk.home.contentWs.month') }}</p>
        <div class="flex gap-1.5"><span class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ t('calendar.month') }}</span><span class="chip bg-surface text-muted">{{ t('calendar.list') }}</span></div>
      </div>
      <div class="grid grid-cols-7 gap-1 text-[0.625rem] sm:gap-1.5 sm:text-xs" aria-hidden="true">
        <div v-for="d in days" :key="d" class="aspect-square rounded-lg bg-surface p-1 sm:rounded-xl sm:p-1.5" :class="d < 1 || d > 31 ? 'opacity-40' : ''">
          <span class="font-semibold text-muted">{{ d < 1 ? 30 + d : d > 31 ? d - 31 : d }}</span>
          <div class="mt-0.5 space-y-0.5 sm:mt-1 sm:space-y-1">
            <span v-for="(c, i) in chips[d] ?? []" :key="i" class="block h-1 rounded-full sm:h-1.5" :style="{ background: c.c, width: c.w }" />
          </div>
        </div>
      </div>
    </div>
    <figcaption class="sr-only">{{ t('mk.demoNote') }}</figcaption>
  </figure>
</template>
