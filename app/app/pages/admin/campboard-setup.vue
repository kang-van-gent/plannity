<script setup lang="ts">
import { Archive, EyeOff, Pencil, Plus, RotateCcw, Send, ShieldCheck, Undo2 } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'
import type { SocialMetrics, TaxonomyTerm, TemplateCard, TermKind } from '~/types/discovery'

// Campaign setup (plannity-campboard-discovery-spec.md §10): campaign templates (versioned,
// draft → published → archived), the taxonomy, directory moderation and metric review, and
// adoption counts. Every change is a staff command (idempotency key + audit log on the server).
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cbd.admin.title') })
const admin = useAdmin()
const notify = useNotify()

type Tab = 'templates' | 'taxonomy' | 'creators' | 'adoption'
const tab = ref<Tab>('templates')
const error = ref<ApiError | null>(null)
const fail = (e: unknown) => { error.value = isApiError(e) ? e : toApiError(e) }

// ---------------------------------------------------------------- templates
interface StaffTemplate extends TemplateCard { status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'; origin: 'SEED' | 'STAFF'; defaults: Record<string, unknown>; sortOrder: number; updatedAt: string; campaignsCreated: number }
const templates = ref<StaffTemplate[] | null>(null)
async function loadTemplates() { error.value = null; try { templates.value = await admin.call<StaffTemplate[]>('campboard/templates') } catch (e) { fail(e) } }
const editing = ref<StaffTemplate | 'new' | null>(null)
const tf = ref({ slug: '', locale: 'th' as 'th' | 'en', title: '', description: '', purpose: '', industryKey: '', seasonalTag: '', sortOrder: 100, defaults: '' })
const tErrors = ref<Record<string, string>>({})
const busy = ref(false)
const editTitle = computed(() => (editing.value === 'new' || !editing.value ? t('cbd.admin.newTemplate') : t('cbd.admin.editTemplate', { v: editing.value.version })))
const STARTER = { type: 'KOC_REVIEW', objective: 'PRODUCT_REVIEW', category: 'lifestyle', outline: '', deliverables: [{ key: 'd1', platform: 'tiktok', format: 'SHORT_VIDEO', quantity: 1, requiresDraft: true, revisionLimit: 1, guidance: '' }], eligibility: { categories: [], creatorTypes: [] }, selectionCriteria: [], checklist: [], disclosure: '', rights: { scope: 'ORGANIC', termDays: 90 }, shippingRequired: false, compensationKind: 'PAID', claimsRequired: false, timeline: { closeInDays: 7, draftInDays: 14, publishInDays: 21 } }
function openTemplate(x: StaffTemplate | 'new') {
  editing.value = x
  tErrors.value = {}
  tf.value = x === 'new'
    ? { slug: '', locale: 'th', title: '', description: '', purpose: '', industryKey: '', seasonalTag: '', sortOrder: 100, defaults: JSON.stringify(STARTER, null, 2) }
    : { slug: x.slug, locale: x.locale, title: x.title, description: x.description, purpose: x.purpose, industryKey: x.industryKey ?? '', seasonalTag: x.seasonalTag ?? '', sortOrder: x.sortOrder, defaults: JSON.stringify(x.defaults, null, 2) }
}
async function saveTemplate(close: () => void) {
  let defaults: unknown
  try { defaults = JSON.parse(tf.value.defaults) } catch { tErrors.value = { defaults: 'json' }; return }
  const body = { title: tf.value.title, description: tf.value.description, purpose: tf.value.purpose, industryKey: tf.value.industryKey || null, seasonalTag: tf.value.seasonalTag || null, sortOrder: Number(tf.value.sortOrder), defaults }
  busy.value = true
  tErrors.value = {}
  try {
    if (editing.value === 'new') await admin.call('campboard/templates', { method: 'POST', command: true, body: { ...body, slug: tf.value.slug, locale: tf.value.locale } })
    else if (editing.value) await admin.call(`campboard/templates/${editing.value.id}`, { method: 'PATCH', command: true, body: { ...body, expectedVersion: editing.value.version } })
    notify.success(t('cbd.admin.saved'))
    close()
    await loadTemplates()
  } catch (e) {
    if (isApiError(e)) tErrors.value = e.fieldErrors
    notify.fromError(e)
    if (isApiError(e) && e.code === 'VERSION_CONFLICT') { close(); await loadTemplates() }
  } finally { busy.value = false }
}
async function setStatus(x: StaffTemplate, status: StaffTemplate['status']) {
  if (status === 'ARCHIVED') {
    const ok = await notify.confirm({ title: t('cbd.admin.archiveTitle'), message: t('cbd.admin.archiveBody'), confirmLabel: t('cbd.admin.archive'), tone: 'warning' })
    if (!ok) return
  }
  try {
    await admin.call(`campboard/templates/${x.id}/status`, { method: 'POST', command: true, body: { status, expectedVersion: x.version } })
    notify.success(t(`cbd.admin.status.${status}`))
  } catch (e) { notify.fromError(e) }
  await loadTemplates()
}
const T_TONE = { DRAFT: 'sun', PUBLISHED: 'success', ARCHIVED: 'muted' } as const

// ---------------------------------------------------------------- taxonomy
const terms = ref<TaxonomyTerm[] | null>(null)
const kind = ref<TermKind>('CREATOR_TYPE')
const KINDS: TermKind[] = ['CREATOR_TYPE', 'NICHE', 'INDUSTRY', 'SEASON']
async function loadTerms() { error.value = null; try { terms.value = await admin.call<TaxonomyTerm[]>('campboard/taxonomy') } catch (e) { fail(e) } }
const shownTerms = computed(() => (terms.value ?? []).filter((x) => x.kind === kind.value).sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug)))
const termEdit = ref<TaxonomyTerm | 'new' | null>(null)
const xf = ref({ slug: '', labelTh: '', labelEn: '', parentSlug: '', aliases: '', sortOrder: 100, active: true, claimsRequired: false })
const xErrors = ref<Record<string, string>>({})
function openTerm(x: TaxonomyTerm | 'new') {
  termEdit.value = x
  xErrors.value = {}
  xf.value = x === 'new'
    ? { slug: '', labelTh: '', labelEn: '', parentSlug: '', aliases: '', sortOrder: 100, active: true, claimsRequired: false }
    : { slug: x.slug, labelTh: x.labelTh, labelEn: x.labelEn, parentSlug: x.parentSlug ?? '', aliases: x.aliases.join(', '), sortOrder: x.sortOrder, active: x.active, claimsRequired: !!x.claimsRequired }
}
async function saveTerm(close: () => void) {
  const body = {
    labelTh: xf.value.labelTh, labelEn: xf.value.labelEn, parentSlug: xf.value.parentSlug || null, sortOrder: Number(xf.value.sortOrder), active: xf.value.active,
    aliases: xf.value.aliases.split(',').map((s) => s.trim()).filter(Boolean), ...(kind.value === 'INDUSTRY' ? { meta: { claimsRequired: xf.value.claimsRequired } } : {}),
  }
  busy.value = true
  xErrors.value = {}
  try {
    if (termEdit.value === 'new') await admin.call('campboard/taxonomy', { method: 'POST', command: true, body: { ...body, kind: kind.value, slug: xf.value.slug } })
    else if (termEdit.value) await admin.call(`campboard/taxonomy/${termEdit.value.id}`, { method: 'PATCH', command: true, body })
    notify.success(t('cbd.admin.saved'))
    close()
    await loadTerms()
  } catch (e) { if (isApiError(e)) xErrors.value = e.fieldErrors; notify.fromError(e) } finally { busy.value = false }
}
const parentOpts = computed(() => [{ value: '', label: '—' }, ...(terms.value ?? []).filter((x) => x.kind === kind.value && !x.parentSlug && (termEdit.value === 'new' || x.slug !== termEdit.value?.slug)).map((x) => ({ value: x.slug, label: locale.value === 'en' ? x.labelEn : x.labelTh }))])

