<script setup lang="ts">
import { Search, SlidersHorizontal, X } from '@lucide/vue'

/**
 * The one filter bar for list pages.
 * - Phones: search + a "Filters" button (with a count) that opens a panel of full-width,
 *   labelled fields; active filters show as removable chips under the search.
 * - sm+: the same controls inline as compact pills.
 * Pages pass the controls once in #filters; `mobile` tells them which size to render.
 * The panel's content only mounts while it is open, so controls never exist twice on a phone.
 */
const props = defineProps<{
  activeCount: number
  chips?: { key: string; label: string }[]
  /** Shown on the panel's "Show results" button. */
  resultCount?: number | null
  searchPlaceholder?: string
  /** Desktop: wrap the bar in a card. */
  card?: boolean
  /** Inside another toolbar: no outer margin. */
  inline?: boolean
}>()
const search = defineModel<string>('search')
const emit = defineEmits<{ clear: []; remove: [key: string] }>()
defineSlots<{ filters?: (p: { mobile: boolean }) => unknown; lead?: () => unknown; extra?: () => unknown }>()
const { t } = useLocale()
const open = ref(false)
const hasSearch = computed(() => search.value !== undefined)
</script>

<template>
  <div v-anim="inline ? false : undefined" :class="inline ? 'min-w-0' : 'mb-4 sm:mb-5'">
    <!-- phones -->
    <div class="space-y-2 sm:hidden">
      <div class="flex items-center gap-2">
        <!-- Without a search box the lead control (e.g. a view switch) takes the free width. -->
        <div v-if="$slots.lead" class="flex" :class="hasSearch ? 'shrink-0' : 'min-w-0 flex-1 [&>*]:flex-1'"><slot name="lead" /></div>
        <label v-if="hasSearch" class="relative min-w-0 flex-1">
          <span class="sr-only">{{ t('common.search') }}</span>
          <Search class="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input v-model="search" type="search" class="input rounded-full bg-surface pl-11 shadow-soft" :placeholder="searchPlaceholder ?? t('common.search')">
        </label>
        <span v-else-if="!$slots.lead" class="flex-1" />
        <button v-if="$slots.filters" type="button" class="relative grid size-12 shrink-0 place-items-center rounded-full border bg-surface shadow-soft transition active:scale-95"
          :class="activeCount ? 'border-brand-400 text-brand-600 dark:text-brand-300' : 'border-line text-fg'" :aria-label="t('filters.open', { n: activeCount })" :aria-expanded="open" @click="open = true">
          <SlidersHorizontal class="size-5" />
          <span v-if="activeCount" class="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-brand-500 px-1 text-[0.6875rem] font-bold leading-5 text-white ring-2 ring-bg">{{ activeCount }}</span>
        </button>
        <slot name="extra" />
      </div>
      <div v-if="chips?.length" class="h-scroll items-center">
        <button v-for="c in chips" :key="c.key" type="button" class="chip shrink-0 gap-1 border border-brand-300 bg-brand-500/10 py-1.5 pl-3 pr-2 text-brand-700 dark:text-brand-200" :aria-label="t('filters.removeOne', { label: c.label })" @click="emit('remove', c.key)">
          {{ c.label }}<X class="size-3.5" />
        </button>
        <button type="button" class="chip shrink-0 py-1.5 text-muted underline-offset-2 hover:underline" @click="emit('clear')">{{ t('filters.clearAll') }}</button>
      </div>
    </div>

    <!-- tablets & desktop -->
    <div class="hidden flex-wrap items-center gap-2 sm:flex" :class="card && 'rounded-3xl border border-line bg-surface p-3 shadow-soft'">
      <slot name="lead" />
      <label v-if="hasSearch" class="relative min-w-[14rem] flex-1">
        <span class="sr-only">{{ t('common.search') }}</span>
        <Search class="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input v-model="search" type="search" class="input pl-11" :placeholder="searchPlaceholder ?? t('common.search')">
      </label>
      <slot name="filters" :mobile="false" />
      <button v-if="activeCount" type="button" class="btn-ghost btn-sm" @click="emit('clear')"><X class="size-3.5" />{{ t('filters.clearN', { n: activeCount }) }}</button>
      <div v-if="$slots.extra" class="ml-auto flex items-center gap-2"><slot name="extra" /></div>
    </div>

    <SidePanel :open="open" :title="t('filters.title')" size="sm" :guard="false" @close="open = false">
      <div class="grid gap-4">
        <slot name="filters" :mobile="true" />
      </div>
      <template #footer>
        <button type="button" class="btn-ghost" :disabled="!activeCount" @click="emit('clear')">{{ t('filters.clearAll') }}</button>
        <button type="button" class="btn-primary" @click="open = false">{{ resultCount === null || resultCount === undefined ? t('filters.done') : t('filters.showResults', { n: resultCount }) }}</button>
      </template>
    </SidePanel>
  </div>
</template>
