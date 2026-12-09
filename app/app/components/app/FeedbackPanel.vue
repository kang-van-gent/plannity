<script setup lang="ts">
import { Bug, Flag, LifeBuoy, Lightbulb, Star } from '@lucide/vue'
import { gsap } from 'gsap'
import type { FeedbackType } from '~/types/support'
import { isApiError } from '~/services/api/contract'

// One entry point for feedback and support (01-super-admin-panel.md §5). Tickets land in the staff
// console; the user follows replies in My requests. Only the page path and known ids are attached.
const props = defineProps<{ open: boolean; contentId?: string | null; campaignId?: string | null; initialType?: FeedbackType }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const route = useRoute()

const TYPES: { key: FeedbackType; icon: typeof Bug }[] = [
  { key: 'BUG', icon: Bug }, { key: 'FEATURE', icon: Lightbulb }, { key: 'SUPPORT', icon: LifeBuoy }, { key: 'GENERAL', icon: Star },
]
const types = computed(() => (props.campaignId ? [{ key: 'CAMPAIGN_ISSUE' as FeedbackType, icon: Flag }, ...TYPES] : TYPES))

const type = ref<FeedbackType>('GENERAL')
const subject = ref('')
const description = ref('')
const rating = ref(0)
const hover = ref(0)
const saving = ref(false)
const errors = ref<Record<string, string>>({})

function reset() {
  type.value = props.initialType ?? (props.campaignId ? 'CAMPAIGN_ISSUE' : props.contentId ? 'GENERAL' : 'BUG')
  subject.value = ''; description.value = ''; rating.value = 0; errors.value = {}
}
watch(() => props.open, (v) => { if (v) reset() })

function pick(n: number, e: MouseEvent) {
  rating.value = rating.value === n ? 0 : n
  if (!prefersReducedMotion()) gsap.fromTo(e.currentTarget as HTMLElement, { scale: 0.6, rotate: -30 }, { scale: 1, rotate: 0, duration: 0.5, ease: 'back.out(3)' })
}

const dirty = computed(() => !!subject.value.trim() || !!description.value.trim() || rating.value > 0)
const title = computed(() => (props.campaignId && type.value === 'CAMPAIGN_ISSUE' ? t('feedback.report') : t('feedback.title')))
const subtitle = computed(() => (type.value === 'CAMPAIGN_ISSUE' ? t('feedback.reportSubtitle') : t('feedback.subtitle')))

async function submit() {
  errors.value = {}
  const text = description.value.trim()
  // A star rating alone is still a valid general feedback (the old flow).
  if (text.length < 5 && !(type.value === 'GENERAL' && rating.value)) { errors.value = { description: t('feedback.descriptionShort') }; return }
  saving.value = true
  try {
    const ticket = await api.feedback.create({
      type: type.value,
      subject: subject.value.trim() || undefined,
      description: text || t(`feedback.types.${type.value}`),
      rating: rating.value || null,
      route: route.path,
      contentId: props.contentId ?? null,
      campaignId: props.campaignId ?? null,
      contextRef: { ...(props.contentId ? { contentId: props.contentId } : {}), ...(props.campaignId ? { campaignId: props.campaignId } : {}) },
    })
    notify.success(t('feedback.sent'), t('feedback.sentBody'), { action: { label: t('feedback.view'), handler: () => navigateTo(`/app/feedback/${ticket.id}`) } })
    emit('close')
  } catch (e) {
    if (isApiError(e) && Object.keys(e.fieldErrors).length) errors.value = Object.fromEntries(Object.keys(e.fieldErrors).map((k) => [k, t('feedback.descriptionShort')]))
    notify.fromError(e, { retry: submit })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <SidePanel :open="open" size="sm" :title="title" :subtitle="subtitle" :dirty="dirty" @close="emit('close')">
    <fieldset>
      <legend class="label">{{ t('feedback.typeLabel') }}</legend>
      <div class="grid gap-2" role="radiogroup" :aria-label="t('feedback.typeLabel')">
        <button v-for="opt in types" :key="opt.key" type="button" role="radio" :aria-checked="type === opt.key"
          class="flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition"
          :class="type === opt.key ? 'border-brand-500 bg-brand-500/5 ring-1 ring-brand-500' : 'border-line hover:bg-surface-2'" @click="type = opt.key; errors = {}">
          <component :is="opt.icon" class="mt-0.5 size-5 shrink-0" :class="type === opt.key ? 'text-brand-500' : 'text-muted'" />
          <span class="min-w-0">
            <span class="block text-sm font-semibold text-ink">{{ t(`feedback.types.${opt.key}`) }}</span>
            <span class="block text-xs text-muted">{{ t(`feedback.typeHints.${opt.key}`) }}</span>
          </span>
        </button>
      </div>
    </fieldset>

    <div v-if="type === 'GENERAL'">
      <p class="label">{{ t('feedback.ratingOptional') }}</p>
      <div class="flex gap-1" role="radiogroup" :aria-label="t('feedback.rating')">
        <button v-for="n in 5" :key="n" type="button" role="radio" :aria-checked="rating === n" :aria-label="`${n}/5`"
          class="rounded-xl p-1.5 transition hover:bg-surface-2" @mouseenter="hover = n" @mouseleave="hover = 0" @click="pick(n, $event)">
          <Star class="size-7 transition" :class="(hover || rating) >= n ? 'fill-sun text-sun' : 'text-line'" />
        </button>
      </div>
    </div>

    <div v-if="type !== 'GENERAL'">
      <label class="label" for="fb-subject">{{ t('feedback.subject') }} <span class="text-muted">· {{ t('common.optional') }}</span></label>
      <input id="fb-subject" v-model="subject" class="input" maxlength="160" :placeholder="t('feedback.subjectPh')">
    </div>
    <div>
      <label class="label" for="fb-description">{{ t('feedback.description') }}</label>
      <textarea id="fb-description" v-model="description" class="input" maxlength="5000" rows="6" :placeholder="t(`feedback.descriptionPh.${type}`)"
        :aria-invalid="!!errors.description" :aria-describedby="errors.description ? 'fb-description-err' : undefined" />
      <p v-if="errors.description" id="fb-description-err" class="field-error">{{ errors.description }}</p>
      <p class="mt-1.5 text-xs text-muted">{{ t('feedback.contextNote') }}</p>
    </div>
    <NuxtLink to="/app/feedback" class="text-sm font-medium text-brand-500 hover:underline" @click="emit('close')">{{ t('feedback.myRequests') }} →</NuxtLink>

    <template #footer="{ close }">
      <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
      <button type="button" class="btn-primary" :disabled="saving" @click="submit">{{ saving ? t('common.saving') : t('feedback.send') }}</button>
    </template>
  </SidePanel>
</template>
