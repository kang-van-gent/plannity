<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { BadgeDollarSign, BarChart3, Check, ChevronRight, Eye, EyeOff, Info, Pencil, Plus, Search, ShieldAlert, Tags, Trash2 } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { RATE_UNITS, SERVICE_TYPES, type ListingSocial, type MetricsInput, type MyListing, type RateCard, type RateCardInput, type Taxonomy } from '~/types/discovery'

// Creator side of Discover Creators (plannity-campboard-discovery-spec.md §5, §7): creator types,
// opt-in listing (explicit, versioned consent; unlisting is immediate), self-reported metrics with
// the formula shown, and rate cards. Nothing here is listed until the creator says so.
const emit = defineEmits<{ changed: [] }>()
const { t, locale } = useLocale()
const d = useDiscovery()
const notify = useNotify()
const telemetry = useTelemetry()

const listing = ref<MyListing | null>(null)
const tax = ref<Taxonomy | null>(null)
const loaded = ref(false)
const failed = ref<ApiError | null>(null)
async function load() {
  failed.value = null
  try {
    const [l, x] = await Promise.all([d.listing(), d.taxonomy()])
    listing.value = l
    tax.value = x
  } catch (e) { failed.value = asApiError(e) } finally { loaded.value = true }
}
onMounted(load)

type Panel = 'types' | 'optin' | 'metrics' | 'rate' | 'preview'
const panel = ref<Panel | null>(null)
const busy = ref(false)
const errors = ref<Record<string, string>>({})
async function run(fn: () => Promise<MyListing>, done: string, close?: () => void) {
  busy.value = true
  errors.value = {}
  try { listing.value = await fn(); notify.success(done); emit('changed'); close?.(); return true } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e); return false } finally { busy.value = false }
}

// ---- creator types
const types = ref<string[]>([])
const primary = ref<string | null>(null)
function openTypes() {
  types.value = [...(listing.value?.creatorTypes ?? [])]
  primary.value = listing.value?.primaryType ?? null
  errors.value = {}
  panel.value = 'types'
  telemetry.track('creator_onboarding_started', { entry_point: 'profile' })
}
function toggleType(slug: string) {
  types.value = types.value.includes(slug) ? types.value.filter((x) => x !== slug) : types.value.length >= 5 ? types.value : [...types.value, slug]
  if (primary.value && !types.value.includes(primary.value)) primary.value = null
}
const saveTypes = (close: () => void) => run(() => d.saveListing({ creatorTypes: types.value, primaryType: primary.value ?? types.value[0] ?? null }), t('cbd.listing.typesSaved'), close)

// ---- directory opt-in / out
const consent = ref(false)
function openOptIn() { consent.value = false; errors.value = {}; panel.value = 'optin' }
const optIn = (close: () => void) => run(() => d.setDirectory(true, listing.value!.directory.consentVersion), t('cbd.listing.listedNow'), close)
async function unlist() {
  const ok = await notify.confirm({ title: t('cbd.listing.unlistTitle'), message: t('cbd.listing.unlistBody'), confirmLabel: t('cbd.listing.unlist'), tone: 'warning' })
  if (ok) await run(() => d.setDirectory(false), t('cbd.listing.unlisted'))
}
const needsReconsent = computed(() => {
  const x = listing.value?.directory
  return !!x && x.visibility === 'DISCOVERABLE' && x.consentedVersion !== x.consentVersion
})

// ---- metrics (per account)
const social = ref<ListingSocial | null>(null)
const m = ref<Record<keyof MetricsInput, string>>({ followers: '', avgViews: '', avgLikes: '', avgComments: '', avgShares: '', sampleCount: '', periodStart: '', periodEnd: '' })
const COUNTS = ['followers', 'avgViews', 'avgLikes', 'avgComments', 'avgShares', 'sampleCount'] as const
function openMetrics(s: ListingSocial) {
  social.value = s
  const x = s.metrics
  m.value = { followers: str(x.followers), avgViews: str(x.avgViews), avgLikes: str(x.avgLikes), avgComments: str(x.avgComments), avgShares: str(x.avgShares), sampleCount: str(x.sampleCount), periodStart: x.periodStart ?? '', periodEnd: x.periodEnd ?? '' }
  errors.value = {}
  panel.value = 'metrics'
}
const str = (n: number | null) => (n === null ? '' : String(n))
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(/[^\d]/g, '')))
/** Live preview of the formula with the numbers typed so far (the server computes the stored value). */
const previewRate = computed(() => {
  const f = num(m.value.followers); const l = num(m.value.avgLikes); const c = num(m.value.avgComments); const s = num(m.value.avgShares)
  if (l === null || c === null || !f) return null
  return { rate: Math.round(((l + c + (s ?? 0)) / f) * 10000) / 100, formula: s === null ? 'follower_lc' : 'follower_lcs' }
})
function saveMetrics(close: () => void) {
  const body: MetricsInput = { periodStart: m.value.periodStart || null, periodEnd: m.value.periodEnd || null }
  for (const k of COUNTS) body[k] = num(m.value[k])
  return run(() => d.saveMetrics(social.value!.id, body), t('cbd.listing.metricsSaved'), close)
}

