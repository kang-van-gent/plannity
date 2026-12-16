<script setup lang="ts">
import { KeyRound, Link2Off, LogOut, ShieldCheck } from '@lucide/vue'
import type { Brand } from '~/types'
import type { ApplicantState, ReviewAction, ReviewApplicant, ReviewPage, ReviewQuery, ReviewSummary } from '~/types/growth'

// Agency review portal (growth spec Module C). No Plannity account: the invited address gets a
// one-time code; the session cookie is HttpOnly and scoped to this campaign. Not tracked by
// page analytics (server-side review facts only), never indexed, no referrer.
definePageMeta({ layout: false })
const { t, locale } = useLocale()
const g = useGrowth()
const notify = useNotify()
const session = useSession()
const api = useApi()
useSeoMeta({ title: () => t('cbg.review.title'), robots: 'noindex, nofollow' })

type Phase = 'loading' | 'code' | 'portal' | 'out' | 'invalid'
const phase = ref<Phase>('loading')
const codeInfo = ref<{ emailMasked: string; expiresInMinutes: number } | null>(null)
const code = ref('')
const codeError = ref<string | null>(null)
const busy = ref(false)
const summary = ref<ReviewSummary | null>(null)
const page = ref<ReviewPage | null>(null)
const q = reactive<ReviewQuery>({ state: '', platform: '', overlap: '', criteria: '', page: 1 })
const rowBusy = ref<Record<string, boolean>>({})
const picked = ref<Set<string>>(new Set())

