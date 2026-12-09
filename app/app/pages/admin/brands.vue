<script setup lang="ts">
import { Store } from '@lucide/vue'
import type { BrandRow } from '~/types/admin'

definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.brands.title') })
const q = ref('')
const verification = ref('')
const list = useAdminList<BrandRow>('brands', { q, verification })
const options = computed(() => [{ value: '', label: t('adm.shell.all') }, ...['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED', 'REVOKED'].map((v) => ({ value: v, label: t(`adm.verification.${v}`) }))])
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.brands.title')" :subtitle="t('adm.brands.subtitle')" />
    <UiFilterBar v-model:search="q" card :search-placeholder="t('adm.brands.search')" :active-count="verification ? 1 : 0" @clear="verification = ''">
      <template #filters="{ mobile }">
        <UiFilterField :label="t('adm.brands.verification')" :mobile="mobile"><UiSelect v-model="verification" :size="mobile ? 'md' : 'pill'" :active="!!verification" :aria-label="t('adm.brands.verification')" :options="options" /></UiFilterField>
      </template>
    </UiFilterBar>
    <UiErrorState v-if="list.error.value" :error="list.error.value" @retry="list.load()" />
    <UiSkeletonList v-else-if="!list.loaded.value" :rows="6" />
    <UiEmptyState v-else-if="!list.items.value.length" :icon="Store" :title="t('adm.fb.empty')" />
    <ul v-else class="grid w-full gap-2 md:grid-cols-2">
      <li v-for="b in list.items.value" :key="b.id" v-anim class="card flex w-full items-center gap-3 p-3">
        <span class="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl text-sm font-bold text-white" :style="{ background: b.color || '#6C4CF5' }">
          <img v-if="b.logoUrl" :src="b.logoUrl" alt="" class="size-full object-cover">
          <template v-else>{{ b.name.slice(0, 1) }}</template>
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate font-semibold">{{ b.name }}<span v-if="b.archived" class="text-xs font-normal text-muted"> · {{ t('adm.brands.archived') }}</span></p>
          <p class="truncate text-xs text-muted">
            <NuxtLink v-if="b.owner" :to="`/admin/users/${b.owner.id}`" class="hover:underline">{{ t('adm.brands.owner') }}: {{ b.owner.name }}</NuxtLink>
            · {{ t('adm.brands.members', { n: b.members }) }} · {{ t('adm.brands.campaigns', { n: b.campaigns }) }}
          </p>
        </div>
        <span class="chip" :class="b.verification === 'VERIFIED' ? 'bg-success/12 text-success' : b.verification === 'PENDING' ? 'bg-sun/15 text-amber-700 dark:text-sun' : 'bg-slate-500/10 text-muted'">{{ t(`adm.verification.${b.verification}`) }}</span>
      </li>
    </ul>
    <div v-if="list.cursor.value" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="list.loading.value" @click="list.load(true)">{{ t('adm.shell.loadMore') }}</button></div>
  </div>
</template>
