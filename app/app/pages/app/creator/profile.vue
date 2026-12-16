<script setup lang="ts">
import { ArrowLeft, AtSign, BriefcaseBusiness, Check, ChevronRight, Compass, Eye, EyeOff, Fingerprint, ScrollText, ShieldCheck, UserRound } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { CREATOR_CATEGORIES, THAI_REGIONS, type CreatorProfile, type CreatorProfileInput } from '~/types/campboard'

// Creator profile (mobile spec §1, §4.2):
// - no profile yet → two-step onboarding (CbCreatorOnboarding), nothing saved until the person taps;
// - existing profile → summary first (card, visibility, readiness), each section edited in its own panel.
// creator.save takes the whole profile, so every section editor starts from the latest saved profile
// and sends it back complete. Brands never see legal name, contact details, ID or address.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cb.profile.title') })
const api = useApi()
const notify = useNotify()
const session = useSession()
const cb = useCampboard()
const route = useRoute()
const discovery = useDiscovery()
const router = useRouter()
onMounted(() => cb.load())

const q = useQuery(() => api.campboard.creator.me())
const p = computed(() => q.data.value ?? null)
function set(next: CreatorProfile) { q.data.value = next }

// ---- onboarding -----------------------------------------------------------------
// Decided once, when the profile first loads: a returning creator sees the summary, not the form.
const onboarding = ref<boolean | null>(null)
watch(() => q.loaded.value, (l) => { if (l && onboarding.value === null) onboarding.value = !q.data.value }, { immediate: true })
useHideTabBar(() => !!onboarding.value)
async function onboarded(profile: CreatorProfile) {
  set(profile)
  const firstTime = !cb.isCreator.value
  // A creator profile turns creator mode on (a view preference; plans and brand roles stay as they are).
  try {
    if (cb.prefs.value && firstTime) await cb.setTypes([...cb.prefs.value.accountTypes, 'creator'])
    if (firstTime) await cb.setView('creator')
  } catch (e) { notify.fromError(e) }
  onboarding.value = false
  notify.success(t('cb.profile.ob.doneTitle'), t('cb.profile.ob.doneBody'))
  // Came from a listing: go back so eligibility is checked again there.
  if (returnTo.value) return navigateTo(returnTo.value, { replace: true })
  await router.replace({ query: { ...route.query, step: undefined } })
}

// Sent here from a listing's eligibility list: open the section to fix, and offer the way back.
const returnTo = computed(() => {
  const r = typeof route.query.return === 'string' ? safeNextPath(route.query.return, '') : ''
  return r.startsWith('/app/campboard/') ? r : ''
})

