<script setup lang="ts">
import { ArrowUpCircle, Check, CheckCircle2, CircleAlert, ExternalLink, Hand, Image as ImageIcon, Link2, Loader2, MessageSquareWarning, Plus, RotateCcw, Video, X } from '@lucide/vue'
import type { ContentMediaState, MediaAsset, MediaReadiness, MediaReference, PublishDestination } from '~/types'

/**
 * Library media on one platform of a post (plannity-hybrid-media-spec.md §3–4, §11).
 *  - Each item is an exact revision; a newer revision is offered, never applied silently.
 *  - Its review belongs to this platform only; switching revision starts it again.
 *  - Readiness is shown in separate parts (review · posting by hand · automatic posting).
 *  - Links open at their source in a new tab; nothing is fetched or played here.
 * The parent loads the post's media state once and passes this platform's part.
 */
const props = defineProps<{
  dest: PublishDestination
  references: MediaReference[]
  readiness: MediaReadiness | null
  brandId: string
  canEdit: boolean
  max: number
}>()
const emit = defineEmits<{ state: [ContentMediaState] }>()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()

const label = computed(() => PLATFORM_META[props.dest.platform].label)
const locked = computed(() => LOCKED_DEST_STATUSES.includes(props.dest.status))
const editable = computed(() => props.canEdit && !locked.value)
const canReview = computed(() => props.canEdit && props.dest.status !== 'published' && props.dest.status !== 'publishing')
const busy = ref<string | null>(null)
const iconOf = (r: MediaReference) => (r.kind === 'video' ? Video : r.kind === 'link' ? Link2 : ImageIcon)
const hasExternal = computed(() => props.references.some((r) => r.revision?.source === 'external'))
const unknownMeta = computed(() => props.references.some((r) => r.revision?.source === 'external' && (!r.revision.width || !r.revision.durationMs) && r.kind === 'video'))

