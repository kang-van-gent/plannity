<script setup lang="ts">
import { BadgeCheck } from '@lucide/vue'
defineProps<{ name: string; color: string; logo?: string | null; verified?: boolean; size?: number }>()
const { t } = useLocale()
</script>

<template>
  <span class="inline-flex min-w-0 items-center gap-2">
    <UiBrandDot :name="name" :logo="logo ?? null" :color="color" :size="size ?? 22" />
    <span class="min-w-0 truncate font-semibold">{{ name }}</span>
    <BadgeCheck v-if="verified" v-tip="t('cb.common.brandVerified')" class="size-4 shrink-0 text-sky" :aria-label="t('cb.common.brandVerified')" />
  </span>
</template>
