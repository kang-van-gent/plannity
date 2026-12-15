<script setup lang="ts">
import { ChevronRight, Eye, EyeOff, Gift, MailCheck, RefreshCw, Store, UserPlus, UserRound } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'

definePageMeta({ layout: 'auth', middleware: 'guest' })
const { t } = useLocale()
useSeoMeta({ title: () => t('auth.registerTitle') })
const session = useSession()
const notify = useNotify()
const api = useApi()
const isMock = useIsMock()
const config = useRuntimeConfig()

const step = ref<'form' | 'verify'>('form')
const route = useRoute()
// From an invitation link: pre-fill the invited email and return to the invitation afterwards.
// Opened directly (no `next`): ask creator vs brand first (mobile spec §1). The choice lives in
// ?as= so reload and Back keep it; creators land on their profile, never on the brand form.
const features = useFeatures()
const CREATOR_HOME = '/app/creator/profile'
const given = typeof route.query.next === 'string' && route.query.next.length > 0
const as = computed(() => (route.query.as === 'creator' || route.query.as === 'brand' ? route.query.as : null))
const askIntent = computed(() => !given && features.campboard && !as.value)
const next = computed(() => given ? safeNextPath(route.query.next, '/app') : as.value === 'creator' && features.campboard ? CREATOR_HOME : '/app/brands/new?onboarding=1')
const creatorFlow = computed(() => features.campboard && next.value.startsWith('/app/creator'))
const pending = usePendingNext()
const pickIntent = (v: 'creator' | 'brand') => navigateTo({ query: { ...route.query, as: v } })
const form = reactive({ name: '', email: typeof route.query.email === 'string' ? route.query.email : '', password: '', acceptTerms: false })
const errors = reactive<Record<string, string>>({})

// Invite & Earn: optional code (pre-filled from ?ref=). Recognised before submitting; never blocks sign-up.
const showReferral = computed(() => features.referrals && !isMock)
const refFromLink = typeof route.query.ref === 'string' ? route.query.ref.slice(0, 24) : ''
const referral = reactive({ code: refFromLink, source: (refFromLink ? 'LINK' : 'CODE') as 'LINK' | 'CODE', state: '' as '' | 'checking' | 'ok' | 'bad' })
// Kept for a Google/Apple sign-up too: the OAuth callback forwards it once.
const refCookie = useCookie<string | null>('plannity_ref', { maxAge: 1800, sameSite: 'lax', path: '/' })
let refTimer: ReturnType<typeof setTimeout> | undefined
async function checkReferral() {
  const code = referral.code.trim()
  if (!code) { referral.state = ''; refCookie.value = null; return }
  referral.state = 'checking'
  try {
    const r = await $fetch<{ data: { valid: boolean; code: string | null } }>('/api/bff/rewards/referral/validate', { method: 'POST', body: { data: { code } }, headers: { 'X-Requested-With': 'plannity' } })
    referral.state = r.data.valid ? 'ok' : 'bad'
    refCookie.value = r.data.valid && r.data.code ? `${r.data.code}|${referral.source}` : null
  } catch { referral.state = '' }
}
watch(() => referral.code, (v, old) => {
  if (old !== undefined && v !== refFromLink) referral.source = 'CODE'
  clearTimeout(refTimer)
  refTimer = setTimeout(checkReferral, 450)
})
onMounted(() => { if (showReferral.value && referral.code) checkReferral() })
const show = ref(false)
const loading = ref(false)
const verifying = ref(false)

const strength = computed(() => {
  const p = form.password
  let s = 0
  if (p.length >= 8) s++
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++
  if (/\d/.test(p)) s++
  if (/[^\w]/.test(p) || p.length >= 12) s++
  return s
})

const telemetry = useTelemetry()
let signupTracked = false

