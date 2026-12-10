<script setup lang="ts">
// Renders text so lines only break between phrases. Thai has no spaces between words, so the browser
// breaks it mid-phrase (or even mid-word in narrow boxes). Each space-separated phrase becomes an
// inline-block: it moves to the next line as a whole and only wraps inside if it is wider than a line.
const props = defineProps<{ text: string }>()
const parts = computed(() => props.text.split(/\s+/).filter(Boolean))
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><span class="inline-block">{{ p }}</span>{{ i < parts.length - 1 ? ' ' : '' }}</template>
</template>
