<script setup lang="ts">
// Baht text field that stores integer satang (v-model). Empty → null. `symbol` for other currencies (same minor units).
const props = defineProps<{ id?: string; invalid?: boolean; placeholder?: string; disabled?: boolean; symbol?: string }>()
const model = defineModel<number | null>({ required: true })
const text = ref(bahtText(model.value))
watch(model, (v) => { if (parseBaht(text.value) !== v) text.value = bahtText(v) })
function onInput(e: Event) {
  text.value = (e.target as HTMLInputElement).value
  const v = parseBaht(text.value)
  model.value = v === null ? null : Number.isNaN(v) ? NaN : v
}
</script>

<template>
  <div class="relative">
    <input :id="props.id" :value="text" inputmode="decimal" autocomplete="off" class="input pr-12 tabular-nums" :class="invalid && 'input-error'" :aria-invalid="invalid || undefined"
      :placeholder="placeholder ?? '0'" :disabled="disabled" @input="onInput">
    <span class="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-muted">{{ props.symbol ?? '฿' }}</span>
  </div>
</template>
