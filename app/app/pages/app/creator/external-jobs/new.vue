<script setup lang="ts">
import { Lock, Save } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { ExternalJobInput } from '~/types/campboard'

// Private manual job tracker (spec §10.1): no listing, no credits, no one else can see it.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
useSeoMeta({ title: () => t('cb.jobs.new') })
const api = useApi()
const notify = useNotify()
const form = ref<ExternalJobInput>({ clientName: '', title: '', platform: 'tiktok', source: 'LINE', grossSatang: null, withholdingSatang: null, giftValueSatang: null, startDate: todayISO(), dueDate: null, deliverables: '', postUrl: '', status: 'IN_PROGRESS', notes: '' })
const errors = ref<Record<string, string>>({})
const busy = ref(false)
async function save() {
  busy.value = true
  errors.value = {}
  try { const j = await api.campboard.createExternalJob(form.value); notify.success(t('cb.jobs.saved')); await navigateTo(`/app/creator/external-jobs/${j.id}`, { replace: true }) } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cb.jobs.new')" :subtitle="t('cb.jobs.subtitle')" />
    <form v-anim class="card card-pad space-y-5" novalidate @submit.prevent="save">
      <p class="flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm text-muted"><Lock class="size-4" />{{ t('cb.jobs.selfReportedNote') }}</p>
      <CbExternalJobForm v-model="form" :errors="errors" />
      <div class="flex justify-end"><button class="btn-primary max-sm:w-full" :disabled="busy"><Save class="size-4" />{{ busy ? t('common.saving') : t('cb.jobs.save') }}</button></div>
    </form>
  </div>
</template>
