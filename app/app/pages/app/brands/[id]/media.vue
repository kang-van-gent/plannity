<script setup lang="ts">
/** Brand → Media tab: the brand's media library (same as the sidebar's Media page). */
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const route = useRoute()
const id = computed(() => String(route.params.id))
const brandQ = useBrandPage() // loaded by the parent page ([id].vue)
useSeoMeta({ title: () => `${t('media.title')} · ${brandQ.data.value?.name ?? ''}` })
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] }) // signed image URLs never leave as a referrer
const brand = computed(() => brandQ.data.value)
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="brandQ.error.value" :error="brandQ.error.value" @retry="brandQ.refresh()" />
    <UiSkeletonList v-else-if="!brand || !brandQ.ready.value" :rows="3" />
    <template v-else>
      <MediaLibrary :key="brand.id" :brand="brand" />
    </template>
  </div>
</template>
