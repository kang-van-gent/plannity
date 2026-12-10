<script setup lang="ts">
// H2 + subtitle used by every marketing section. `eyebrow` is accepted but not shown (clean headings).
withDefaults(defineProps<{ eyebrow?: string; title: string; sub?: string; center?: boolean; invert?: boolean }>(), { eyebrow: undefined, sub: undefined, center: false, invert: false })
</script>

<template>
  <div :class="center ? 'mx-auto max-w-3xl text-center' : 'max-w-3xl'">
    <h2 v-anim="1" class="section-title text-balance"><MarketingPhrases :text="title" /></h2>
    <p v-if="sub" v-anim="2" class="mt-4 text-lg" :class="invert ? 'text-white/75' : 'text-muted'">{{ sub }}</p>
    <slot />
  </div>
</template>
