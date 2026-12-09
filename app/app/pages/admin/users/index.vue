<script setup lang="ts">
import { Users } from '@lucide/vue'
import type { SafeUser } from '~/types/admin'

definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.users.title') })
const q = ref('')
const status = ref('')
const list = useAdminList<SafeUser>('users', { q, status })
const statusOptions = computed(() => [{ value: '', label: t('adm.shell.all') }, { value: 'active', label: t('adm.users.active') }, { value: 'suspended', label: t('adm.users.suspended') }])
const date = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(locale.value === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.users.title')" :subtitle="t('adm.users.subtitle')" />
    <UiFilterBar v-model:search="q" card :search-placeholder="t('adm.users.search')" :active-count="status ? 1 : 0" @clear="status = ''">
      <template #filters="{ mobile }">
        <UiFilterField :label="t('adm.users.status')" :mobile="mobile"><UiSelect v-model="status" :size="mobile ? 'md' : 'pill'" :active="!!status" :aria-label="t('adm.users.status')" :options="statusOptions" /></UiFilterField>
      </template>
    </UiFilterBar>
    <UiErrorState v-if="list.error.value" :error="list.error.value" @retry="list.load()" />
    <UiSkeletonList v-else-if="!list.loaded.value" :rows="6" />
    <UiEmptyState v-else-if="!list.items.value.length" :icon="Users" :title="t('adm.audit.empty')" />
    <ul v-else class="grid w-full gap-2">
      <li v-for="u in list.items.value" :key="u.id" v-anim>
        <NuxtLink :to="`/admin/users/${u.id}`" class="card flex w-full items-center gap-3 p-3 transition hover:border-brand-300">
          <UiAvatar :name="u.name || u.username" :url="u.avatarUrl" :size="40" />
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold">{{ u.name || u.username }} <span class="text-xs font-normal text-muted">#{{ u.id }}</span></p>
            <p class="truncate text-xs text-muted">{{ u.emailMasked }} · {{ t('adm.users.joined', { date: date(u.createdAt) }) }}</p>
          </div>
          <span v-if="u.blocked" class="chip bg-danger/12 text-danger">{{ t('adm.users.suspended') }}</span>
          <span v-else-if="!u.confirmed" class="chip bg-sun/15 text-amber-700 dark:text-sun">{{ t('adm.users.unconfirmed') }}</span>
        </NuxtLink>
      </li>
    </ul>
    <div v-if="list.cursor.value" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="list.loading.value" @click="list.load(true)">{{ t('adm.shell.loadMore') }}</button></div>
  </div>
</template>
