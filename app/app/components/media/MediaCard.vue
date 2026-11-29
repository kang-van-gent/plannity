<script setup lang="ts">
import { ImageOff } from '@lucide/vue'
import type { MediaAsset } from '~/types'

// One library tile. The thumbnail URL is short-lived; on error the page fetches a fresh one.
const props = defineProps<{ asset: MediaAsset; url: string | null }>()
const emit = defineEmits<{ open: []; broken: [] }>()
const { t, locale } = useLocale()
const failed = ref(false)
watch(() => props.url, () => { failed.value = false })
const fmt = computed(() => (props.asset.mime ?? '').replace('image/', '').replace('jpeg', 'jpg').toUpperCase())
</script>

<template>
  <button type="button" class="group card flex w-full flex-col overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-pop focus-visible:ring-2 focus-visible:ring-brand-500" :data-asset="asset.id" @click="emit('open')">
    <div class="relative aspect-square w-full overflow-hidden bg-surface-2">
      <img v-if="url && !failed" :src="url" :alt="asset.displayName" loading="lazy" decoding="async" referrerpolicy="no-referrer"
        class="size-full object-cover transition duration-300 group-hover:scale-[1.03]" @error="failed = true; emit('broken')">
      <span v-else-if="failed" class="grid size-full place-items-center text-muted"><ImageOff class="size-6" /></span>
      <span v-else class="block size-full animate-pulse bg-surface-2" />
      <span v-if="asset.platformTags.length" class="absolute left-2 top-2 flex gap-1">
        <UiPlatformBadge v-for="p in asset.platformTags" :key="p" :platform="p" size="xs" />
      </span>
      <span v-if="asset.status === 'trashed' && asset.purgeAt" class="absolute inset-x-2 bottom-2 truncate rounded-lg bg-ink/75 px-2 py-1 text-[0.6875rem] text-white">
        {{ t('media.purgeOn', { date: formatDateTime(asset.purgeAt, locale, { day: 'numeric', month: 'short' }) }) }}
      </span>
    </div>
    <div class="min-w-0 px-3 py-2.5">
      <p class="truncate text-sm font-semibold">{{ asset.displayName }}</p>
      <p class="truncate text-xs text-muted tabular-nums">{{ asset.width && asset.height ? `${asset.width}×${asset.height} · ` : '' }}{{ fmt }} · {{ formatStorage(asset.bytes) }}</p>
    </div>
  </button>
</template>
