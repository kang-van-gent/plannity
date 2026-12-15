<script setup lang="ts">
import { Clock, Download, FileText, ImageOff } from '@lucide/vue'
import type { ChatAttachment } from '~/types/chat'
import { attachmentUrl } from '~/composables/useChat'

// One file or image in a message. Bytes always come through the BFF (session-checked on every
// read); previews are small WebP copies. After the staff policy's days the file is gone and
// only its name stays. PDFs always download, never open inline.
const props = defineProps<{ att: ChatAttachment; mine: boolean; localPreview?: string; pending?: boolean }>()
const { t, locale } = useLocale()
const broken = ref(false)
const isImage = computed(() => props.att.kind === 'IMAGE')
const size = computed(() => formatBytes(props.att.bytes))
const expiresSoon = computed(() => !props.att.expired && props.att.expiresAt && new Date(props.att.expiresAt).getTime() - Date.now() < 2 * 86_400_000)
const ratio = computed(() => (props.att.width && props.att.height ? `${props.att.width} / ${props.att.height}` : '4 / 3'))
</script>

<template>
  <div class="w-64 max-w-full">
    <!-- expired: name only -->
    <p v-if="att.expired" class="flex items-center gap-2 rounded-xl border border-dashed border-current/30 px-3 py-2 text-xs opacity-80">
      <ImageOff v-if="isImage" class="size-4 shrink-0" /><FileText v-else class="size-4 shrink-0" />
      <span class="min-w-0 flex-1"><span class="block truncate font-semibold">{{ att.filename }}</span>{{ t('ch.files.expired') }}</span>
    </p>

    <!-- image: preview, opens the full image in a new tab -->
    <template v-else-if="isImage && (localPreview || (att.preview && att.id && !broken))">
      <a v-if="!pending && att.id" :href="attachmentUrl(att.id)" target="_blank" rel="noopener" class="block overflow-hidden rounded-xl bg-black/5" :aria-label="t('ch.files.openImage', { name: att.filename })">
        <img :src="attachmentUrl(att.id, { thumb: true })" :alt="att.filename" class="max-h-72 w-full object-cover" :style="{ aspectRatio: ratio }" loading="lazy" decoding="async" @error="broken = true">
      </a>
      <img v-else :src="localPreview" :alt="att.filename" class="max-h-72 w-full rounded-xl object-cover opacity-70" :style="{ aspectRatio: ratio }">
    </template>

    <!-- document (or an image without preview, e.g. HEIC): name, size, download -->
    <component :is="pending || !att.id ? 'div' : 'a'" v-else v-bind="pending || !att.id ? {} : { href: attachmentUrl(att.id, { download: true }), download: att.filename }"
      class="flex items-center gap-3 rounded-xl px-3 py-2.5 transition" :class="mine ? 'bg-white/15 hover:bg-white/25' : 'bg-surface hover:bg-surface-2 ring-1 ring-line'">
      <span class="grid size-9 shrink-0 place-items-center rounded-lg" :class="mine ? 'bg-white/20' : 'bg-brand-500/10 text-brand-600 dark:text-brand-300'"><FileText class="size-5" /></span>
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-semibold">{{ att.filename }}</span>
        <span class="block text-[0.6875rem] opacity-80">{{ size }}</span>
      </span>
      <Download v-if="!pending && att.id" class="size-4 shrink-0 opacity-80" />
    </component>

    <p v-if="!att.expired && att.expiresAt && !pending" class="mt-1 flex items-center gap-1 text-[0.625rem] opacity-75" :class="expiresSoon && 'font-semibold'">
      <Clock class="size-3" />{{ t('ch.files.availableUntil', { date: formatDateTime(att.expiresAt, locale, { day: 'numeric', month: 'short' }) }) }}
    </p>
  </div>
</template>
