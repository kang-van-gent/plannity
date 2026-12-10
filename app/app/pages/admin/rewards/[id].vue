<script setup lang="ts">
import { ArchiveRestore, ChartColumn, CircleAlert, History, Pause, Play, Plus, Rocket, Save, ShieldCheck, Trash2 } from '@lucide/vue'
import type { AdminEventDetail, AdminEventStats, CouponSku, Predicate, RewardConfig } from '~/types/rewards'
import { isApiError } from '~/services/api/contract'

// Reward event builder (02-rewards-events.md §4): staff edit a draft built from allowlisted
// fields and conditions; the server validates, shows the maximum face value and freezes each
// publish as an immutable version. No code, no SQL, no free-form rules.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const route = useRoute()
const admin = useAdmin()
const notify = useNotify()
const l10n = useL10n()
const text = useRewardText()
const id = computed(() => String(route.params.id))

const q = useQuery(() => admin.call<AdminEventDetail>(`rewards/events/${id.value}`), { watch: [id] })
const ev = computed(() => q.data.value)
const stats = useQuery(() => admin.call<AdminEventStats>(`rewards/events/${id.value}/stats`), { watch: [id] })
useSeoMeta({ title: () => (ev.value ? l10n(ev.value.title) || ev.value.key : t('rw.admin.title')) })

// Editable copy of the draft; compared against the saved one to know what is unsaved.
const form = ref<RewardConfig | null>(null)
const saved = ref('')
watch(ev, (e) => {
  if (!e) return
  form.value = JSON.parse(JSON.stringify(e.draft))
  saved.value = JSON.stringify(e.draft)
}, { immediate: true })
const dirty = computed(() => !!form.value && JSON.stringify(form.value) !== saved.value)
const isReferral = computed(() => ev.value?.kind === 'REFERRAL')
const locked = computed(() => ev.value?.status === 'ARCHIVED')

// ---- field helpers
const fieldErrors = ref<Record<string, string>>({})
const errors = computed(() => ({ ...(ev.value?.preview.errors ?? {}), ...fieldErrors.value }))
function err(key: string) {
  const code = errors.value[key]
  if (!code) return ''
  const k = `rw.admin.errors.${code}`
  return t(k) === k ? t('rw.admin.errors.other') : t(k)
}
const BKK = 7 * 3600_000
const toLocal = (iso: string | null | undefined) => (iso ? new Date(Date.parse(iso) + BKK).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? new Date(Date.parse(`${v}:00Z`) - BKK).toISOString() : '')
const numOrNull = (v: string) => (v === '' ? null : Number(v))
const baht = (satang: number | null | undefined) => (satang === null || satang === undefined ? '' : String(satang / 100))
const satang = (v: string) => (v === '' ? null : Math.round(Number(v) * 100))
const money = (s: number | null) => (s === null ? t('rw.admin.unlimited') : formatTHB(s, locale.value))
const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
const opt = <V extends string>(values: readonly V[], label: (v: V) => string) => values.map((v) => ({ value: v, label: label(v) }))

