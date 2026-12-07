<script setup lang="ts">
import { Check, Folder, ImageOff, Image as ImageIcon, Link2, Video } from '@lucide/vue'
import type { MediaAsset } from '~/types'

/**
 * One library tile. The thumbnail URL is short-lived; on error the page fetches
 * a fresh one. Links (Drive, Dropbox, posts) have no stored file: they show a
 * placeholder and their source — nothing is requested from the link. With `selectable`, a checkbox picks it for moving/trashing; while
 * anything is selected, clicking the tile toggles it instead of opening it.
 */
const props = defineProps<{ asset: MediaAsset; url: string | null; selectable?: boolean; selected?: boolean; selecting?: boolean; folderLabel?: string | null }>()
const emit = defineEmits<{ open: []; broken: []; toggle: [] }>()
const { t, locale } = useLocale()
const failed = ref(false)
/** The thumbnail has arrived: fade it in over the shimmer placeholder. */
const shown = ref(false)
watch(() => props.url, () => { failed.value = false; shown.value = false })
const fmt = computed(() => (props.asset.mime ?? '').replace('image/', '').replace('jpeg', 'jpg').toUpperCase())
const external = computed(() => props.asset.source === 'external')
const KindIcon = computed(() => (props.asset.kind === 'video' ? Video : props.asset.kind === 'link' ? Link2 : ImageIcon))
/** Second line: what is known, nothing guessed. */
const meta = computed(() => {
  const a = props.asset
  if (!external.value) return `${a.width && a.height ? `${a.width}×${a.height} · ` : ''}${fmt.value} · ${formatStorage(a.bytes ?? 0)}`
  return [t(`media.ext.kinds.${a.kind}`), providerLabel(a.externalProvider), formatDuration(a.durationMs)].filter(Boolean).join(' · ')
})
const click = () => (props.selecting && props.selectable ? emit('toggle') : emit('open'))
</script>

<template>
  <div class="group relative" :data-asset="asset.id" :data-selected="selected || undefined">
    <button type="button" class="card flex w-full flex-col overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-pop focus-visible:ring-2 focus-visible:ring-brand-500"
      :class="selected && 'ring-2 ring-brand-500'" @click="click">
      <div class="relative aspect-square w-full overflow-hidden bg-surface-2">
        <!-- A link: placeholder with its type and source (no autoplay, no request to the link) -->
        <span v-if="external" class="grid size-full place-items-center bg-gradient-to-br from-brand-500/10 to-sky/10 text-brand-500" data-test="link-tile">
          <span class="flex flex-col items-center gap-1.5">
            <component :is="KindIcon" class="size-8" aria-hidden="true" />
            <span class="text-[0.6875rem] font-semibold text-muted">{{ providerLabel(asset.externalProvider) }}</span>
          </span>
        </span>
        <span v-else-if="!failed && !shown" class="shimmer absolute inset-0" aria-hidden="true" />
        <img v-if="!external && url && !failed" :src="url" :alt="asset.displayName" loading="lazy" decoding="async" referrerpolicy="no-referrer"
          class="relative size-full object-cover transition duration-500 ease-out group-hover:scale-[1.03]" :class="shown ? 'opacity-100 blur-0' : 'opacity-0 blur-sm'"
          @load="shown = true" @error="failed = true; emit('broken')">
        <span v-else-if="!external && failed" class="grid size-full place-items-center text-muted"><ImageOff class="size-6" /></span>
        <span v-if="external && asset.status !== 'trashed'" class="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg bg-ink/70 px-1.5 py-0.5 text-[0.625rem] font-semibold text-white">
          <Link2 class="size-3" />{{ t('media.ext.badge') }}<template v-if="asset.revisionNumber > 1"> · v{{ asset.revisionNumber }}</template>
        </span>
        <span v-if="selected" class="absolute inset-0 bg-brand-500/15" />
        <span v-if="asset.platformTags.length" class="absolute left-2 top-2 flex gap-1">
          <UiPlatformBadge v-for="p in asset.platformTags" :key="p" :platform="p" size="xs" />
        </span>
        <span v-if="asset.status === 'trashed' && asset.purgeAt" class="absolute inset-x-2 bottom-2 truncate rounded-lg bg-ink/75 px-2 py-1 text-[0.6875rem] text-white">
          {{ t('media.purgeOn', { date: formatDateTime(asset.purgeAt, locale, { day: 'numeric', month: 'short' }) }) }}
        </span>
      </div>
      <div class="min-w-0 px-3 py-2.5">
        <p class="truncate text-sm font-semibold">{{ asset.displayName }}</p>
        <p class="truncate text-xs text-muted tabular-nums">{{ meta }}</p>
        <p v-if="folderLabel" class="mt-0.5 flex items-center gap-1 truncate text-xs text-muted"><Folder class="size-3 shrink-0" /><span class="truncate">{{ t('media.folders.inFolder', { name: folderLabel }) }}</span></p>
      </div>
    </button>
    <!-- Checkbox: always visible on touch screens and while selecting, on hover otherwise -->
    <button v-tip="t('media.select')" v-if="selectable" type="button" role="checkbox" :aria-checked="!!selected" :aria-label="t('media.selectOne', { name: asset.displayName })"
      class="absolute right-2 top-2 grid size-7 place-items-center rounded-full border-2 shadow-sm transition"
      :class="[selected ? 'border-brand-500 bg-brand-500 text-white' : 'border-white bg-black/25 text-transparent hover:bg-black/40', selecting || selected ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100']"
      data-test="select" @click.stop="emit('toggle')">
      <Check class="size-4" />
    </button>
  </div>
</template>
