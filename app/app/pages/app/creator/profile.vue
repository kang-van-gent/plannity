<script setup lang="ts">
import { BadgeCheck, Check, Copy, Fingerprint, Plus, ScrollText, Send, Share2, ShieldCheck, Trash2, UserRound } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { CREATOR_CATEGORIES, THAI_REGIONS, type CreatorProfile, type CreatorProfileInput, type SocialPlatformKey } from '~/types/campboard'

// Creator onboarding (spec §2.2–2.3): profile → identity → social ownership → apply.
// Brands never see legal name, contact details, ID or address from here.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cb.profile.title') })
const api = useApi()
const notify = useNotify()
const session = useSession()
const cb = useCampboard()
onMounted(() => cb.load())

const q = useQuery(() => api.campboard.creator.me())
const p = computed(() => q.data.value ?? null)
function set(next: CreatorProfile) { q.data.value = next }

// ---- profile form ----
function fromProfile(x: CreatorProfile | null): CreatorProfileInput {
  return {
    displayName: x?.displayName ?? session.user.value?.name ?? '', bio: x?.bio ?? '', categories: x ? [...x.categories] : [], languages: x ? [...x.languages] : ['th'],
    region: x?.region ?? null, portfolioLinks: x ? [...x.portfolioLinks] : [], rateFromSatang: x?.rateFromSatang ?? null, visibility: x?.visibility ?? 'MARKETPLACE',
    availability: x?.availability ?? 'AVAILABLE', ageConfirmed: x?.ageConfirmed ?? false,
  }
}
const form = ref<CreatorProfileInput>(fromProfile(null))
watch(() => q.data.value, (x) => { if (q.loaded.value) form.value = fromProfile(x ?? null) }, { immediate: true })
const portfolioText = computed({ get: () => form.value.portfolioLinks.join('\n'), set: (v: string) => { form.value.portfolioLinks = v.split('\n').map((s) => s.trim()).filter(Boolean) } })
const regionModel = computed({ get: () => form.value.region ?? '', set: (v: string) => { form.value.region = (v || null) as CreatorProfileInput['region'] } })
const regionOpts = computed(() => [{ value: '', label: '—' }, ...THAI_REGIONS.map((r) => ({ value: r, label: t(`cb.region.${r}`) }))])
const availOpts = computed(() => (['AVAILABLE', 'LIMITED', 'UNAVAILABLE'] as const).map((v) => ({ value: v, label: t(`cb.profile.avail.${v}`) })))
const visOpts = computed(() => (['MARKETPLACE', 'HIDDEN'] as const).map((v) => ({ value: v, label: t(`cb.profile.vis.${v}`) })))
const LANGS = ['th', 'en', 'zh', 'ja'] as const
function toggle<T extends string>(list: T[], v: T): T[] { return list.includes(v) ? list.filter((x) => x !== v) : [...list, v] }
const errors = ref<Record<string, string>>({})
const busy = ref<string | null>(null)
async function run(key: string, fn: () => Promise<CreatorProfile>, done: string) {
  busy.value = key
  errors.value = {}
  try { set(await fn()); notify.success(done) } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e) } finally { busy.value = null }
}
async function saveProfile() {
  await run('profile', () => api.campboard.creator.save(form.value), t('cb.profile.saved'))
  // Creating a profile turns creator mode on (a view preference, nothing else).
  if (q.data.value && cb.prefs.value && !cb.isCreator.value) await cb.setTypes([...cb.prefs.value.accountTypes, 'creator'])
}
const acceptTerms = () => run('terms', () => api.campboard.creator.acceptTerms(), t('cb.profile.termsAccepted', { date: formatDate(todayISO(), locale.value) }))
const requestIdentity = () => run('identity', () => api.campboard.creator.requestIdentity(), t('cb.profile.identityRequested'))

