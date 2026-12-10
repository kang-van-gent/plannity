<script setup lang="ts">
const route = useRoute()
// Top-level marketing pages start with their own hero — no back button above it.
const MARKETING = new Set(['/', '/campboard', '/brands', '/agencies', '/creators', '/content-planner', '/pricing'])
const isMarketing = computed(() => MARKETING.has(route.path))
</script>

<template>
  <!-- isolate: the landing backdrop (-z-10) stays inside this layout, above the body. -->
  <div class="relative isolate min-h-dvh overflow-x-clip">
    <!-- One continuous landing background from under the header down to the footer
         (the footer's own surface covers its part), so there's no seam or bare strip. -->
    <LandingBackdrop v-if="isMarketing" :key="route.path" :seed="route.path" />
    <LandingIntro v-if="route.path === '/'" />
    <LandingHeader />
    <!-- data-scrub: on marketing pages every v-anim entrance is tied to the scroll, in and out (plugins/motion.ts). -->
    <main id="main" :data-scrub="isMarketing ? '' : undefined">
      <div v-if="!isMarketing" class="mx-auto max-w-7xl px-5 pt-4 sm:px-8 sm:pt-6"><UiBackButton /></div>
      <slot />
    </main>
    <LandingFooter />
  </div>
</template>
