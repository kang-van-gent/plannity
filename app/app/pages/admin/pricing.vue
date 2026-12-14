<script setup lang="ts">
import { BadgeDollarSign, Info, Plus, Star, Trash2, TriangleAlert, Users } from '@lucide/vue'
import type { AdminPlanTier, AdminPricing } from '~/types/admin'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'

// Plan tiers and add-on/credit prices (super admin). Every save needs a reason and goes through the
// staff command path: Idempotency-Key, fresh MFA step-up, version check, audit row in one transaction.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.pricing.title') })
const admin = useAdmin()
const notify = useNotify()
const plans = usePlans()

const data = ref<AdminPricing | null>(null)
const error = ref<ApiError | null>(null)
async function load() {
  error.value = null
  try { data.value = await admin.call<AdminPricing>('pricing') } catch (e) { error.value = isApiError(e) ? e : toApiError(e) }
}
onMounted(load)

const money = (satang: number) => formatTHB(satang, locale.value)
const name = (p: AdminPlanTier) => (locale.value === 'th' ? p.nameTh : p.nameEn) || p.key
/** ISO → value for <input type="datetime-local"> in the browser's time zone. */
const toLocalInput = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16) }
/** A running discount on a tier (not ended). */
const onSale = (p: AdminPlanTier) => p.discountSatang !== null && (!p.discountEndsAt || Date.parse(p.discountEndsAt) > Date.now())
const toBaht = (satang: number) => (satang / 100).toFixed(2).replace(/\.00$/, '')
/** "349", "349.5", "349.50" → satang; null when not a valid amount. */
const toSatang = (v: string | number) => { const n = Number(String(v).replace(/[,\s฿]/g, '')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null }
const STATUS_STYLE = { active: 'bg-success/12 text-success', hidden: 'bg-sun/15 text-amber-700 dark:text-sun', archived: 'bg-slate-500/10 text-muted' } as const
const REASONS = ['PRICE_CHANGE', 'PROMOTION', 'NEW_TIER', 'RETIRE', 'CORRECTION', 'OTHER'] as const
/** Every price change needs a reason for the audit log. */
const reasonErrors = (f: { reasonCode: string; reason: string }) => ({
  ...(!f.reasonCode ? { reasonCode: 'required' } : {}),
  ...(f.reason.trim().length < 5 ? { reason: f.reason.trim() ? 'reason_short' : 'required' } : {}),
})
const reasonOptions = computed(() => [{ value: '', label: t('adm.case.reasonPick') }, ...REASONS.map((r) => ({ value: r, label: t(`adm.pricing.reasons.${r}`) }))])
const statusOptions = computed(() => (['active', 'hidden', 'archived'] as const).map((s) => ({ value: s, label: t(`adm.pricing.st.${s}`) })))
const fieldError = (fe: Record<string, string>, f: string) => (fe[f] ? t(`adm.pricing.fe.${fe[f]}`) : '')

// ---- tier editor ---------------------------------------------------------------
const editing = ref<AdminPlanTier | null>(null)
const creating = ref(false)
const panelOpen = computed(() => creating.value || !!editing.value)
const busy = ref(false)
const fe = ref<Record<string, string>>({})
const blank = () => ({
  key: '', nameTh: '', nameEn: '', price: '', discount: '', discountEndsAt: '', storage: '', unlimited: false, includedBrands: 2, collaboration: true, maxMembers: 5, sortOrder: 0,
  status: 'hidden' as AdminPlanTier['status'], highlight: false, taglineTh: '', taglineEn: '', ctaTh: '', ctaEn: '', featuresTh: '', featuresEn: '',
  reasonCode: '', reason: '',
})
const form = reactive(blank())
const isBase = computed(() => !!editing.value?.base)

function openCreate() {
  Object.assign(form, blank(), { sortOrder: Math.max(0, ...(data.value?.plans ?? []).map((p) => p.sortOrder)) + 10, reasonCode: 'NEW_TIER' })
  fe.value = {}
  editing.value = null
  creating.value = true
}
function openEdit(p: AdminPlanTier) {
  Object.assign(form, blank(), {
    key: p.key, nameTh: p.nameTh, nameEn: p.nameEn, price: toBaht(p.monthlySatang), discount: p.discountSatang === null ? '' : toBaht(p.discountSatang), discountEndsAt: p.discountEndsAt ? toLocalInput(p.discountEndsAt) : '', storage: p.storageMb === null ? '' : String(p.storageMb), unlimited: p.includedBrands === null, includedBrands: p.includedBrands ?? 2,
    collaboration: p.collaboration, maxMembers: p.maxMembers, sortOrder: p.sortOrder, status: p.status, highlight: p.highlight,
    taglineTh: p.taglineTh, taglineEn: p.taglineEn, ctaTh: p.ctaTh, ctaEn: p.ctaEn, featuresTh: p.featuresTh.join('\n'), featuresEn: p.featuresEn.join('\n'),
  })
  fe.value = {}
  creating.value = false
  editing.value = p
}
function closePanel() { editing.value = null; creating.value = false }

const lines = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean)
const payload = computed(() => ({
  nameTh: form.nameTh.trim(), nameEn: form.nameEn.trim(), monthlySatang: isBase.value ? 0 : toSatang(form.price),
  discountSatang: isBase.value || !String(form.discount).trim() ? null : toSatang(form.discount),
  discountEndsAt: String(form.discount).trim() && form.discountEndsAt ? new Date(form.discountEndsAt).toISOString() : null,
  includedBrands: form.unlimited ? null : Number(form.includedBrands), collaboration: form.collaboration, maxMembers: form.collaboration ? Number(form.maxMembers) : 1,
  storageMb: String(form.storage).trim() ? Number(form.storage) : null,
  sortOrder: Number(form.sortOrder), status: form.status, highlight: form.status === 'active' && form.highlight,
  taglineTh: form.taglineTh.trim(), taglineEn: form.taglineEn.trim(), ctaTh: form.ctaTh.trim(), ctaEn: form.ctaEn.trim(),
  featuresTh: lines(form.featuresTh), featuresEn: lines(form.featuresEn),
  reasonCode: form.reasonCode, reason: form.reason.trim(),
}))
/** What's missing before a save, shown next to the fields (the button never sits disabled without saying why). */
function tierErrors(): Record<string, string> {
  const e: Record<string, string> = {}
  if (creating.value && !/^[a-z][a-z0-9_]{1,23}$/.test(form.key)) e.key = 'invalid'
  if (!form.nameTh.trim()) e.nameTh = 'required'
  if (!form.nameEn.trim()) e.nameEn = 'required'
  if (payload.value.monthlySatang === null) e.monthlySatang = 'invalid'
  if (String(form.discount).trim() && payload.value.discountSatang === null) e.discountSatang = 'invalid'
  Object.assign(e, reasonErrors(form))
  return e
}

