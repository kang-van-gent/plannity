<script setup lang="ts">
// Tilted brand-purple marquee: two rows drifting in opposite directions as you scroll (useScrollScenes).
defineProps<{ words: string[] }>()
</script>

<template>
  <section data-marquee-wrap class="relative my-16 -rotate-2 overflow-hidden border-y border-line bg-brand-500 py-4 text-white" aria-hidden="true">
    <div data-marquee="a" class="flex w-max gap-8 whitespace-nowrap font-display text-2xl font-bold sm:text-3xl">
      <span v-for="n in 3" :key="n" class="flex gap-8"><span v-for="m in words" :key="m" class="flex items-center gap-8">{{ m }}</span></span>
    </div>
    <div data-marquee="b" class="mt-3 flex w-max gap-8 whitespace-nowrap font-display text-2xl font-bold text-white/45 sm:text-3xl">
      <span v-for="n in 3" :key="n" class="flex gap-8"><span v-for="m in words" :key="m" class="flex items-center gap-8">{{ m }}<span class="size-3 shrink-0 rounded-full bg-pink" /></span></span>
    </div>
  </section>
</template>