// ---- rate cards
const editingRate = ref<string | null>(null)
const rate = ref<RateCardInput>(blankRate())
function blankRate(): RateCardInput { return { serviceType: 'SHORT_VIDEO', minAmount: null, maxAmount: null, currency: 'THB', unit: 'PER_DELIVERABLE', negotiable: true, visibility: 'BRANDS', socialId: null, note: '' } }
function openRate(r?: RateCard) {
  editingRate.value = r?.id ?? null
  rate.value = r ? { serviceType: r.serviceType, minAmount: r.minAmount, maxAmount: r.maxAmount, currency: r.currency, unit: r.unit, negotiable: r.negotiable, visibility: r.visibility, socialId: r.socialId, note: r.note } : blankRate()
  errors.value = {}
  panel.value = 'rate'
}
const saveRate = (close: () => void) => run(() => (editingRate.value ? d.updateRate(editingRate.value, rate.value) : d.createRate(rate.value)), t('cbd.listing.rateSaved'), close)
async function removeRate(r: RateCard) {
  const ok = await notify.confirm({ title: t('cbd.listing.removeRate'), message: t(`cbd.service.${r.serviceType}`), confirmLabel: t('common.remove'), tone: 'danger' })
  if (ok) await run(() => d.deleteRate(r.id), t('cbd.listing.rateRemoved'))
}
const serviceOpts = computed(() => SERVICE_TYPES.map((x) => ({ value: x, label: t(`cbd.service.${x}`) })))
const unitOpts = computed(() => RATE_UNITS.map((x) => ({ value: x, label: t(`cbd.unit.${x}`) })))
const currencyOpts = [{ value: 'THB' as const, label: 'THB' }, { value: 'USD' as const, label: 'USD' }]
const socialOpts = computed(() => [{ value: '', label: t('cbd.listing.anyAccount') }, ...(listing.value?.socials ?? []).map((s) => ({ value: s.id, label: `${CB_PLATFORM_META[s.platform].label} @${s.handle}` }))])
const socialModel = computed({ get: () => rate.value.socialId ?? '', set: (v: string) => { rate.value.socialId = v || null } })

// ---- preview (exactly what brands get from the server)
const previewCard = ref<Awaited<ReturnType<typeof d.preview>> | null>(null)
async function openPreview() {
  panel.value = 'preview'
  previewCard.value = null
  try { previewCard.value = await d.preview() } catch (e) { notify.fromError(e); panel.value = null }
}

const typeLabel = (slug: string) => d.label(tax.value?.creatorTypes.find((x) => x.slug === slug), slug)
const stateTone = computed(() => (listing.value?.directory.hiddenByStaff ? 'danger' : listing.value?.directory.listed ? 'success' : 'muted'))
const stateLabel = computed(() => {
  const x = listing.value?.directory
  if (!x) return ''
  if (x.hiddenByStaff) return t('cbd.listing.hiddenByStaff')
  if (x.listed) return t('cbd.listing.listed')
  if (x.visibility === 'DISCOVERABLE') return t('cbd.listing.notListedYet')
  return t('cbd.listing.private')
})
</script>

