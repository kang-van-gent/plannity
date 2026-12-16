<script setup lang="ts">
import { ArrowLeft, CheckCircle2, LogIn, MailWarning, ShieldAlert, UserPlus } from '@lucide/vue'
import type { ApiError } from '~/services/api/contract'
import type { ApplyContext, ApplyReceipt, PublicCampaignPage, QuickApplyInput } from '~/types/growth'

// Quick apply from a public link (growth spec Module B). Signed out: Google or email, coming back here
// (the typed draft survives in sessionStorage). Signed in: one short form → one application per
// creator and campaign. Channels are self-reported; identity and account ownership are checked
// before the brand can send an offer, never here.
definePageMeta({ layout: 'default' })
const { t, locale } = useLocale()
const route = useRoute()
const g = useGrowth()
const notify = useNotify()
const session = useSession()
const telemetry = useTelemetry()
const pending = usePendingNext()
const slug = computed(() => String(route.params.slug))
const self = computed(() => `/campaign/${slug.value}/apply`)
const DRAFT = computed(() => `cbg-draft:${slug.value}`)
const AUTH = computed(() => `cbg-auth:${slug.value}`)

type Open = Extract<PublicCampaignPage, { state: 'OPEN' }>
const page = ref<PublicCampaignPage | null>(null)
const ctx = ref<ApplyContext | null>(null)
const signedIn = ref(false)
const loading = ref(true)
const missing = ref(false)
const loadError = ref<ApiError | null>(null)
const receipt = ref<ApplyReceipt | null>(null)
const busy = ref(false)
const errors = ref<Record<string, string>>({})
const open = computed(() => (page.value?.state === 'OPEN' ? (page.value as Open) : null))

interface Channel { platform: string; socialId: string; handle: string; followers: string }
const form = reactive({ displayName: '', ageConfirmed: false, acceptTerms: false, notice: false, channels: [] as Channel[], answers: {} as Record<string, string> })

function saveDraft() {
  try { sessionStorage.setItem(DRAFT.value, JSON.stringify({ displayName: form.displayName, channels: form.channels.map((c) => ({ platform: c.platform, handle: c.handle, followers: c.followers })), answers: form.answers })) } catch { /* private mode */ }
}
function restoreDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT.value) ?? 'null') as { displayName?: string; channels?: Partial<Channel>[]; answers?: Record<string, string> } | null
    if (!d) return
    if (d.displayName && !form.displayName) form.displayName = String(d.displayName).slice(0, 60)
    for (const c of form.channels) {
      const old = d.channels?.find((x) => x.platform === c.platform)
      if (old && !c.socialId) { c.handle = String(old.handle ?? '').slice(0, 200); c.followers = String(old.followers ?? '').slice(0, 12) }
    }
    for (const [k, v] of Object.entries(d.answers ?? {})) if (k in form.answers && !form.answers[k]) form.answers[k] = String(v).slice(0, 1000)
  } catch { /* ignore */ }
}
watch(form, () => { if (!receipt.value) saveDraft() }, { deep: true })

function setupForm() {
  const o = open.value
  if (!o) return
  form.channels = o.requiredPlatforms.map((platform) => {
    const mine = ctx.value?.profile.socials.find((s) => s.platform === platform)
    return { platform, socialId: mine?.id ?? '', handle: '', followers: mine?.followers != null ? String(mine.followers) : '' }
  })
  form.answers = Object.fromEntries(o.questions.map((q) => [q.id, '']))
  if (ctx.value && !form.displayName) form.displayName = ctx.value.profile.displayName ?? ''
  restoreDraft()
}

async function load() {
  loading.value = true
  loadError.value = null
  try {
    signedIn.value = await session.ensure().catch(() => false)
    page.value = await g.publicCampaign(slug.value)
    ctx.value = signedIn.value ? await g.applyContext(slug.value) : null
    setupForm()
  } catch (e) {
    const s = (e as { status?: number }).status
    if (s === 404 || s === 409 || s === 501) missing.value = true
    else loadError.value = asApiError(e)
  } finally { loading.value = false }
}

onMounted(async () => {
  await load()
  telemetry.track('campaign_apply_started', { signed_in: signedIn.value })
  // Came back from Google / email sign-up started on this page.
  try {
    if (signedIn.value && sessionStorage.getItem(AUTH.value)) {
      sessionStorage.removeItem(AUTH.value)
      const m = ctx.value?.account.method
      telemetry.track('quick_auth_completed', { auth_method: m === 'google' || m === 'facebook' || m === 'apple' ? m : 'email', is_new_user: !ctx.value?.profile.exists })
    }
  } catch { /* ignore */ }
})
useSeoMeta({ title: () => (open.value ? t('cbg.apply.title', { title: open.value.title }) : t('cbg.public.title')), robots: 'noindex, nofollow' })

