<script setup lang="ts">
import { Image as ImageIcon, Link2, Loader2, Plus, Search, Video } from '@lucide/vue'
import type { MediaAsset, MediaKindFilter } from '~/types'

/**
 * Picks a library item to attach to a post's platform. Lists metadata only:
 * no thumbnails or video are requested here (spec §4 — no media requests in
 * lists); links show their source.
 */
const props = defineProps<{ open: boolean; brandId: string; title: string; excludeVersionIds?: string[]; busyId?: string | null }>()
const emit = defineEmits<{ close: []; pick: [MediaAsset]; newLink: [] }>()
const { t } = useLocale()
const api = useApi()

const q = ref('')
const kind = ref<MediaKindFilter | ''>('')
const rows = ref<MediaAsset[]>([])
const cursor = ref<string | null>(null)
const loading = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let seq = 0

async function load(reset = true) {
  const id = ++seq
  loading.value = true
  try {
    const r = await api.media.list(props.brandId, { status: 'ready', folder: 'all', q: q.value.trim() || undefined, kind: kind.value || undefined, cursor: reset ? null : cursor.value, limit: 30 })
    if (id !== seq) return
    rows.value = reset ? r.data : [...rows.value, ...r.data]
    cursor.value = r.nextCursor
  } catch { if (id === seq && reset) rows.value = [] } finally { if (id === seq) loading.value = false }
}
watch(() => props.open, (o) => { if (o) { q.value = ''; kind.value = ''; void load(true) } })
watch(q, () => { clearTimeout(timer); timer = setTimeout(() => load(true), 300) })
watch(kind, () => load(true))
const iconOf = (a: MediaAsset) => (a.kind === 'video' ? Video : a.kind === 'link' ? Link2 : ImageIcon)
const used = (a: MediaAsset) => !!a.versionId && (props.excludeVersionIds ?? []).includes(a.versionId)
</script>

<template>
  <SidePanel :open="open" :title="title" :subtitle="t('postMedia.pickerSubtitle')" :guard="false" @close="emit('close')">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <label class="relative min-w-0 flex-1">
        <Search class="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input v-model="q" type="search" class="input pl-9" :placeholder="t('postMedia.search')" :aria-label="t('postMedia.search')">
      </label>
      <div class="segmented" role="group" :aria-label="t('media.filters.type')">
        <button v-for="k in (['', 'video', 'image', 'external'] as const)" :key="k" type="button" :aria-pressed="kind === k" @click="kind = k">{{ t(`media.filters.${k || 'all'}`) }}</button>
      </div>
    </div>
    <button type="button" class="btn-secondary btn-sm mb-3" data-test="picker-new-link" @click="emit('newLink')"><Link2 class="size-4" />{{ t('postMedia.addLink') }}</button>
    <UiEmptyState v-if="!loading && !rows.length" :icon="ImageIcon" :title="t('postMedia.empty')" :message="t('postMedia.emptyBody')" />
    <ul v-else class="space-y-2" data-test="picker-list">
      <li v-for="a in rows" :key="a.id" class="flex items-center gap-3 rounded-2xl border border-line p-2.5">
        <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted"><component :is="iconOf(a)" class="size-5" /></span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold">{{ a.displayName }}</p>
          <p class="truncate text-xs text-muted">
            {{ a.source === 'external' ? [providerLabel(a.externalProvider), t('media.ext.revisionN', { n: a.revisionNumber }), formatDuration(a.durationMs)].filter(Boolean).join(' · ') : [a.width && a.height ? `${a.width}×${a.height}` : '', formatStorage(a.bytes ?? 0)].filter(Boolean).join(' · ') }}
          </p>
        </div>
        <button type="button" class="btn-secondary btn-sm shrink-0" :disabled="used(a) || !!busyId" :data-pick="a.id" @click="emit('pick', a)">
          <Loader2 v-if="busyId === a.id" class="size-4 animate-spin" /><Plus v-else class="size-4" />{{ t('postMedia.pick') }}
        </button>
      </li>
    </ul>
    <div v-if="cursor" class="mt-3 text-center"><button type="button" class="btn-ghost btn-sm" :disabled="loading" @click="load(false)">{{ t('media.loadMore') }}</button></div>
    <div v-if="loading && !rows.length" class="space-y-2"><div v-for="n in 4" :key="n" class="skeleton h-14" /></div>
  </SidePanel>
</template>