<template>
  <section v-anim class="card card-pad space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div>
        <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Search class="size-5 text-brand-500" />{{ t('cbd.listing.title') }}</h2>
        <p class="mt-1 text-sm text-muted">{{ t('cbd.listing.subtitle') }}</p>
      </div>
      <CbBadge v-if="listing" :tone="stateTone" :label="stateLabel" />
    </div>

    <UiErrorState v-if="failed" :error="failed" @retry="load" />
    <div v-else-if="!loaded" class="skeleton h-32" />
    <p v-else-if="!listing" class="text-sm text-muted">{{ t('cbd.listing.needProfile') }}</p>
    <template v-else>
      <p v-if="listing.directory.hiddenByStaff" class="flex items-start gap-2 rounded-2xl bg-danger/10 p-3 text-sm text-danger" role="status"><ShieldAlert class="mt-0.5 size-4 shrink-0" />{{ t('cbd.listing.hiddenByStaffBody') }}</p>
      <p v-else-if="needsReconsent" class="flex items-start gap-2 rounded-2xl bg-sun/10 p-3 text-sm" role="status"><Info class="mt-0.5 size-4 shrink-0" />{{ t('cbd.listing.reconsent') }}</p>

      <div>
        <div class="mb-1 flex items-center justify-between text-xs text-muted"><span>{{ t('cbd.listing.completeness') }}</span><span class="tabular-nums">{{ listing.completeness }}%</span></div>
        <div class="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" :aria-valuenow="listing.completeness" aria-valuemin="0" aria-valuemax="100" :aria-label="t('cbd.listing.completeness')"><div class="h-full rounded-full bg-brand-500" :style="{ width: `${listing.completeness}%` }" /></div>
        <p class="mt-1 text-xs text-muted">{{ t('cbd.listing.completenessHint') }}</p>
      </div>

      <ul class="divide-y divide-line rounded-2xl border border-line">
        <li>
          <button type="button" class="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60" @click="openTypes">
            <Tags class="size-5 shrink-0 text-brand-500" />
            <span class="min-w-0 flex-1"><span class="block font-semibold">{{ t('cbd.listing.types') }}</span><span class="block truncate text-sm text-muted">{{ listing.creatorTypes.length ? listing.creatorTypes.map(typeLabel).join(', ') : t('cbd.listing.typesNone') }}</span></span>
            <ChevronRight class="size-5 shrink-0 text-muted" />
          </button>
        </li>
        <li v-for="s in listing.socials" :key="s.id">
          <button type="button" class="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2/60" @click="openMetrics(s)">
            <BarChart3 class="size-5 shrink-0 text-sky" />
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ CB_PLATFORM_META[s.platform].label }} @{{ s.handle }}</span>
              <span class="block truncate text-sm text-muted">
                <template v-if="s.metrics.followers !== null">{{ t('cbd.metric.followersN', { n: compactNumber(s.metrics.followers, locale) }) }} · {{ s.metrics.engagementRate !== null ? `${s.metrics.engagementRate}%` : t('cbd.metric.na') }} · {{ t(`cbd.src.${s.metrics.source}`) }}</template>
                <template v-else>{{ t('cbd.listing.addMetrics') }}</template>
              </span>
            </span>
            <span v-if="s.metrics.asOf && !s.metrics.fresh" class="chip bg-sun/15 text-xs">{{ t('cbd.metric.staleShort') }}</span>
            <ChevronRight class="size-5 shrink-0 text-muted" />
          </button>
        </li>
        <li v-if="!listing.socials.length" class="px-4 py-3 text-sm text-muted">{{ t('cbd.listing.noSocials') }}</li>
      </ul>

      <div>
        <div class="mb-2 flex items-center justify-between">
          <p class="flex items-center gap-2 font-semibold"><BadgeDollarSign class="size-5 text-success" />{{ t('cbd.listing.rates') }}</p>
          <button v-if="listing.rateCards.length < 12" type="button" class="btn-ghost btn-sm" @click="openRate()"><Plus class="size-4" />{{ t('cbd.listing.addRate') }}</button>
        </div>
        <ul v-if="listing.rateCards.length" class="space-y-2">
          <li v-for="r in listing.rateCards" :key="r.id" class="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm">
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ t(`cbd.service.${r.serviceType}`) }}</span>
              <span class="block text-muted">{{ formatRate(r, t, locale) }}<template v-if="r.visibility === 'PRIVATE'"> · {{ t('cbd.rate.private') }}</template></span>
            </span>
            <button v-tip="t('common.edit')" type="button" class="btn-ghost btn-icon" :aria-label="t('common.edit')" @click="openRate(r)"><Pencil class="size-4" /></button>
            <button v-tip="t('common.remove')" type="button" class="btn-ghost btn-icon text-danger" :aria-label="t('common.remove')" @click="removeRate(r)"><Trash2 class="size-4" /></button>
          </li>
        </ul>
        <p v-else class="text-sm text-muted">{{ t('cbd.listing.noRates') }}</p>
      </div>

      <div class="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row">
        <button v-if="!listing.directory.listed || needsReconsent" type="button" class="btn-primary min-h-11 flex-1" :disabled="busy || listing.directory.hiddenByStaff" @click="openOptIn"><Eye class="size-4" />{{ needsReconsent ? t('cbd.listing.reconsentCta') : t('cbd.listing.optIn') }}</button>
        <button v-if="listing.directory.visibility === 'DISCOVERABLE'" type="button" class="btn-secondary min-h-11 flex-1" :disabled="busy" @click="unlist"><EyeOff class="size-4" />{{ t('cbd.listing.unlist') }}</button>
        <button type="button" class="btn-ghost min-h-11" @click="openPreview"><Eye class="size-4" />{{ t('cbd.listing.preview') }}</button>
      </div>
      <p class="text-xs text-muted">{{ t('cbd.listing.applyNote') }}</p>
    </template>

    <!-- creator types -->
    <SidePanel :open="panel === 'types'" size="md" :title="t('cbd.listing.types')" :subtitle="t('cbd.listing.typesHint')" :dirty="true" @close="panel = null">
      <fieldset>
        <div class="flex items-center justify-between"><legend class="label mb-0">{{ t('cbd.listing.typesPick') }}</legend><span class="chip bg-brand-500/10 tabular-nums text-brand-600 dark:text-brand-300">{{ types.length }}/5</span></div>
        <div class="mt-2 flex flex-wrap gap-2">
          <button v-for="x in tax?.creatorTypes ?? []" :key="x.slug" type="button" class="chip-toggle min-h-11 px-4 text-sm" :aria-pressed="types.includes(x.slug)" @click="toggleType(x.slug)">{{ d.label(x) }}</button>
        </div>
        <p v-if="errors.creatorTypes" class="field-error" role="alert">{{ t(`cb.fieldErrors.${errors.creatorTypes}`) }}</p>
      </fieldset>
      <fieldset v-if="types.length > 1" class="mt-5">
        <legend class="label">{{ t('cbd.listing.primary') }}</legend>
        <div class="grid gap-2">
          <label v-for="slug in types" :key="slug" class="flex min-h-11 items-center gap-3 rounded-2xl border px-3" :class="primary === slug ? 'border-brand-500 bg-brand-500/5' : 'border-line'">
            <input v-model="primary" type="radio" :value="slug" class="size-4 accent-brand-500">{{ typeLabel(slug) }}
          </label>
        </div>
      </fieldset>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy" @click="saveTypes(close)">{{ busy ? t('common.saving') : t('common.save') }}</button>
      </template>
    </SidePanel>

    <!-- opt-in consent -->
    <SidePanel :open="panel === 'optin'" size="md" :title="t('cbd.listing.consentTitle')" :guard="false" @close="panel = null">
      <div class="space-y-4 text-sm leading-relaxed">
        <p>{{ t('cbd.listing.consentIntro') }}</p>
        <ul class="space-y-2">
          <li v-for="k in ['shown', 'notShown', 'metrics', 'invites', 'unlist']" :key="k" class="flex gap-2"><Check class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t(`cbd.listing.consent.${k}`) }}</li>
        </ul>
        <p v-if="listing && (!listing.socials.length || listing.state !== 'ready')" class="rounded-2xl bg-sun/10 p-3">{{ t('cbd.listing.notReady') }}</p>
        <label class="flex items-start gap-3 rounded-2xl border border-line p-3"><input v-model="consent" type="checkbox" class="mt-0.5 size-5 accent-brand-500"><span>{{ t('cbd.listing.consentCheck') }}</span></label>
        <p class="text-xs text-muted">{{ t('cbd.listing.consentVersion', { v: listing?.directory.consentVersion ?? '' }) }}</p>
      </div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy || !consent" @click="optIn(close)">{{ t('cbd.listing.optInConfirm') }}</button>
      </template>
    </SidePanel>

    <!-- metrics -->
    <SidePanel :open="panel === 'metrics'" size="md" :title="social ? `${CB_PLATFORM_META[social.platform].label} @${social.handle}` : ''" :subtitle="t('cbd.listing.metricsHint')" @close="panel = null">
      <form class="space-y-4" novalidate @submit.prevent>
        <p v-if="social?.metrics.source === 'MANUAL_REVIEWED'" class="rounded-2xl bg-sky/10 p-3 text-sm">{{ t('cbd.listing.reviewedReset') }}</p>
        <div class="grid gap-3 sm:grid-cols-2">
          <CbField v-for="k in COUNTS" :key="k" :label="t(`cbd.metric.${k}`)" :for="`mt-${k}`" :error="errors[k]" optional>
            <input :id="`mt-${k}`" v-model="m[k]" inputmode="numeric" class="input" :aria-invalid="!!errors[k]">
          </CbField>
          <CbField :label="t('cbd.metric.periodStart')" for="mt-ps" :error="errors.periodStart" optional><input id="mt-ps" v-model="m.periodStart" type="date" class="input" :max="todayISO()"></CbField>
          <CbField :label="t('cbd.metric.periodEnd')" for="mt-pe" :error="errors.periodEnd" optional><input id="mt-pe" v-model="m.periodEnd" type="date" class="input" :max="todayISO()"></CbField>
        </div>
        <div class="rounded-2xl bg-surface-2 p-3 text-sm">
          <p class="font-semibold">{{ t('cbd.metric.er') }}: {{ previewRate ? `${previewRate.rate}%` : t('cbd.metric.na') }}</p>
          <p class="mt-1 text-muted">{{ previewRate ? t(`cbd.metric.formula.${previewRate.formula}`) : t('cbd.metric.naHint') }}</p>
        </div>
        <p class="text-xs text-muted">{{ t('cbd.listing.metricsPrivacy') }}</p>
      </form>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy" @click="saveMetrics(close)">{{ busy ? t('common.saving') : t('common.save') }}</button>
      </template>
    </SidePanel>

    <!-- rate card -->
    <SidePanel :open="panel === 'rate'" size="md" :title="editingRate ? t('cbd.listing.editRate') : t('cbd.listing.addRate')" @close="panel = null">
      <form class="space-y-4" novalidate @submit.prevent>
        <CbField :label="t('cbd.rate.service')" for="rc-svc" :error="errors.serviceType"><UiSelect id="rc-svc" v-model="rate.serviceType" :options="serviceOpts" /></CbField>
        <div class="grid gap-3 sm:grid-cols-2">
          <CbField :label="t('cbd.rate.min')" for="rc-min" :error="errors.minAmount" :optional="rate.negotiable"><CbMoneyInput id="rc-min" v-model="rate.minAmount" :symbol="rate.currency === 'USD' ? '$' : '฿'" :invalid="!!errors.minAmount" /></CbField>
          <CbField :label="t('cbd.rate.max')" for="rc-max" :error="errors.maxAmount" optional><CbMoneyInput id="rc-max" v-model="rate.maxAmount" :symbol="rate.currency === 'USD' ? '$' : '฿'" :invalid="!!errors.maxAmount" /></CbField>
          <CbField :label="t('cbd.rate.currency')" for="rc-cur"><UiSelect id="rc-cur" v-model="rate.currency" :options="currencyOpts" /></CbField>
          <CbField :label="t('cbd.rate.unit')" for="rc-unit"><UiSelect id="rc-unit" v-model="rate.unit" :options="unitOpts" /></CbField>
        </div>
        <CbField :label="t('cbd.rate.account')" for="rc-acc" :error="errors.socialId" optional><UiSelect id="rc-acc" v-model="socialModel" :options="socialOpts" /></CbField>
        <label class="flex items-center gap-2 text-sm"><input v-model="rate.negotiable" type="checkbox" class="switch">{{ t('cbd.rate.negotiable') }}</label>
        <fieldset>
          <legend class="label">{{ t('cbd.rate.visibility') }}</legend>
          <div class="grid gap-2">
            <label v-for="v in (['BRANDS', 'PRIVATE'] as const)" :key="v" class="flex min-h-11 items-start gap-3 rounded-2xl border p-3" :class="rate.visibility === v ? 'border-brand-500 bg-brand-500/5' : 'border-line'">
              <input v-model="rate.visibility" type="radio" :value="v" class="mt-1 size-4 accent-brand-500">
              <span><span class="block font-semibold">{{ t(`cbd.rate.vis.${v}`) }}</span><span class="block text-sm text-muted">{{ t(`cbd.rate.visHint.${v}`) }}</span></span>
            </label>
          </div>
        </fieldset>
        <CbField :label="t('cb.common.notes')" for="rc-note" optional><input id="rc-note" v-model="rate.note" class="input" maxlength="200"></CbField>
        <p class="text-xs text-muted">{{ t('cbd.rate.disclaimer') }}</p>
      </form>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy" @click="saveRate(close)">{{ busy ? t('common.saving') : t('common.save') }}</button>
      </template>
    </SidePanel>

    <SidePanel :open="panel === 'preview'" size="lg" :title="t('cbd.listing.preview')" :subtitle="t('cbd.listing.previewHint')" :guard="false" @close="panel = null">
      <div v-if="!previewCard" class="skeleton h-64" />
      <CbCreatorProfileView v-else :c="previewCard" />
    </SidePanel>
  </section>
</template>
