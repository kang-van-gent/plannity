<script setup lang="ts">
// Oversized one-line statement between sections. Phrases light up as it scrolls through
// ([data-reveal], useScrollScenes); the last phrase carries the brand gradient.
const props = defineProps<{ text: string }>()
const parts = computed(() => props.text.split(/\s+/).filter(Boolean))
</script>

<template>
  <section class="relative mx-auto max-w-5xl px-5 py-20 text-center sm:px-8 sm:py-28" data-parallax-root>
    <MarketingPetals :name="`statement:${text}`" :count="2" />
    <p data-reveal class="text-balance font-display text-3xl font-bold leading-[1.25] sm:text-5xl lg:text-6xl">
      <template v-for="(p, i) in parts" :key="i"><span data-reveal-word class="inline-block" :class="i === parts.length - 1 && 'bg-gradient-to-r from-brand-500 to-pink bg-clip-text text-transparent'">{{ p }}</span>{{ i < parts.length - 1 ? ' ' : '' }}</template>
    </p>
  </section>
</template>
