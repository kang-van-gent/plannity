<script setup lang="ts">
import { AlertCircle, CheckCircle2, Loader2, RotateCcw, X } from '@lucide/vue'
import type { UploadItem } from '~/composables/useMediaUploads'

const props = defineProps<{ items: UploadItem[]; maxMb: number }>()
const emit = defineEmits<{ cancel: [UploadItem]; retry: [UploadItem]; retryFailed: []; clear: [] }>()
const { t } = useLocale()
const finished = computed(() => props.items.filter((i) => i.state === 'ready').length)
const failedCount = computed(() => props.items.filter((i) => i.state === 'failed').length)
const canClear = computed(() => props.items.some((i) => i.state === 'ready' || i.state === 'cancelled'))
const errorText = (code: string | null) => t(`media.errors.${code && t(`media.errors.${code}`) !== `media.errors.${code}` ? code : 'generic'}`, { mb: props.maxMb })
</script>

<template>
  <section v-anim class="card card-pad" aria-live="polite" data-test="upload-queue">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="font-display text-lg font-bold">{{ t('media.queue.title') }}</h2>
      <span class="chip bg-surface-2 text-muted">{{ t('media.queue.summary', { done: finished, total: items.length }) }}</span>
      <div class="ml-auto flex gap-1">
        <button v-if="failedCount" type="button" class="btn-ghost btn-sm" @click="emit('retryFailed')"><RotateCcw class="size-3.5" />{{ t('media.queue.retryFailed') }}</button>
        <button v-if="canClear" type="button" class="btn-ghost btn-sm" @click="emit('clear')">{{ t('media.queue.clear') }}</button>
      </div>
    </div>
    <ul class="mt-3 divide-y divide-line">
      <li v-for="it in items" :key="it.key" class="flex items-center gap-3 py-2.5" :data-state="it.state">
        <img :src="it.previewUrl" alt="" class="size-11 shrink-0 rounded-xl bg-surface-2 object-cover">
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold">{{ it.name }}</p>
          <div v-if="it.state === 'uploading'" class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <span class="block h-full rounded-full bg-brand-500 transition-all" :style="{ width: `${it.pct}%` }" />
          </div>
          <p class="mt-0.5 text-xs" :class="it.state === 'failed' ? 'text-danger' : 'text-muted'">
            <template v-if="it.state === 'waiting'">{{ t('media.queue.waiting') }}</template>
            <template v-else-if="it.state === 'uploading'">{{ t('media.queue.uploading', { pct: it.pct }) }} · {{ formatStorage(it.size) }}</template>
            <template v-else-if="it.state === 'verifying'">{{ t('media.queue.verifying') }}</template>
            <template v-else-if="it.state === 'ready'">{{ t('media.queue.ready') }}</template>
            <template v-else-if="it.state === 'cancelled'">{{ t('media.queue.cancelled') }}</template>
            <template v-else>{{ errorText(it.errorCode) }}</template>
          </p>
        </div>
        <Loader2 v-if="it.state === 'verifying'" class="size-4 shrink-0 animate-spin text-brand-500" />
        <CheckCircle2 v-else-if="it.state === 'ready'" v-anim="{ from: 'pop' }" class="size-5 shrink-0 text-success" />
        <AlertCircle v-else-if="it.state === 'failed'" class="size-5 shrink-0 text-danger" />
        <button v-if="it.state === 'failed' || it.state === 'cancelled'" type="button" class="btn-ghost btn-sm" @click="emit('retry', it)"><RotateCcw class="size-3.5" />{{ t('media.queue.retry') }}</button>
        <button v-if="it.state === 'waiting' || it.state === 'uploading'" type="button" class="btn-ghost btn-sm" :aria-label="`${t('media.queue.cancel')} ${it.name}`" @click="emit('cancel', it)"><X class="size-4" /></button>
      </li>
    </ul>
  </section>
</template>
