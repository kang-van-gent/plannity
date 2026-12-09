<script setup lang="ts">
import type { CbPlatform } from '~/types/campboard'
const props = withDefaults(defineProps<{ platform: CbPlatform; withLabel?: boolean; size?: 'xs' | 'sm' }>(), { size: 'sm' })
const { t } = useLocale()
const meta = computed(() => CB_PLATFORM_META[props.platform])
const label = computed(() => (props.platform === 'ugc' ? t('cb.platformUgc') : meta.value.label))
</script>

<template>
  <span class="inline-flex items-center gap-1.5" :title="label">
    <span class="inline-grid place-items-center rounded-md font-bold leading-none" aria-hidden="true"
      :class="size === 'xs' ? 'h-4 min-w-4 px-0.5 text-[0.5rem]' : 'h-5 min-w-5 px-1 text-[0.5625rem]'" :style="{ background: meta.bg, color: meta.fg }">{{ meta.short }}</span>
    <span v-if="withLabel" class="text-xs font-medium">{{ label }}</span>
    <span v-else class="sr-only">{{ label }}</span>
  </span>
</template>
