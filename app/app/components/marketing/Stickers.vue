<script setup lang="ts">
import type { Component } from 'vue'

// Cards that start as tilted stickers and settle into a tidy grid as you scroll ([data-pains], useScrollScenes).
withDefaults(defineProps<{ items: { t: string; b: string; icon: Component; color: string }[]; cols?: 3 | 4 | 2 }>(), { cols: 3 })
</script>

<template>
  <div data-pains class="grid gap-5" :class="cols === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : cols === 2 ? 'sm:grid-cols-2' : 'md:grid-cols-3'">
    <article v-for="p in items" :key="p.t" data-pain class="card card-pad relative overflow-hidden">
      <span class="absolute -right-6 -top-6 size-24 rounded-full opacity-30" :style="{ background: p.color }" />
      <span class="relative grid size-12 place-items-center rounded-2xl" :style="{ background: `${p.color}26`, color: p.color }"><component :is="p.icon" class="size-6" /></span>
      <h3 class="relative mt-4 text-xl font-bold"><MarketingPhrases :text="p.t" /></h3>
      <p class="relative mt-2 text-sm text-muted">{{ p.b }}</p>
    </article>
  </div>
</template>
