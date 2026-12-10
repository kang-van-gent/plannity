<script setup lang="ts">
import type { Component } from 'vue'

/**
 * "How it works" as the landing page's pinned horizontal track (desktop) / vertical timeline with a
 * filling line (phones). Scroll behaviour comes from useScrollScenes on the page. The last card is a
 * gradient finale passed in the #end slot.
 */
defineProps<{
  eyebrow: string
  title: string
  steps: { t: string; b: string; icon: Component; color: string; art: string }[]
}>()
</script>

<template>
  <section class="scroll-mt-24 py-16">
    <div class="mx-auto max-w-7xl px-5 sm:px-8">
      <h2 v-anim="1" class="section-title max-w-3xl text-balance"><MarketingPhrases :text="title" /></h2>
      <slot name="intro" />
    </div>
    <div data-how-pin class="relative mt-8 overflow-hidden lg:h-[calc(100dvh-72px)] lg:max-h-[580px]">
      <div data-how-track class="relative flex flex-col gap-5 px-5 sm:px-8 lg:h-full lg:w-max lg:flex-row lg:items-center lg:gap-8 lg:px-[max(2rem,calc((100vw-80rem)/2+2rem))]">
        <span data-how-line class="absolute bottom-8 left-[2.6rem] top-8 w-1 origin-top rounded-full bg-gradient-to-b from-brand-500 via-pink to-sun sm:left-[3.35rem] lg:hidden" />
        <article v-for="(s, i) in steps" :key="s.t" class="card relative ml-10 flex flex-col p-6 sm:ml-12 lg:ml-0 lg:h-[30rem] lg:w-[28rem] lg:p-7">
          <div class="flex items-center gap-3">
            <span class="absolute -left-[3.05rem] top-6 grid size-9 place-items-center rounded-full font-display font-bold text-white ring-4 ring-bg sm:-left-[3.4rem] lg:static lg:size-12 lg:text-xl" :style="{ background: s.color }">{{ i + 1 }}</span>
            <span class="grid size-12 place-items-center rounded-2xl" :style="{ background: `${s.color}22`, color: s.color }"><component :is="s.icon" class="size-6" /></span>
          </div>
          <div class="mt-5 grid h-40 place-items-center overflow-hidden rounded-2xl p-4 lg:h-48" :style="{ background: `color-mix(in srgb, ${s.color} 12%, white)` }">
            <img :src="`/illustrations/how-${s.art}.svg`" alt="" aria-hidden="true" loading="lazy" decoding="async" class="h-full w-auto max-w-full object-contain">
          </div>
          <h3 class="mt-5 text-2xl font-bold lg:text-3xl"><MarketingPhrases :text="s.t" /></h3>
          <p class="mt-2 text-muted lg:text-lg">{{ s.b }}</p>
        </article>
        <article v-if="$slots.end" class="ml-10 flex flex-col justify-center rounded-3xl bg-gradient-to-br from-brand-500 to-pink p-8 text-white sm:ml-12 lg:ml-0 lg:h-[30rem] lg:w-[26rem]">
          <slot name="end" />
        </article>
      </div>
      <div class="absolute inset-x-0 bottom-4 hidden px-[max(2rem,calc((100vw-80rem)/2+2rem))] lg:block">
        <div class="h-1.5 overflow-hidden rounded-full bg-line"><div data-how-progress class="h-full origin-left rounded-full bg-gradient-to-r from-brand-500 via-pink to-sun" /></div>
      </div>
    </div>
  </section>
</template>
