<script setup lang="ts">
import { FlaskConical, LoaderCircle, Wand2 } from '@lucide/vue'
import type { DemoTarget } from '~/types/campboard'

// Demo mode only: act for the other party (or staff) one step at a time.
const props = defineProps<{ target: DemoTarget; label?: string; compact?: boolean }>()
const emit = defineEmits<{ done: [string] }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const isMock = useIsMock()
const busy = ref(false)
async function run() {
  busy.value = true
  try {
    const r = await api.campboard.simulate!(props.target)
    notify.info(t(`cb.demo.did.${r.did}`))
    emit('done', r.did)
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <button v-if="isMock && compact" type="button" class="btn-ghost btn-sm border border-dashed border-amber-400/60 text-amber-700 dark:text-sun" :disabled="busy" @click="run">
    <LoaderCircle v-if="busy" class="size-3.5 animate-spin" /><FlaskConical v-else class="size-3.5" />{{ label ?? t('cb.demo.staff') }}
  </button>
  <div v-else-if="isMock" class="rounded-2xl border border-dashed border-amber-400/60 bg-sun/10 p-3 sm:p-4">
    <p class="flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-sun"><FlaskConical class="size-4" />{{ t('cb.demo.title') }}</p>
    <p class="mt-1 text-xs text-muted">{{ t('cb.demo.body') }}</p>
    <button type="button" class="btn-secondary btn-sm mt-3 w-full" :disabled="busy" @click="run">
      <LoaderCircle v-if="busy" class="size-4 animate-spin" /><Wand2 v-else class="size-4" />{{ label ?? t('cb.demo.simulate') }}
    </button>
  </div>
</template>
