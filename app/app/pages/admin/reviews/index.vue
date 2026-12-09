<script setup lang="ts">
import type { CaseType } from '~/types/admin'

definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.reviews.title') })
const admin = useAdmin()
const PERM: Record<CaseType, string> = {
  IDENTITY: 'platform.verification.review', SOCIAL: 'platform.verification.review', BUSINESS: 'platform.verification.review',
  CAMPAIGN_REPORT: 'platform.campaign.moderate', DISPUTE: 'platform.dispute.review', PAYMENT_EXCEPTION: 'platform.billing.review', CHAT_REPORT: 'platform.chat.report.review',
}
const types = computed(() => (Object.keys(PERM) as CaseType[]).filter((k) => k !== 'CHAT_REPORT' && admin.can(PERM[k])))
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.reviews.title')" :subtitle="t('adm.reviews.subtitle')" />
    <AdminCaseList endpoint="reviews" :types="types" />
  </div>
</template>
