<script setup lang="ts">
import { AlertCircle, Loader2, RotateCcw, X } from '@lucide/vue'
import type { UploadItem } from '~/composables/useMediaUploads'

/**
 * A file still on its way into the open folder, shown in the grid where it will
 * land: the local preview (never a server URL) with its progress on top.
 * Replaced by the real card once the server has checked and stored it.
 */
const props = defineProps<{ item: UploadItem; maxMb: number }>()
const emit = defineEmits<{ cancel: []; retry: [] }>()
const { t } = useLocale()
const shown = ref(false)
const failed = computed(() => props.item.state === 'failed')
const errorText = computed(() => {
  const code = props.item.errorCode
  return t(`media.errors.${code && t(`media.errors.${code}`) !== `media.errors.${code}` ? code : 'generic'}`, { mb: props.maxMb })
})
// Ring: r = 18 → circumference ≈ 113.
const dash = computed(() => `${(props.item.pct / 100) * 113} 113`)
</script>

<template>
  <div class="card flex flex-col overflow-hidden" :data-upload="item.key" :data-state="item.state">
    <div class="relative aspect-square w-full overflow-hidden bg-surface-2">
      <span v-if="!shown" class="shimmer absolute inset-0" aria-hidden="true" />
      <img :src="item.previewUrl" alt="" decoding="async" class="size-full object-cover transition duration-500 ease-out"
        :class="[shown ? 'opacity-100' : 'opacity-0', failed ? 'grayscale' : item.state === 'ready' ? '' : 'scale-[1.02] brightness-[0.65]']" @load="shown = true">

      <div v-if="!failed" class="absolute inset-0 grid place-items-center text-white" aria-live="polite">
        <div v-if="item.state === 'uploading'" class="relative grid size-14 place-items-center">
          <svg viewBox="0 0 40 40" class="absolute inset-0 -rotate-90"><circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="3" /><circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" :stroke-dasharray="dash" class="transition-[stroke-dasharray] duration-300" /></svg>
          <span class="text-xs font-bold tabular-nums">{{ item.pct }}%</span>
        </div>
        <span v-else-if="item.state === 'verifying'" class="flex flex-col items-center gap-1.5 text-xs font-semibold"><Loader2 class="size-6 animate-spin" />{{ t('media.queue.verifying') }}</span>
        <span v-else-if="item.state === 'waiting'" class="rounded-full bg-black/40 px-2.5 py-1 text-xs font-semibold">{{ t('media.queue.waiting') }}</span>
      </div>
      <div v-else class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-danger/70 p-3 text-center text-xs font-semibold text-white">
        <AlertCircle class="size-5" /><span class="line-clamp-3">{{ errorText }}</span>
        <button type="button" class="btn-sm rounded-full bg-white/90 px-3 text-danger hover:bg-white" @click="emit('retry')"><RotateCcw class="size-3.5" />{{ t('media.queue.retry') }}</button>
      </div>

      <button v-tip="t('media.queue.cancel')" v-if="item.state === 'waiting' || item.state === 'uploading'" type="button" class="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-black/45 text-white transition hover:bg-black/65"
        :aria-label="`${t('media.queue.cancel')} ${item.name}`" @click="emit('cancel')"><X class="size-4" /></button>
    </div>
    <div class="min-w-0 px-3 py-2.5">
      <p class="truncate text-sm font-semibold">{{ item.name }}</p>
      <p class="truncate text-xs text-muted tabular-nums">{{ formatStorage(item.size) }}</p>
    </div>
  </div>
</template>
