<script setup lang="ts">
// Bottom action bar for form flows and detail pages on phones (mobile spec §2/§3): one primary
// action, an optional text action under it, pinned above the safe area. From lg up it sits inline,
// or disappears with `mobileOnly` (when the desktop layout shows the action elsewhere).
// Pair with useHideTabBar() so the tab bar steps aside.
defineProps<{ mobileOnly?: boolean }>()
</script>

<template>
  <div class="h-36 lg:hidden" aria-hidden="true" />
  <div class="fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-surface/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl"
    :class="mobileOnly ? 'lg:hidden' : 'lg:static lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none'">
    <div class="mx-auto grid max-w-xl gap-1.5" :class="!mobileOnly && 'lg:mx-0 lg:flex lg:max-w-none lg:flex-row-reverse lg:items-center lg:justify-start lg:gap-3'">
      <slot />
    </div>
  </div>
</template>
