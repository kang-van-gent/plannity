<script setup lang="ts">
import { Inbox } from '@lucide/vue'
import type { StaffTicket } from '~/types/admin'

definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.fb.title') })
const q = ref('')
const status = ref('open')
const type = ref('')
const assigned = ref('')
const list = useAdminList<StaffTicket>('feedback', { q, status, type, assigned })
const statusOptions = computed(() => [{ value: 'open', label: t('adm.fb.open') }, ...['NEW', 'TRIAGED', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'].map((s) => ({ value: s, label: t(`feedback.status.${s}`) }))])
const typeOptions = computed(() => [{ value: '', label: t('adm.shell.all') }, ...['BUG', 'FEATURE', 'SUPPORT', 'GENERAL', 'CAMPAIGN_ISSUE'].map((s) => ({ value: s, label: t(`feedback.types.${s}`) }))])
const assignedOptions = computed(() => [{ value: '', label: t('adm.reviews.anyone') }, { value: 'me', label: t('adm.reviews.mine') }, { value: 'none', label: t('adm.reviews.unassigned') }])
const active = computed(() => [type.value, assigned.value].filter(Boolean).length + (status.value !== 'open' ? 1 : 0))
const date = (iso: string) => new Date(iso).toLocaleDateString(locale.value === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short' })
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.fb.title')" :subtitle="t('adm.fb.subtitle')" />
    <UiFilterBar v-model:search="q" card :search-placeholder="t('adm.fb.search')" :active-count="active" @clear="status = 'open'; type = ''; assigned = ''">
      <template #filters="{ mobile }">
        <UiFilterField :label="t('adm.fb.status')" :mobile="mobile"><UiSelect v-model="status" :size="mobile ? 'md' : 'pill'" :active="status !== 'open'" :aria-label="t('adm.fb.status')" :options="statusOptions" /></UiFilterField>
        <UiFilterField :label="t('adm.fb.type')" :mobile="mobile"><UiSelect v-model="type" :size="mobile ? 'md' : 'pill'" :active="!!type" :aria-label="t('adm.fb.type')" :options="typeOptions" /></UiFilterField>
        <UiFilterField :label="t('adm.fb.assigned')" :mobile="mobile"><UiSelect v-model="assigned" :size="mobile ? 'md' : 'pill'" :active="!!assigned" :aria-label="t('adm.fb.assigned')" :options="assignedOptions" /></UiFilterField>
      </template>
    </UiFilterBar>
    <UiErrorState v-if="list.error.value" :error="list.error.value" @retry="list.load()" />
    <UiSkeletonList v-else-if="!list.loaded.value" :rows="6" />
    <UiEmptyState v-else-if="!list.items.value.length" :icon="Inbox" :title="t('adm.fb.empty')" />
    <ul v-else class="grid w-full gap-2">
      <li v-for="f in list.items.value" :key="f.id" v-anim>
        <NuxtLink :to="`/admin/feedback/${f.id}`" class="card flex w-full flex-col gap-2 p-4 transition hover:border-brand-300 sm:flex-row sm:items-center sm:gap-4">
          <UiAvatar v-if="f.user" :name="f.user.name || f.user.username" :url="f.user.avatarUrl" :size="36" class="max-sm:hidden" />
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`feedback.types.${f.type}`) }} · {{ date(f.createdAt) }}<template v-if="f.rating"> · ★ {{ f.rating }}</template></p>
            <p class="truncate font-semibold">{{ f.subject || f.description || f.comment || t('feedback.noTitle') }}</p>
            <p class="truncate text-xs text-muted">{{ f.user?.name || f.user?.username }}</p>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold" :class="PRIORITY_META[f.priority]">{{ t(`adm.priority.${f.priority}`) }}</span>
            <span class="chip" :class="TICKET_STATUS_META[f.status].chip"><span class="size-1.5 rounded-full" :class="TICKET_STATUS_META[f.status].dot" />{{ t(`feedback.status.${f.status}`) }}</span>
          </div>
        </NuxtLink>
      </li>
    </ul>
    <div v-if="list.cursor.value" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="list.loading.value" @click="list.load(true)">{{ t('adm.shell.loadMore') }}</button></div>
  </div>
</template>
