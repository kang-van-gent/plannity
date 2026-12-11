<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, Eye, EyeOff, Lock } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { CREATOR_CATEGORIES, type CreatorCategory, type CreatorProfile, type CreatorProfileInput, type SocialPlatformKey } from '~/types/campboard'

// New creator, two steps (mobile spec §1):
//   1 · who brands see: display name (pre-filled), 1–5 categories, 18+, visibility
//   2 · main channel: platform + handle (+ self-reported followers), or "add later"
// Nothing is saved until "Create profile" / "Skip". If the profile saves but the channel fails,
// only the channel is retried. The step lives in ?step= so browser Back goes 2 → 1.
const props = defineProps<{ profile: CreatorProfile | null }>()
const emit = defineEmits<{ saved: [CreatorProfile]; done: [CreatorProfile] }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const session = useSession()
const route = useRoute()
const router = useRouter()

const MAX_CATS = 5
const step = computed(() => (route.query.step === '2' ? 2 : 1))
function toStep(n: 1 | 2) {
  if (n === 2) return router.push({ query: { ...route.query, step: '2' } })
  // Came from step 1 in this tab: real Back. Opened on step 2 directly: just swap the step.
  const back = (window.history.state as { back?: string } | null)?.back
  return back?.startsWith(route.path) ? router.back() : router.replace({ query: { ...route.query, step: undefined } })
}

const form = reactive<CreatorProfileInput>({
  displayName: props.profile?.displayName ?? session.user.value?.name ?? '', bio: props.profile?.bio ?? '', categories: props.profile ? [...props.profile.categories] : [],
  languages: props.profile ? [...props.profile.languages] : ['th'], region: props.profile?.region ?? null, portfolioLinks: props.profile ? [...props.profile.portfolioLinks] : [],
  rateFromSatang: props.profile?.rateFromSatang ?? null, visibility: props.profile?.visibility ?? 'MARKETPLACE', availability: props.profile?.availability ?? 'AVAILABLE',
  ageConfirmed: props.profile?.ageConfirmed ?? false,
})
const errors = ref<Record<string, string>>({})
// Reloaded on step 2 with nothing picked yet: start at step 1.
onMounted(() => { if (step.value === 2 && !form.categories.length) router.replace({ query: { ...route.query, step: undefined } }) })
const showAll = ref(false)
const FIRST = 6
const visibleCats = computed(() => (showAll.value ? [...CREATOR_CATEGORIES] : CREATOR_CATEGORIES.filter((c, i) => i < FIRST || form.categories.includes(c))))
const limitHit = ref(false)
function toggleCat(c: CreatorCategory) {
  limitHit.value = false
  if (form.categories.includes(c)) form.categories = form.categories.filter((x) => x !== c)
  else if (form.categories.length >= MAX_CATS) limitHit.value = true // the sixth tap keeps the five already picked
  else form.categories = [...form.categories, c]
}

function focusFirst(ids: string[]) { nextTick(() => document.getElementById(ids.find((id) => errors.value[id.replace('ob-', '')]) ?? '')?.focus()) }
function next1() {
  errors.value = {}
  if (!form.displayName.trim()) errors.value.displayName = 'required'
  if (!form.categories.length) errors.value.categories = 'required'
  if (Object.keys(errors.value).length) { focusFirst(['ob-displayName', 'ob-categories']); return }
  toStep(2)
}

// ---- step 2 ----
const PLATFORMS = ['tiktok', 'instagram', 'youtube', 'facebook'] as const
const platform = ref<SocialPlatformKey>('instagram')
const handle = ref('')
const followers = ref('')
const busy = ref<'create' | 'skip' | null>(null)
const saved = ref<CreatorProfile | null>(props.profile)