function startAuth() {
  saveDraft()
  pending.remember(self.value)
  try { sessionStorage.setItem(AUTH.value, '1') } catch { /* ignore */ }
}

const needsName = computed(() => !ctx.value?.profile.exists)
const needsAge = computed(() => !ctx.value?.profile.ageConfirmed)
const needsTerms = computed(() => !ctx.value?.profile.termsAccepted)
const ownSocials = (platform: string) => ctx.value?.profile.socials.filter((s) => s.platform === platform) ?? []
const fe = (k: string) => errors.value[k] ?? null
const fmt = (d: string | null | undefined) => (d ? formatDate(d, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '')

function validate() {
  const e: Record<string, string> = {}
  if (needsName.value && !form.displayName.trim()) e.displayName = 'required'
  for (const c of form.channels) {
    if (!c.socialId && !c.handle.trim()) e[`social_${c.platform}`] = 'required'
    if (open.value?.minFollowers != null && c.followers === '') e[`followers_${c.platform}`] = 'required'
    if (c.followers !== '' && !/^\d{1,10}$/.test(c.followers.trim())) e[`followers_${c.platform}`] = 'invalid'
  }
  for (const q of open.value?.questions ?? []) if (q.required && !form.answers[q.id]?.trim()) e[`answer_${q.id}`] = 'required'
  if (needsAge.value && !form.ageConfirmed) e.ageConfirmed = 'required'
  if (needsTerms.value && !form.acceptTerms) e.acceptTerms = 'required'
  if (!form.notice) e.notice = 'confirm'
  errors.value = e
  return !Object.keys(e).length
}

async function submit() {
  if (!open.value || !ctx.value || busy.value) return
  if (!validate()) return
  busy.value = true
  const input: QuickApplyInput = {
    displayName: needsName.value ? form.displayName.trim() : undefined,
    ageConfirmed: form.ageConfirmed || undefined,
    acceptTerms: form.acceptTerms || undefined,
    socials: form.channels.map((c) => ({ platform: c.platform, socialId: c.socialId || undefined, handle: c.socialId ? undefined : c.handle.trim(), followers: c.followers === '' ? null : Number(c.followers) })),
    answers: Object.fromEntries(Object.entries(form.answers).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)),
    noticeVersion: open.value.notice.version,
    briefRevision: ctx.value.briefRevision,
  }
  try {
    receipt.value = await g.quickApply(slug.value, input)
    try { sessionStorage.removeItem(DRAFT.value) } catch { /* ignore */ }
    pending.clear()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch (e) {
    const err = asApiError(e)
    if (err.code === 'INVALID_INPUT' && Object.keys(err.fieldErrors ?? {}).length) errors.value = { ...err.fieldErrors }
    else if (err.code === 'VERSION_CONFLICT' || err.code === 'NOTICE_CHANGED') {
      notify.push('warning', t(err.code === 'NOTICE_CHANGED' ? 'cbg.apply.noticeChanged' : 'cbg.apply.briefChanged'))
      form.notice = false
      await load()
    } else notify.fromError(e)
  } finally { busy.value = false }
}
</script>

<template>
  <div class="mx-auto w-full max-w-2xl px-5 pb-16 pt-4 sm:px-8">
    <NuxtLink :to="`/campaign/${slug}`" class="btn-ghost -ml-3 mb-3"><ArrowLeft class="size-4" />{{ t('cbg.apply.back') }}</NuxtLink>

    <div v-if="loading" class="space-y-3"><div class="skeleton h-24" /><div class="skeleton h-72" /></div>
    <UiEmptyState v-else-if="missing" :icon="ShieldAlert" :title="t('cbg.public.notFound')" :message="t('cbg.public.notFoundBody')">
      <NuxtLink to="/campboard" class="btn-secondary">{{ t('cbg.public.about') }}</NuxtLink>
    </UiEmptyState>
    <UiErrorState v-else-if="loadError" :error="loadError" @retry="load" />
    <UiEmptyState v-else-if="page && page.state === 'CLOSED' && !ctx?.myApplication" :icon="ShieldAlert" :title="t('cbg.public.closed')" :message="page.title">
      <NuxtLink to="/campboard" class="btn-secondary">{{ t('cbg.public.closedBody') }}</NuxtLink>
    </UiEmptyState>

    <!-- Receipt (just sent, or already applied). -->
    <section v-else-if="receipt || ctx?.myApplication" class="card card-pad space-y-4">
      <div class="flex items-start gap-3">
        <CheckCircle2 class="mt-0.5 size-7 shrink-0 text-success" />
        <div>
          <h1 class="font-display text-2xl font-bold">{{ receipt && !receipt.existing ? t('cbg.apply.receipt.title') : t('cbg.apply.receipt.existing') }}</h1>
          <p class="text-sm text-muted">{{ receipt?.campaignTitle ?? page?.title }}</p>
        </div>
      </div>
      <dl class="grid gap-2 rounded-2xl bg-surface-2 p-4 text-sm">
        <div class="flex justify-between gap-3"><dt class="text-muted">{{ t('cb.common.status') }}</dt><dd class="font-semibold">{{ t(`cbg.state.${receipt?.state ?? ctx?.myApplication?.state}`) }}</dd></div>
      </dl>
      <p class="text-xs text-muted">{{ t('cbg.apply.receipt.submittedAt', { date: fmt(receipt?.submittedAt ?? ctx?.myApplication?.submittedAt) }) }}</p>
      <p class="text-sm">{{ (receipt?.resultDueOn ?? page?.resultDueOn) ? t('cbg.apply.receipt.next', { date: fmt(receipt?.resultDueOn ?? page?.resultDueOn) }) : t('cbg.apply.receipt.nextNoDate') }}</p>
      <p class="rounded-xl bg-sky/10 px-4 py-3 text-sm">{{ t('cbg.apply.receipt.verifyLater') }}</p>
      <div class="flex flex-wrap gap-2">
        <NuxtLink :to="`/app/campboard/${receipt?.campaignId ?? ctx?.campaignId}`" class="btn-primary">{{ t('cbg.apply.receipt.myApps') }}</NuxtLink>
        <NuxtLink to="/app/creator/profile" class="btn-secondary">{{ t('cbg.apply.receipt.profile') }}</NuxtLink>
      </div>
      <div v-if="receipt?.related.length" class="border-t border-line pt-4">
        <h2 class="mb-2 text-sm font-bold">{{ t('cbg.apply.receipt.related') }}</h2>
        <ul class="space-y-2">
          <li v-for="r in receipt.related" :key="r.slug">
            <NuxtLink :to="`/campaign/${r.slug}`" class="pressable block rounded-2xl border border-line px-3 py-2.5 text-sm hover:border-brand-300">
              <span class="font-semibold">{{ r.title }}</span><span class="block text-xs text-muted">{{ r.brandName }} · {{ t('cbg.public.closes', { date: fmt(r.closesOn) }) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <template v-else-if="open">
      <header class="mb-4">
        <h1 class="font-display text-2xl font-bold leading-tight">{{ t('cbg.apply.title', { title: open.title }) }}</h1>
        <p class="mt-1 text-sm text-muted">{{ open.hiringParty ?? open.publisher }}<template v-if="open.sourced"> · {{ t('cbg.public.supportedBy', { publisher: open.publisher }) }}</template></p>
      </header>

      <!-- Signed out: sign in first, come straight back. -->
      <section v-if="!signedIn" class="card card-pad space-y-4">
        <div>
          <h2 class="font-display text-xl font-bold">{{ t('cbg.apply.signInTitle') }}</h2>
          <p class="text-sm text-muted">{{ t('cbg.apply.signInBody') }}</p>
        </div>
        <div @click.capture="startAuth"><AuthSocialAuthButtons :next="self" signup /></div>
        <NuxtLink :to="{ path: '/register', query: { next: self } }" class="btn-primary h-12 w-full" @click="startAuth"><UserPlus class="size-4" />{{ t('cbg.apply.withEmail') }}</NuxtLink>
        <NuxtLink :to="{ path: '/login', query: { next: self } }" class="btn-secondary h-11 w-full" @click="startAuth"><LogIn class="size-4" />{{ t('cbg.apply.haveAccount') }}</NuxtLink>
        <div class="rounded-2xl bg-surface-2 p-4 text-sm">
          <p class="mb-1 font-semibold">{{ t('cbg.apply.whatWeAsk') }}</p>
          <ul class="list-disc space-y-0.5 pl-5 text-muted">
            <li>{{ t('cbg.apply.ask.name') }}</li>
            <li v-for="p in open.requiredPlatforms" :key="p">{{ t('cbg.apply.ask.channel', { platform: (CB_PLATFORM_META as Record<string, { label: string }>)[p]?.label ?? p }) }}</li>
            <li v-if="open.minFollowers != null">{{ t('cbg.apply.ask.followers') }}</li>
            <li v-if="open.questions.length">{{ t('cbg.apply.ask.questions', { n: open.questions.length }) }}</li>
          </ul>
          <p class="mt-2 text-xs text-muted">{{ t('cbg.apply.draftKept') }}</p>
        </div>
      </section>

      <UiEmptyState v-else-if="ctx && !ctx.account.emailConfirmed" :icon="MailWarning" :title="t('cbg.apply.emailNotConfirmed')" :message="t('cbg.apply.emailNotConfirmedBody')">
        <button type="button" class="btn-secondary" @click="load">{{ t('common.retry') }}</button>
      </UiEmptyState>
      <UiEmptyState v-else-if="ctx?.ownBrand" :icon="ShieldAlert" :title="t('cbg.apply.ownBrand')" />

      <!-- The form. -->
      <form v-else-if="ctx" class="card card-pad space-y-5" novalidate @submit.prevent="submit">
        <p class="rounded-xl bg-sky/10 px-4 py-3 text-sm">{{ t('cbg.apply.whoReceives', { recipient: open.notice.recipient }) }}</p>

        <CbField v-if="needsName" :label="t('cbg.apply.displayName')" for="qa-name" :hint="t('cbg.apply.displayNameHint')" :error="fe('displayName')">
          <input id="qa-name" v-model="form.displayName" class="input" maxlength="60" autocomplete="nickname" :class="fe('displayName') && 'input-error'">
        </CbField>

        <fieldset v-for="c in form.channels" :key="c.platform" class="space-y-3 rounded-2xl border border-line p-4">
          <legend class="px-1 text-sm font-bold"><CbPlatform :platform="(c.platform as never)" with-label /></legend>
          <div v-if="ownSocials(c.platform).length" class="space-y-1.5">
            <label v-for="s in ownSocials(c.platform)" :key="s.id" class="flex items-center gap-2 text-sm">
              <input v-model="c.socialId" type="radio" :value="s.id" class="accent-brand-500">
              <span class="font-medium">@{{ s.handle }}</span>
              <span class="chip text-[11px]" :class="s.verified ? 'bg-success/10 text-success' : 'bg-surface-2 text-muted'">{{ s.verified ? t('cbg.apply.verified') : t('cbg.apply.unverified') }}</span>
            </label>
            <label class="flex items-center gap-2 text-sm"><input v-model="c.socialId" type="radio" value="" class="accent-brand-500">{{ t('cbg.apply.addNew') }}</label>
          </div>
          <CbField v-if="!c.socialId" :label="t('cbg.apply.handle')" :for="`qa-h-${c.platform}`" :error="fe(`social_${c.platform}`)">
            <input :id="`qa-h-${c.platform}`" v-model="c.handle" class="input" maxlength="200" autocapitalize="off" autocomplete="off" spellcheck="false" :placeholder="t('cbg.apply.handlePlaceholder')" :class="fe(`social_${c.platform}`) && 'input-error'">
          </CbField>
          <CbField :label="t('cbg.apply.followers')" :for="`qa-f-${c.platform}`" :hint="open.minFollowers != null ? t('cbg.apply.followersMin', { n: open.minFollowers.toLocaleString() }) : t('cbg.apply.followersHint')" :error="fe(`followers_${c.platform}`)" :optional="open.minFollowers == null">
            <input :id="`qa-f-${c.platform}`" v-model="c.followers" class="input" inputmode="numeric" maxlength="10" :class="fe(`followers_${c.platform}`) && 'input-error'">
          </CbField>
        </fieldset>

        <div v-if="open.questions.length" class="space-y-3">
          <h2 class="text-sm font-bold">{{ t('cbg.apply.questions') }}</h2>
          <CbField v-for="q in open.questions" :key="q.id" :label="q.label" :for="`qa-q-${q.id}`" :optional="!q.required" :error="fe(`answer_${q.id}`)">
            <textarea :id="`qa-q-${q.id}`" v-model="form.answers[q.id]" class="input min-h-20" maxlength="1000" :class="fe(`answer_${q.id}`) && 'input-error'" />
          </CbField>
        </div>

        <div class="space-y-2 text-sm">
          <label v-if="needsAge" class="flex items-start gap-3"><input v-model="form.ageConfirmed" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cbg.apply.age') }}</span></label>
          <p v-if="fe('ageConfirmed')" class="field-error" role="alert">{{ t('cb.fieldErrors.required') }}</p>
          <label v-if="needsTerms" class="flex items-start gap-3"><input v-model="form.acceptTerms" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cbg.apply.terms') }} · <NuxtLink to="/terms" target="_blank" class="font-semibold text-brand-600 underline dark:text-brand-300">{{ t('cbg.apply.termsLink') }}</NuxtLink></span></label>
          <p v-if="fe('acceptTerms')" class="field-error" role="alert">{{ t('cb.fieldErrors.required') }}</p>
          <label class="flex items-start gap-3"><input v-model="form.notice" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cbg.apply.notice', { recipient: open.notice.recipient }) }}</span></label>
          <p v-if="fe('notice')" class="field-error" role="alert">{{ t('cb.fieldErrors.confirm') }}</p>
        </div>

        <p class="text-xs text-muted">{{ t('cbg.public.noPromise') }}</p>
        <button type="submit" class="btn-primary h-12 w-full" :disabled="busy">{{ busy ? t('cbg.apply.submitting') : t('cbg.apply.submit') }}</button>
      </form>
    </template>
  </div>
</template>