// ---- section editors ------------------------------------------------------------------
type Section = 'info' | 'visibility' | 'socials' | 'work' | 'apply' | 'preview'
const panel = ref<Section | null>(null)
function fromProfile(x: CreatorProfile): CreatorProfileInput {
  return {
    displayName: x.displayName, bio: x.bio, categories: [...x.categories], languages: [...x.languages], region: x.region, portfolioLinks: [...x.portfolioLinks],
    rateFromSatang: x.rateFromSatang, visibility: x.visibility, availability: x.availability, ageConfirmed: x.ageConfirmed,
  }
}
const form = ref<CreatorProfileInput | null>(null)
function open(s: Section) { if (p.value) form.value = fromProfile(p.value); errors.value = {}; panel.value = s }
const SECTIONS: Section[] = ['info', 'visibility', 'socials', 'work', 'apply', 'preview']
watch(() => [onboarding.value, route.query.section] as const, ([o, s]) => {
  if (o === false && typeof s === 'string' && (SECTIONS as string[]).includes(s) && p.value) open(s as Section)
}, { immediate: true })
// A document request notification links to ?tab=documents: bring that section into view.
watch(() => [onboarding.value, route.query.tab] as const, async ([o, tab]) => {
  if (o !== false || tab !== 'documents' || !import.meta.client) return
  await nextTick()
  setTimeout(() => document.getElementById('documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
}, { immediate: true })
const errors = ref<Record<string, string>>({})
const busy = ref<string | null>(null)
async function run(key: string, fn: () => Promise<CreatorProfile>, done: string) {
  busy.value = key
  errors.value = {}
  try { set(await fn()); notify.success(done); return true } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e); return false } finally { busy.value = null }
}
async function saveSection(close: () => void) {
  if (!form.value || !p.value) return
  // Merge onto the latest saved profile so fields from other sections are kept as they are.
  const body = { ...fromProfile(p.value), ...form.value, displayName: form.value.displayName.trim() }
  if (await run('profile', () => api.campboard.creator.save(body), t('cb.profile.saved'))) close()
  else nextTick(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
}
const acceptTerms = () => run('terms', () => api.campboard.creator.acceptTerms(), t('cb.profile.termsAccepted', { date: formatDate(todayISO(), locale.value) }))
const requestIdentity = () => run('identity', () => api.campboard.creator.requestIdentity(), t('cb.profile.identityRequested'))

const portfolioText = computed({ get: () => form.value?.portfolioLinks.join('\n') ?? '', set: (v: string) => { if (form.value) form.value.portfolioLinks = v.split('\n').map((s) => s.trim()).filter(Boolean) } })
const regionModel = computed({ get: () => form.value?.region ?? '', set: (v: string) => { if (form.value) form.value.region = (v || null) as CreatorProfileInput['region'] } })
const regionOpts = computed(() => [{ value: '', label: t('cb.profile.ob.noRegion') }, ...THAI_REGIONS.map((r) => ({ value: r, label: t(`cb.region.${r}`) }))])
const availOpts = computed(() => (['AVAILABLE', 'LIMITED', 'UNAVAILABLE'] as const).map((v) => ({ value: v, label: t(`cb.profile.avail.${v}`) })))
const LANGS = ['th', 'en', 'zh', 'ja'] as const
function toggle<T extends string>(list: T[], v: T, max = Infinity): T[] { return list.includes(v) ? list.filter((x) => x !== v) : list.length >= max ? list : [...list, v] }

// ---- summary ----------------------------------------------------------------------
const avatarUrl = computed(() => p.value?.avatarUrl ?? session.user.value?.avatarUrl ?? null)
const verifiedSocials = computed(() => p.value?.socials.filter((s) => s.ownership === 'VERIFIED').length ?? 0)
const usableSocials = computed(() => p.value?.socials.filter(usableSocial).length ?? 0)
const ownershipCheck = CAMPBOARD_CONFIG.socialOwnershipCheck
/** What's left before applying (server rules decide per campaign; this is the general list). */
const checklist = computed(() => {
  const x = p.value
  if (!x) return []
  return [
    { key: 'age', done: x.ageConfirmed },
    { key: 'terms', done: !!x.termsAcceptedAt },
    { key: 'identity', done: x.identity.status === 'VERIFIED', pending: x.identity.status === 'PENDING' },
    { key: 'social', done: usableSocials.value > 0, pending: ownershipCheck && !!x.socials.some((s) => s.ownership === 'PENDING_REVIEW' || s.ownership === 'CHALLENGE_PENDING') },
  ]
})
const ready = computed(() => checklist.value.every((c) => c.done))
const rows = computed(() => {
  const x = p.value!
  return [
    { key: 'info' as const, icon: UserRound, tint: 'bg-brand-500/10 text-brand-600 dark:text-brand-300', title: t('cb.profile.ob.rowInfo'), sub: [x.displayName, x.categories.map((c) => t(`cb.category.${c}`)).join(', ')].filter(Boolean).join(' · ') },
    { key: 'socials' as const, icon: AtSign, tint: 'bg-sun/15 text-amber-700 dark:text-sun', title: t('cb.profile.socials'), sub: x.socials.length ? (ownershipCheck ? t('cb.profile.ob.rowSocials', { n: x.socials.length, v: verifiedSocials.value }) : t('cb.profile.ob.rowSocialsCount', { n: x.socials.length })) : t('cb.profile.noSocials') },
    { key: 'work' as const, icon: BriefcaseBusiness, tint: 'bg-success/12 text-success', title: t('cb.profile.ob.rowWork'), sub: [x.rateFromSatang !== null ? t('cb.profile.ob.rateFrom', { amount: formatTHB(x.rateFromSatang, locale.value) }) : '', t(`cb.profile.avail.${x.availability}`), x.portfolioLinks.length ? t('cb.profile.ob.links', { n: x.portfolioLinks.length }) : ''].filter(Boolean).join(' · ') },
    { key: 'apply' as const, icon: ShieldCheck, tint: 'bg-sky/15 text-sky', title: t('cb.profile.ob.rowApply'), sub: ready.value ? t('cb.profile.ready') : t('cb.profile.ob.left', { n: checklist.value.filter((c) => !c.done).length }) },
  ]
})
const STATUS_TONE = { DRAFT: 'sun', ACTIVE: 'success', SUSPENDED: 'danger' } as const
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="onboarding === null" :rows="3" />

    <CbCreatorOnboarding v-else-if="onboarding" :profile="p" @saved="set" @done="onboarded" />

    <template v-else-if="p">
      <NuxtLink v-if="returnTo" :to="returnTo" class="mb-4 flex min-h-12 items-center gap-3 rounded-2xl bg-brand-500/10 px-4 py-2 text-sm font-semibold text-brand-700 dark:text-brand-200">
        <ArrowLeft class="size-4 shrink-0" /><span class="flex-1">{{ t('cb.profile.ob.backToCampaign') }}</span>
      </NuxtLink>
      <div class="mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h1 class="font-display text-2xl font-bold leading-snug sm:text-3xl">{{ t('cb.profile.title') }}</h1>
        <button type="button" class="btn-ghost -mx-3 min-h-11 shrink-0 text-brand-600 sm:mx-0 dark:text-brand-300" @click="open('preview')"><Eye class="size-4" />{{ t('cb.profile.ob.preview') }}</button>
      </div>

      <div class="grid items-start gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div class="space-y-4">
          <!-- card -->
          <section v-anim class="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-100 to-brand-50 p-5 dark:from-brand-900/60 dark:to-brand-800/30">
            <div class="flex items-start justify-between gap-3">
              <UiAvatar :name="p.displayName" :url="avatarUrl" :size="64" />
              <CbBadge :tone="STATUS_TONE[p.status]" :label="t(`cb.profile.ob.status.${p.status}`)" />
            </div>
            <h2 class="mt-3 break-words font-display text-2xl font-bold leading-snug">{{ p.displayName }}</h2>
            <div class="mt-2 flex flex-wrap gap-1.5"><span v-for="c in p.categories" :key="c" class="chip bg-surface text-fg">{{ t(`cb.category.${c}`) }}</span></div>
          </section>
          <div class="flex items-center gap-2 px-1 text-sm text-muted">
            <component :is="p.visibility === 'MARKETPLACE' ? Eye : EyeOff" class="size-4 shrink-0" />
            <span class="min-w-0 flex-1">{{ t(`cb.profile.ob.vis.${p.visibility}`) }}</span>
            <button type="button" class="min-h-11 shrink-0 px-2 font-semibold text-brand-600 dark:text-brand-300" @click="open('visibility')">{{ t('cb.profile.ob.change') }}</button>
          </div>
          <p v-if="p.status === 'SUSPENDED'" class="rounded-2xl bg-danger/10 p-3 text-sm text-danger" role="status">{{ t('cb.profile.ob.suspended') }}</p>

          <!-- readiness -->
          <section v-anim class="card card-pad">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ShieldCheck class="size-5 text-sky" />{{ ready ? t('cb.profile.ready') : t('cb.profile.notReady') }}</h2>
            <ul class="mt-3 space-y-2">
              <li v-for="c in checklist" :key="c.key" class="flex items-center gap-3 text-sm">
                <span class="grid size-6 shrink-0 place-items-center rounded-full" :class="c.done ? 'bg-success text-white' : c.pending ? 'bg-sun/20 text-amber-700 dark:text-sun' : 'bg-surface-2 text-muted'"><Check v-if="c.done" class="size-3.5" /><span v-else class="size-1.5 rounded-full bg-current" /></span>
                <span class="flex-1" :class="c.done && 'text-muted line-through decoration-muted/40'">{{ t(`cb.profile.ob.check.${c.key === 'social' && !ownershipCheck ? 'socialAdd' : c.key}`) }}<span v-if="c.pending && !c.done" class="ml-1 text-xs text-amber-700 dark:text-sun">· {{ t('cb.profile.ob.checking') }}</span></span>
              </li>
            </ul>
            <button v-if="!ready" type="button" class="btn-secondary mt-4 min-h-11 w-full" @click="open(checklist.find((c) => !c.done)?.key === 'social' ? 'socials' : checklist.find((c) => !c.done)?.key === 'age' ? 'info' : 'apply')">{{ t('cb.profile.ob.continue') }}<ChevronRight class="size-4" /></button>
          </section>
        </div>

        <div class="space-y-4">
          <!-- sections -->
          <section v-anim class="card overflow-hidden">
            <h2 class="px-5 pb-1 pt-5 font-display text-lg font-bold">{{ t('cb.profile.ob.mine') }}</h2>
            <ul class="divide-y divide-line">
              <li v-for="r in rows" :key="r.key">
                <button type="button" class="flex min-h-[4.5rem] w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-surface-2/60" @click="open(r.key)">
                  <span class="grid size-10 shrink-0 place-items-center rounded-xl" :class="r.tint"><component :is="r.icon" class="size-5" /></span>
                  <span class="min-w-0 flex-1"><span class="block font-semibold">{{ r.title }}</span><span class="block truncate text-sm text-muted">{{ r.sub }}</span></span>
                  <ChevronRight class="size-5 shrink-0 text-muted" />
                </button>
              </li>
            </ul>
          </section>
          <!-- Discover Creators listing + invitations (server only, own switches) -->
          <CbDirectoryListing v-if="discovery.discoveryOn.value" />
          <CbInvitationsInbox v-if="discovery.invitationsOn.value" show-answered />
          <NuxtLink to="/app/campboard" class="btn-secondary h-[3.25rem] w-full text-base"><Compass class="size-5" />{{ t('cb.profile.ob.findCampaigns') }}</NuxtLink>
          <!-- private documents: shared only through a request the creator approves -->
          <CbCreatorDocuments />
        </div>
      </div>

      <!-- info / visibility / work: one full-profile save each -->
      <SidePanel :open="panel === 'info' || panel === 'visibility' || panel === 'work'" size="md" :title="panel === 'info' ? t('cb.profile.ob.rowInfo') : panel === 'work' ? t('cb.profile.ob.rowWork') : t('cb.profile.visibility')" @close="panel = null">
        <form v-if="form" id="cp-section" class="space-y-6" novalidate @submit.prevent>
          <template v-if="panel === 'info'">
            <CbField :label="t('cb.profile.displayName')" for="cp-name" :error="errors.displayName"><input id="cp-name" v-model="form.displayName" class="input" maxlength="60" :aria-invalid="!!errors.displayName"></CbField>
            <fieldset>
              <div class="flex items-center justify-between"><legend class="label mb-0">{{ t('cb.profile.ob.catLabel') }}</legend><span class="chip bg-brand-500/10 tabular-nums text-brand-600 dark:text-brand-300">{{ form.categories.length }}/5</span></div>
              <div class="mt-2 flex flex-wrap gap-2">
                <button v-for="c in CREATOR_CATEGORIES" :key="c" type="button" class="chip-toggle min-h-11 px-4 text-sm" :aria-pressed="form.categories.includes(c)" @click="form.categories = toggle(form.categories, c, 5)">{{ t(`cb.category.${c}`) }}</button>
              </div>
              <p v-if="errors.categories" class="field-error" role="alert">{{ t(`cb.fieldErrors.${errors.categories}`) }}</p>
            </fieldset>
            <CbField :label="t('cb.profile.bio')" for="cp-bio" :error="errors.bio" :hint="`${form.bio.length}/600`" optional><textarea id="cp-bio" v-model="form.bio" class="input" rows="4" maxlength="600" :aria-invalid="!!errors.bio" /></CbField>
            <fieldset><legend class="label">{{ t('cb.profile.languages') }}</legend><div class="flex flex-wrap gap-2"><button v-for="l in LANGS" :key="l" type="button" class="chip-toggle min-h-11 px-4 uppercase" :aria-pressed="form.languages.includes(l)" @click="form.languages = toggle(form.languages, l)">{{ l }}</button></div></fieldset>
            <CbField :label="t('cb.profile.region')" for="cp-region"><UiSelect id="cp-region" v-model="regionModel" :options="regionOpts" /></CbField>
            <label class="flex min-h-11 items-start gap-3"><input v-model="form.ageConfirmed" type="checkbox" class="mt-1 size-5 accent-brand-500"><span><span class="font-semibold">{{ t('cb.profile.age') }}</span><span class="block text-sm text-muted">{{ t('cb.profile.ob.ageHint') }}</span></span></label>
          </template>
          <template v-else-if="panel === 'visibility'">
            <div class="grid gap-2">
              <label v-for="v in (['MARKETPLACE', 'HIDDEN'] as const)" :key="v" class="flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl border p-3" :class="form.visibility === v ? 'border-brand-500 bg-brand-500/5' : 'border-line'">
                <input v-model="form.visibility" type="radio" :value="v" class="mt-1 size-4 accent-brand-500">
                <span><span class="block font-semibold">{{ t(`cb.profile.ob.vis.${v}`) }}</span><span class="block text-sm text-muted">{{ t(`cb.profile.ob.visHint.${v}`) }}</span></span>
              </label>
            </div>
          </template>
          <template v-else>
            <CbField :label="t('cb.profile.portfolio')" for="cp-port" :hint="t('cb.profile.ob.portfolioHint', { n: form.portfolioLinks.length })" :error="errors.portfolioLinks" optional><textarea id="cp-port" v-model="portfolioText" class="input" rows="4" inputmode="url" placeholder="https://" :aria-invalid="!!errors.portfolioLinks" /></CbField>
            <CbField :label="t('cb.profile.rateFrom')" for="cp-rate" :error="errors.rateFrom" optional><CbMoneyInput id="cp-rate" v-model="form.rateFromSatang" /></CbField>
            <CbField :label="t('cb.profile.availability')" for="cp-avail"><UiSelect id="cp-avail" v-model="form.availability" :options="availOpts" /></CbField>
          </template>
        </form>
        <template #footer="{ close }">
          <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
          <button type="button" class="btn-primary min-h-11" :disabled="!!busy" @click="saveSection(close)">{{ busy === 'profile' ? t('common.saving') : t('common.save') }}</button>
        </template>
      </SidePanel>

      <SidePanel :open="panel === 'socials'" size="md" :title="t('cb.profile.socials')" :guard="false" @close="panel = null">
        <CbCreatorSocials :profile="p" @update="set" @refresh="q.refresh({ silent: true })" />
      </SidePanel>

      <!-- CampBoard agreement + identity: two separate things the creator does themselves -->
      <SidePanel :open="panel === 'apply'" size="md" :title="t('cb.profile.ob.rowApply')" :guard="false" @close="panel = null">
        <section class="space-y-3 rounded-2xl border border-line p-4">
          <h3 class="flex items-center gap-2 font-semibold"><ScrollText class="size-5 text-sun" />{{ t('cb.profile.terms') }}</h3>
          <p class="text-sm leading-relaxed text-muted">{{ t('cb.profile.termsBody') }}</p>
          <p v-if="p.termsAcceptedAt" class="flex items-center gap-1.5 text-sm font-semibold text-success"><Check class="size-4" />{{ t('cb.profile.termsAccepted', { date: formatDate(p.termsAcceptedAt.slice(0, 10), locale) }) }}</p>
          <button v-else type="button" class="btn-primary min-h-11 w-full" :disabled="!!busy" @click="acceptTerms">{{ busy === 'terms' ? t('common.saving') : t('cb.profile.acceptTerms') }}</button>
        </section>
        <section class="space-y-3 rounded-2xl border border-line p-4">
          <div class="flex items-center justify-between gap-2">
            <h3 class="flex items-center gap-2 font-semibold"><Fingerprint class="size-5 text-pink" />{{ t('cb.profile.identity') }}</h3>
            <CbBadge :tone="VERIFICATION_TONE[p.identity.status]" :label="t(`cb.verification.${p.identity.status}`)" />
          </div>
          <p class="text-sm leading-relaxed text-muted">{{ t('cb.profile.identityBody') }}</p>
          <p class="text-xs text-muted">{{ t('cb.profile.identityNotEmail') }}</p>
          <p v-if="p.identity.status === 'VERIFIED' && p.identity.verifiedAt" class="flex items-center gap-1.5 text-sm font-semibold text-success"><ShieldCheck class="size-4" />{{ t('cb.profile.identityVerified', { date: formatDate(p.identity.verifiedAt.slice(0, 10), locale) }) }}</p>
          <button v-else-if="p.identity.status !== 'PENDING'" type="button" class="btn-primary min-h-11 w-full" :disabled="!!busy" @click="requestIdentity"><Fingerprint class="size-4" />{{ t('cb.profile.requestIdentity') }}</button>
          <CbDemoPanel v-if="p.identity.status === 'PENDING'" compact :target="{ kind: 'identity' }" @done="q.refresh({ silent: true })" />
        </section>
        <p v-if="!p.ageConfirmed" class="rounded-2xl bg-sun/15 p-3 text-sm">{{ t('cb.profile.ob.ageMissing') }} <button type="button" class="font-semibold text-brand-600 underline dark:text-brand-300" @click="open('info')">{{ t('cb.profile.ob.rowInfo') }}</button></p>
      </SidePanel>

      <SidePanel :open="panel === 'preview'" size="md" :title="t('cb.profile.ob.preview')" :subtitle="t('cb.profile.ob.previewHint')" :guard="false" @close="panel = null">
        <CbCreatorPreview :profile="p" :avatar-url="avatarUrl" />
      </SidePanel>
    </template>
  </div>
</template>