async function saveProfile(): Promise<CreatorProfile | null> {
  if (saved.value && props.profile === null) return saved.value // already saved in this flow: retry only the channel
  try {
    const p = await api.campboard.creator.save({ ...form, displayName: form.displayName.trim() })
    saved.value = p
    emit('saved', p)
    return p
  } catch (e) {
    if (isApiError(e)) {
      errors.value = e.fieldErrors
      // Profile field problems are on step 1: go back there so the person sees them.
      if (['displayName', 'categories', 'ageConfirmed', 'visibility'].some((k) => e.fieldErrors[k])) await router.replace({ query: { ...route.query, step: undefined } })
    }
    notify.fromError(e)
    return null
  }
}
async function finish(withChannel: boolean) {
  if (busy.value) return
  errors.value = {}
  if (withChannel && !handle.value.replace(/^@/, '').trim()) { errors.value.handle = 'required'; nextTick(() => document.getElementById('ob-handle')?.focus()); return }
  busy.value = withChannel ? 'create' : 'skip'
  try {
    let p = await saveProfile()
    if (!p) return
    if (withChannel) {
      try {
        p = await api.campboard.creator.addSocial({ platform: platform.value, handle: handle.value.replace(/^@/, '').trim(), followers: followers.value.trim() ? Number(followers.value.replace(/\D/g, '')) : null })
      } catch (e) {
        // Profile is saved; keep the person here to fix or skip just the channel.
        if (isApiError(e)) errors.value = e.fieldErrors
        notify.warning(t('cb.profile.ob.channelFailed'), isApiError(e) ? e.message : undefined)
        return
      }
    }
    emit('done', p)
  } finally { busy.value = null }
}
</script>

