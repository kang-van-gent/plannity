<script setup lang="ts">
import { Images } from '@lucide/vue'

/**
 * Sidebar → Media library: one brand's library at a time — the brand chosen in
 * the brand switcher (or here). Same component as the brand's Media tab.
 */
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const brands = useBrands()
useSeoMeta({ title: () => t('media.title') })
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] }) // signed image URLs never leave as a referrer

/** The switcher's brand; with "All brands", the first one. */
const brand = computed(() => brands.currentBrand.value && !brands.currentBrand.value.archivedAt ? brands.currentBrand.value : brands.active.value[0] ?? null)
const library = ref<{ busy: boolean } | null>(null)

function choose(id: string) {
  if (id === brand.value?.id) return
  if (library.value?.busy && !window.confirm(t('media.leaveConfirm'))) return
  brands.setScope(id)
}
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <UiPageHeader :title="t('media.title')" :subtitle="t('media.pageSubtitle')" />

    <UiSkeletonList v-if="!brands.loaded.value" :rows="3" />
    <UiEmptyState v-else-if="!brand" :icon="Images" :title="t('media.noBrand')" :message="t('media.noBrandBody')">
      <BrandCreateButton />
    </UiEmptyState>
    <template v-else>
      <!-- Which brand's library -->
      <div v-if="brands.active.value.length > 1" v-anim class="mb-5 flex gap-2 overflow-x-auto pb-1" role="radiogroup" :aria-label="t('media.chooseBrand')" data-test="brand-chooser">
        <button v-for="b in brands.active.value" :key="b.id" type="button" role="radio" :aria-checked="b.id === brand.id"
          class="flex shrink-0 items-center gap-2 rounded-2xl border py-1.5 pl-1.5 pr-3.5 text-sm font-semibold transition active:scale-[0.97]"
          :class="b.id === brand.id ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :data-brand="b.id" @click="choose(b.id)">
          <UiBrandDot :name="b.name" :logo="b.logoUrl" :color="b.color" :size="26" />{{ b.name }}
        </button>
      </div>
      <div v-else v-anim class="mb-5 flex items-center gap-3">
        <UiBrandDot :name="brand.name" :logo="brand.logoUrl" :color="brand.color" :size="36" />
        <p class="font-display text-lg font-bold">{{ brand.name }}</p>
      </div>
      <BrandLockBanner :brand="brand" />
      <MediaLibrary ref="library" :key="brand.id" :brand="brand" />
    </template>
  </div>
</template>