async function act(key: string, fn: () => Promise<ContentMediaState>, ok?: string) {
  busy.value = key
  try {
    emit('state', await fn())
    if (ok) notify.success(ok)
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}

// ---- add from the library (or a new link, attached right away)
const pickerOpen = ref(false)
const linkOpen = ref(false)
const pickingId = ref<string | null>(null)
async function attach(a: MediaAsset) {
  pickingId.value = a.id
  await act(`attach:${a.id}`, () => api.postMedia.attach(props.dest.id, { assetId: a.id, versionId: a.versionId ?? undefined }), t('postMedia.added', { p: label.value }))
  pickingId.value = null
  pickerOpen.value = false
  linkOpen.value = false
}
const policyQ = useQuery(() => api.media.policy(props.brandId), { watch: [() => props.brandId], immediate: false })
function openLink() { pickerOpen.value = false; linkOpen.value = true; void policyQ.refresh({ silent: true }) }

// ---- review
const noteFor = ref<string | null>(null)
const note = ref('')
function startChanges(r: MediaReference) { noteFor.value = r.id; note.value = '' }
const review = (r: MediaReference, action: 'approve' | 'request_changes' | 'reset') =>
  act(`review:${r.id}`, () => api.postMedia.review(props.dest.id, r.id, action, action === 'request_changes' ? note.value.trim() : undefined),
    action === 'approve' ? t('postMedia.review.approvedMsg', { p: label.value }) : action === 'request_changes' ? t('postMedia.review.changesMsg') : undefined)
    .then(() => { if (action === 'request_changes') noteFor.value = null })
const detach = (r: MediaReference) => act(`detach:${r.id}`, () => api.postMedia.detach(props.dest.id, r.id), t('postMedia.removed'))
const useLatest = (r: MediaReference) => act(`rev:${r.id}`, () => api.postMedia.switchRevision(props.dest.id, r.id, r.latestVersionId!), t('postMedia.switched', { n: r.latestRevisionNumber ?? '' }))

const reviewTone = { pending: 'bg-warning/15 text-amber-700 dark:text-warning', approved: 'bg-success/15 text-success', changes_requested: 'bg-danger/10 text-danger' } as const
</script>

<template>
  <div v-if="references.length || editable" class="mt-3 rounded-2xl bg-surface-2/60 p-3" :data-dest-media="dest.platform">
    <div class="flex flex-wrap items-center gap-2">
      <p class="text-xs font-bold uppercase tracking-wider text-muted">{{ t('postMedia.title') }}</p>
      <template v-if="readiness && references.length">
        <span class="chip py-0.5" :class="readiness.review === 'approved' ? 'bg-success/15 text-success' : readiness.review === 'changes_requested' ? 'bg-danger/10 text-danger' : 'bg-warning/15 text-amber-700 dark:text-warning'" data-test="readiness-review">
          {{ t(`postMedia.readiness.review.${readiness.review}`) }}
        </span>
        <span class="chip py-0.5" :class="readiness.manual === 'ready' ? 'bg-surface text-fg' : 'bg-surface text-muted'" data-test="readiness-manual"><Hand class="size-3" />{{ t(`postMedia.readiness.manual.${readiness.manual}`) }}</span>
        <span v-if="readiness.api !== 'none'" class="chip bg-surface py-0.5 text-muted" data-test="readiness-api">{{ t(`postMedia.readiness.api.${readiness.api}`) }}</span>
      </template>
      <span class="flex-1" />
      <button v-if="editable && references.length < max" type="button" class="btn-ghost btn-sm" data-test="media-add" @click="pickerOpen = true"><Plus class="size-4" />{{ t('postMedia.add') }}</button>
    </div>
    <p v-if="!references.length" class="mt-1 text-xs text-muted">{{ t('postMedia.hint') }}</p>

    <ul v-else class="mt-2 space-y-2">
      <li v-for="r in references" :key="r.id" class="rounded-xl border border-line bg-surface p-2.5" :data-ref="r.id">
        <div class="flex items-start gap-2.5">
          <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted"><component :is="iconOf(r)" class="size-4" /></span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-semibold">{{ r.title ?? '—' }}</p>
            <p class="truncate text-xs text-muted">
              {{ [r.revision?.source === 'external' ? providerLabel(r.revision.externalProvider) : t('media.filters.native'), r.revision ? t('postMedia.revision', { n: r.revision.number }) : '',
                  r.revision?.width && r.revision?.height ? `${r.revision.width}×${r.revision.height}` : '', formatDuration(r.revision?.durationMs)].filter(Boolean).join(' · ') }}
            </p>
          </div>
          <span class="chip shrink-0 py-0.5" :class="reviewTone[r.reviewStatus]" :data-review="r.reviewStatus">{{ t(`postMedia.review.${r.reviewStatus}`) }}</span>
        </div>
        <p v-if="r.reviewNote" class="mt-2 flex items-start gap-1.5 rounded-lg bg-danger/5 p-2 text-xs"><MessageSquareWarning class="mt-0.5 size-3.5 shrink-0 text-danger" />{{ r.reviewNote }}</p>
        <p v-if="r.reviewedBy && r.reviewedAt && r.reviewStatus !== 'pending'" class="mt-1 text-[0.6875rem] text-muted">{{ t('postMedia.review.by', { name: r.reviewedBy.name, when: formatDateTime(r.reviewedAt, locale) }) }}</p>

        <!-- A newer revision exists: offered, never applied by itself -->
        <div v-if="r.latestVersionId && r.latestVersionId !== r.versionId && r.assetStatus === 'ready'" class="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-sky/10 p-2 text-xs">
          <ArrowUpCircle class="size-3.5 text-sky-700 dark:text-sky" />{{ t('postMedia.newer', { n: r.latestRevisionNumber ?? '' }) }}
          <button v-if="editable" type="button" class="btn-ghost btn-sm !py-0.5" :disabled="!!busy" @click="useLatest(r)">{{ t('postMedia.useNewer', { n: r.latestRevisionNumber ?? '' }) }}</button>
        </div>

        <!-- Request changes: a note is required -->
        <form v-if="noteFor === r.id" class="mt-2 flex flex-wrap gap-2" @submit.prevent="review(r, 'request_changes')">
          <input v-model="note" class="input min-w-0 flex-1 !py-1.5 text-sm" maxlength="1000" :placeholder="t('postMedia.review.notePh')" :aria-label="t('postMedia.review.note')" autofocus required>
          <button type="submit" class="btn-primary btn-sm" :disabled="!note.trim() || !!busy">{{ t('postMedia.review.send') }}</button>
          <button type="button" class="btn-ghost btn-sm" @click="noteFor = null"><X class="size-4" /></button>
        </form>

        <div class="mt-2 flex flex-wrap items-center gap-1.5">
          <a v-if="r.revision?.externalUrl" :href="r.revision.externalUrl" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="btn-secondary btn-sm" data-test="ref-open">
            <ExternalLink class="size-3.5" />{{ t('postMedia.open') }}
          </a>
          <template v-if="canReview && noteFor !== r.id">
            <button v-if="r.reviewStatus !== 'approved'" type="button" class="btn-secondary btn-sm" :disabled="!!busy" data-test="ref-approve" @click="review(r, 'approve')">
              <Loader2 v-if="busy === `review:${r.id}`" class="size-3.5 animate-spin" /><Check v-else class="size-3.5" />{{ t('postMedia.review.approve') }}
            </button>
            <button v-if="r.reviewStatus !== 'changes_requested'" type="button" class="btn-ghost btn-sm" :disabled="!!busy" data-test="ref-changes" @click="startChanges(r)">{{ t('postMedia.review.requestChanges') }}</button>
            <button v-if="r.reviewStatus !== 'pending'" type="button" class="btn-ghost btn-sm" :disabled="!!busy" @click="review(r, 'reset')"><RotateCcw class="size-3.5" />{{ t('postMedia.review.reset') }}</button>
          </template>
          <span class="flex-1" />
          <button v-if="editable" v-tip="t('postMedia.remove', { p: label })" type="button" class="btn-ghost btn-sm text-muted" :aria-label="t('postMedia.remove', { p: label })" :disabled="!!busy" data-test="ref-remove" @click="detach(r)">
            <Loader2 v-if="busy === `detach:${r.id}`" class="size-3.5 animate-spin" /><X v-else class="size-3.5" />
          </button>
        </div>
      </li>
    </ul>

    <ul v-if="references.length" class="mt-2 space-y-0.5 text-xs text-muted">
      <li v-if="hasExternal" class="flex items-start gap-1.5"><CircleAlert class="mt-0.5 size-3 shrink-0 text-warning" />{{ t('postMedia.mutable') }}</li>
      <li v-if="unknownMeta" class="flex items-start gap-1.5"><CircleAlert class="mt-0.5 size-3 shrink-0" />{{ t('postMedia.unknownMeta') }}</li>
      <li v-if="dest.platform === 'tiktok'" class="flex items-start gap-1.5"><Hand class="mt-0.5 size-3 shrink-0" />{{ t('postMedia.tiktokManual') }}</li>
      <li v-if="locked" class="flex items-start gap-1.5"><CheckCircle2 class="mt-0.5 size-3 shrink-0" />{{ t('postMedia.locked') }}</li>
    </ul>

    <MediaPickerPanel :open="pickerOpen" :brand-id="brandId" :title="t('postMedia.pickerTitle', { p: label })" :exclude-version-ids="references.map((r) => r.versionId)" :busy-id="pickingId"
      @close="pickerOpen = false" @pick="attach" @new-link="openLink" />
    <MediaAddPanel :open="linkOpen" :brand-id="brandId" :policy="policyQ.data.value ?? null" link-only @close="linkOpen = false" @added="attach" />
  </div>
</template>
