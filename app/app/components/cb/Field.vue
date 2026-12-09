<script setup lang="ts">
// Label + control + hint/error, with CampBoard's field-error codes translated.
const props = defineProps<{ label: string; for?: string; error?: string | null; hint?: string; optional?: boolean }>()
const { t } = useLocale()
const message = computed(() => {
  if (!props.error) return null
  const key = `cb.fieldErrors.${props.error}`
  const out = t(key)
  return out === key ? props.error : out
})
</script>

<template>
  <div>
    <label class="label" :for="props.for">{{ label }}<span v-if="optional" class="ml-1 text-xs font-normal text-muted">({{ t('cb.common.optional') }})</span></label>
    <slot />
    <p v-if="message" class="field-error" role="alert">{{ message }}</p>
    <p v-else-if="hint" class="hint">{{ hint }}</p>
  </div>
</template>