// ---------------------------------------------------------------- creators (moderation + metric review)
interface StaffAccount extends SocialMetrics { id: string; platform: string; handle: string; profileUrl: string; reviewedBy: string | null; reviewNote: string | null }
interface StaffCreator { id: string; displayName: string; status: string; hidden: boolean; hiddenReason: string | null; consentedAt: string | null; creatorTypes: string[]; categories: string[]; completeness: number; accounts: StaffAccount[] }
const creators = ref<{ items: StaffCreator[]; nextPage: number | null } | null>(null)
const cSearch = ref('')
const hiddenOnly = ref(false)
async function loadCreators() {
  error.value = null
  const q = new URLSearchParams({ ...(cSearch.value.trim() ? { search: cSearch.value.trim() } : {}), ...(hiddenOnly.value ? { hidden: 'true' } : {}) })
  try { creators.value = await admin.call(`campboard/creators?${q}`) } catch (e) { fail(e) }
}
let st: ReturnType<typeof setTimeout> | undefined
watch([cSearch, hiddenOnly], () => { clearTimeout(st); st = setTimeout(loadCreators, 350) })
const moderating = ref<StaffCreator | null>(null)
const reason = ref('')
async function moderate(x: StaffCreator, hide: boolean, close?: () => void) {
  if (hide && reason.value.trim().length < 5) { notify.warning(t('cbd.admin.reasonRequired')); return }
  try {
    await admin.call(`campboard/creators/${x.id}/moderation`, { method: 'POST', command: true, body: { hidden: hide, reason: reason.value.trim() } })
    notify.success(hide ? t('cbd.admin.hidden') : t('cbd.admin.restored'))
    close?.()
    await loadCreators()
  } catch (e) { notify.fromError(e) }
}
async function review(a: StaffAccount, decision: 'REVIEWED' | 'RESET') {
  const ok = await notify.confirm({ title: decision === 'REVIEWED' ? t('cbd.admin.reviewTitle') : t('cbd.admin.resetTitle'), message: decision === 'REVIEWED' ? t('cbd.admin.reviewBody', { handle: a.handle }) : t('cbd.admin.resetBody'), confirmLabel: t('common.confirm') })
  if (!ok) return
  try {
    await admin.call(`campboard/socials/${a.id}/metrics-review`, { method: 'POST', command: true, body: { decision } })
    notify.success(t('cbd.admin.reviewDone'))
    await loadCreators()
  } catch (e) { notify.fromError(e) }
}

