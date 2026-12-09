<script setup lang="ts">
import { PackageOpen } from '@lucide/vue'

// Placeholder for a module another branch registers (rewards, notifications, chat). It shows
// "unavailable" instead of broken navigation until that module is installed and switched on.
const props = defineProps<{ moduleKey: string }>()
const { t } = useLocale()
const admin = useAdmin()
const mod = computed(() => admin.me.value?.modules.find((m) => m.key === props.moduleKey))
useSeoMeta({ title: () => t(`adm.nav.${props.moduleKey}`) })
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t(`adm.nav.${moduleKey}`)" />
    <UiEmptyState v-if="!mod?.available" :icon="PackageOpen" :title="t('adm.shell.unavailable')" :message="t('adm.shell.unavailableBody')" />
    <slot v-else />
  </div>
</template>
