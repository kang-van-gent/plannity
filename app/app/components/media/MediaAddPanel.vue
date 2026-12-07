<script setup lang="ts">
import { CheckCircle2, CircleAlert, CloudUpload, Info, Link2, Loader2, ShieldAlert, Video } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { MEDIA_PLATFORMS, type MediaAsset, type MediaKind, type MediaPlatform, type MediaPolicy } from '~/types'

/**
 * Add media (plannity-hybrid-media-spec.md §4): two tabs, "External link" first.
 * A link is saved as text only — Plannity never downloads, previews or checks it,
 * and it is never posted automatically. "Upload file" hands over to the
 * library's own image upload (native video is a closed beta and off).
 *
 * `linkOnly` hides the upload tab (adding a link straight from a post).
 */
const props = defineProps<{ open: boolean; brandId: string; policy: MediaPolicy | null; folderId?: string | null; folderName?: string | null; linkOnly?: boolean }>()
const emit = defineEmits<{ close: []; added: [MediaAsset]; browse: [] }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const uid = useId()

const tab = ref<'link' | 'upload'>('link')
const url = ref('')
const title = ref('')
const kind = ref<MediaKind | null>(null)
const tags = ref<MediaPlatform[]>([])
const width = ref('')
const height = ref('')
const duration = ref('')
const busy = ref(false)
const serverError = ref<{ field: string; reason: string } | null>(null)
let idem = ''

watch(() => props.open, (open) => {
  if (!open) return
  tab.value = 'link'
  url.value = ''; title.value = ''; kind.value = null; tags.value = []; width.value = ''; height.value = ''; duration.value = ''
  serverError.value = null
  idem = crypto.randomUUID()
})

/** Instant feedback while typing; the server checks again (and is the one that decides). */
const check = computed(() => (url.value.trim() ? checkExternalUrl(url.value) : null))
const linkOk = computed(() => !!check.value?.ok)
const urlError = computed(() => {
  if (serverError.value?.field === 'url') return t(`media.ext.reasons.${serverError.value.reason}`)
  if (serverError.value?.field === 'purpose') return t('media.ext.reasons.mismatch')
  const c = check.value
  return c && !c.ok && url.value.trim().length > 8 ? t(`media.ext.reasons.${c.reason}`) : ''
})
watch(url, () => { serverError.value = null })
/** Default type follows the link: a Drive/Dropbox file is usually a video; a social link is a post. */
const effectiveKind = computed<MediaKind>(() => kind.value ?? (check.value?.ok && check.value.purpose === 'published_post' ? 'link' : 'video'))
const num = (v: string) => (v.trim() === '' ? null : Number(v))
const sizeInvalid = computed(() => (width.value.trim() === '') !== (height.value.trim() === ''))
const canSave = computed(() => linkOk.value && !!title.value.trim() && !busy.value && !sizeInvalid.value)
const dirty = computed(() => !!(url.value || title.value || width.value || height.value || duration.value || tags.value.length))
const toggle = (p: MediaPlatform) => { tags.value = tags.value.includes(p) ? tags.value.filter((x) => x !== p) : [...tags.value, p] }

async function save() {
  if (!canSave.value) return
  busy.value = true
  try {
    const asset = await api.media.createExternal(props.brandId, {
      title: title.value.trim(), url: url.value.trim(), mediaKind: effectiveKind.value, platformTags: tags.value, folderId: props.folderId ?? null,
      width: num(width.value), height: num(height.value), durationSeconds: num(duration.value), idempotencyKey: idem,
    })
    notify.success(t('media.ext.saved'))
    emit('added', asset)
  } catch (e) {
    const f = isApiError(e) ? Object.entries(e.fieldErrors)[0] : undefined
    if (f && (f[0] === 'url' || f[0] === 'purpose')) serverError.value = { field: f[0], reason: f[1] }
    else notify.fromError(e)
  } finally { busy.value = false }
}
</script>

