<script setup lang="ts">
import { Archive, ArchiveRestore, Library, Wand } from '@lucide/vue'
import type { RouteLocationNormalized } from 'vue-router'

// Brand pages: header, tabs and lock banner stay put; only the tab content below
// (pages/app/brands/[id]/*.vue) changes when switching tabs.
const sameBrand = (to: RouteLocationNormalized, from: RouteLocationNormalized) =>
  to.params.id === from.params.id && from.matched.some((r) => r.path === to.matched[0]?.path)
definePageMeta({
  layout: 'app',
  middleware: 'auth',
  // Switching tabs keeps the scroll position; arriving from elsewhere starts at the top.
  scrollToTop: (to, from) => !sameBrand(to, from),
})
const features = useFeatures()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()
const brands = useBrands()
const route = useRoute()
const id = computed(() => String(route.params.id))
const q = useQuery(() => api.brands.get(id.value), { watch: [id] })
provideBrandPage(q)

type Tab = 'profile' | 'media' | 'team' | 'channels' | 'activity'
const TABS: Tab[] = ['media', 'team', 'channels', 'activity']
// /app/brands/:id → profile, /app/brands/:id/<tab> → that tab.
const tab = computed<Tab>(() => TABS.find((k) => k === route.path.split('/')[4]) ?? 'profile')
const brand = computed(() => q.data.value)
const subtitle = computed(() => {
  const b = brand.value!
  switch (tab.value) {
    case 'media': return t('media.subtitle', { brand: b.name })
    case 'team': return t('team.subtitle', { brand: b.name })
    case 'channels': return t('channels.subtitle')
    case 'activity': return t('activity.subtitle', { brand: b.name })
    default: return t('brands.updatedAt', { date: formatDateTime(b.updatedAt, locale.value) })
  }
})
const canArchive = computed(() => roleCan(brand.value?.myRole, 'brand.delete'))

async function toggleArchive() {
  const b = brand.value
  if (!b) return
  const archiving = !b.archivedAt
  if (archiving && !(await notify.confirm({ title: t('brands.archiveConfirm', { name: b.name }), message: t('brands.archiveConfirmBody'), confirmLabel: t('brands.archive'), tone: 'warning' }))) return
  try {
    q.data.value = await (archiving ? api.brands.archive(b.id) : api.brands.restore(b.id))
    await brands.load(true)
    notify.success(archiving ? t('brands.archived') : t('brands.restored'), b.name)
  } catch (e) {
    notify.fromError(e)
  }
}
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!brand || !q.ready.value" :rows="3" />
    <template v-else>
      <div class="mb-6 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-4 sm:flex sm:flex-row">
        <UiBrandDot v-anim="{ from: 'pop' }" :name="brand.name" :logo="brand.logoUrl" :color="brand.color" :size="64" />
        <div class="min-w-0 flex-1">
          <h1 v-anim="1" class="truncate font-display text-[1.625rem] font-bold sm:text-3xl">{{ brand.name }}</h1>
          <p v-anim="2" class="text-sm text-muted">{{ subtitle }}<span v-if="tab === 'profile' && brand.archivedAt" class="chip ml-2 bg-slate-500/10 text-muted">{{ t('brands.archivedChip') }}</span></p>
        </div>
        <div v-if="tab === 'profile'" class="col-span-2 grid auto-cols-fr grid-flow-col gap-2 sm:flex sm:flex-wrap">
          <span class="chip self-center bg-brand-500/10 text-brand-600 max-sm:hidden dark:text-brand-300">{{ t(`roles.${brand.myRole}`) }}</span>
          <NuxtLink v-if="!brand.archivedAt && features.aiGenerate" :to="`/app/generate?brand=${brand.id}`" class="btn-primary"><Wand class="size-4" />{{ t('nav.generate') }}</NuxtLink>
          <button type="button" class="btn-secondary" @click="brands.setScope(brand.id); navigateTo('/app/content')"><Library class="size-4" />{{ t('nav.library') }}</button>
          <button v-if="canArchive" type="button" class="btn-secondary" @click="toggleArchive">
            <template v-if="brand.archivedAt"><ArchiveRestore class="size-4" />{{ t('brands.restore') }}</template>
            <template v-else><Archive class="size-4" />{{ t('brands.archive') }}</template>
          </button>
        </div>
      </div>
      <BrandTabs :brand-id="brand.id" :active="tab" />
      <BrandLockBanner :brand="brand" />
      <NuxtPage :transition="{ name: 'tab', mode: 'out-in' }" />
    </template>
  </div>
</template>
