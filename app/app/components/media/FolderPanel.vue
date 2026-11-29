<script setup lang="ts">
import { ArchiveX, FolderInput, FolderUp, Loader2, Trash2 } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { MediaFolder } from '~/types'

/**
 * One folder's settings: rename, move, delete. A folder that still holds
 * files is never deleted silently — the person chooses: move them up one
 * level, or to the trash.
 */
const props = defineProps<{ folder: MediaFolder | null; folders: MediaFolder[]; canTrash: boolean; trashDays: number }>()
const emit = defineEmits<{ close: []; changed: [MediaFolder]; deleted: [MediaFolder]; move: [MediaFolder] }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const name = ref('')
const busy = ref<'rename' | 'delete' | 'move' | 'trash' | null>(null)
const choosing = ref(false)
watch(() => props.folder?.id, () => { name.value = props.folder?.name ?? ''; choosing.value = false }, { immediate: true })

const subtree = computed(() => {
  if (!props.folder) return []
  const out = [props.folder]
  for (let i = 0; i < out.length; i++) out.push(...props.folders.filter((f) => f.parentId === out[i]!.id))
  return out
})
const filesInside = computed(() => subtree.value.reduce((n, f) => n + f.fileCount, 0))
const parentName = computed(() => props.folders.find((f) => f.id === props.folder?.parentId)?.name ?? t('media.title'))
const dirty = computed(() => !!props.folder && name.value.trim() !== props.folder.name)

function folderError(e: unknown) {
  const why = isApiError(e) ? e.fieldErrors.name ?? e.fieldErrors.parentId : undefined
  if (why) notify.warning(t(`media.folders.errors.${why}`, { n: 8 }))
  else notify.fromError(e)
}

async function rename() {
  const f = props.folder
  if (!f || !dirty.value || !name.value.trim()) return
  busy.value = 'rename'
  try {
    emit('changed', await api.media.updateFolder(f.id, { name: name.value.trim(), revision: f.revision }))
    notify.success(t('media.folders.renamed'))
  } catch (e) { folderError(e) } finally { busy.value = null }
}

async function remove(files?: 'move' | 'trash') {
  const f = props.folder
  if (!f) return
  if (!files && filesInside.value) { choosing.value = true; return }
  if (!files) {
    const sub = subtree.value.length - 1
    const ok = await notify.confirm({
      title: t('media.folders.deleteConfirm'), tone: 'danger', confirmLabel: t('media.folders.delete'),
      message: sub ? t('media.folders.deleteEmptySub', { name: f.name, n: sub }) : t('media.folders.deleteEmptyBody', { name: f.name }),
    })
    if (!ok) return
  }
  busy.value = files ?? 'delete'
  try {
    await api.media.deleteFolder(f.id, files)
    emit('deleted', f)
    notify.success(t('media.folders.deleted'))
  } catch (e) {
    if (isApiError(e) && e.code === 'FOLDER_NOT_EMPTY') choosing.value = true // someone added files meanwhile
    else notify.fromError(e)
  } finally { busy.value = null }
}
</script>

<template>
  <SidePanel :open="!!folder" size="sm" :title="folder?.name ?? ''" :subtitle="t('media.folders.title')" :dirty="dirty" @close="emit('close')">
    <template v-if="folder">
      <form @submit.prevent="rename">
        <label class="label" for="folder-name">{{ t('media.folders.name') }}</label>
        <div class="flex gap-2">
          <input id="folder-name" v-model="name" class="input" maxlength="80" required>
          <button type="submit" class="btn-primary shrink-0" :disabled="!dirty || !name.trim() || !!busy" data-test="folder-rename">
            <Loader2 v-if="busy === 'rename'" class="size-4 animate-spin" />{{ t('media.folders.rename') }}
          </button>
        </div>
      </form>
      <p class="mt-2 text-xs text-muted">{{ t('media.folders.in', { place: parentName }) }} · {{ t('media.folders.files', { n: folder.fileCount }) }} · {{ t('media.folders.subfolders', { n: folder.folderCount }) }}</p>

      <div class="mt-5 grid gap-2">
        <button type="button" class="btn-secondary justify-start" :disabled="!!busy" data-test="folder-move" @click="emit('move', folder)"><FolderInput class="size-4" />{{ t('media.folders.moveTo') }}</button>
        <button v-if="!choosing" type="button" class="btn-secondary justify-start text-danger" :disabled="!!busy" data-test="folder-delete" @click="remove()">
          <Loader2 v-if="busy === 'delete'" class="size-4 animate-spin" /><Trash2 v-else class="size-4" />{{ t('media.folders.delete') }}
        </button>
      </div>

      <!-- Not empty: say what happens to the files -->
      <section v-if="choosing" v-anim class="mt-4 rounded-2xl border border-warning/40 bg-warning/10 p-4" data-test="folder-not-empty">
        <p class="font-semibold">{{ t('media.folders.notEmpty', { name: folder.name, n: filesInside }) }}</p>
        <p class="text-sm text-muted">{{ t('media.folders.notEmptyBody') }}</p>
        <div class="mt-3 grid gap-2">
          <button type="button" class="flex items-start gap-3 rounded-xl border border-line bg-surface p-3 text-left transition hover:border-brand-400" :disabled="!!busy" data-test="folder-delete-move" @click="remove('move')">
            <Loader2 v-if="busy === 'move'" class="mt-0.5 size-4 shrink-0 animate-spin" /><FolderUp v-else class="mt-0.5 size-4 shrink-0 text-brand-500" />
            <span><span class="block text-sm font-semibold">{{ t('media.folders.moveUp', { place: parentName }) }}</span><span class="block text-xs text-muted">{{ t('media.folders.moveUpHint') }}</span></span>
          </button>
          <button v-if="canTrash" type="button" class="flex items-start gap-3 rounded-xl border border-line bg-surface p-3 text-left transition hover:border-danger" :disabled="!!busy" data-test="folder-delete-trash" @click="remove('trash')">
            <Loader2 v-if="busy === 'trash'" class="mt-0.5 size-4 shrink-0 animate-spin" /><ArchiveX v-else class="mt-0.5 size-4 shrink-0 text-danger" />
            <span><span class="block text-sm font-semibold">{{ t('media.folders.toTrash') }}</span><span class="block text-xs text-muted">{{ t('media.folders.toTrashHint', { n: trashDays }) }}</span></span>
          </button>
          <button type="button" class="btn-ghost btn-sm justify-self-start" @click="choosing = false">{{ t('common.cancel') }}</button>
        </div>
      </section>
    </template>
  </SidePanel>
</template>