// ---- socials ----
const addOpen = ref(false)
const newPlatform = ref<SocialPlatformKey>('tiktok')
const newHandle = ref('')
const newFollowers = ref('')
const platOpts = (['tiktok', 'instagram', 'facebook', 'youtube'] as const).map((v) => ({ value: v, label: CB_PLATFORM_META[v].label }))
async function addSocial() {
  await run('add', () => api.campboard.creator.addSocial({ platform: newPlatform.value, handle: newHandle.value, followers: newFollowers.value.trim() ? Number(newFollowers.value.replace(/\D/g, '')) : null }), t('cb.profile.added'))
  if (!Object.keys(errors.value).length) { addOpen.value = false; newHandle.value = ''; newFollowers.value = '' }
}
const removeSocial = (id: string) => run(`rm-${id}`, () => api.campboard.creator.removeSocial(id), t('cb.profile.removed'))
const startChallenge = (id: string) => run(`ch-${id}`, () => api.campboard.creator.startChallenge(id), t('cb.profile.challengeTitle'))
const submitChallenge = (id: string) => run(`sub-${id}`, () => api.campboard.creator.submitChallenge(id), t('cb.profile.challengeSent'))
async function copy(code: string) { try { await navigator.clipboard.writeText(code); notify.success(t('cb.profile.copied')) } catch { /* ignore */ } }