async function submit() {
  Object.keys(errors).forEach((k) => delete errors[k])
  if (!form.name.trim()) errors.name = t('validation.required')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.email = t('validation.email')
  if (form.password.length < 8) errors.password = t('validation.password_short')
  if (!form.acceptTerms) errors.acceptTerms = t('validation.must_accept')
  if (!signupTracked) { signupTracked = true; telemetry.track('signup_started', { entry_point: 'register', auth_method: 'email' }) }
  if (Object.keys(errors).length) { telemetry.invalid('register', Object.keys(errors)); notify.warning(t('errors.invalidInput'), t('errors.invalidInputHint')); return }
  loading.value = true
  try {
    await session.register({ ...form, ...(showReferral.value && referral.code.trim() ? { referralCode: referral.code.trim(), referralSource: referral.source } : {}) })
    refCookie.value = null
    // Email confirmation switched off in Strapi: the account is confirmed and signed in
    // already, and no email is sent. Grant the trial and go straight in.
    if (!isMock && session.isLoggedIn.value) { await verify(); return }
    pending.remember(next.value) // survives the confirmation-email round trip (login.vue)
    step.value = 'verify'
    startCooldown()
    notify.info(t('auth.checkInbox'), t('auth.checkInboxBody', { email: form.email }))
  } catch (e) {
    if (isApiError(e) && e.code === 'CONFIRMATION_EMAIL_FAILED') {
      // The account exists; only the email failed. Let them resend instead of signing up again.
      refCookie.value = null
      pending.remember(next.value)
      step.value = 'verify'
      notify.warning(t('auth.sendFailed'), t('auth.sendFailedBody'))
      return
    }
    if (isApiError(e) && e.fieldErrors) for (const [k, v] of Object.entries(e.fieldErrors)) errors[k] = t(`validation.${v}`)
    notify.fromError(e)
  } finally {
    loading.value = false
  }
}

// Resend the confirmation link (Strapi rate-limits this too).
const cooldown = ref(0)
const resending = ref(false)
let timer: ReturnType<typeof setInterval> | null = null
function startCooldown(s = 60) {
  cooldown.value = s
  if (timer) clearInterval(timer)
  timer = setInterval(() => { if (--cooldown.value <= 0 && timer) { clearInterval(timer); timer = null } }, 1000)
}
onBeforeUnmount(() => { if (timer) clearInterval(timer) })
async function resend() {
  if (cooldown.value > 0 || resending.value) return
  resending.value = true
  try {
    await api.auth.resendConfirmation(form.email)
    startCooldown()
    notify.success(t('auth.resent'), t('auth.resentBody', { email: form.email }))
  } catch (e) {
    notify.fromError(e)
  } finally {
    resending.value = false
  }
}
function restart() {
  step.value = 'form'
  form.password = ''
}

async function verify() {
  verifying.value = true
  try {
    const granted = await session.verifyEmail()
    notify.success(t('auth.verified'), granted ? t('auth.trialGranted', { n: granted }) : t('auth.trialAlready'))
    pending.clear()
    await navigateTo(next.value)
  } catch (e) {
    notify.fromError(e, { retry: verify })
  } finally {
    verifying.value = false
  }
}
</script>

