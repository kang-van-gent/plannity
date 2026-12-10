<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'

// Accessible accordion for the FAQ (spec §8). Items come from useMarketing().faq() — only true answers.
defineProps<{ items: { q: string; a: string }[]; title?: string }>()
const { t } = useLocale()
const open = ref<number | null>(0)
const uid = useId()
</script>

<template>
  <section v-if="items.length" class="mx-auto max-w-3xl px-5 py-14 sm:px-8 sm:py-20">
    <h2 v-anim class="section-title text-center"><MarketingPhrases :text="title ?? t('mk.faq.title')" /></h2>
    <div class="mt-10 space-y-3">
      <div v-for="(f, i) in items" :key="f.q" v-anim="i" class="card overflow-hidden">
        <h3>
          <button :id="`${uid}-q${i}`" type="button" class="flex w-full items-center gap-4 px-5 py-4 text-left font-display text-lg font-semibold transition hover:bg-surface-2/60"
            :aria-expanded="open === i" :aria-controls="`${uid}-a${i}`" @click="open = open === i ? null : i">
            <span class="flex-1">{{ f.q }}</span>
            <ChevronDown class="size-5 shrink-0 text-muted transition-transform duration-300" :class="open === i ? 'rotate-180 text-brand-500' : ''" />
          </button>
        </h3>
        <div :id="`${uid}-a${i}`" role="region" :aria-labelledby="`${uid}-q${i}`" class="grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none" :class="open === i ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'">
          <div class="overflow-hidden" :inert="open !== i">
            <p class="px-5 pb-5 text-muted">{{ f.a }}</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
