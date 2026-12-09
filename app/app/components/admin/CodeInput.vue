<script setup lang="ts">
// 6-digit authenticator code: numeric keypad on phones, one-time-code autofill, digits only.
const model = defineModel<string>({ default: '' })
defineProps<{ id?: string; autofocus?: boolean }>()
function onInput(e: Event) {
  model.value = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6)
}
</script>

<template>
  <input :id="id" :value="model" class="input text-center font-mono text-2xl tracking-[0.5em]" inputmode="numeric" autocomplete="one-time-code"
    pattern="[0-9]{6}" maxlength="6" :autofocus="autofocus" placeholder="••••••" @input="onInput">
</template>