const status = (e: unknown) => (e as { status?: number }).status ?? 0
const errCode = (e: unknown) => (e as { code?: string }).code ?? ''
const fmt = (d: string | null | undefined) => (d ? formatDate(d, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')

function lost(e: unknown) {
  if (status(e) === 401 || errCode(e) === 'REVIEW_SESSION_REQUIRED') { phase.value = 'out'; return true }
  if (status(e) === 410 || errCode(e) === 'LINK_INVALID') { phase.value = 'invalid'; return true }
  return false
}

async function loadPortal() {
  summary.value = await g.reviewer.summary()
  phase.value = 'portal'
  await loadPage()
  loadClaimBrands()
}
async function loadPage() {
  try { page.value = await g.reviewer.applicants({ ...q }) } catch (e) { if (!lost(e)) notify.fromError(e) }
}
watch(() => [q.state, q.platform, q.overlap, q.criteria], () => { q.page = 1; picked.value = new Set(); loadPage() })

onMounted(async () => {
  try { await loadPortal(); return } catch (e) {
    if (status(e) === 410) { phase.value = 'invalid'; return }
  }
  try { codeInfo.value = JSON.parse(sessionStorage.getItem('cbg-review-code') ?? 'null') } catch { codeInfo.value = null }
  phase.value = codeInfo.value ? 'code' : 'out'
})

async function verify() {
  codeError.value = null
  if (!/^\d{6}$/.test(code.value.trim())) { codeError.value = 'wrong_code'; return }
  busy.value = true
  try {
    await g.reviewer.verify(code.value.trim())
    sessionStorage.removeItem('cbg-review-code')
    code.value = ''
    await loadPortal()
  } catch (e) {
    if (status(e) === 410) phase.value = 'invalid'
    else if (errCode(e) === 'INVALID_INPUT') codeError.value = 'wrong_code'
    else notify.fromError(e)
  } finally { busy.value = false }
}
async function resend() {
  busy.value = true
  try {
    codeInfo.value = await g.reviewer.start(undefined, true)
    sessionStorage.setItem('cbg-review-code', JSON.stringify(codeInfo.value))
    notify.success(t('cbg.review.resent'))
  } catch (e) { if (status(e) === 410) phase.value = 'invalid'; else notify.fromError(e) } finally { busy.value = false }
}
async function logout() {
  try { await g.reviewer.logout() } catch { /* already gone */ }
  sessionStorage.removeItem('cbg-review-code')
  summary.value = null
  page.value = null
  phase.value = 'out'
}

// ------------------------------------------------------------ applicant actions
const scopes = computed(() => summary.value?.reviewer.scopes ?? [])
function replace(a: ReviewApplicant) {
  if (!page.value) return
  page.value = { ...page.value, data: page.value.data.map((x) => (x.id === a.id ? a : x)) }
}
async function refreshCounts() { try { summary.value = await g.reviewer.summary() } catch (e) { lost(e) } }
async function update(a: ReviewApplicant, input: { action?: ReviewAction; overlap?: boolean; note?: string }) {
  rowBusy.value = { ...rowBusy.value, [a.id]: true }
  try {
    replace(await g.reviewer.update(a.id, { ...input, expectedVersion: a.version }))
    notify.success(t('cbg.review.saved'))
    refreshCounts()
  } catch (e) {
    if (lost(e)) return
    if (errCode(e) === 'VERSION_CONFLICT') { notify.push('warning', t('cbg.review.conflict')); await loadPage() } else notify.fromError(e)
  } finally { rowBusy.value = { ...rowBusy.value, [a.id]: false } }
}
function toggle(id: string) {
  const s = new Set(picked.value)
  if (s.has(id)) s.delete(id); else s.add(id)
  picked.value = s
}
async function batch(action: ReviewAction) {
  const items = (page.value?.data ?? []).filter((a) => picked.value.has(a.id)).map((a) => ({ id: a.id, expectedVersion: a.version }))
  if (!items.length) return
  const label = t(`cbg.review.actions.${action}`)
  const ok = await notify.confirm({ title: t('cbg.review.batch.previewTitle', { action: label, n: items.length }), message: t('cbg.review.batch.previewBody'), confirmLabel: t('cbg.review.batch.confirm'), tone: action === 'reject' ? 'danger' : 'primary' })
  if (!ok) return
  busy.value = true
  try {
    const r = await g.reviewer.batch(action, items)
    const done = r.results.filter((x) => x.ok).length
    for (const x of r.results) if (x.applicant) replace(x.applicant)
    notify.push(done === items.length ? 'success' : 'warning', t('cbg.review.batch.done', { ok: done, total: items.length }), done === items.length ? undefined : t('cbg.review.batch.some'))
    picked.value = new Set()
    if (done !== items.length) await loadPage()
    refreshCounts()
  } catch (e) { if (!lost(e)) notify.fromError(e) } finally { busy.value = false }
}

// ------------------------------------------------------------ filters
const STATES: ApplicantState[] = ['submitted', 'shortlisted', 'selected', 'rejected', 'result_unconfirmed', 'withdrawn']
const stateOpts = computed(() => [{ value: '', label: t('cbg.review.filter.all') }, ...STATES.map((s) => ({ value: s, label: t(`cbg.state.${s}`) }))])
const platformOpts = computed(() => {
  const ps = [...new Set((summary.value?.campaign.deliverables ?? []).map((d) => d.platform))]
  return [{ value: '', label: t('cbg.review.filter.all') }, ...ps.map((p) => ({ value: p, label: (CB_PLATFORM_META as Record<string, { label: string }>)[p]?.label ?? p, platform: p }))]
})
const overlapOpts = computed(() => [{ value: '', label: t('cbg.review.filter.any') }, { value: 'yes', label: t('cbg.review.filter.yes') }, { value: 'no', label: t('cbg.review.filter.no') }])
const critOpts = computed(() => [{ value: '', label: t('cbg.review.filter.all') }, { value: 'pass', label: t('cbg.review.filter.pass') }, { value: 'fail', label: t('cbg.review.filter.fail') }, { value: 'unknown', label: t('cbg.review.filter.unknown') }])
const COUNT_KEYS = ['total', 'qualified', 'overlap', 'selected', 'unconfirmed', 'rejected'] as const
function go(p: number) { q.page = p; picked.value = new Set(); loadPage(); window.scrollTo({ top: 0, behavior: 'smooth' }) }

// ------------------------------------------------------------ claim ("run this campaign yourself")
const signedIn = ref(false)
const ownBrands = ref<Brand[]>([])
const claimBrand = ref('')
async function loadClaimBrands() {
  if (summary.value?.claim) return
  signedIn.value = await session.ensure().catch(() => false)
  if (!signedIn.value) return
  try { ownBrands.value = (await api.brands.list()).filter((b) => b.myRole === 'owner') } catch { ownBrands.value = [] }
  claimBrand.value = ownBrands.value[0]?.id ?? ''
}
async function claim() {
  if (!claimBrand.value) return
  busy.value = true
  try {
    const r = await g.reviewer.claim(claimBrand.value)
    if (summary.value) summary.value = { ...summary.value, claim: { requestedAt: r.requestedAt } }
  } catch (e) { if (!lost(e)) notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="min-h-dvh">
    <header class="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div class="flex items-center gap-2"><AppLogo variant="lockup" class="h-7" /><span class="hidden text-sm text-muted sm:inline">· {{ t('cbg.review.title') }}</span></div>
        <div class="flex items-center gap-2">
          <LocaleSwitch /><ThemeToggle />
          <button v-if="phase === 'portal'" type="button" class="btn-ghost btn-sm" @click="logout"><LogOut class="size-4" /><span class="max-sm:sr-only">{{ t('cbg.review.logout') }}</span></button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 pb-24 pt-6">
      <div v-if="phase === 'loading'" class="space-y-3"><div class="skeleton h-28" /><div class="skeleton h-64" /></div>

      <UiEmptyState v-else-if="phase === 'invalid'" :icon="Link2Off" :title="t('cbg.review.invalidLink')" :message="t('cbg.review.invalidLinkBody')" />
      <UiEmptyState v-else-if="phase === 'out'" :icon="ShieldCheck" :title="t('cbg.review.signedOut')" :message="t('cbg.review.openFromEmail')" />

      <!-- Email code -->
      <form v-else-if="phase === 'code' && codeInfo" class="card card-pad mx-auto max-w-md space-y-4" novalidate @submit.prevent="verify">
        <KeyRound class="size-8 text-brand-500" />
        <div>
          <h1 class="font-display text-2xl font-bold">{{ t('cbg.review.codeTitle') }}</h1>
          <p class="text-sm text-muted">{{ t('cbg.review.codeBody', { email: codeInfo.emailMasked, n: codeInfo.expiresInMinutes }) }}</p>
        </div>
        <CbField :label="t('cbg.review.code')" for="rv-code" :error="codeError">
          <input id="rv-code" v-model="code" class="input text-center font-mono text-2xl tracking-[0.5em]" inputmode="numeric" autocomplete="one-time-code" maxlength="6" :class="codeError && 'input-error'">
        </CbField>
        <button type="submit" class="btn-primary h-12 w-full" :disabled="busy">{{ t('cbg.review.verify') }}</button>
        <button type="button" class="btn-ghost w-full" :disabled="busy" @click="resend">{{ t('cbg.review.resend') }}</button>
      </form>

      <!-- Portal -->
      <template v-else-if="phase === 'portal' && summary">
        <section class="mb-5">
          <h1 class="font-display text-2xl font-bold leading-tight sm:text-3xl">{{ summary.campaign.title }}</h1>
          <dl class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <div><dt class="inline">{{ t('cbg.review.publisher') }}: </dt><dd class="inline font-medium text-fg">{{ summary.campaign.publisher }}</dd></div>
            <div v-if="summary.campaign.hiringParty"><dt class="inline">{{ t('cbg.review.hiringParty') }}: </dt><dd class="inline font-medium text-fg">{{ summary.campaign.hiringParty }}</dd></div>
            <div>{{ t('cbg.review.closes', { date: fmt(summary.campaign.closesOn) }) }}</div>
            <div v-if="summary.campaign.resultDueOn">{{ t('cbg.review.resultDue', { date: fmt(summary.campaign.resultDueOn) }) }}</div>
            <div>{{ t('cbg.review.expires', { date: fmt(summary.reviewer.expiresAt) }) }}</div>
          </dl>
        </section>

        <ul class="mb-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
          <li v-for="k in COUNT_KEYS" :key="k" class="rounded-2xl bg-surface-2 px-3 py-2">
            <p class="font-display text-xl font-bold tabular-nums">{{ summary.counts[k] ?? 0 }}</p>
            <p class="text-xs text-muted">{{ t(`cbg.review.counts.${k}`) }}</p>
          </li>
        </ul>

        <p class="mb-2 rounded-xl bg-sky/10 px-4 py-3 text-sm">{{ t('cbg.review.privacy') }}</p>
        <p class="mb-4 text-xs text-muted">{{ t('cbg.review.criteriaNote') }}<template v-if="!scopes.includes('decide')"> · {{ t('cbg.review.readOnly') }}</template></p>

        <div class="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div><label class="label" for="rf-state">{{ t('cbg.review.filter.state') }}</label><UiSelect id="rf-state" v-model="q.state" :options="stateOpts" size="sm" /></div>
          <div><label class="label" for="rf-platform">{{ t('cbg.review.filter.platform') }}</label><UiSelect id="rf-platform" v-model="q.platform" :options="platformOpts" size="sm" /></div>
          <div><label class="label" for="rf-overlap">{{ t('cbg.review.filter.overlap') }}</label><UiSelect id="rf-overlap" v-model="q.overlap" :options="overlapOpts" size="sm" /></div>
          <div><label class="label" for="rf-crit">{{ t('cbg.review.filter.criteria') }}</label><UiSelect id="rf-crit" v-model="q.criteria" :options="critOpts" size="sm" /></div>
        </div>

        <div v-if="!page" class="space-y-3"><div class="skeleton h-40" /><div class="skeleton h-40" /></div>
        <UiEmptyState v-else-if="!page.data.length" :icon="ShieldCheck" :title="t('cbg.review.noApplicants')" />
        <div v-else class="space-y-3">
          <CbgReviewApplicantCard
            v-for="a in page.data" :key="a.id" :a="a" :scopes="scopes" :busy="busy || rowBusy[a.id]"
            :selectable="scopes.includes('decide')" :checked="picked.has(a.id)"
            @toggle="toggle(a.id)" @act="(x) => update(a, { action: x })" @overlap="(v) => update(a, { overlap: v })" @note="(v) => update(a, { note: v })"
          />
          <nav v-if="page.meta.pageCount > 1" class="flex items-center justify-center gap-2 pt-2" :aria-label="t('common.pagination')">
            <button type="button" class="btn-secondary btn-sm" :disabled="page.meta.page <= 1" @click="go(page.meta.page - 1)">{{ t('common.back') }}</button>
            <span class="text-sm tabular-nums text-muted">{{ page.meta.page }} / {{ page.meta.pageCount }}</span>
            <button type="button" class="btn-secondary btn-sm" :disabled="page.meta.page >= page.meta.pageCount" @click="go(page.meta.page + 1)">{{ t('common.next') }}</button>
          </nav>
        </div>

        <!-- Claim -->
        <section class="card card-pad mt-8 space-y-3">
          <h2 class="font-display text-lg font-bold">{{ t('cbg.review.claim.title') }}</h2>
          <p class="text-sm text-muted">{{ t('cbg.review.claim.body') }}</p>
          <p v-if="summary.claim" class="text-sm font-semibold text-success">{{ t('cbg.review.claim.requested', { date: fmt(summary.claim.requestedAt) }) }}</p>
          <div v-else-if="!signedIn" class="flex flex-wrap gap-2">
            <NuxtLink :to="{ path: '/login', query: { next: '/review' } }" class="btn-secondary">{{ t('cbg.review.claim.signIn') }}</NuxtLink>
            <NuxtLink :to="{ path: '/register', query: { next: '/review' } }" class="btn-ghost">{{ t('cbg.review.claim.register') }}</NuxtLink>
          </div>
          <div v-else-if="!ownBrands.length" class="flex flex-wrap items-center gap-2 text-sm">
            <span class="text-muted">{{ t('cbg.review.claim.noBrand') }}</span>
            <NuxtLink to="/app/brands" class="btn-secondary btn-sm">{{ t('cbg.review.claim.createBrand') }}</NuxtLink>
          </div>
          <div v-else class="flex flex-wrap items-end gap-2">
            <div class="min-w-48 flex-1"><label class="label" for="claim-brand">{{ t('cbg.review.claim.pickBrand') }}</label><UiSelect id="claim-brand" v-model="claimBrand" :options="ownBrands.map((b) => ({ value: b.id, label: b.name }))" /></div>
            <button type="button" class="btn-primary" :disabled="busy || !claimBrand" @click="claim">{{ t('cbg.review.claim.request') }}</button>
          </div>
        </section>
      </template>
    </main>

    <!-- Batch bar -->
    <div v-if="phase === 'portal' && picked.size" class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur" style="padding-bottom: max(0.75rem, env(safe-area-inset-bottom))">
      <div class="mx-auto flex max-w-5xl flex-wrap items-center gap-2">
        <span class="text-sm font-semibold">{{ t('cbg.review.batch.selected', { n: picked.size }) }}</span>
        <button type="button" class="btn-ghost btn-sm" @click="picked = new Set()">{{ t('cbg.review.batch.clear') }}</button>
        <span class="flex-1" />
        <button type="button" class="btn-secondary btn-sm" :disabled="busy" @click="batch('shortlist')">{{ t('cbg.review.actions.shortlist') }}</button>
        <button type="button" class="btn-primary btn-sm" :disabled="busy" @click="batch('select')">{{ t('cbg.review.actions.select') }}</button>
        <button type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="batch('reject')">{{ t('cbg.review.actions.reject') }}</button>
      </div>
    </div>
  </div>
</template>
