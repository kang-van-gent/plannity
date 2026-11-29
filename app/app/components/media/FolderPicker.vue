<script setup lang="ts">
import { CheckCircle2, Folder, FolderOpen, Images, Loader2 } from '@lucide/vue'
import type { MediaFolder } from '~/types'

/**
 * "Move to…": the brand's folder tree in a side panel. Folders in `disabledIds`
 * (a folder being moved and everything inside it) can't be picked.
 */
const props = defineProps<{ open: boolean; folders: MediaFolder[]; title: string; subtitle?: string; current: string | null; disabledIds?: string[]; busy?: boolean }>()
const emit = defineEmits<{ close: []; pick: [string | null] }>()
const { t } = useLocale()
const picked = ref<string | null | undefined>(undefined)
watch(() => props.open, (o) => { if (o) picked.value = undefined })

/** Depth-first rows, siblings by name. */
const rows = computed(() => {
  const out: { f: MediaFolder; depth: number }[] = []
  const walk = (parentId: string | null, depth: number) => {
    for (const f of props.folders.filter((x) => x.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ f, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
})
const disabled = (id: string | null) => id !== null && !!props.disabledIds?.includes(id)
</script>

<template>
  <SidePanel :open="open" size="sm" :title="title" :subtitle="subtitle" :guard="false" @close="emit('close')">
    <div class="space-y-1" role="radiogroup" :aria-label="title" data-test="folder-picker">
      <button type="button" role="radio" :aria-checked="picked === null" class="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition"
        :class="picked === null ? 'bg-brand-500/10 text-fg ring-1 ring-brand-500' : 'hover:bg-surface-2'" data-pick="root" @click="picked = null">
        <Images class="size-4 shrink-0 text-brand-500" /><span class="min-w-0 flex-1 truncate">{{ t('media.title') }} · {{ t('media.folders.topLevel') }}</span>
        <span v-if="current === null" class="chip bg-surface-2 py-0.5 text-[0.6875rem] text-muted">{{ t('media.picker.current') }}</span>
        <CheckCircle2 v-if="picked === null" class="size-4 shrink-0 text-brand-500" />
      </button>
      <button v-for="r in rows" :key="r.f.id" type="button" role="radio" :aria-checked="picked === r.f.id" :disabled="disabled(r.f.id)"
        class="flex w-full items-center gap-2.5 rounded-xl py-2.5 pr-3 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-40"
        :class="picked === r.f.id ? 'bg-brand-500/10 font-semibold text-fg ring-1 ring-brand-500' : 'hover:bg-surface-2'" :style="{ paddingLeft: `${0.75 + (r.depth + 1) * 1.1}rem` }"
        :data-pick="r.f.id" @click="picked = r.f.id">
        <FolderOpen v-if="picked === r.f.id" class="size-4 shrink-0 text-brand-500" /><Folder v-else class="size-4 shrink-0 text-muted" />
        <span class="min-w-0 flex-1 truncate">{{ r.f.name }}</span>
        <span v-if="current === r.f.id" class="chip bg-surface-2 py-0.5 text-[0.6875rem] text-muted">{{ t('media.picker.current') }}</span>
        <CheckCircle2 v-if="picked === r.f.id" class="size-4 shrink-0 text-brand-500" />
      </button>
    </div>
    <template #footer>
      <button type="button" class="btn-primary w-full" :disabled="picked === undefined || picked === current || busy" data-test="pick-confirm" @click="emit('pick', picked ?? null)">
        <Loader2 v-if="busy" class="size-4 animate-spin" />{{ t('media.picker.here') }}
      </button>
    </template>
  </SidePanel>
</template>