const PREDICATES: Predicate[] = ['open', 'email_verified', 'account_created_after_start', 'account_age_max_days', 'plan_is_solo', 'has_fulfilled_purchase', 'creator_identity_verified', 'brand_verified']
const predicateLabel = (p: Predicate) => t(`rw.req.${p}`, { days: 'N', amount: '฿N' })
const CREDIT_SKUS = ['campaign_publish', 'ai_generation'] as const
const plans = usePlans()
/** Paid plans that are for sale now (staff-managed tiers). */
const trialPlans = computed(() => plans.listed.value.filter((p) => p.key !== plans.base.value).map((p) => p.key))
const COUPON_SKUS = computed<CouponSku[]>(() => [...trialPlans.value.map((k) => `plan:${k}` as CouponSku), 'renewal', 'credits', 'brand_addon', 'storage_addon'])
const skuLabel = (s: string) => (s.startsWith('plan:') ? t('rw.sku.plan', { plan: plans.name(s.slice(5)) }) : t(`rw.sku.${s}`))
function toggle<T>(list: T[] | undefined, v: T): T[] { const l = [...(list ?? [])]; const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); else l.push(v); return l }
function addRule() { form.value?.rule.items.push({ type: 'email_verified' }) }
function setPredicate(i: number, type: Predicate) {
  if (!form.value) return
  form.value.rule.items[i] = type === 'account_age_max_days' ? { type, params: { days: 30 } } : type === 'has_fulfilled_purchase' ? { type, params: { minSatang: 10000 } } : { type }
}
function setKind(kind: string) {
  const f = form.value
  if (!f) return
  if (kind === 'CREDIT') f.reward = { kind, amount: 3, expiresInDays: 60, skus: [...CREDIT_SKUS] }
  if (kind === 'SUBSCRIPTION_TRIAL') { f.reward = { kind, planKey: trialPlans.value[0] ?? 'team', trialDays: 30, activateWithinDays: 30 }; f.recurrence = 'once'; f.maxPerLifetime = 1 }
  if (kind === 'COUPON') f.reward = { kind, coupon: { type: 'percent', percent: 10, maxDiscountSatang: 50000, minPurchaseSatang: 0, skus: ['plan:studio'], firstPurchaseOnly: true, redeemWithinDays: 30 } }
}
watch(() => form.value?.recurrence, (r) => { if (form.value && r === 'once') { form.value.maxPerLifetime = 1; form.value.maxPerPeriod = 1 } })

// ---- commands
const busy = ref<string | null>(null)
async function run<T>(what: string, fn: () => Promise<T>): Promise<T | null> {
  busy.value = what
  try { return await fn() } catch (e) {
    if (isApiError(e) && e.fieldErrors && Object.keys(e.fieldErrors).length) { fieldErrors.value = e.fieldErrors as Record<string, string>; notify.warning(t('rw.admin.fixErrors')) } else admin.explain(e)
    return null
  } finally { busy.value = null }
}
async function save() {
  if (!form.value || !ev.value) return null
  const r = await run('save', () => admin.call<AdminEventDetail>(`rewards/events/${id.value}/draft`, { method: 'PATCH', body: { config: form.value, expectedRevision: ev.value!.revision }, command: true }))
  if (r) { fieldErrors.value = {}; q.data.value = r; notify.success(t('rw.admin.saved')) }
  return r
}
async function publish() {
  if (!ev.value || !form.value) return
  const current = dirty.value ? await save() : ev.value
  if (!current) return
  if (Object.keys(current.preview.errors).length) { notify.warning(t('rw.admin.fixErrors')); return }
  const ex = current.preview.exposure
  const v = current.currentVersion + 1
  const ok = await notify.confirm({
    title: t('rw.admin.publishTitle', { title: l10n(current.title) || current.key }),
    message: ex.faceValueSatang === null ? t('rw.admin.publishUnbounded') : t('rw.admin.publishBody', { v, value: money(ex.faceValueSatang) }),
    confirmLabel: current.currentVersion ? t('rw.admin.republish') : t('rw.admin.publish'),
  })
  if (!ok) return
  const r = await run('publish', () => admin.call<AdminEventDetail>(`rewards/events/${id.value}/publish`, { method: 'POST', body: { expectedRevision: current.revision, confirm: true }, command: true }))
  if (r) { q.data.value = r; stats.refresh({ silent: true }); notify.success(t('rw.admin.published', { v: r.publishedVersion ?? r.currentVersion })) }
}
async function setStatus(action: 'pause' | 'resume' | 'archive') {
  const r = await run(action, () => admin.call<AdminEventDetail>(`rewards/events/${id.value}/${action}`, { method: 'POST', body: {}, command: true }))
  if (r) { q.data.value = r; notify.success(t(`rw.admin.${action === 'pause' ? 'paused' : action === 'resume' ? 'resumed' : 'archived'}`)) }
}
const PHASE_STYLE: Record<string, string> = {
  DRAFT: 'bg-slate-500/10 text-muted', SCHEDULED: 'bg-sky/15 text-sky-700 dark:text-sky', ACTIVE: 'bg-success/12 text-success',
  PAUSED: 'bg-sun/15 text-amber-700 dark:text-sun', ENDED: 'bg-slate-500/10 text-muted', ARCHIVED: 'bg-slate-500/10 text-muted',
}
</script>

