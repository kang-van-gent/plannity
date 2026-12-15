<script setup lang="ts">
import { FileLock2, Send, ShieldCheck } from '@lucide/vue'
import type { CreatorDocKind } from '~/types/campboard'

// A brand team asks one applicant (target set) or every applicant (target null) for private
// documents. The creator picks which files to share; access ends after `days` days.
const props = defineProps<{
  open: boolean
  campaignId: string
  target: { applicationId: string; name: string } | null
  count: number
  days: number
  kinds: CreatorDocKind[]
}>()
const emit = defineEmits<{ close: []; sent: [] }>()
const { t } = useLocale()
const notify = useNotify()
const docs = useCreatorDocs()

const any = ref(false)
const picked = ref<CreatorDocKind[]>([])
const note = ref('')
const busy = ref(false)
watch(() => props.open, (o) => { if (o) { any.value = false; picked.value = ['ID_CARD']; note.value = '' } })

const valid = computed(() => any.value || picked.value.length > 0)
async function send() {
  if (!valid.value || busy.value) return
  busy.value = true
  try {
    const r = await docs.request(props.campaignId, {
      ...(props.target ? { applicationIds: [props.target.applicationId] } : { all: true }),
      kinds: any.value ? [] : picked.value,
      note: note.value.trim(),
    })
    const skipped = r.skipped.alreadyAsked + r.skipped.notRequestable
    if (r.created) notify.success(t('cb.docs.sent', { n: r.created }), skipped ? t('cb.docs.skipped', { n: skipped }) : undefined)
    else notify.info(t('cb.docs.nothingSent'))
    emit('sent')
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <SidePanel :open="open" size="md" :title="target ? t('cb.docs.requestTitle', { name: target.name }) : t('cb.docs.requestTitleAll', { n: count })" :guard="false" @close="emit('close')">
    <div class="space-y-5">
      <fieldset>
        <legend class="label">{{ t('cb.docs.whichKinds') }}</legend>
        <label class="mb-2 flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border border-line px-4 py-2">
          <input v-model="any" type="checkbox" class="size-5 accent-brand-600">
          <span class="font-semibold">{{ t('cb.docs.anyKind') }}</span>
        </label>
        <div class="flex flex-wrap gap-2" :class="any && 'pointer-events-none opacity-40'">
          <label v-for="k in kinds" :key="k" class="chip-toggle cursor-pointer" :aria-pressed="picked.includes(k)">
            <input v-model="picked" type="checkbox" class="sr-only" :value="k" :disabled="any">{{ t(`cb.docs.kinds.${k}`) }}
          </label>
        </div>
      </fieldset>
      <CbField :label="t('cb.docs.note')" for="dr-note" optional>
        <textarea id="dr-note" v-model="note" class="input" rows="3" maxlength="500" :placeholder="t('cb.docs.notePh')" />
      </CbField>
      <p class="flex gap-2 rounded-2xl bg-sky/10 p-3 text-sm leading-relaxed"><ShieldCheck class="mt-0.5 size-4 shrink-0 text-sky" />{{ t('cb.docs.privacy', { days }) }}</p>
    </div>
    <template #footer="{ close }">
      <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
      <button type="button" class="btn-primary min-h-11" :disabled="!valid || busy" @click="send"><component :is="target ? Send : FileLock2" class="size-4" />{{ t('cb.docs.send') }}</button>
    </template>
  </SidePanel>
</template>
