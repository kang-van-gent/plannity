<script setup lang="ts">
import { Briefcase, UserRound } from '@lucide/vue'
import type { ActiveView } from '~/types/campboard'

// Hiring ↔ creator, without signing out. Only for people with creator mode on.
const { t } = useLocale()
const cb = useCampboard()
const notify = useNotify()
const busy = ref(false)
async function pick(v: ActiveView) {
  if (busy.value || v === cb.view.value) return
  busy.value = true
  try { await cb.setView(v); notify.success(t('cb.view.switched', { view: t(`cb.view.${v}`) })) } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <div v-if="cb.isCreator.value" class="segmented" role="group" :aria-label="t('cb.view.label')">
    <button type="button" :aria-pressed="cb.view.value === 'hiring'" class="inline-flex items-center justify-center gap-1.5" @click="pick('hiring')"><Briefcase class="size-4" />{{ t('cb.view.hiring') }}</button>
    <button type="button" :aria-pressed="cb.view.value === 'creator'" class="inline-flex items-center justify-center gap-1.5" @click="pick('creator')"><UserRound class="size-4" />{{ t('cb.view.creator') }}</button>
  </div>
</template>
