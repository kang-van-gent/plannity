<script setup lang="ts">
import { ScrollText } from '@lucide/vue'
import type { AuditRow } from '~/types/admin'

definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.audit.title') })
const action = ref('')
const actor = ref('')
const list = useAdminList<AuditRow>('audit', { action, actor })
const when = (iso: string) => new Date(iso).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'short', timeStyle: 'medium' })
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.audit.title')" :subtitle="t('adm.audit.subtitle')" />
    <UiFilterBar v-model:search="action" card :search-placeholder="t('adm.audit.action')" :active-count="actor ? 1 : 0" @clear="actor = ''">
      <template #filters="{ mobile }">
        <UiFilterField :label="t('adm.audit.actor')" :mobile="mobile"><input v-model="actor" class="input" :class="!mobile && 'h-10 w-40 rounded-full py-1.5'" inputmode="numeric" :placeholder="t('adm.staff.userId')" :aria-label="t('adm.audit.actor')"></UiFilterField>
      </template>
    </UiFilterBar>
    <UiErrorState v-if="list.error.value" :error="list.error.value" @retry="list.load()" />
    <UiSkeletonList v-else-if="!list.loaded.value" :rows="8" />
    <UiEmptyState v-else-if="!list.items.value.length" :icon="ScrollText" :title="t('adm.audit.empty')" />
    <div v-else v-anim class="card w-full overflow-x-auto">
      <table class="w-full min-w-[720px] text-left text-sm">
        <thead class="text-xs text-muted"><tr><th class="px-4 py-3 font-semibold">{{ t('adm.audit.when') }}</th><th class="px-4 py-3 font-semibold">{{ t('adm.audit.actor') }}</th><th class="px-4 py-3 font-semibold">{{ t('adm.audit.action') }}</th><th class="px-4 py-3 font-semibold">{{ t('adm.audit.target') }}</th><th class="px-4 py-3 font-semibold">{{ t('adm.case.reason') }}</th></tr></thead>
        <tbody>
          <tr v-for="a in list.items.value" :key="a.id" v-anim="{ from: 'fade' }" class="border-t border-line align-top">
            <td class="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted">{{ when(a.occurredAt) }}</td>
            <td class="px-4 py-2.5">{{ a.actorUserId }}<span v-if="a.staffRole" class="block text-xs text-muted">{{ t(`adm.role.${a.staffRole}`) }}</span></td>
            <td class="px-4 py-2.5 font-mono text-xs">{{ a.action }}</td>
            <td class="px-4 py-2.5 text-xs">{{ a.targetType }}<span v-if="a.targetId" class="block font-mono text-muted">{{ a.targetId }}</span></td>
            <td class="px-4 py-2.5 text-xs">{{ a.reasonCode }}<span v-if="a.reason" class="block text-muted">{{ a.reason }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="list.cursor.value" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="list.loading.value" @click="list.load(true)">{{ t('adm.shell.loadMore') }}</button></div>
  </div>
</template>
