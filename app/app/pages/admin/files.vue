<script setup lang="ts">
import { FileLock2, Files, Info, Paperclip } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

// File policy (super admin): chat attachment lifetime, how long approved creator documents stay
// downloadable, and the size limit. Saved through the staff command path (Idempotency-Key,
// reason, version check, audit row). New values apply to files/approvals after the save.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.files.title') })
const admin = useAdmin()
const notify = useNotify()

type Field = 'chatAttachmentDays' | 'documentAccessDays' | 'maxFileMb'
interface Overview {
  policy: Record<Field, number> & { version: number }
  limits: Record<Field, [number, number]>
  usage: { liveAttachments: number; creatorDocuments: number; pendingRequests: number }
}
const data = ref<Overview | null>(null)
const error = ref<ApiError | null>(null)
async function load() {
  error.value = null
  try { data.value = await admin.call<Overview>('files') } catch (e) { error.value = isApiError(e) ? e : toApiError(e) }
}
onMounted(load)

const FIELDS: { key: Field; label: string; hint: string; icon: typeof Files }[] = [
  { key: 'chatAttachmentDays', label: 'adm.files.chatDays', hint: 'adm.files.chatDaysHint', icon: Paperclip },
  { key: 'documentAccessDays', label: 'adm.files.docDays', hint: 'adm.files.docDaysHint', icon: FileLock2 },
  { key: 'maxFileMb', label: 'adm.files.maxMb', hint: 'adm.files.maxMbHint', icon: Files },
]
const REASONS = ['POLICY_CHANGE', 'PRIVACY', 'STORAGE_COST', 'SUPPORT', 'OTHER'] as const
const reasonOptions = computed(() => [{ value: '', label: t('adm.case.reasonPick') }, ...REASONS.map((r) => ({ value: r, label: t(`adm.files.reasons.${r}`) }))])

const form = reactive<Record<Field, string> & { reasonCode: string; reason: string }>({ chatAttachmentDays: '', documentAccessDays: '', maxFileMb: '', reasonCode: 'POLICY_CHANGE', reason: '' })
watch(() => data.value?.policy, (p) => { if (p) for (const f of FIELDS) form[f.key] = String(p[f.key]) }, { immediate: true })
const fe = ref<Record<string, string>>({})
const fieldError = (f: string) => (fe.value[f] ? t(`adm.files.fe.${fe.value[f]}`) : '')
const asInt = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null)
const changed = computed(() => !!data.value && FIELDS.some((f) => asInt(form[f.key]) !== data.value!.policy[f.key]))

const saving = ref(false)
async function save() {
  if (!data.value) return
  const e: Record<string, string> = {}
  const body: Record<string, number> = {}
  for (const f of FIELDS) {
    const n = asInt(form[f.key])
    const [min, max] = data.value.limits[f.key]
    if (n === null || n < min || n > max) e[f.key] = 'invalid'
    else body[f.key] = n
  }
  if (!form.reasonCode) e.reasonCode = 'required'
  if (form.reason.trim().length < 5) e.reason = 'required'
  fe.value = e
  if (Object.keys(e).length) { notify.error(t('adm.files.fixFields')); return }
  saving.value = true
  try {
    await admin.call('files/policy', { method: 'POST', command: true, body: { ...body, reasonCode: form.reasonCode, reason: form.reason.trim(), expectedVersion: data.value.policy.version } })
    notify.success(t('adm.files.saved'))
    Object.assign(form, { reasonCode: 'POLICY_CHANGE', reason: '' })
    await load()
  } catch (err) {
    if (isApiError(err)) fe.value = err.fieldErrors ?? {}
    if (isApiError(err) && err.code === 'STALE') await load()
    admin.explain(err)
  } finally { saving.value = false }
}
</script>

<template>
  <div class="w-full max-w-4xl">
    <UiPageHeader :title="t('adm.files.title')" :subtitle="t('adm.files.subtitle')" />
    <UiErrorState v-if="error" :error="error" @retry="load" />
    <UiSkeletonList v-else-if="!data" :rows="3" />
    <template v-else>
      <p class="mb-5 flex gap-2 rounded-2xl bg-sky/10 p-3 text-sm leading-relaxed"><Info class="mt-0.5 size-4 shrink-0 text-sky" />{{ t('adm.files.rules') }}</p>

      <section v-anim class="card p-5 sm:p-6">
        <div class="grid gap-5 sm:grid-cols-3">
          <div v-for="f in FIELDS" :key="f.key">
            <label class="label flex items-center gap-1.5" :for="`fp-${f.key}`"><component :is="f.icon" class="size-4 text-muted" />{{ t(f.label) }}</label>
            <input :id="`fp-${f.key}`" v-model="form[f.key]" class="input tabular-nums" inputmode="numeric" :aria-invalid="!!fe[f.key]">
            <p v-if="fe[f.key]" class="field-error">{{ fieldError(f.key) }} · {{ t('adm.files.range', { min: data.limits[f.key][0], max: data.limits[f.key][1] }) }}</p>
            <p v-else class="mt-1 text-xs text-muted">{{ t(f.hint) }} {{ t('adm.files.range', { min: data.limits[f.key][0], max: data.limits[f.key][1] }) }}</p>
          </div>
        </div>
        <div class="mt-5 grid gap-4 sm:grid-cols-[14rem_1fr]">
          <div><label class="label" for="fp-rc">{{ t('adm.files.reasonCode') }}</label><UiSelect id="fp-rc" v-model="form.reasonCode" :options="reasonOptions" /><p v-if="fe.reasonCode" class="field-error">{{ fieldError('reasonCode') }}</p></div>
          <div><label class="label" for="fp-r">{{ t('adm.files.reason') }}</label><input id="fp-r" v-model="form.reason" class="input" maxlength="500" :placeholder="t('adm.files.reasonPh')" :aria-invalid="!!fe.reason"><p v-if="fe.reason" class="field-error">{{ fieldError('reason') }}</p></div>
        </div>
        <div class="mt-5 flex items-center justify-end gap-3">
          <span v-if="!changed" class="text-sm text-muted">{{ t('adm.files.noChange') }}</span>
          <button type="button" class="btn-primary" :disabled="saving || !changed" @click="save">{{ t('adm.files.save') }}</button>
        </div>
      </section>

      <h2 class="mb-3 mt-8 font-display text-lg font-bold">{{ t('adm.files.usage') }}</h2>
      <div class="grid gap-3 sm:grid-cols-3">
        <UiStatCard :label="t('adm.files.liveAttachments')" :value="data.usage.liveAttachments" />
        <UiStatCard :label="t('adm.files.creatorDocuments')" :value="data.usage.creatorDocuments" />
        <UiStatCard :label="t('adm.files.pendingRequests')" :value="data.usage.pendingRequests" />
      </div>
    </template>
  </div>
</template>
