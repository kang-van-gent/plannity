<script setup lang="ts">
// A status chip: tone from utils/campboard, text already translated.
const props = defineProps<{ tone: string; label: string; small?: boolean; dot?: boolean }>()
const tk = computed(() => (props.tone in TONE_CHIP ? props.tone : 'muted') as keyof typeof TONE_CHIP)
</script>

<template>
  <span class="chip whitespace-nowrap" :class="[TONE_CHIP[tk], small ? 'px-2 py-0.5 text-[0.625rem]' : '']">
    <span v-if="dot !== false" class="size-1.5 rounded-full" :class="TONE_DOT[tk]" />{{ label }}
  </span>
</template>