async function save() {
  fe.value = tierErrors()
  if (Object.keys(fe.value).length) { notify.error(t('adm.pricing.fixFields')); return }
  busy.value = true
  try {
    if (creating.value) {
      await admin.call('pricing/plans', { method: 'POST', command: true, body: { key: form.key, ...payload.value } })
      notify.success(t('adm.pricing.created'))
    } else if (editing.value) {
      await admin.call(`pricing/plans/${editing.value.key}`, { method: 'POST', command: true, body: { ...payload.value, expectedVersion: editing.value.version } })
      notify.success(t('adm.pricing.saved'))
    }
    void plans.refresh()
    closePanel()
    await load()
  } catch (e) {
    if (isApiError(e) && Object.keys(e.fieldErrors ?? {}).length) fe.value = e.fieldErrors
    if (isApiError(e) && e.code === 'STALE') { closePanel(); await load() }
    admin.explain(e)
  } finally { busy.value = false }
}

async function remove() {
  if (!editing.value || !window.confirm(t('adm.pricing.form.removeConfirm', { name: name(editing.value) }))) return
  busy.value = true
  try {
    await admin.call(`pricing/plans/${editing.value.key}/delete`, { method: 'POST', command: true, body: { reasonCode: form.reasonCode, reason: form.reason.trim(), expectedVersion: editing.value.version } })
    notify.success(t('adm.pricing.deleted'))
    void plans.refresh()
    closePanel()
    await load()
  } catch (e) { admin.explain(e) } finally { busy.value = false }
}

