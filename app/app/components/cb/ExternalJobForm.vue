<script setup lang="ts">
import { CB_PLATFORMS, EXTERNAL_SOURCES, type ExternalJobInput } from '~/types/campboard'

// Private external job fields (spec §10.1). Money in satang; optional amounts stay null, never 0.
defineProps<{ errors: Record<string, string> }>()
const model = defineModel<ExternalJobInput>({ required: true })
const { t } = useLocale()
const platformModel = computed({ get: () => model.value.platform ?? '', set: (v: string) => { model.value.platform = (v || null) as ExternalJobInput['platform'] } })
const platOpts = computed(() => [{ value: '', label: '—' }, ...CB_PLATFORMS.map((p) => ({ value: p, label: p === 'ugc' ? t('cb.platformUgc') : CB_PLATFORM_META[p].label }))])
const srcOpts = computed(() => EXTERNAL_SOURCES.map((s) => ({ value: s, label: t(`cb.source.${s}`) })))
const statusOpts = computed(() => (['PLANNED', 'IN_PROGRESS', 'DELIVERED', 'PAID', 'CANCELLED'] as const).map((s) => ({ value: s, label: t(`cb.jobStatus.${s}`) })))
</script>

<template>
  <div class="space-y-4">
    <div class="grid gap-4 sm:grid-cols-2">
      <CbField :label="t('cb.jobs.clientName')" for="xj-client" :error="errors.clientName"><input id="xj-client" v-model="model.clientName" class="input" maxlength="80"></CbField>
      <CbField :label="t('cb.jobs.title')" for="xj-title" :error="errors.title"><input id="xj-title" v-model="model.title" class="input" maxlength="120"></CbField>
      <CbField :label="t('cb.jobs.source')" for="xj-src"><UiSelect id="xj-src" v-model="model.source" :options="srcOpts" /></CbField>
      <CbField :label="t('cb.jobs.platform')" for="xj-plat" optional><UiSelect id="xj-plat" v-model="platformModel" :options="platOpts" /></CbField>
    </div>
    <div class="grid gap-4 sm:grid-cols-3">
      <CbField :label="t('cb.jobs.gross')" for="xj-gross" :error="errors.grossSatang" optional><CbMoneyInput id="xj-gross" v-model="model.grossSatang" /></CbField>
      <CbField :label="t('cb.jobs.withholding')" for="xj-wh" :error="errors.withholdingSatang" optional><CbMoneyInput id="xj-wh" v-model="model.withholdingSatang" /></CbField>
      <CbField :label="t('cb.jobs.gift')" for="xj-gift" :error="errors.giftValueSatang" optional><CbMoneyInput id="xj-gift" v-model="model.giftValueSatang" /></CbField>
    </div>
    <div class="grid gap-4 sm:grid-cols-3">
      <CbField :label="t('cb.jobs.start')" for="xj-start" optional><UiDatePicker id="xj-start" v-model="model.startDate" /></CbField>
      <CbField :label="t('cb.jobs.due')" for="xj-due" optional><UiDatePicker id="xj-due" v-model="model.dueDate" /></CbField>
      <CbField :label="t('cb.jobs.status')" for="xj-status"><UiSelect id="xj-status" v-model="model.status" :options="statusOpts" /></CbField>
    </div>
    <CbField :label="t('cb.jobs.deliverables')" for="xj-del" optional><input id="xj-del" v-model="model.deliverables" class="input" maxlength="300"></CbField>
    <CbField :label="t('cb.jobs.postUrl')" for="xj-url" :error="errors.postUrl" optional><input id="xj-url" v-model="model.postUrl" type="url" class="input" placeholder="https://"></CbField>
    <CbField :label="t('cb.jobs.notes')" for="xj-notes" :error="errors.notes" optional><textarea id="xj-notes" v-model="model.notes" class="input" rows="3" maxlength="2000" /></CbField>
  </div>
</template>