<template>
  <div class="mx-auto w-full max-w-xl">
    <!-- progress -->
    <div class="flex items-center gap-3">
      <button v-if="step === 2" type="button" class="btn-icon size-11 shrink-0 rounded-full border border-line" :aria-label="t('common.back')" @click="toStep(1)"><ArrowLeft class="size-5" /></button>
      <p class="flex-1 text-sm font-semibold text-muted" aria-live="polite">{{ t('cb.profile.ob.progress', { n: step, total: 2 }) }}</p>
    </div>
    <div class="mt-3 grid grid-cols-2 gap-1.5" aria-hidden="true"><span class="h-1 rounded-full bg-brand-500" /><span class="h-1 rounded-full transition-colors" :class="step === 2 ? 'bg-brand-500' : 'bg-line'" /></div>

    <!-- step 1 · identity brands see -->
    <form v-if="step === 1" class="mt-6" novalidate @submit.prevent="next1">
      <h1 class="font-display text-[1.75rem] font-bold leading-snug sm:text-3xl">{{ t('cb.profile.ob.title1') }} <span class="text-brand-600 dark:text-brand-300">{{ t('cb.profile.ob.title1b') }}</span></h1>
      <p class="mt-2 leading-relaxed text-muted">{{ t('cb.profile.ob.body1') }}</p>

      <div class="mt-6 space-y-6">
        <CbField :label="t('cb.profile.ob.nameLabel')" for="ob-displayName" :error="errors.displayName" :hint="t('cb.profile.ob.nameHint')">
          <input id="ob-displayName" v-model="form.displayName" class="input" maxlength="60" autocomplete="nickname" :aria-invalid="!!errors.displayName" :class="errors.displayName && 'input-error'">
        </CbField>

        <fieldset id="ob-categories" tabindex="-1" class="outline-none">
          <div class="flex items-center justify-between gap-2">
            <legend class="label mb-0">{{ t('cb.profile.ob.catLabel') }}</legend>
            <span class="chip bg-brand-500/10 tabular-nums text-brand-600 dark:text-brand-300" aria-live="polite">{{ form.categories.length }}/{{ MAX_CATS }}</span>
          </div>
          <div class="mt-2 flex flex-wrap gap-2">
            <button v-for="c in visibleCats" :key="c" type="button" class="chip-toggle inline-flex min-h-11 items-center gap-1.5 px-4 text-sm" :aria-pressed="form.categories.includes(c)" @click="toggleCat(c)">
              <Check v-if="form.categories.includes(c)" class="size-4" />{{ t(`cb.category.${c}`) }}
            </button>
          </div>
          <button v-if="!showAll && CREATOR_CATEGORIES.length > FIRST" type="button" class="mt-2 min-h-11 text-sm font-semibold text-brand-600 dark:text-brand-300" @click="showAll = true">{{ t('cb.profile.ob.allCats') }}</button>
          <p v-if="limitHit" class="hint text-warning" role="status">{{ t('cb.profile.ob.catLimit', { n: MAX_CATS }) }}</p>
          <p v-if="errors.categories" class="field-error" role="alert">{{ errors.categories === 'required' ? t('cb.profile.ob.catRequired') : t(`cb.fieldErrors.${errors.categories}`) }}</p>
        </fieldset>

        <fieldset>
          <legend class="label">{{ t('cb.profile.ob.visLabel') }}</legend>
          <div class="grid gap-2">
            <label v-for="v in (['MARKETPLACE', 'HIDDEN'] as const)" :key="v" class="flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl border p-3 transition" :class="form.visibility === v ? 'border-brand-500 bg-brand-500/5' : 'border-line'">
              <input v-model="form.visibility" type="radio" :value="v" class="mt-1 size-4 accent-brand-500">
              <span class="min-w-0"><span class="flex items-center gap-1.5 font-semibold"><Eye v-if="v === 'MARKETPLACE'" class="size-4" /><EyeOff v-else class="size-4" />{{ t(`cb.profile.ob.vis.${v}`) }}</span><span class="block text-sm text-muted">{{ t(`cb.profile.ob.visHint.${v}`) }}</span></span>
            </label>
          </div>
        </fieldset>

        <label class="flex min-h-11 cursor-pointer items-start gap-3">
          <input v-model="form.ageConfirmed" type="checkbox" class="mt-1 size-5 accent-brand-500">
          <span><span class="font-semibold">{{ t('cb.profile.age') }}</span><span class="block text-sm text-muted">{{ t('cb.profile.ob.ageHint') }}</span></span>
        </label>
      </div>

      <CbStickyActions>
        <button type="submit" class="btn-primary h-[3.25rem] w-full text-base lg:w-auto lg:px-8">{{ t('cb.profile.ob.next') }}<ArrowRight class="size-5" /></button>
      </CbStickyActions>
    </form>

    <!-- step 2 · main channel -->
    <form v-else class="mt-6" novalidate @submit.prevent="finish(true)">
      <h1 class="font-display text-[1.75rem] font-bold leading-snug sm:text-3xl">{{ t('cb.profile.ob.title2') }} <span class="text-brand-600 dark:text-brand-300">{{ t('cb.profile.ob.title2b') }}</span></h1>
      <p class="mt-2 leading-relaxed text-muted">{{ t('cb.profile.ob.body2') }}</p>

      <div class="mt-6 space-y-6">
        <div class="grid grid-cols-2 gap-2" role="group" :aria-label="t('cb.wizard.platform')">
          <button v-for="pl in PLATFORMS" :key="pl" type="button" class="flex min-h-14 items-center gap-2.5 rounded-2xl border px-3 font-semibold transition" :class="platform === pl ? 'border-brand-500 bg-brand-500/10' : 'border-line bg-surface'" :aria-pressed="platform === pl" @click="platform = pl">
            <CbPlatform :platform="pl" />{{ CB_PLATFORM_META[pl].label }}
          </button>
        </div>
        <CbField :label="t('cb.profile.handleFor', { platform: CB_PLATFORM_META[platform].label })" for="ob-handle" :error="errors.handle === 'required' ? null : errors.handle">
          <input id="ob-handle" v-model="handle" class="input" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@" :aria-invalid="!!errors.handle" :class="errors.handle && 'input-error'">
          <p v-if="errors.handle === 'required'" class="field-error" role="alert">{{ t('cb.profile.ob.handleRequired') }}</p>
        </CbField>
        <CbField :label="t('cb.profile.followers')" for="ob-fol" :hint="t('cb.profile.followersHint')" optional><input id="ob-fol" v-model="followers" inputmode="numeric" class="input"></CbField>
        <p class="flex items-start gap-2 rounded-2xl bg-surface-2 p-3 text-sm leading-relaxed text-muted"><Lock class="mt-0.5 size-4 shrink-0" />{{ t('cb.profile.ob.noPassword') }}</p>
        <p v-if="saved && !props.profile" class="flex items-start gap-2 rounded-2xl bg-success/10 p-3 text-sm text-success" role="status"><Check class="mt-0.5 size-4 shrink-0" />{{ t('cb.profile.ob.profileSaved') }}</p>
      </div>

      <CbStickyActions>
        <button type="submit" class="btn-primary h-[3.25rem] w-full text-base lg:w-auto lg:px-8" :disabled="!!busy">{{ busy === 'create' ? t('common.saving') : t('cb.profile.create') }}</button>
        <button type="button" class="min-h-11 w-full text-sm font-semibold text-brand-600 disabled:opacity-50 lg:w-auto dark:text-brand-300" :disabled="!!busy" @click="finish(false)">{{ busy === 'skip' ? t('common.saving') : t('cb.profile.ob.skip') }}</button>
      </CbStickyActions>
    </form>
  </div>
</template>