// ---- add-on and credit prices --------------------------------------------------
const addons = reactive({ brand: '', content: '', brief: '', reasonCode: 'PRICE_CHANGE', reason: '' })
watch(() => data.value?.settings, (s) => {
  if (s) Object.assign(addons, { brand: toBaht(s.additionalBrandMonthlySatang), content: toBaht(s.aiContentCreditSatang), brief: toBaht(s.aiBriefCreditSatang) })
}, { immediate: true })
const addonFe = ref<Record<string, string>>({})
const addonBody = computed(() => ({ additionalBrandMonthlySatang: toSatang(addons.brand), aiContentCreditSatang: toSatang(addons.content), aiBriefCreditSatang: toSatang(addons.brief) }))
const addonsChanged = computed(() => {
  const s = data.value?.settings
  const b = addonBody.value
  return !!s && (b.additionalBrandMonthlySatang !== s.additionalBrandMonthlySatang || b.aiContentCreditSatang !== s.aiContentCreditSatang || b.aiBriefCreditSatang !== s.aiBriefCreditSatang)
})
const savingAddons = ref(false)
async function saveAddons() {
  if (!data.value?.settings) return
  const e: Record<string, string> = Object.fromEntries(Object.entries(addonBody.value).filter(([, v]) => v === null).map(([k]) => [k, 'invalid']))
  addonFe.value = { ...e, ...reasonErrors(addons) }
  if (Object.keys(addonFe.value).length) { notify.error(t('adm.pricing.fixFields')); return }
  savingAddons.value = true
  try {
    await admin.call('pricing/settings', { method: 'POST', command: true, body: { ...addonBody.value, reasonCode: addons.reasonCode, reason: addons.reason.trim(), expectedVersion: data.value.settings.version } })
    notify.success(t('adm.pricing.saved'))
    Object.assign(addons, { reasonCode: 'PRICE_CHANGE', reason: '' })
    await load()
    void plans.refresh()
  } catch (e) {
    if (isApiError(e)) addonFe.value = e.fieldErrors ?? {}
    if (isApiError(e) && e.code === 'STALE') await load()
    admin.explain(e)
  } finally { savingAddons.value = false }
}
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.pricing.title')" :subtitle="t('adm.pricing.subtitle')">
      <button type="button" class="btn-primary" :disabled="!data" @click="openCreate"><Plus class="size-4" />{{ t('adm.pricing.newTier') }}</button>
    </UiPageHeader>

    <UiErrorState v-if="error" :error="error" @retry="load" />
    <UiSkeletonList v-else-if="!data" :rows="4" />
    <template v-else>
      <p v-anim class="mb-4 flex items-start gap-2 rounded-2xl bg-sky/12 p-4 text-sm"><Info class="mt-0.5 size-4 shrink-0 text-sky-700 dark:text-sky" />{{ t('adm.pricing.rules') }}</p>
      <p v-if="data.source !== 'database'" class="mb-4 flex items-start gap-2 rounded-2xl bg-danger/10 p-4 text-sm text-danger"><TriangleAlert class="mt-0.5 size-4 shrink-0" />{{ t('adm.pricing.defaults') }}</p>

      <h2 v-anim class="mb-3 font-display text-xl font-bold">{{ t('adm.pricing.tiers') }}</h2>
      <ul class="grid w-full gap-2">
        <li v-for="p in data.plans" :key="p.key" v-anim class="card flex w-full flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div class="min-w-0 flex-1">
            <p class="flex flex-wrap items-center gap-2">
              <span class="font-display text-lg font-bold">{{ name(p) }}</span>
              <span class="font-mono text-xs text-muted">{{ p.key }}</span>
              <span class="chip py-0.5 text-xs" :class="STATUS_STYLE[p.status]">{{ t(`adm.pricing.st.${p.status}`) }}</span>
              <span v-if="p.base" class="chip bg-brand-500/10 py-0.5 text-xs text-brand-600 dark:text-brand-300">{{ t('adm.pricing.base') }}</span>
              <span v-if="p.highlight" class="chip bg-sun/15 py-0.5 text-xs text-amber-700 dark:text-sun"><Star class="size-3" />{{ t('adm.pricing.popular') }}</span>
            </p>
            <p class="mt-1 text-sm text-muted">
              {{ p.includedBrands === null ? t('adm.pricing.brandsUnlimited') : t('adm.pricing.brands', { n: p.includedBrands }) }},
              {{ p.collaboration ? t('adm.pricing.seats', { n: p.maxMembers }) : t('adm.pricing.solo') }}<template v-if="p.collaboration">, {{ t('adm.pricing.collab') }}</template>
            </p>
            <p class="mt-1 flex flex-wrap gap-2 text-xs">
              <span class="chip bg-slate-500/10 text-muted"><Users class="size-3" />{{ p.usage.running || p.usage.subscriptions ? t('adm.pricing.running', { n: p.usage.running }) : t('adm.pricing.never') }}</span>
              <span v-if="p.usage.pendingOrders" class="chip bg-sun/15 text-amber-700 dark:text-sun">{{ t('adm.pricing.pending', { n: p.usage.pendingOrders }) }}</span>
            </p>
          </div>
          <div class="text-right">
            <p class="font-display text-2xl font-bold tabular-nums">{{ p.monthlySatang ? money(onSale(p) ? p.discountSatang! : p.monthlySatang) : t('adm.pricing.free') }}<span v-if="p.monthlySatang" class="text-sm font-medium text-muted">{{ t('adm.pricing.perMonth') }}</span></p>
            <p v-if="onSale(p)" class="text-xs text-muted"><s class="tabular-nums">{{ money(p.monthlySatang) }}</s> {{ p.discountEndsAt ? t('adm.pricing.saleUntil', { date: formatDateTime(p.discountEndsAt, locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('adm.pricing.saleOpen') }}</p>
            <p v-else-if="p.discountSatang !== null" class="text-xs text-muted">{{ t('adm.pricing.saleEnded') }}</p>
          </div>
          <button type="button" class="btn-secondary" @click="openEdit(p)">{{ t('adm.pricing.edit') }}</button>
        </li>
      </ul>

      <!-- Add-on and credit prices -->
      <section v-if="data.settings" v-anim class="card mt-8 p-5 sm:p-6">
        <h2 class="flex items-center gap-2 font-display text-xl font-bold"><BadgeDollarSign class="size-5 text-brand-500" />{{ t('adm.pricing.addons') }}</h2>
        <p class="mt-1 text-sm text-muted">{{ t('adm.pricing.addonsBody') }}</p>
        <div class="mt-4 grid gap-4 sm:grid-cols-3">
          <div><label class="label" for="extra-brand">{{ t('adm.pricing.brandSlot') }}</label><input id="extra-brand" v-model="addons.brand" class="input tabular-nums" inputmode="decimal" :aria-invalid="!!addonFe.additionalBrandMonthlySatang"><p v-if="addonFe.additionalBrandMonthlySatang" class="field-error">{{ fieldError(addonFe, 'additionalBrandMonthlySatang') }}</p></div>
          <div><label class="label" for="extra-content">{{ t('adm.pricing.aiContent') }}</label><input id="extra-content" v-model="addons.content" class="input tabular-nums" inputmode="decimal" :aria-invalid="!!addonFe.aiContentCreditSatang"><p v-if="addonFe.aiContentCreditSatang" class="field-error">{{ fieldError(addonFe, 'aiContentCreditSatang') }}</p></div>
          <div><label class="label" for="extra-brief">{{ t('adm.pricing.aiBrief') }}</label><input id="extra-brief" v-model="addons.brief" class="input tabular-nums" inputmode="decimal" :aria-invalid="!!addonFe.aiBriefCreditSatang"><p v-if="addonFe.aiBriefCreditSatang" class="field-error">{{ fieldError(addonFe, 'aiBriefCreditSatang') }}</p></div>
        </div>
        <div class="mt-4 grid gap-4 sm:grid-cols-[14rem_1fr]">
          <div><label class="label" for="extra-rc">{{ t('adm.pricing.form.reasonCode') }}</label><UiSelect id="extra-rc" v-model="addons.reasonCode" :options="reasonOptions" /><p v-if="addonFe.reasonCode" class="field-error">{{ fieldError(addonFe, 'reasonCode') }}</p></div>
          <div><label class="label" for="extra-r">{{ t('adm.pricing.form.reason') }}</label><input id="extra-r" v-model="addons.reason" class="input" maxlength="500" :placeholder="t('adm.pricing.form.reasonPh')" :aria-invalid="!!addonFe.reason"><p v-if="addonFe.reason" class="field-error">{{ fieldError(addonFe, 'reason') }}</p><p v-else class="mt-1 text-xs text-muted">{{ t('adm.pricing.reasonHint') }}</p></div>
        </div>
        <div class="mt-4 flex justify-end"><button type="button" class="btn-primary" :disabled="savingAddons || !addonsChanged" @click="saveAddons">{{ t('adm.pricing.saveAddons') }}</button></div>
      </section>
    </template>

    <SidePanel :open="panelOpen" size="lg" :title="creating ? t('adm.pricing.form.createTitle') : editing ? t('adm.pricing.form.editTitle', { name: name(editing) }) : ''" :subtitle="editing?.key" @close="closePanel">
      <p v-if="editing?.usage.running" class="rounded-2xl bg-sun/15 p-3 text-sm">{{ t('adm.pricing.form.impact', { n: editing.usage.running }) }}</p>
      <div v-if="creating"><label class="label" for="pt-key">{{ t('adm.pricing.form.key') }}</label><input id="pt-key" v-model="form.key" class="input font-mono" maxlength="24" autocomplete="off" :aria-invalid="!!fe.key"><p class="mt-1 text-xs text-muted">{{ t('adm.pricing.form.keyHint') }}</p><p v-if="fe.key" class="field-error">{{ fieldError(fe, 'key') }}</p></div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div><label class="label" for="pt-nth">{{ t('adm.pricing.form.nameTh') }}</label><input id="pt-nth" v-model="form.nameTh" class="input" maxlength="40" :aria-invalid="!!fe.nameTh"><p v-if="fe.nameTh" class="field-error">{{ fieldError(fe, 'nameTh') }}</p></div>
        <div><label class="label" for="pt-nen">{{ t('adm.pricing.form.nameEn') }}</label><input id="pt-nen" v-model="form.nameEn" class="input" maxlength="40" :aria-invalid="!!fe.nameEn"><p v-if="fe.nameEn" class="field-error">{{ fieldError(fe, 'nameEn') }}</p></div>
      </div>
      <div>
        <label class="label" for="pt-price">{{ t('adm.pricing.form.price') }}</label>
        <input id="pt-price" v-model="form.price" class="input tabular-nums" inputmode="decimal" :disabled="isBase" :aria-invalid="!!fe.monthlySatang">
        <p class="mt-1 text-xs text-muted">{{ isBase ? t('adm.pricing.form.basePrice') : t('adm.pricing.form.priceHint') }}</p>
        <p v-if="fe.monthlySatang" class="field-error">{{ fieldError(fe, 'monthlySatang') }}</p>
      </div>
      <div v-if="!isBase" class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="pt-disc">{{ t('adm.pricing.form.discount') }}</label>
          <input id="pt-disc" v-model="form.discount" class="input tabular-nums" inputmode="decimal" :placeholder="t('adm.pricing.form.discountPh')" :aria-invalid="!!fe.discountSatang">
          <p class="mt-1 text-xs text-muted">{{ t('adm.pricing.form.discountHint') }}</p>
          <p v-if="fe.discountSatang" class="field-error">{{ fieldError(fe, 'discountSatang') }}</p>
        </div>
        <div>
          <label class="label" for="pt-disc-end">{{ t('adm.pricing.form.discountEndsAt') }}</label>
          <input id="pt-disc-end" v-model="form.discountEndsAt" type="datetime-local" class="input" :disabled="!String(form.discount).trim()" :aria-invalid="!!fe.discountEndsAt">
          <p class="mt-1 text-xs text-muted">{{ t('adm.pricing.form.discountEndsHint') }}</p>
          <p v-if="fe.discountEndsAt" class="field-error">{{ fieldError(fe, 'discountEndsAt') }}</p>
        </div>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="pt-brands">{{ t('adm.pricing.form.brands') }}</label>
          <input id="pt-brands" v-model.number="form.includedBrands" type="number" min="1" max="1000" class="input tabular-nums" :disabled="form.unlimited" :aria-invalid="!!fe.includedBrands">
          <label v-if="!isBase" class="mt-2 flex items-center gap-2 text-sm"><input v-model="form.unlimited" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.pricing.form.unlimited') }}</label>
          <p v-if="fe.includedBrands" class="field-error">{{ fieldError(fe, 'includedBrands') }}</p>
        </div>
        <div>
          <label class="label" for="pt-seats">{{ t('adm.pricing.form.seats') }}</label>
          <input id="pt-seats" v-model.number="form.maxMembers" type="number" min="1" max="1000" class="input tabular-nums" :disabled="!form.collaboration" :aria-invalid="!!fe.maxMembers">
          <label class="mt-2 flex items-start gap-2 text-sm"><input v-model="form.collaboration" type="checkbox" class="mt-0.5 size-4 accent-brand-500">{{ t('adm.pricing.form.collab') }}</label>
          <p v-if="fe.maxMembers" class="field-error">{{ fieldError(fe, 'maxMembers') }}</p>
        </div>
      </div>
      <div>
        <label class="label" for="pt-storage">{{ t('adm.pricing.form.storage') }}</label>
        <input id="pt-storage" v-model="form.storage" type="number" min="1" class="input tabular-nums" :aria-invalid="!!fe.storageMb">
        <p class="mt-1 text-xs text-muted">{{ t('adm.pricing.form.storageHint') }}</p>
        <p v-if="fe.storageMb" class="field-error">{{ fieldError(fe, 'storageMb') }}</p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="pt-status">{{ t('adm.pricing.form.status') }}</label>
          <UiSelect id="pt-status" v-model="form.status" :options="statusOptions" :disabled="isBase" />
          <p class="mt-1 text-xs text-muted">{{ t(`adm.pricing.stHelp.${form.status}`) }}</p>
          <p v-if="fe.status" class="field-error">{{ fieldError(fe, 'status') }}</p>
          <label class="mt-2 flex items-center gap-2 text-sm"><input v-model="form.highlight" type="checkbox" class="size-4 accent-brand-500" :disabled="form.status !== 'active'">{{ t('adm.pricing.form.highlight') }}</label>
        </div>
        <div>
          <label class="label" for="pt-order">{{ t('adm.pricing.form.order') }}</label>
          <input id="pt-order" v-model.number="form.sortOrder" type="number" min="0" max="10000" class="input tabular-nums" :disabled="isBase" :aria-invalid="!!fe.sortOrder">
          <p class="mt-1 text-xs text-muted">{{ t('adm.pricing.form.orderHint') }}</p>
          <p v-if="fe.sortOrder" class="field-error">{{ fieldError(fe, 'sortOrder') }}</p>
        </div>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <div><label class="label" for="pt-tth">{{ t('adm.pricing.form.taglineTh') }}</label><textarea id="pt-tth" v-model="form.taglineTh" class="input" rows="2" maxlength="200" /></div>
        <div><label class="label" for="pt-ten">{{ t('adm.pricing.form.taglineEn') }}</label><textarea id="pt-ten" v-model="form.taglineEn" class="input" rows="2" maxlength="200" /></div>
        <div><label class="label" for="pt-cth">{{ t('adm.pricing.form.ctaTh') }}</label><input id="pt-cth" v-model="form.ctaTh" class="input" maxlength="40"></div>
        <div><label class="label" for="pt-cen">{{ t('adm.pricing.form.ctaEn') }}</label><input id="pt-cen" v-model="form.ctaEn" class="input" maxlength="40"></div>
        <div><label class="label" for="pt-fth">{{ t('adm.pricing.form.featuresTh') }}</label><textarea id="pt-fth" v-model="form.featuresTh" class="input" rows="4" :aria-invalid="!!fe.featuresTh" /><p v-if="fe.featuresTh" class="field-error">{{ fieldError(fe, 'featuresTh') }}</p></div>
        <div><label class="label" for="pt-fen">{{ t('adm.pricing.form.featuresEn') }}</label><textarea id="pt-fen" v-model="form.featuresEn" class="input" rows="4" :aria-invalid="!!fe.featuresEn" /><p v-if="fe.featuresEn" class="field-error">{{ fieldError(fe, 'featuresEn') }}</p></div>
      </div>
      <p class="-mt-2 text-xs text-muted">{{ t('adm.pricing.form.featuresHint', { n: data?.limits.maxFeatures ?? 8 }) }}</p>
      <div class="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <div><label class="label" for="pt-rc">{{ t('adm.pricing.form.reasonCode') }}</label><UiSelect id="pt-rc" v-model="form.reasonCode" :options="reasonOptions" /><p v-if="fe.reasonCode" class="field-error">{{ fieldError(fe, 'reasonCode') }}</p></div>
        <div><label class="label" for="pt-r">{{ t('adm.pricing.form.reason') }}</label><input id="pt-r" v-model="form.reason" class="input" maxlength="500" :placeholder="t('adm.pricing.form.reasonPh')" :aria-invalid="!!fe.reason"><p v-if="fe.reason" class="field-error">{{ fieldError(fe, 'reason') }}</p><p v-else class="mt-1 text-xs text-muted">{{ t('adm.pricing.reasonHint') }}</p></div>
      </div>
      <div v-if="editing && !editing.base" class="rounded-2xl border border-danger/30 p-4">
        <p class="text-sm text-muted">{{ t('adm.pricing.form.removeBody') }}</p>
        <button type="button" class="btn-ghost mt-2 text-danger" :disabled="busy || !form.reasonCode || form.reason.trim().length < 5 || !!editing.usage.subscriptions || !!editing.usage.orders" @click="remove"><Trash2 class="size-4" />{{ t('adm.pricing.form.remove') }}</button>
      </div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary" :disabled="busy" @click="save">{{ creating ? t('adm.pricing.form.create') : t('adm.pricing.form.save') }}</button>
      </template>
    </SidePanel>
  </div>
</template>
