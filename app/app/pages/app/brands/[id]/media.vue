<script setup lang="ts">
/** Brand → Media tab: the brand's media library (same as the sidebar's Media page). */
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const api = useApi()
const route = useRoute()
const id = computed(() => String(route.params.id))
const brandQ = useQuery(() => api.brands.get(id.value), { watch: [id] })
useSeoMeta({ title: () => `${t('media.title')} · ${brandQ.data.value?.name ?? ''}` })
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] }) // signed image URLs never leave as a referrer
const brand = computed(() => brandQ.data.value)
</script>

<template>
  <div class="mx-auto max-w-6xl">
    <UiErrorState v-if="brandQ.error.value" :error="brandQ.error.value" @retry="brandQ.refresh()" />
    <UiSkeletonList v-else-if="!brand || !brandQ.ready.value" :rows="3" />
    <template v-else>
      <div class="mb-5 flex items-center gap-4">
        <UiBrandDot v-anim="{ from: 'pop' }" :name="brand.name" :logo="brand.logoUrl" :color="brand.color" :size="56" />
        <div class="min-w-0 flex-1">
          <h1 v-anim="1" class="truncate font-display text-[1.625rem] font-bold sm:text-3xl">{{ brand.name }}</h1>
          <p v-anim="2" class="text-sm text-muted">{{ t('media.subtitle', { brand: brand.name }) }}</p>
        </div>
      </div>
      <BrandTabs :brand-id="brand.id" active="media" />
      <BrandLockBanner :brand="brand" />
      <MediaLibrary :key="brand.id" :brand="brand" />
    </template>
  </div>
</template>
