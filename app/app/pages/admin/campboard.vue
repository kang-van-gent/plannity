<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.campboard.title') })
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.campboard.title')" :subtitle="t('adm.campboard.subtitle')" />
    <AdminCaseList endpoint="campboard/cases" :types="['CAMPAIGN_REPORT', 'DISPUTE']" />
  </div>
</template>
