<script setup lang="ts">
import { Plus, Trash2 } from '@lucide/vue'
import type { ScreeningQuestion } from '~/types/growth'

// Up to 5 screening questions on the public apply form (growth spec §5). Ids stay stable on edit.
const model = defineModel<ScreeningQuestion[] | undefined>({ default: undefined })
const { t } = useLocale()
const list = computed(() => model.value ?? [])
const newId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
function add() { if (list.value.length < 5) model.value = [...list.value, { id: newId(), label: '', required: false }] }
function patch(i: number, p: Partial<ScreeningQuestion>) { model.value = list.value.map((q, j) => (j === i ? { ...q, ...p } : q)) }
function remove(i: number) { model.value = list.value.filter((_, j) => j !== i) }
</script>

<template>
  <div>
    <p class="label">{{ t('cbg.wizard.questions') }}</p>
    <p class="hint mb-2">{{ t('cbg.wizard.questionsHint') }}</p>
    <ul class="space-y-2">
      <li v-for="(q, i) in list" :key="q.id" class="flex flex-wrap items-center gap-2">
        <input :value="q.label" class="input min-w-0 flex-1" maxlength="200" :aria-label="t('cbg.wizard.label')" :placeholder="t('cbg.wizard.label')" @input="patch(i, { label: ($event.target as HTMLInputElement).value })">
        <label class="flex items-center gap-1.5 text-sm"><input type="checkbox" class="size-4 accent-brand-500" :checked="q.required" @change="patch(i, { required: !q.required })">{{ t('cbg.wizard.required') }}</label>
        <button v-tip="t('cbg.wizard.remove')" type="button" class="btn-ghost btn-icon" :aria-label="t('cbg.wizard.remove')" @click="remove(i)"><Trash2 class="size-4" /></button>
      </li>
    </ul>
    <button v-if="list.length < 5" type="button" class="btn-secondary btn-sm mt-2" @click="add"><Plus class="size-4" />{{ t('cbg.wizard.add') }}</button>
  </div>
</template>
