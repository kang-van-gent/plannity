<script setup lang="ts">
// A filter control inside UiFilterBar: labelled and full-width in the phone panel, bare inline otherwise.
defineProps<{ label: string; mobile: boolean }>()
</script>

<template>
  <div v-if="mobile" class="grid gap-1.5">
    <span class="text-sm font-semibold">{{ label }}</span>
    <slot />
  </div>
  <slot v-else />
</template>
