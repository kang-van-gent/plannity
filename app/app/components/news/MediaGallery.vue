<script setup lang="ts">
import type { AnnouncementMedia } from '~/composables/useAnnouncements'

// Images and videos attached to an announcement, in the order staff arranged them.
// One item fills the width; more items sit in a two-column grid. Images open full size in a new tab.
const props = defineProps<{ items: AnnouncementMedia[] | null | undefined }>()
const base = String(useRuntimeConfig().public.mediaBaseUrl || '').replace(/\/$/, '')
const src = (u: string | null) => (u && u.startsWith('/') ? `${base}${u}` : u ?? '')
const list = computed(() => props.items ?? [])
</script>

<template>
  <div v-if="list.length" class="grid gap-2" :class="list.length > 1 && 'sm:grid-cols-2'">
    <template v-for="m in list" :key="m.id">
      <video v-if="m.kind === 'video'" :src="src(m.url)" controls playsinline preload="metadata" class="w-full rounded-2xl border border-line bg-black" :class="list.length > 1 ? 'aspect-video object-contain' : 'max-h-[70vh]'" />
      <a v-else :href="src(m.url)" target="_blank" rel="noopener" class="block overflow-hidden rounded-2xl border border-line bg-surface-2">
        <img :src="src(list.length > 1 ? m.thumbnailUrl || m.url : m.url)" :alt="m.name" :width="m.width ?? undefined" :height="m.height ?? undefined" loading="lazy" class="w-full" :class="list.length > 1 ? 'aspect-video object-cover' : 'max-h-[70vh] object-contain'">
      </a>
    </template>
  </div>
</template>