<template>
  <div>
    <!-- Who is signing up: creator first (the main mobile audience), brand/agency second. -->
    <template v-if="step === 'form' && askIntent">
      <div v-anim class="lg:hidden"><AppLogo variant="lockup" class="h-10" eager /></div>
      <h1 v-anim="1" class="mt-6 font-display text-[1.75rem] font-bold leading-snug sm:text-4xl lg:mt-0">{{ t('auth.intent.title') }}</h1>
      <p v-anim="2" class="mt-2 text-muted">{{ t('auth.intent.body') }}</p>
      <div v-anim="3" class="mt-6 grid gap-3">
        <button type="button" class="flex min-h-[5.5rem] items-center gap-4 rounded-3xl border-2 border-brand-500 bg-brand-500/5 p-4 text-left transition active:scale-[0.99]" @click="pickIntent('creator')">
          <span class="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-500 text-white"><UserRound class="size-6" /></span>
          <span class="min-w-0 flex-1"><span class="block font-display text-lg font-bold">{{ t('auth.intent.creator') }}</span><span class="block text-sm leading-relaxed text-muted">{{ t('auth.intent.creatorHint') }}</span></span>
          <ChevronRight class="size-5 shrink-0 text-brand-500" />
        </button>
        <button type="button" class="flex min-h-[5.5rem] items-center gap-4 rounded-3xl border border-line bg-surface p-4 text-left transition hover:border-brand-300 active:scale-[0.99]" @click="pickIntent('brand')">
          <span class="grid size-12 shrink-0 place-items-center rounded-2xl bg-surface-2 text-brand-600 dark:text-brand-300"><Store class="size-6" /></span>
          <span class="min-w-0 flex-1"><span class="block font-display text-lg font-bold">{{ t('auth.intent.brand') }}</span><span class="block text-sm leading-relaxed text-muted">{{ t('auth.intent.brandHint') }}</span></span>
          <ChevronRight class="size-5 shrink-0 text-muted" />
        </button>
      </div>
      <p v-anim class="mt-6 text-center text-sm text-muted">{{ t('auth.haveAccount') }} <NuxtLink to="/login" class="font-semibold text-brand-600 hover:underline dark:text-brand-300">{{ t('auth.login') }}</NuxtLink></p>
    </template>

    <template v-else-if="step === 'form'">
      <div v-anim class="lg:hidden"><AppLogo variant="lockup" class="h-10" eager /></div>
      <h1 v-anim="1" class="mt-6 font-display text-[1.75rem] font-bold leading-snug sm:text-4xl lg:mt-0">{{ creatorFlow ? t('auth.intent.creatorTitle') : t('auth.registerTitle') }}</h1>
      <p v-anim="2" class="mt-2 text-muted">{{ creatorFlow ? t('auth.intent.creatorBody') : t('auth.registerSubtitle', { n: config.public.trialCredits }) }}</p>
      <button v-if="as && !given" v-anim="2" type="button" class="mt-2 text-sm font-semibold text-brand-600 underline-offset-4 hover:underline dark:text-brand-300" @click="navigateTo({ query: { ...route.query, as: undefined } })">{{ as === 'creator' ? t('auth.intent.switchToBrand') : t('auth.intent.switchToCreator') }}</button>
      <AuthSocialAuthButtons v-anim="3" class="mt-7" :next="next" signup />
      <p v-anim="3" class="mt-2.5 text-center text-xs text-muted">{{ t('auth.socialTerms') }} <NuxtLink to="/terms" target="_blank" class="font-semibold text-brand-600 underline dark:text-brand-300">{{ t('footer.terms') }}</NuxtLink> {{ t('common.and') }} <NuxtLink to="/privacy" target="_blank" class="font-semibold text-brand-600 underline dark:text-brand-300">{{ t('footer.privacy') }}</NuxtLink></p>
      <div v-anim="4"><div class="my-5 flex items-center gap-3 text-xs font-semibold text-muted"><span class="h-px flex-1 bg-line" />{{ t('auth.orEmail') }}<span class="h-px flex-1 bg-line" /></div></div>
      <form v-anim="5" class="space-y-4" novalidate @submit.prevent="submit">
        <div>
          <label class="label" for="name">{{ t('auth.name') }}</label>
          <input id="name" v-model="form.name" class="input" autocomplete="name" :class="errors.name && 'input-error'">
          <p v-if="errors.name" class="field-error">{{ errors.name }}</p>
        </div>
        <div>
          <label class="label" for="email">{{ t('auth.email') }}</label>
          <input id="email" v-model.trim="form.email" type="email" class="input" autocomplete="email" :class="errors.email && 'input-error'">
          <p v-if="errors.email" class="field-error">{{ errors.email }}</p>
        </div>
        <div>
          <label class="label" for="password">{{ t('auth.password') }}</label>
          <div class="relative">
            <input id="password" v-model="form.password" :type="show ? 'text' : 'password'" class="input pr-11" autocomplete="new-password" :class="errors.password && 'input-error'">
            <button v-tip="t('auth.togglePassword')" type="button" class="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-muted hover:text-fg" :aria-label="t('auth.togglePassword')" @click="show = !show">
              <EyeOff v-if="show" class="size-4" /><Eye v-else class="size-4" />
            </button>
          </div>
          <div class="mt-2 grid grid-cols-4 gap-1" aria-hidden="true">
            <span v-for="i in 4" :key="i" class="h-1.5 rounded-full transition-colors duration-300"
              :class="strength >= i ? ['bg-danger', 'bg-warning', 'bg-sky', 'bg-success'][strength - 1] : 'bg-line'" />
          </div>
          <p v-if="errors.password" class="field-error">{{ errors.password }}</p>
          <p v-else class="hint">{{ t('auth.passwordHint') }}</p>
        </div>
        <div v-if="showReferral">
          <label class="label" for="referral">{{ t('rw.register.label') }}</label>
          <div class="relative">
            <input id="referral" v-model.trim="referral.code" class="input pr-11 font-mono uppercase" autocomplete="off" spellcheck="false" maxlength="24" :placeholder="t('rw.register.placeholder')"
              :aria-describedby="referral.state ? 'referral-hint' : undefined" :class="referral.state === 'bad' && 'input-error'">
            <Gift v-if="referral.state === 'ok'" class="absolute right-3.5 top-1/2 size-5 -translate-y-1/2 text-success" aria-hidden="true" />
          </div>
          <p v-if="referral.state" id="referral-hint" class="hint" :class="referral.state === 'ok' ? 'text-success' : referral.state === 'bad' ? 'text-danger' : ''" aria-live="polite">{{ t(`rw.register.${referral.state}`) }}</p>
        </div>
        <label class="flex cursor-pointer items-start gap-3 rounded-2xl border border-line p-3 text-sm" :class="errors.acceptTerms && 'border-danger'">
          <input v-model="form.acceptTerms" type="checkbox" class="mt-0.5 size-4 accent-brand-500">
          <span>{{ t('auth.acceptPrefix') }} <NuxtLink to="/terms" target="_blank" class="font-semibold text-brand-600 underline dark:text-brand-300">{{ t('footer.terms') }}</NuxtLink> {{ t('common.and') }} <NuxtLink to="/privacy" target="_blank" class="font-semibold text-brand-600 underline dark:text-brand-300">{{ t('footer.privacy') }}</NuxtLink></span>
        </label>
        <p v-if="errors.acceptTerms" class="field-error -mt-2">{{ errors.acceptTerms }}</p>
        <button type="submit" class="btn-primary btn-lg w-full" :disabled="loading"><UserPlus class="size-5" />{{ loading ? t('common.loading') : creatorFlow ? t('auth.intent.creatorSubmit') : t('auth.register') }}</button>
      </form>
      <p v-anim class="mt-6 text-center text-sm text-muted">{{ t('auth.haveAccount') }} <NuxtLink to="/login" class="font-semibold text-brand-600 hover:underline dark:text-brand-300">{{ t('auth.login') }}</NuxtLink></p>
    </template>

    <div v-else class="text-center">
      <div v-anim="{ from: 'pop' }" class="mx-auto grid size-24 place-items-center rounded-[2rem] bg-gradient-to-br from-brand-500 to-pink text-white shadow-pop">
        <MailCheck class="size-11" />
      </div>
      <h1 v-anim="1" class="mt-6 font-display text-3xl font-bold">{{ t('auth.verifyTitle') }}</h1>
      <p v-anim="2" class="mt-2 text-muted">{{ t('auth.checkInboxBody', { email: form.email }) }}</p>
      <div v-if="!isMock" v-anim="3" class="mt-6 rounded-3xl border border-line bg-surface p-5 text-left">
        <p class="text-sm text-muted">{{ t('auth.verifyNoMail') }}</p>
        <button type="button" class="btn-secondary mt-4 w-full" :disabled="cooldown > 0 || resending" @click="resend">
          <RefreshCw class="size-4" :class="resending && 'animate-spin'" />{{ cooldown > 0 ? t('auth.resendIn', { s: cooldown }) : t('auth.resend') }}
        </button>
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" class="font-semibold text-brand-600 underline-offset-4 hover:underline dark:text-brand-300" @click="restart">{{ t('auth.wrongEmail') }}</button>
          <NuxtLink to="/login" class="font-semibold text-brand-600 underline-offset-4 hover:underline dark:text-brand-300">{{ t('auth.backToLogin') }}</NuxtLink>
        </div>
      </div>
      <div v-if="isMock" v-anim="3" class="mt-6 rounded-3xl border border-dashed border-sun bg-sun/10 p-5 text-left">
        <p class="text-sm font-semibold text-amber-700 dark:text-sun">{{ t('common.mockBadge') }}</p>
        <p class="mt-1 text-sm text-muted">{{ t('auth.mockVerifyHint') }}</p>
        <button type="button" class="btn-primary mt-4 w-full" :disabled="verifying" @click="verify">{{ verifying ? t('common.loading') : t('auth.mockVerify') }}</button>
      </div>
    </div>
  </div>
</template>