// ---------------------------------------------------------------- adoption
interface Adoption { templatesPublished: number; campaignsFromTemplates: number; campaignsTotal: number; profiles: number; listedProfiles: number; hiddenProfiles: number; shortlists: number; invitations: Record<string, number>; acceptanceRate: number | null; flags: { templates: boolean; discovery: boolean; invitations: boolean } }
const adoption = ref<Adoption | null>(null)
async function loadAdoption() { error.value = null; try { adoption.value = await admin.call<Adoption>('campboard/adoption') } catch (e) { fail(e) } }

const loaders: Record<Tab, () => Promise<void>> = { templates: loadTemplates, taxonomy: loadTerms, creators: loadCreators, adoption: loadAdoption }
watch(tab, (x) => loaders[x](), { immediate: true })
const when = (iso: string | null) => formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric' })
const n = (v: number | null) => (v === null ? 'N/A' : compactNumber(v, locale.value))
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cbd.admin.title')" :subtitle="t('cbd.admin.subtitle')" />
    <nav class="segmented mb-5 w-full max-w-full overflow-x-auto sm:w-auto" role="tablist">
      <button v-for="x in (['templates', 'taxonomy', 'creators', 'adoption'] as const)" :key="x" type="button" role="tab" :aria-selected="tab === x" :aria-pressed="tab === x" @click="tab = x">{{ t(`cbd.admin.tabs.${x}`) }}</button>
    </nav>
    <UiErrorState v-if="error" :error="error" @retry="loaders[tab]()" />

    <!-- templates -->
    <template v-else-if="tab === 'templates'">
      <div class="mb-3 flex justify-end"><button type="button" class="btn-primary btn-sm" @click="openTemplate('new')"><Plus class="size-4" />{{ t('cbd.admin.newTemplate') }}</button></div>
      <UiSkeletonList v-if="!templates" :rows="4" />
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted"><tr><th class="p-3">{{ t('cbd.admin.col.template') }}</th><th class="p-3">{{ t('cbd.admin.col.status') }}</th><th class="p-3">{{ t('cbd.admin.col.version') }}</th><th class="p-3">{{ t('cbd.admin.col.used') }}</th><th class="p-3">{{ t('cbd.admin.col.updated') }}</th><th class="p-3" /></tr></thead>
          <tbody class="divide-y divide-line">
            <tr v-for="x in templates" :key="x.id">
              <td class="p-3"><p class="font-semibold">{{ x.title }}</p><p class="text-xs text-muted">{{ x.slug }} · {{ x.locale.toUpperCase() }} · {{ x.origin }}<template v-if="x.industryKey"> · {{ x.industryKey }}</template><template v-if="x.seasonalTag"> · {{ x.seasonalTag }}</template></p></td>
              <td class="p-3"><CbBadge :tone="T_TONE[x.status]" :label="t(`cbd.admin.statusLabel.${x.status}`)" small /></td>
              <td class="p-3 tabular-nums">v{{ x.version }}</td>
              <td class="p-3 tabular-nums">{{ x.campaignsCreated }}</td>
              <td class="p-3 text-muted">{{ when(x.updatedAt) }}</td>
              <td class="p-3">
                <div class="flex justify-end gap-1">
                  <button v-tip="t('common.edit')" type="button" class="btn-ghost btn-icon" :aria-label="t('common.edit')" @click="openTemplate(x)"><Pencil class="size-4" /></button>
                  <button v-if="x.status !== 'PUBLISHED'" v-tip="t('cbd.admin.publish')" type="button" class="btn-ghost btn-icon" :aria-label="t('cbd.admin.publish')" @click="setStatus(x, 'PUBLISHED')"><Send class="size-4" /></button>
                  <button v-if="x.status === 'PUBLISHED'" v-tip="t('cbd.admin.unpublish')" type="button" class="btn-ghost btn-icon" :aria-label="t('cbd.admin.unpublish')" @click="setStatus(x, 'DRAFT')"><Undo2 class="size-4" /></button>
                  <button v-if="x.status !== 'ARCHIVED'" v-tip="t('cbd.admin.archive')" type="button" class="btn-ghost btn-icon text-danger" :aria-label="t('cbd.admin.archive')" @click="setStatus(x, 'ARCHIVED')"><Archive class="size-4" /></button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-xs text-muted">{{ t('cbd.admin.templatesNote') }}</p>
    </template>

    <!-- taxonomy -->
    <template v-else-if="tab === 'taxonomy'">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap gap-2"><button v-for="k in KINDS" :key="k" type="button" class="chip-toggle min-h-10 px-4" :aria-pressed="kind === k" @click="kind = k">{{ t(`cbd.admin.kind.${k}`) }}</button></div>
        <button type="button" class="btn-primary btn-sm" @click="openTerm('new')"><Plus class="size-4" />{{ t('cbd.admin.newTerm') }}</button>
      </div>
      <UiSkeletonList v-if="!terms" :rows="4" />
      <ul v-else class="card divide-y divide-line">
        <li v-for="x in shownTerms" :key="x.id" class="flex items-center gap-3 p-3 text-sm" :class="!x.active && 'opacity-60'">
          <span class="min-w-0 flex-1">
            <span class="block font-semibold">{{ x.parentSlug ? '— ' : '' }}{{ x.labelTh }} / {{ x.labelEn }}</span>
            <span class="block text-xs text-muted">{{ x.slug }}<template v-if="x.aliases.length"> · {{ x.aliases.join(', ') }}</template> · {{ x.origin }}<template v-if="x.claimsRequired"> · {{ t('cbd.admin.claims') }}</template></span>
          </span>
          <CbBadge v-if="!x.active" tone="muted" :label="t('cbd.admin.inactive')" small />
          <button v-tip="t('common.edit')" type="button" class="btn-ghost btn-icon" :aria-label="t('common.edit')" @click="openTerm(x)"><Pencil class="size-4" /></button>
        </li>
      </ul>
      <p class="mt-3 text-xs text-muted">{{ t('cbd.admin.taxonomyNote') }}</p>
    </template>

    <!-- creators -->
    <template v-else-if="tab === 'creators'">
      <div class="mb-3 flex flex-wrap items-center gap-3">
        <input v-model="cSearch" class="input max-w-xs" :placeholder="t('cbd.admin.searchCreators')" :aria-label="t('cbd.admin.searchCreators')">
        <label class="flex items-center gap-2 text-sm"><input v-model="hiddenOnly" type="checkbox" class="size-4 accent-brand-500">{{ t('cbd.admin.hiddenOnly') }}</label>
      </div>
      <UiSkeletonList v-if="!creators" :rows="4" />
      <UiEmptyState v-else-if="!creators.items.length" :title="t('cbd.admin.noCreators')" />
      <ul v-else class="space-y-3">
        <li v-for="x in creators.items" :key="x.id" class="card card-pad">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="font-semibold">{{ x.displayName }} <CbBadge v-if="x.hidden" tone="danger" :label="t('cbd.admin.hiddenBadge')" small /></p>
              <p class="text-xs text-muted">{{ x.status }} · {{ x.completeness }}% · {{ t('cbd.admin.consented', { date: when(x.consentedAt) }) }}<template v-if="x.hiddenReason"> · {{ x.hiddenReason }}</template></p>
            </div>
            <button v-if="!x.hidden" type="button" class="btn-ghost btn-sm text-danger" @click="moderating = x; reason = ''"><EyeOff class="size-4" />{{ t('cbd.admin.hide') }}</button>
            <button v-else type="button" class="btn-ghost btn-sm" @click="reason = ''; moderate(x, false)"><RotateCcw class="size-4" />{{ t('cbd.admin.restore') }}</button>
          </div>
          <ul class="mt-3 grid gap-2 lg:grid-cols-2">
            <li v-for="a in x.accounts" :key="a.id" class="rounded-2xl bg-surface-2 p-3 text-sm">
              <div class="flex items-center justify-between gap-2">
                <a :href="a.profileUrl" target="_blank" rel="noopener noreferrer nofollow" class="font-semibold hover:underline">{{ a.platform }} @{{ a.handle }}</a>
                <CbMetricSource :m="a" />
              </div>
              <p class="mt-1 text-xs text-muted">{{ t('cbd.metric.followers') }} {{ n(a.followers) }} · {{ t('cbd.metric.avgViewsShort') }} {{ n(a.avgViews) }} · {{ t('cbd.metric.erShort') }} {{ a.engagementRate === null ? 'N/A' : `${a.engagementRate}%` }}<template v-if="a.reviewNote"> · {{ a.reviewNote }}</template></p>
              <div class="mt-2 flex gap-2">
                <button v-if="a.source !== 'MANUAL_REVIEWED'" type="button" class="btn-ghost btn-sm" @click="review(a, 'REVIEWED')"><ShieldCheck class="size-4" />{{ t('cbd.admin.markReviewed') }}</button>
                <button v-else type="button" class="btn-ghost btn-sm" @click="review(a, 'RESET')"><RotateCcw class="size-4" />{{ t('cbd.admin.resetReview') }}</button>
              </div>
            </li>
          </ul>
        </li>
      </ul>
    </template>

    <!-- adoption -->
    <template v-else>
      <UiSkeletonList v-if="!adoption" :rows="3" />
      <template v-else>
        <dl class="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <div v-for="x in [
            { k: 'templates', v: adoption.templatesPublished },
            { k: 'fromTemplates', v: `${adoption.campaignsFromTemplates} / ${adoption.campaignsTotal}` },
            { k: 'listed', v: `${adoption.listedProfiles} / ${adoption.profiles}` },
            { k: 'hidden', v: adoption.hiddenProfiles },
            { k: 'shortlists', v: adoption.shortlists },
            { k: 'invites', v: Object.values(adoption.invitations).reduce((a, b) => a + b, 0) },
            { k: 'acceptance', v: adoption.acceptanceRate === null ? 'N/A' : `${adoption.acceptanceRate}%` },
          ]" :key="x.k" class="card px-4 py-3">
            <dt class="text-sm text-muted">{{ t(`cbd.admin.ad.${x.k}`) }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ x.v }}</dd>
          </div>
        </dl>
        <section class="card card-pad mt-4 text-sm">
          <h2 class="mb-2 font-semibold">{{ t('cbd.admin.ad.byStatus') }}</h2>
          <dl class="grid grid-cols-2 gap-2 sm:grid-cols-5"><div v-for="(v, k) in adoption.invitations" :key="k"><dt class="text-muted">{{ t(`cbd.invitations.status.${k}`) }}</dt><dd class="font-bold tabular-nums">{{ v }}</dd></div></dl>
          <p class="mt-3 text-xs text-muted">{{ t('cbd.admin.ad.flags', { templates: adoption.flags.templates ? 'ON' : 'OFF', discovery: adoption.flags.discovery ? 'ON' : 'OFF', invitations: adoption.flags.invitations ? 'ON' : 'OFF' }) }}</p>
          <p class="mt-1 text-xs text-muted">{{ t('cbd.admin.ad.funnels') }}</p>
        </section>
      </template>
    </template>

    <!-- template editor -->
    <SidePanel :open="!!editing" size="lg" :title="editTitle" @close="editing = null">
      <form class="space-y-4" novalidate @submit.prevent>
        <div v-if="editing === 'new'" class="grid gap-3 sm:grid-cols-2">
          <CbField :label="t('cbd.admin.f.slug')" for="at-slug" :error="tErrors.slug" :hint="t('cbd.admin.slugHint')"><input id="at-slug" v-model="tf.slug" class="input" maxlength="40"></CbField>
          <CbField :label="t('cbd.admin.f.locale')" for="at-loc"><UiSelect id="at-loc" v-model="tf.locale" :options="[{ value: 'th', label: 'ไทย' }, { value: 'en', label: 'English' }]" /></CbField>
        </div>
        <CbField :label="t('cbd.admin.f.title')" for="at-title" :error="tErrors.title"><input id="at-title" v-model="tf.title" class="input" maxlength="80"></CbField>
        <CbField :label="t('cbd.admin.f.description')" for="at-desc" :error="tErrors.description"><textarea id="at-desc" v-model="tf.description" class="input" rows="2" maxlength="400" /></CbField>
        <CbField :label="t('cbd.admin.f.purpose')" for="at-purpose" optional><input id="at-purpose" v-model="tf.purpose" class="input" maxlength="160"></CbField>
        <div class="grid gap-3 sm:grid-cols-3">
          <CbField :label="t('cbd.admin.f.industry')" for="at-ind" :error="tErrors.industryKey" optional><input id="at-ind" v-model="tf.industryKey" class="input" maxlength="40"></CbField>
          <CbField :label="t('cbd.admin.f.season')" for="at-season" :error="tErrors.seasonalTag" optional><input id="at-season" v-model="tf.seasonalTag" class="input" maxlength="40"></CbField>
          <CbField :label="t('cbd.admin.f.sort')" for="at-sort" :error="tErrors.sortOrder"><input id="at-sort" v-model.number="tf.sortOrder" type="number" class="input"></CbField>
        </div>
        <CbField :label="t('cbd.admin.f.defaults')" for="at-def" :error="tErrors.defaults === 'json' ? t('cbd.admin.badJson') : tErrors.defaults || tErrors.outline || tErrors.deliverables" :hint="t('cbd.admin.defaultsHint')">
          <textarea id="at-def" v-model="tf.defaults" class="input font-mono text-xs" rows="16" spellcheck="false" />
        </CbField>
      </form>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy" @click="saveTemplate(close)">{{ t('common.save') }}</button>
      </template>
    </SidePanel>

    <!-- term editor -->
    <SidePanel :open="!!termEdit" size="md" :title="termEdit === 'new' ? t('cbd.admin.newTerm') : t('cbd.admin.editTerm')" :subtitle="t(`cbd.admin.kind.${kind}`)" @close="termEdit = null">
      <form class="space-y-4" novalidate @submit.prevent>
        <CbField v-if="termEdit === 'new'" :label="t('cbd.admin.f.slug')" for="ax-slug" :error="xErrors.slug" :hint="t('cbd.admin.slugHint')"><input id="ax-slug" v-model="xf.slug" class="input" maxlength="40"></CbField>
        <div class="grid gap-3 sm:grid-cols-2">
          <CbField :label="t('cbd.admin.f.labelTh')" for="ax-th" :error="xErrors.labelTh"><input id="ax-th" v-model="xf.labelTh" class="input" maxlength="80"></CbField>
          <CbField :label="t('cbd.admin.f.labelEn')" for="ax-en" :error="xErrors.labelEn"><input id="ax-en" v-model="xf.labelEn" class="input" maxlength="80"></CbField>
        </div>
        <CbField :label="t('cbd.admin.f.parent')" for="ax-parent" :error="xErrors.parentSlug" optional><UiSelect id="ax-parent" v-model="xf.parentSlug" :options="parentOpts" /></CbField>
        <CbField :label="t('cbd.admin.f.aliases')" for="ax-al" :hint="t('cbd.admin.aliasesHint')" optional><input id="ax-al" v-model="xf.aliases" class="input"></CbField>
        <CbField :label="t('cbd.admin.f.sort')" for="ax-sort" :error="xErrors.sortOrder"><input id="ax-sort" v-model.number="xf.sortOrder" type="number" class="input"></CbField>
        <label class="flex items-center gap-2 text-sm"><input v-model="xf.active" type="checkbox" class="switch">{{ t('cbd.admin.active') }}</label>
        <label v-if="kind === 'INDUSTRY'" class="flex items-center gap-2 text-sm"><input v-model="xf.claimsRequired" type="checkbox" class="switch">{{ t('cbd.admin.claimsToggle') }}</label>
        <p class="text-xs text-muted">{{ t('cbd.admin.termNote') }}</p>
      </form>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy" @click="saveTerm(close)">{{ t('common.save') }}</button>
      </template>
    </SidePanel>

    <!-- hide from directory -->
    <SidePanel :open="!!moderating" size="sm" :title="t('cbd.admin.hideTitle', { name: moderating?.displayName ?? '' })" @close="moderating = null">
      <p class="text-sm text-muted">{{ t('cbd.admin.hideBody') }}</p>
      <CbField class="mt-4" :label="t('cb.common.reason')" for="am-reason"><textarea id="am-reason" v-model="reason" class="input" rows="3" maxlength="200" /></CbField>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" @click="moderating && moderate(moderating, true, close)">{{ t('cbd.admin.hide') }}</button>
      </template>
    </SidePanel>
  </div>
</template>