const steps = computed(() => [
  { key: 'profile', done: p.value?.status === 'ACTIVE' },
  { key: 'identity', done: p.value?.identity.status === 'VERIFIED' },
  { key: 'socials', done: !!p.value?.socials.some((s) => s.ownership === 'VERIFIED') },
  { key: 'browse', done: p.value?.status === 'ACTIVE' && p.value.identity.status === 'VERIFIED' },
])
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cb.profile.title')" :subtitle="t('cb.profile.subtitle')">
      <NuxtLink to="/app/campboard" class="btn-secondary">{{ t('cb.dash.browse') }}</NuxtLink>
    </UiPageHeader>

    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!q.loaded.value" :rows="3" />
    <template v-else>
      <ol v-anim class="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <li v-for="(s, i) in steps" :key="s.key" class="flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-sm" :class="s.done ? 'border-success/40 bg-success/5' : 'border-line bg-surface'">
          <span class="grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold" :class="s.done ? 'bg-success text-white' : 'bg-surface-2 text-muted'"><Check v-if="s.done" class="size-3.5" /><template v-else>{{ i + 1 }}</template></span>
          <span class="font-semibold">{{ t(`cb.profile.steps.${s.key}`) }}</span>
        </li>
      </ol>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <!-- profile -->
        <section v-anim class="card card-pad space-y-4">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><UserRound class="size-5 text-brand-500" />{{ p ? t('cb.profile.title') : t('cb.profile.create') }}</h2>
          <div class="grid gap-4 sm:grid-cols-2">
            <CbField :label="t('cb.profile.displayName')" for="cp-name" :error="errors.displayName"><input id="cp-name" v-model="form.displayName" class="input" maxlength="60"></CbField>
            <CbField :label="t('cb.profile.region')" for="cp-region"><UiSelect id="cp-region" v-model="regionModel" :options="regionOpts" /></CbField>
          </div>
          <CbField :label="t('cb.profile.bio')" for="cp-bio" :error="errors.bio" optional><textarea id="cp-bio" v-model="form.bio" class="input" rows="3" maxlength="600" /></CbField>
          <div>
            <p class="label">{{ t('cb.profile.categories') }}</p>
            <div class="flex flex-wrap gap-2">
              <button v-for="c in CREATOR_CATEGORIES" :key="c" type="button" class="chip-toggle" :aria-pressed="form.categories.includes(c)" @click="form.categories = toggle(form.categories, c)">{{ t(`cb.category.${c}`) }}</button>
            </div>
            <p v-if="errors.categories" class="field-error">{{ t(`cb.fieldErrors.${errors.categories}`) }}</p>
          </div>
          <div>
            <p class="label">{{ t('cb.profile.languages') }}</p>
            <div class="flex flex-wrap gap-2"><button v-for="l in LANGS" :key="l" type="button" class="chip-toggle uppercase" :aria-pressed="form.languages.includes(l)" @click="form.languages = toggle(form.languages, l)">{{ l }}</button></div>
          </div>
          <CbField :label="t('cb.profile.portfolio')" for="cp-port" :hint="t('cb.profile.portfolioHint')" :error="errors.portfolioLinks" optional><textarea id="cp-port" v-model="portfolioText" class="input" rows="3" placeholder="https://" /></CbField>
          <div class="grid gap-4 sm:grid-cols-3">
            <CbField :label="t('cb.profile.rateFrom')" for="cp-rate" :error="errors.rateFrom" optional><CbMoneyInput id="cp-rate" v-model="form.rateFromSatang" /></CbField>
            <CbField :label="t('cb.profile.availability')" for="cp-avail"><UiSelect id="cp-avail" v-model="form.availability" :options="availOpts" /></CbField>
            <CbField :label="t('cb.profile.visibility')" for="cp-vis"><UiSelect id="cp-vis" v-model="form.visibility" :options="visOpts" /></CbField>
          </div>
          <label class="flex items-center gap-2 text-sm font-semibold"><input v-model="form.ageConfirmed" type="checkbox" class="size-4 accent-brand-500">{{ t('cb.profile.age') }}</label>
          <div class="flex justify-end"><button type="button" class="btn-primary max-sm:w-full" :disabled="!!busy" @click="saveProfile">{{ busy === 'profile' ? t('common.saving') : p ? t('cb.profile.save') : t('cb.profile.create') }}</button></div>
        </section>

        <div class="space-y-4">
          <!-- terms -->
          <section v-if="p" v-anim class="card card-pad space-y-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ScrollText class="size-5 text-sun" />{{ t('cb.profile.terms') }}</h2>
            <p class="text-sm text-muted">{{ t('cb.profile.termsBody') }}</p>
            <p v-if="p.termsAcceptedAt" class="flex items-center gap-1.5 text-sm font-semibold text-success"><Check class="size-4" />{{ t('cb.profile.termsAccepted', { date: formatDate(p.termsAcceptedAt.slice(0, 10), locale) }) }}</p>
            <button v-else type="button" class="btn-primary btn-sm w-full" :disabled="!!busy" @click="acceptTerms">{{ t('cb.profile.acceptTerms') }}</button>
          </section>

          <!-- identity -->
          <section v-if="p" v-anim class="card card-pad space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Fingerprint class="size-5 text-pink" />{{ t('cb.profile.identity') }}</h2>
              <CbBadge :tone="VERIFICATION_TONE[p.identity.status]" :label="t(`cb.verification.${p.identity.status}`)" />
            </div>
            <p class="text-sm text-muted">{{ t('cb.profile.identityBody') }}</p>
            <p class="text-xs text-muted">{{ t('cb.profile.identityNotEmail') }}</p>
            <p v-if="p.identity.status === 'VERIFIED' && p.identity.verifiedAt" class="flex items-center gap-1.5 text-sm font-semibold text-success"><ShieldCheck class="size-4" />{{ t('cb.profile.identityVerified', { date: formatDate(p.identity.verifiedAt.slice(0, 10), locale) }) }}</p>
            <button v-else-if="p.identity.status !== 'PENDING'" type="button" class="btn-primary btn-sm w-full" :disabled="!!busy" @click="requestIdentity"><Fingerprint class="size-4" />{{ t('cb.profile.requestIdentity') }}</button>
            <CbDemoPanel v-if="p.identity.status === 'PENDING'" compact :target="{ kind: 'identity' }" @done="q.refresh({ silent: true })" />
          </section>

          <!-- socials -->
          <section v-if="p" v-anim class="card card-pad space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Share2 class="size-5 text-sky" />{{ t('cb.profile.socials') }}</h2>
              <button v-if="!addOpen" type="button" class="btn-secondary btn-sm" @click="addOpen = true"><Plus class="size-4" />{{ t('cb.profile.addSocial') }}</button>
            </div>
            <p class="text-xs text-muted">{{ t('cb.profile.socialsBody') }}</p>
            <form v-if="addOpen" class="grid gap-3 rounded-2xl bg-surface-2 p-3" novalidate @submit.prevent="addSocial">
              <div class="grid grid-cols-[8rem_1fr] gap-2">
                <UiSelect v-model="newPlatform" :options="platOpts" :aria-label="t('cb.wizard.platform')" />
                <input v-model="newHandle" class="input" :placeholder="t('cb.profile.handle')" :aria-label="t('cb.profile.handle')" :class="errors.handle && 'input-error'">
              </div>
              <p v-if="errors.handle" class="field-error -mt-2">{{ t(`cb.fieldErrors.${errors.handle}`) }}</p>
              <CbField :label="t('cb.profile.followers')" for="cp-fol" :hint="t('cb.profile.followersHint')" optional><input id="cp-fol" v-model="newFollowers" inputmode="numeric" class="input"></CbField>
              <div class="flex justify-end gap-2"><button type="button" class="btn-ghost btn-sm" @click="addOpen = false">{{ t('common.cancel') }}</button><button class="btn-primary btn-sm" :disabled="!!busy || !newHandle.trim()">{{ t('common.add') }}</button></div>
            </form>
            <ul class="space-y-2">
              <li v-for="s in p.socials" :key="s.id" class="rounded-2xl border border-line p-3">
                <div class="flex items-center gap-2">
                  <CbPlatform :platform="s.platform" />
                  <a :href="s.profileUrl" target="_blank" rel="noopener noreferrer nofollow" class="min-w-0 truncate font-semibold hover:underline">@{{ s.handle }}</a>
                  <BadgeCheck v-if="s.ownership === 'VERIFIED'" class="size-4 shrink-0 text-sky" />
                  <button v-tip="t('cb.profile.remove')" type="button" class="btn-ghost btn-icon ml-auto text-muted" :aria-label="t('cb.profile.remove')" :disabled="!!busy" @click="removeSocial(s.id)"><Trash2 class="size-4" /></button>
                </div>
                <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                  <CbBadge small :tone="s.ownership === 'VERIFIED' ? 'success' : s.ownership === 'UNVERIFIED' ? 'muted' : 'sun'" :label="t(`cb.ownership.${s.ownership}`)" />
                  <span v-if="s.followers !== null" class="text-muted">{{ t('cb.common.followersReported', { n: compactNumber(s.followers, locale) }) }}</span>
                </div>
                <p v-if="s.ownership === 'VERIFIED'" class="mt-1 text-[0.6875rem] text-muted">{{ t('cb.profile.ownershipNotMetrics') }}</p>
                <div v-if="s.ownership === 'CHALLENGE_PENDING' && s.challengeCode" class="mt-2 space-y-2 rounded-xl bg-brand-500/5 p-3">
                  <p class="text-xs font-bold">{{ t('cb.profile.challengeTitle') }}</p>
                  <div class="flex items-center gap-2"><code class="kbd flex-1 text-center text-base tracking-widest">{{ s.challengeCode }}</code><button type="button" class="btn-secondary btn-sm" @click="copy(s.challengeCode)"><Copy class="size-4" />{{ t('cb.profile.copyCode') }}</button></div>
                  <p class="text-xs text-muted">{{ t('cb.profile.challengeBody', { handle: s.handle, time: s.challengeExpiresAt ? relativeTime(s.challengeExpiresAt, locale) : '' }) }}</p>
                  <button type="button" class="btn-primary btn-sm w-full" :disabled="!!busy" @click="submitChallenge(s.id)"><Send class="size-4" />{{ t('cb.profile.challengeSubmit') }}</button>
                </div>
                <button v-if="s.ownership === 'UNVERIFIED' || s.ownership === 'REJECTED'" type="button" class="btn-secondary btn-sm mt-2 w-full" :disabled="!!busy" @click="startChallenge(s.id)"><ShieldCheck class="size-4" />{{ t('cb.profile.verifyOwnership') }}</button>
                <CbDemoPanel v-if="s.ownership === 'PENDING_REVIEW'" compact class="mt-2 w-full" :target="{ kind: 'social', id: s.id }" @done="q.refresh({ silent: true })" />
              </li>
            </ul>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>