<template>
  <SidePanel :open="open" :title="t('media.ext.addTitle')" :subtitle="folderName ? t('media.folders.in', { place: folderName }) : t('media.ext.addSubtitle')" :dirty="dirty" @close="emit('close')">
    <div v-if="!linkOnly" class="segmented mb-5 w-full" role="tablist">
      <button type="button" role="tab" class="flex-1" :aria-selected="tab === 'link'" :aria-pressed="tab === 'link'" data-test="tab-link" @click="tab = 'link'"><Link2 class="mr-1.5 inline size-4" />{{ t('media.ext.tabs.link') }}</button>
      <button type="button" role="tab" class="flex-1" :aria-selected="tab === 'upload'" :aria-pressed="tab === 'upload'" data-test="tab-upload" @click="tab = 'upload'"><CloudUpload class="mr-1.5 inline size-4" />{{ t('media.ext.tabs.upload') }}</button>
    </div>

    <!-- External link -->
    <form v-if="tab === 'link'" :id="`${uid}-form`" class="space-y-4" @submit.prevent="save">
      <p v-if="policy && !policy.externalLinksEnabled" class="flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-sm text-muted"><CircleAlert class="mt-0.5 size-4 shrink-0" />{{ t('media.ext.disabled') }}</p>
      <div>
        <label class="label" :for="`${uid}-url`">{{ t('media.ext.url') }}</label>
        <input :id="`${uid}-url`" v-model="url" type="url" inputmode="url" autocomplete="off" spellcheck="false" class="input" :class="urlError && 'input-error'" :placeholder="t('media.ext.urlPh')" maxlength="2048" required autofocus data-test="ext-url">
        <p v-if="urlError" class="field-error" role="alert" data-test="ext-url-error">{{ urlError }}</p>
        <p v-else-if="check?.ok" class="mt-1.5 flex items-center gap-1.5 text-xs text-success" data-test="ext-detected">
          <CheckCircle2 class="size-3.5" />{{ t('media.ext.detected', { provider: providerLabel(check.provider), purpose: t(`media.ext.purpose.${check.purpose}`) }) }}
        </p>
      </div>
      <div>
        <label class="label" :for="`${uid}-title`">{{ t('media.ext.title') }}</label>
        <input :id="`${uid}-title`" v-model="title" class="input" maxlength="120" :placeholder="t('media.ext.titlePh')" required data-test="ext-title">
      </div>
      <div>
        <span class="label">{{ t('media.ext.kind') }}</span>
        <div class="flex flex-wrap gap-2" role="radiogroup" :aria-label="t('media.ext.kind')">
          <button v-for="k in (['video', 'image', 'link'] as MediaKind[])" :key="k" type="button" role="radio" :aria-checked="effectiveKind === k"
            class="chip border py-1.5 transition" :class="effectiveKind === k ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" @click="kind = k">
            {{ t(`media.ext.kinds.${k}`) }}
          </button>
        </div>
      </div>
      <div>
        <span class="label">{{ t('media.platforms') }}</span>
        <div class="flex flex-wrap gap-2" role="group" :aria-label="t('media.platforms')">
          <button v-for="p in MEDIA_PLATFORMS" :key="p" type="button" class="chip gap-1.5 border py-1.5 transition"
            :class="tags.includes(p) ? 'border-brand-500 bg-brand-500/10 text-fg' : 'border-line text-muted hover:bg-surface-2'" :aria-pressed="tags.includes(p)" @click="toggle(p)">
            <UiPlatformBadge :platform="p" size="xs" />{{ PLATFORM_META[p].label }}
          </button>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="label" :for="`${uid}-w`">{{ t('media.ext.size') }}</label>
          <div class="flex items-center gap-1.5">
            <input :id="`${uid}-w`" v-model="width" type="number" min="1" max="20000" inputmode="numeric" class="input" :class="sizeInvalid && 'input-error'" placeholder="1080" :aria-label="t('media.info.dimensions')">
            <span class="text-muted">×</span>
            <input v-model="height" type="number" min="1" max="20000" inputmode="numeric" class="input" :class="sizeInvalid && 'input-error'" placeholder="1920" :aria-label="t('media.info.dimensions')">
          </div>
          <p class="hint">{{ t('media.ext.sizeHint') }}</p>
        </div>
        <div>
          <label class="label" :for="`${uid}-d`">{{ t('media.ext.duration') }}</label>
          <input :id="`${uid}-d`" v-model="duration" type="number" min="1" max="86400" step="1" inputmode="numeric" class="input" placeholder="30">
          <p class="hint">{{ t('media.ext.durationHint') }}</p>
        </div>
      </div>
      <div class="space-y-2 rounded-2xl bg-surface-2 p-3 text-sm" data-test="ext-notice">
        <p class="flex items-start gap-2"><Info class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('media.ext.notice') }}</p>
        <p class="flex items-start gap-2 text-muted"><ShieldAlert class="mt-0.5 size-4 shrink-0" />{{ t('media.ext.privacy') }}</p>
      </div>
    </form>

    <!-- Upload file: the library's own image upload. Native video stays off (closed beta). -->
    <div v-else class="space-y-4">
      <p class="text-sm">{{ t('media.ext.uploadBody') }}</p>
      <p v-if="!policy?.nativeVideoEnabled" class="flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-sm text-muted" data-test="video-off"><Video class="mt-0.5 size-4 shrink-0" />{{ t('media.ext.videoOff') }}</p>
      <p v-if="policy && !policy.uploadsEnabled" class="flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-sm text-muted"><CircleAlert class="mt-0.5 size-4 shrink-0" />{{ t('media.disabled') }}</p>
      <button v-else type="button" class="btn-secondary w-full" :disabled="!policy?.canUpload" @click="emit('browse')"><CloudUpload class="size-4" />{{ t('media.browse') }}</button>
    </div>

    <template #footer>
      <button v-if="tab === 'link'" type="submit" :form="`${uid}-form`" class="btn-primary w-full" :disabled="!canSave || (policy ? !policy.externalLinksEnabled : false)" data-test="ext-save">
        <Loader2 v-if="busy" class="size-4 animate-spin" /><Link2 v-else class="size-4" />{{ t('media.ext.save') }}
      </button>
    </template>
  </SidePanel>
</template>