<template>
  <div class="w-full">
    <NuxtLink v-anim="{ from: 'left' }" to="/admin/rewards" class="btn-ghost btn-sm mb-3">← {{ t('rw.admin.title') }}</NuxtLink>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!ev || !form" :rows="5" />
    <template v-else>
      <!-- Header + actions -->
      <div class="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div v-anim class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`rw.admin.kind.${ev.kind}`) }} · <span class="font-mono normal-case">{{ ev.key }}</span><template v-if="ev.currentVersion"> · {{ t('rw.admin.version', { n: ev.currentVersion }) }}</template></p>
          <h1 class="mt-1 font-display text-3xl font-bold leading-tight">{{ l10n(form.title) || ev.key }}</h1>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <span class="chip" :class="PHASE_STYLE[ev.phase]">{{ t(`rw.admin.phase.${ev.phase}`) }}</span>
            <span v-if="dirty" class="text-xs font-semibold text-amber-700 dark:text-sun">{{ t('rw.admin.draftChanged') }}</span>
          </div>
        </div>
        <div v-if="!locked" v-anim="{ from: 'right' }" class="flex flex-wrap gap-2">
          <button type="button" class="btn-secondary" :disabled="!dirty || busy !== null" @click="save"><Save class="size-4" />{{ t('rw.admin.save') }}</button>
          <button v-if="ev.status === 'PUBLISHED'" type="button" class="btn-secondary" :disabled="busy !== null" @click="setStatus('pause')"><Pause class="size-4" />{{ t('rw.admin.pause') }}</button>
          <button v-if="ev.status === 'PAUSED'" type="button" class="btn-secondary" :disabled="busy !== null" @click="setStatus('resume')"><Play class="size-4" />{{ t('rw.admin.resume') }}</button>
          <button v-if="['DRAFT', 'PAUSED', 'ENDED'].includes(ev.phase)" type="button" class="btn-ghost" :disabled="busy !== null" @click="setStatus('archive')"><ArchiveRestore class="size-4" />{{ t('rw.admin.archive') }}</button>
          <button type="button" class="btn-primary" :disabled="busy !== null" @click="publish"><Rocket class="size-4" />{{ ev.currentVersion ? t('rw.admin.republish') : t('rw.admin.publish') }}</button>
        </div>
      </div>

      <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <fieldset class="grid content-start gap-6" :disabled="locked">
          <!-- Text -->
          <section v-anim class="card card-pad grid gap-4">
            <h2 class="font-display text-lg font-bold">{{ t('rw.admin.sections.basics') }}</h2>
            <div class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="ti-th">{{ t('rw.admin.f.titleTh') }}</label><input id="ti-th" v-model="form.title.th" class="input" maxlength="80" :class="err('title') && 'input-error'"></div>
              <div><label class="label" for="ti-en">{{ t('rw.admin.f.titleEn') }}</label><input id="ti-en" v-model="form.title.en" class="input" maxlength="80" :class="err('title') && 'input-error'"></div>
              <p v-if="err('title')" class="field-error sm:col-span-2 -mt-2">{{ err('title') }}</p>
              <div><label class="label" for="de-th">{{ t('rw.admin.f.descTh') }}</label><textarea id="de-th" v-model="form.description.th" class="input min-h-20" maxlength="400" /></div>
              <div><label class="label" for="de-en">{{ t('rw.admin.f.descEn') }}</label><textarea id="de-en" v-model="form.description.en" class="input min-h-20" maxlength="400" /></div>
              <div><label class="label" for="te-th">{{ t('rw.admin.f.termsTh') }}</label><textarea id="te-th" v-model="form.terms.th" class="input min-h-24" maxlength="2000" /></div>
              <div><label class="label" for="te-en">{{ t('rw.admin.f.termsEn') }}</label><textarea id="te-en" v-model="form.terms.en" class="input min-h-24" maxlength="2000" /></div>
              <div><label class="label" for="te-v">{{ t('rw.admin.f.termsVersion') }}</label><input id="te-v" v-model.trim="form.termsVersion" class="input font-mono" maxlength="40" :class="err('termsVersion') && 'input-error'"><p v-if="err('termsVersion')" class="field-error">{{ err('termsVersion') }}</p></div>
            </div>
          </section>

          <!-- Dates & claiming -->
          <section v-anim class="card card-pad grid gap-4">
            <div><h2 class="font-display text-lg font-bold">{{ t('rw.admin.sections.schedule') }}</h2><p class="text-xs text-muted">{{ t('rw.admin.f.tzNote') }}</p></div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="st">{{ t('rw.admin.f.startAt') }}</label><input id="st" type="datetime-local" class="input" :value="toLocal(form.startAt)" :class="err('startAt') && 'input-error'" @change="form.startAt = fromLocal(($event.target as HTMLInputElement).value)"><p v-if="err('startAt')" class="field-error">{{ err('startAt') }}</p></div>
              <div><label class="label" for="en">{{ t('rw.admin.f.endAt') }}</label><input id="en" type="datetime-local" class="input" :value="toLocal(form.endAt)" :class="err('endAt') && 'input-error'" @change="form.endAt = fromLocal(($event.target as HTMLInputElement).value)"><p v-if="err('endAt')" class="field-error">{{ err('endAt') }}</p></div>
              <template v-if="!isReferral">
                <div><label class="label" for="rec">{{ t('rw.admin.f.recurrence') }}</label><UiSelect id="rec" v-model="form.recurrence" :options="opt(['once', 'weekly', 'monthly'] as const, (v) => t(`rw.admin.f.${v}`))" :invalid="!!err('recurrence')" /><p v-if="err('recurrence')" class="field-error">{{ err('recurrence') }}</p></div>
                <div><label class="label" for="cm">{{ t('rw.admin.f.claimMode') }}</label><UiSelect id="cm" v-model="form.claimMode" :options="opt(['manual', 'automatic'] as const, (v) => t(`rw.admin.f.${v}`))" /></div>
                <div v-if="form.recurrence !== 'once'"><label class="label" for="mpp">{{ t('rw.admin.f.maxPerPeriod') }}</label><input id="mpp" v-model.number="form.maxPerPeriod" type="number" min="1" max="50" class="input" :class="err('maxPerPeriod') && 'input-error'"></div>
                <div v-if="form.recurrence !== 'once'"><label class="label" for="mpl">{{ t('rw.admin.f.maxPerLifetime') }}</label><input id="mpl" type="number" min="1" class="input" :value="form.maxPerLifetime ?? ''" :placeholder="t('rw.admin.f.blankUnlimited')" @input="form.maxPerLifetime = numOrNull(($event.target as HTMLInputElement).value)"><p v-if="err('maxPerLifetime')" class="field-error">{{ err('maxPerLifetime') }}</p></div>
                <div><label class="label" for="grace">{{ t('rw.admin.f.claimGraceDays') }}</label><input id="grace" v-model.number="form.claimGraceDays" type="number" min="0" max="30" class="input"></div>
              </template>
            </div>
          </section>

          <!-- Audience + conditions -->
          <section v-anim v-if="!isReferral" class="card card-pad grid gap-4">
            <h2 class="font-display text-lg font-bold">{{ t('rw.admin.sections.audience') }} · {{ t('rw.admin.sections.rule') }}</h2>
            <div class="grid gap-4 sm:grid-cols-3">
              <div><label class="label" for="am">{{ t('rw.admin.f.accountMode') }}</label><UiSelect id="am" v-model="form.audience.accountMode" :options="opt(['any', 'hiring', 'creator'] as const, (v) => t(`rw.admin.f.${v}`))" /></div>
              <div><label class="label" for="sc">{{ t('rw.admin.f.scope') }}</label><UiSelect id="sc" v-model="form.audience.scope" :options="opt(['USER', 'BILLING_OWNER'] as const, (v) => t(`rw.admin.f.${v}`))" /></div>
              <div><label class="label" for="op">{{ t('rw.admin.f.op') }}</label><UiSelect id="op" v-model="form.rule.op" :options="opt(['AND', 'OR'] as const, (v) => t(`rw.admin.f.${v}`))" /></div>
            </div>
            <ul class="grid gap-2">
              <li v-for="(item, i) in form.rule.items" :key="i" v-anim="{ from: 'scale', scroll: false }" class="flex flex-wrap items-center gap-2 rounded-2xl bg-surface-2 p-2">
                <UiSelect :model-value="item.type" class="min-w-56 flex-1" :aria-label="t('rw.admin.sections.rule')" :options="PREDICATES.map((p) => ({ value: p, label: predicateLabel(p) }))" @update:model-value="setPredicate(i, $event as Predicate)" />
                <label v-if="item.type === 'account_age_max_days'" class="flex items-center gap-2 text-sm"><input v-model.number="item.params!.days" type="number" min="1" max="365" class="input w-24">{{ t('rw.admin.f.days') }}</label>
                <label v-if="item.type === 'has_fulfilled_purchase'" class="flex items-center gap-2 text-sm">{{ t('rw.admin.f.minBaht') }}<input type="number" min="0" class="input w-28" :value="baht(item.params?.minSatang)" @input="item.params = { minSatang: satang(($event.target as HTMLInputElement).value) ?? 0 }"></label>
                <button type="button" class="btn-ghost btn-sm" :aria-label="t('common.remove')" :disabled="form.rule.items.length < 2" @click="form.rule.items.splice(i, 1)"><Trash2 class="size-4" /></button>
              </li>
            </ul>
            <p v-if="err('rule')" class="field-error">{{ err('rule') }}</p>
            <button type="button" class="btn-ghost btn-sm justify-self-start" :disabled="form.rule.items.length >= 6" @click="addRule"><Plus class="size-4" />{{ t('rw.admin.f.addRule') }}</button>
          </section>

          <!-- Reward -->
          <section v-anim v-if="!isReferral" class="card card-pad grid gap-4">
            <h2 class="font-display text-lg font-bold">{{ t('rw.admin.sections.reward') }}</h2>
            <div class="max-w-sm"><label class="label" for="kind">{{ t('rw.admin.f.kind') }}</label>
              <UiSelect id="kind" :model-value="form.reward.kind" :options="(['CREDIT', 'SUBSCRIPTION_TRIAL', 'COUPON', 'CAMPAIGN_CAPACITY', 'BADGE'] as const).map((k) => ({ value: k, label: t(`rw.admin.kinds.${k}`), disabled: k === 'CAMPAIGN_CAPACITY' || k === 'BADGE' }))" :invalid="!!err('reward.kind')" @update:model-value="setKind($event ?? '')" />
            </div>
            <div v-if="form.reward.kind === 'CREDIT'" class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="amt">{{ t('rw.admin.f.amount') }}</label><input id="amt" v-model.number="form.reward.amount" type="number" min="1" max="500" class="input" :class="err('reward.amount') && 'input-error'"><p v-if="err('reward.amount')" class="field-error">{{ err('reward.amount') }}</p></div>
              <div><label class="label" for="exp">{{ t('rw.admin.f.expiresInDays') }}</label><input id="exp" v-model.number="form.reward.expiresInDays" type="number" min="1" max="365" class="input" :class="err('reward.expiresInDays') && 'input-error'"></div>
              <fieldset class="sm:col-span-2"><legend class="label">{{ t('rw.admin.f.skus') }}</legend>
                <div class="flex flex-wrap gap-3"><label v-for="s in CREDIT_SKUS" :key="s" class="flex items-center gap-2 text-sm"><input type="checkbox" class="size-4 accent-brand-500" :checked="form.reward.skus?.includes(s)" @change="form.reward.skus = toggle(form.reward.skus, s)">{{ skuLabel(s) }}</label></div>
                <p v-if="err('reward.skus')" class="field-error">{{ err('reward.skus') }}</p>
              </fieldset>
            </div>
            <div v-else-if="form.reward.kind === 'SUBSCRIPTION_TRIAL'" class="grid gap-4 sm:grid-cols-3">
              <div><label class="label" for="pk">{{ t('rw.admin.f.planKey') }}</label><UiSelect id="pk" v-model="form.reward.planKey" :options="trialPlans.map((v) => ({ value: v, label: plans.name(v) }))" /></div>
              <div><label class="label" for="td">{{ t('rw.admin.f.trialDays') }}</label><input id="td" v-model.number="form.reward.trialDays" type="number" min="1" max="90" class="input" :class="err('reward.trialDays') && 'input-error'"></div>
              <div><label class="label" for="aw">{{ t('rw.admin.f.activateWithinDays') }}</label><input id="aw" v-model.number="form.reward.activateWithinDays" type="number" min="1" max="180" class="input" :class="err('reward.activateWithinDays') && 'input-error'"></div>
            </div>
            <div v-else-if="form.reward.kind === 'COUPON' && form.reward.coupon" class="grid gap-4 sm:grid-cols-3">
              <div><label class="label" for="ct">{{ t('rw.admin.f.couponType') }}</label><UiSelect id="ct" v-model="form.reward.coupon.type" :options="opt(['percent', 'fixed'] as const, (v) => t(`rw.admin.f.${v}`))" /></div>
              <div v-if="form.reward.coupon.type === 'percent'"><label class="label" for="pc">{{ t('rw.admin.f.percentValue') }}</label><input id="pc" v-model.number="form.reward.coupon.percent" type="number" min="1" max="100" class="input" :class="err('reward.coupon.percent') && 'input-error'"><p v-if="err('reward.coupon.percent')" class="field-error">{{ err('reward.coupon.percent') }}</p></div>
              <div v-else><label class="label" for="fx">{{ t('rw.admin.f.amountBaht') }}</label><input id="fx" type="number" min="1" class="input" :value="baht(form.reward.coupon.amountSatang)" :class="err('reward.coupon.amountSatang') && 'input-error'" @input="form.reward.coupon.amountSatang = satang(($event.target as HTMLInputElement).value)"></div>
              <div><label class="label" for="mx">{{ t('rw.admin.f.maxDiscountBaht') }}</label><input id="mx" type="number" min="1" class="input" :value="baht(form.reward.coupon.maxDiscountSatang)" :class="err('reward.coupon.maxDiscountSatang') && 'input-error'" @input="form.reward.coupon.maxDiscountSatang = satang(($event.target as HTMLInputElement).value)"><p v-if="err('reward.coupon.maxDiscountSatang')" class="field-error">{{ err('reward.coupon.maxDiscountSatang') }}</p></div>
              <div><label class="label" for="mn">{{ t('rw.admin.f.minPurchaseBaht') }}</label><input id="mn" type="number" min="0" class="input" :value="baht(form.reward.coupon.minPurchaseSatang ?? 0)" @input="form.reward.coupon.minPurchaseSatang = satang(($event.target as HTMLInputElement).value) ?? 0"></div>
              <div><label class="label" for="rw">{{ t('rw.admin.f.redeemWithinDays') }}</label><input id="rw" v-model.number="form.reward.coupon.redeemWithinDays" type="number" min="1" max="180" class="input"></div>
              <label class="flex items-center gap-2 self-end pb-3 text-sm"><input v-model="form.reward.coupon.firstPurchaseOnly" type="checkbox" class="size-4 accent-brand-500">{{ t('rw.admin.f.firstPurchaseOnly') }}</label>
              <fieldset class="sm:col-span-3"><legend class="label">{{ t('rw.admin.f.skus') }}</legend>
                <div class="flex flex-wrap gap-3"><label v-for="s in COUPON_SKUS" :key="s" class="flex items-center gap-2 text-sm"><input type="checkbox" class="size-4 accent-brand-500" :checked="form.reward.coupon.skus.includes(s)" @change="form.reward.coupon.skus = toggle(form.reward.coupon.skus, s)">{{ skuLabel(s) }}</label></div>
                <p v-if="err('reward.coupon.skus')" class="field-error">{{ err('reward.coupon.skus') }}</p>
              </fieldset>
            </div>
          </section>

          <!-- Referral rewards -->
          <section v-anim v-if="isReferral && form.referral" class="card card-pad grid gap-4">
            <h2 class="font-display text-lg font-bold">{{ t('rw.admin.sections.referral') }}</h2>
            <div class="grid gap-4 sm:grid-cols-3">
              <div v-for="k in (['referrerCredits', 'inviteeCredits', 'monthlyInviterCap', 'windowDays', 'creditExpiresInDays'] as const)" :key="k">
                <label class="label" :for="`ref-${k}`">{{ t(`rw.admin.f.${k}`) }}</label>
                <input :id="`ref-${k}`" v-model.number="form.referral[k]" type="number" min="0" class="input" :class="err(`referral.${k}`) && 'input-error'">
                <p v-if="err(`referral.${k}`)" class="field-error">{{ err(`referral.${k}`) }}</p>
              </div>
            </div>
          </section>

          <!-- Budget -->
          <section v-anim class="card card-pad grid gap-4">
            <h2 class="font-display text-lg font-bold">{{ t('rw.admin.sections.budget') }}</h2>
            <div class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="qt">{{ t('rw.admin.f.quotaTotal') }}</label><input id="qt" type="number" min="1" class="input" :value="form.budget.quotaTotal ?? ''" :placeholder="t('rw.admin.f.blankUnlimited')" :class="err('budget.quotaTotal') && 'input-error'" @input="form.budget.quotaTotal = numOrNull(($event.target as HTMLInputElement).value)"><p v-if="err('budget.quotaTotal')" class="field-error">{{ err('budget.quotaTotal') }}</p></div>
              <div v-if="isReferral || form.reward.kind === 'CREDIT'"><label class="label" for="cl">{{ t('rw.admin.f.creditLimit') }}</label><input id="cl" type="number" min="1" class="input" :value="form.budget.creditLimit ?? ''" :placeholder="t('rw.admin.f.blankUnlimited')" :class="err('budget.creditLimit') && 'input-error'" @input="form.budget.creditLimit = numOrNull(($event.target as HTMLInputElement).value)"><p v-if="err('budget.creditLimit')" class="field-error">{{ err('budget.creditLimit') }}</p></div>
            </div>
          </section>
        </fieldset>

        <!-- Side: preview, results, versions -->
        <aside class="grid content-start gap-4">
          <section v-anim class="card card-pad grid gap-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ShieldCheck class="size-5 text-brand-500" />{{ t('rw.admin.sections.preview') }}</h2>
            <p class="text-sm font-semibold">{{ isReferral ? `+${form.referral?.referrerCredits} / +${form.referral?.inviteeCredits}` : text.reward(form.reward) }}</p>
            <div class="rounded-2xl bg-surface-2 p-3 text-sm">
              <p class="text-xs font-semibold text-muted">{{ t('rw.admin.exposure') }}</p>
              <p class="font-display text-2xl font-bold">{{ money(ev.preview.exposure.faceValueSatang) }}</p>
              <p class="text-xs text-muted">{{ ev.preview.exposure.unit === 'credits' ? `${ev.preview.exposure.perClaim} ${t('credits.unit')} ${t('rw.admin.perClaim')}` : `${money(ev.preview.exposure.perClaim)} ${t('rw.admin.perClaim')}` }}</p>
              <p class="mt-1 text-xs text-muted">{{ t('rw.admin.faceNote') }}</p>
            </div>
            <p v-if="ev.preview.stepUpRequired" class="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-sun"><ShieldCheck class="size-4" />{{ t('rw.admin.stepUp') }}</p>
            <ul v-if="Object.keys(errors).length" class="grid gap-1 text-xs text-danger">
              <li v-for="(code, k) in errors" :key="k" class="flex items-start gap-1.5"><CircleAlert class="mt-0.5 size-3.5 shrink-0" /><span><span class="font-mono">{{ k }}</span> — {{ err(String(k)) }}</span></li>
            </ul>
            <p v-if="dirty" class="text-xs text-muted">{{ t('rw.admin.draftChanged') }}</p>
          </section>

          <section v-anim v-if="ev.currentVersion" class="card card-pad grid gap-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ChartColumn class="size-5 text-brand-500" />{{ t('rw.admin.sections.stats') }}</h2>
            <template v-if="stats.data.value">
              <div class="grid grid-cols-2 gap-2 text-sm">
                <div class="rounded-2xl bg-surface-2 p-3"><p class="text-xs text-muted">{{ t('rw.admin.stats.grants') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ stats.data.value.grants.total }}</p></div>
                <div class="rounded-2xl bg-surface-2 p-3"><p class="text-xs text-muted">{{ t('rw.admin.stats.outstanding') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ stats.data.value.grants.outstandingCards }}</p></div>
                <div class="rounded-2xl bg-surface-2 p-3"><p class="text-xs text-muted">{{ t('rw.admin.stats.creditsGranted') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ stats.data.value.credits.granted }}</p></div>
                <div class="rounded-2xl bg-surface-2 p-3"><p class="text-xs text-muted">{{ t('rw.admin.stats.unspent') }}</p><p class="font-display text-xl font-bold tabular-nums">{{ stats.data.value.credits.unspent }}</p></div>
              </div>
              <p v-if="ev.budget" class="text-xs text-muted">{{ t('rw.admin.stats.budget') }}: {{ ev.budget.quotaTotal ? t('rw.admin.of', { used: ev.budget.granted, max: ev.budget.quotaTotal }) : t('rw.admin.unlimited') }}<template v-if="ev.budget.creditLimit"> · {{ t('rw.admin.of', { used: ev.budget.creditsGranted, max: ev.budget.creditLimit }) }} {{ t('credits.unit') }}</template></p>
              <div v-if="stats.data.value.referrals" class="flex flex-wrap gap-1.5"><span v-for="(n, s) in stats.data.value.referrals" :key="s" class="chip bg-surface-2">{{ s }} · {{ n }}</span></div>
              <p class="text-xs font-semibold text-muted">{{ t('rw.admin.stats.recent') }}</p>
              <p v-if="!stats.data.value.recentGrants.length" class="text-sm text-muted">{{ t('rw.admin.stats.none') }}</p>
              <ul v-else class="grid max-h-72 gap-1.5 overflow-y-auto text-sm">
                <li v-for="g in stats.data.value.recentGrants" v-anim="{ from: 'fade' }" :key="`${g.userId}-${g.createdAt}`" class="flex items-center justify-between gap-2">
                  <NuxtLink :to="`/admin/users/${g.userId}`" class="truncate hover:underline">{{ g.user }}</NuxtLink>
                  <span class="shrink-0 text-xs text-muted">{{ g.amount ? `+${g.amount}` : t(`rw.mine.status.${g.status}`) }} · {{ when(g.createdAt) }}</span>
                </li>
              </ul>
            </template>
          </section>

          <section v-anim v-if="ev.versions.length" class="card card-pad grid gap-2">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><History class="size-5 text-brand-500" />{{ t('rw.admin.sections.versions') }}</h2>
            <ul class="grid gap-1 text-sm">
              <li v-for="v in ev.versions" :key="v.version" v-anim="{ from: 'fade' }" class="flex justify-between gap-2"><span class="font-semibold">{{ t('rw.admin.version', { n: v.version }) }}</span><span class="text-xs text-muted">{{ when(v.publishedAt) }} · {{ t('rw.card.termsVersion', { v: v.termsVersion }) }}</span></li>
            </ul>
          </section>
        </aside>
      </div>
    </template>
  </div>
</template>
