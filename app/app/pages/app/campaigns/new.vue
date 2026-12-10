<script setup lang="ts">
import { ArrowLeft, ArrowRight, Check, Info, Link2, Plus, Save, Trash2 } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { CAMPAIGN_OBJECTIVES, CAMPAIGN_TYPES, CB_PLATFORMS, CREATOR_CATEGORIES, DELIVERABLE_FORMATS, THAI_REGIONS, type CampaignDraftInput, type CampaignObjective, type CbPlatform, type DeliverableFormat, type DeliverableSpec } from '~/types/campboard'

// Campaign draft wizard (spec §4.1). Drafts are free; publishing is a separate, explicit step.
// ?id=… edits (a live campaign gets a new brief revision); ?content=… prefills from a post.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const api = useApi()
const notify = useNotify()
const brands = useBrands()
const editId = computed(() => (typeof route.query.id === 'string' ? route.query.id : null))
const contentId = computed(() => (typeof route.query.content === 'string' ? route.query.content : null))
useSeoMeta({ title: () => (editId.value ? t('cb.wizard.editTitle') : t('cb.wizard.title')) })

const STEPS = ['basics', 'deliverables', 'eligibility', 'compensation', 'review'] as const
type Step = (typeof STEPS)[number]
const step = ref<Step>('basics')
const stepIndex = computed(() => STEPS.indexOf(step.value))
const FIELD_STEP: Record<string, Step> = {
  brandId: 'basics', title: 'basics', description: 'basics', sourceContentId: 'basics',
  deliverables: 'deliverables', disclosure: 'deliverables', rightsTerm: 'deliverables',
  slotLimit: 'eligibility', applicationClosesAt: 'eligibility', draftDueDate: 'eligibility', publishDueDate: 'eligibility',
  cash: 'compensation', gift: 'compensation', giftDescription: 'compensation', budget: 'compensation', paymentTermDays: 'compensation',
}

const today = todayISO()
let seq = 1
const newSpec = (platform: CbPlatform = 'tiktok', format: DeliverableFormat = 'SHORT_VIDEO'): DeliverableSpec => ({ key: `d${Date.now().toString(36)}${seq++}`, platform, format, quantity: 1, requiresDraft: true, revisionLimit: 2, guidance: '' })
function blank(): CampaignDraftInput {
  return {
    brandId: brands.currentBrandId.value ?? '', sourceContentId: null, slotLimit: 5, budgetSatang: 500_000,
    brief: {
      title: '', type: 'KOC_REVIEW', objective: 'AWARENESS', category: 'lifestyle', description: '', deliverables: [newSpec()],
      eligibility: { categories: [], region: null, minFollowers: null }, cashPerCreatorSatang: 100_000, giftValueSatang: 0, giftDescription: '',
      paymentTermDays: 15, withholdingNote: '', shippingRequired: false, rights: { scope: 'ORGANIC', termDays: 90, channels: '' },
      disclosure: t('cb.wizard.disclosureHint').replace(/^(e\.g\.|เช่น)\s*/i, ''), permittedClaims: '',
      dates: { applicationClosesAt: addDays(today, 7), draftDueDate: addDays(today, 14), publishDueDate: addDays(today, 21) },
    },
  }
}
const form = ref<CampaignDraftInput>(blank())
const version = ref(0)
const lifecycle = ref<string>('DRAFT')
const loading = ref(true)
const errors = ref<Record<string, string>>({})
const busy = ref(false)
const sourceTitle = ref<string | null>(null)

const manageable = computed(() => brands.active.value.filter((b) => ['owner', 'admin', 'editor'].includes(b.myRole) && !b.locked))
const brandOpts = computed(() => manageable.value.map((b) => ({ value: b.id, label: b.name, color: b.color })))
const brand = computed(() => brands.byId(form.value.brandId))

const OBJ_FROM_CONTENT: Record<string, CampaignObjective> = { awareness: 'AWARENESS', engagement: 'ENGAGEMENT', consideration: 'TRAFFIC', conversion: 'CONVERSION' }
const FMT_FROM_CONTENT: Record<string, DeliverableFormat> = { short_video: 'SHORT_VIDEO', static: 'PHOTO', carousel: 'CAROUSEL', text: 'PHOTO' }

onMounted(async () => {
  try {
    await brands.load()
    if (editId.value) {
      const c = await api.campboard.campaign(editId.value)
      const { revisionNumber: _r, createdAt: _c, ...brief } = c.brief
      form.value = { brandId: c.brandId, sourceContentId: c.sourceContentId, slotLimit: c.slotLimit, budgetSatang: c.money.budgetSatang, brief }
      version.value = c.version
      lifecycle.value = c.lifecycle
      sourceTitle.value = c.sourceContentTitle
    } else {
      if (!manageable.value.some((b) => b.id === form.value.brandId)) form.value.brandId = manageable.value[0]?.id ?? ''
      if (contentId.value) {
        const c = await api.contents.get(contentId.value)
        const plat = (['tiktok', 'instagram', 'facebook', 'youtube'] as string[]).includes(c.platform) ? (c.platform as CbPlatform) : 'tiktok'
        form.value.brandId = c.brandId
        form.value.sourceContentId = c.id
        sourceTitle.value = c.title
        Object.assign(form.value.brief, {
          title: c.title, objective: OBJ_FROM_CONTENT[c.objective] ?? 'AWARENESS',
          description: [c.concept, c.hook && `Hook: ${c.hook}`, c.caption && `Caption: ${c.caption}`, c.visualBrief && `Visual: ${c.visualBrief}`].filter(Boolean).join('\n\n'),
          deliverables: [newSpec(plat, FMT_FROM_CONTENT[c.format] ?? 'SHORT_VIDEO')],
        })
        if (c.scheduledDate && c.scheduledDate > addDays(today, 3)) {
          form.value.brief.dates.publishDueDate = c.scheduledDate
          form.value.brief.dates.applicationClosesAt = addDays(today, Math.min(7, Math.max(1, diffDays(c.scheduledDate, today) - 3)))
          form.value.brief.dates.draftDueDate = null
        }
      }
    }
  } catch (e) { notify.fromError(e) } finally { loading.value = false }
})

// Type UGC: nothing is posted, so deliverables default to file hand-over and no disclosure tag.
watch(() => form.value.brief.type, (ty, old) => {
  if (!old || loading.value) return
  const b = form.value.brief
  if (ty === 'UGC') b.deliverables = b.deliverables.map((d) => ({ ...d, platform: 'ugc' }))
  else if (old === 'UGC') b.deliverables = b.deliverables.map((d) => ({ ...d, platform: d.platform === 'ugc' ? 'tiktok' : d.platform }))
})

const suggestedBudget = computed(() => form.value.brief.cashPerCreatorSatang * form.value.slotLimit)
const preview = computed(() => ({
  brandName: brand.value?.name ?? '—', brandColor: brand.value?.color ?? '#6C4CF5', brandLogoUrl: brand.value?.logoUrl ?? null, brandVerified: true,
  title: form.value.brief.title, type: form.value.brief.type, objective: form.value.brief.objective, category: form.value.brief.category, description: form.value.brief.description,
  platforms: platformsOfBrief(form.value.brief), cashPerCreatorSatang: form.value.brief.cashPerCreatorSatang || 0, giftValueSatang: form.value.brief.giftValueSatang || 0,
  shippingRequired: form.value.brief.shippingRequired, dates: form.value.brief.dates, slotLimit: form.value.slotLimit, slotsOpen: form.value.slotLimit, eligibility: form.value.brief.eligibility,
}))

function validate(): Record<string, string> {
  const e = validateCampaignDraft(form.value, today)
  if (!form.value.brandId) e.brandId = 'required'
  if (lifecycle.value !== 'DRAFT') { delete e.applicationClosesAt }
  return e
}
function next() {
  const e = validate()
  const mine = Object.fromEntries(Object.entries(e).filter(([k]) => FIELD_STEP[k] === step.value))
  errors.value = mine
  if (Object.keys(mine).length) return
  step.value = STEPS[stepIndex.value + 1] ?? step.value
}
function go(s: Step) { if (STEPS.indexOf(s) <= stepIndex.value) { errors.value = {}; step.value = s } else next() }

async function save() {
  const e = validate()
  errors.value = e
  if (Object.keys(e).length) { step.value = STEPS.find((s) => Object.keys(e).some((k) => FIELD_STEP[k] === s)) ?? step.value; notify.warning(t('errors.invalidInput'), t('errors.invalidInputHint')); return }
  busy.value = true
  try {
    const c = editId.value
      ? await api.campboard.updateDraft(editId.value, { ...form.value, version: version.value })
      : await api.campboard.createDraft(form.value)
    notify.success(editId.value && lifecycle.value !== 'DRAFT' ? t('cb.wizard.updated', { n: c.brief.revisionNumber }) : t('cb.wizard.saved'), lifecycle.value === 'DRAFT' ? t('cb.wizard.publishAfter', { n: CAMPBOARD_CONFIG.publishCredits }) : undefined)
    await navigateTo(`/app/campaigns/${c.id}`, { replace: !!editId.value })
  } catch (err) {
    if (isApiError(err)) { errors.value = err.fieldErrors; const s = STEPS.find((x) => Object.keys(err.fieldErrors).some((k) => FIELD_STEP[k] === x)); if (s) step.value = s }
    notify.fromError(err)
  } finally { busy.value = false }
}

const typeOpts = computed(() => CAMPAIGN_TYPES.map((x) => ({ value: x, label: t(`cb.type.${x}`), hint: t(`cb.typeHint.${x}`) })))
const objOpts = computed(() => CAMPAIGN_OBJECTIVES.map((x) => ({ value: x, label: t(`cb.objective.${x}`) })))
const catOpts = computed(() => CREATOR_CATEGORIES.map((x) => ({ value: x, label: t(`cb.category.${x}`) })))
const platOpts = computed(() => CB_PLATFORMS.map((p) => ({ value: p, label: p === 'ugc' ? t('cb.platformUgc') : CB_PLATFORM_META[p].label })))
const fmtOpts = computed(() => DELIVERABLE_FORMATS.map((f) => ({ value: f, label: t(`cb.format.${f}`) })))
const regionOpts = computed(() => [{ value: '', label: t('cb.wizard.anyRegion') }, ...THAI_REGIONS.map((r) => ({ value: r, label: t(`cb.region.${r}`) }))])
const rightsOpts = computed(() => (['NONE', 'ORGANIC', 'ORGANIC_AND_PAID'] as const).map((r) => ({ value: r, label: t(`cb.rights.${r}`) })))
const regionModel = computed({ get: () => form.value.brief.eligibility.region ?? '', set: (v: string) => { form.value.brief.eligibility.region = (v || null) as typeof form.value.brief.eligibility.region } })
const minFollowersText = computed({
  get: () => (form.value.brief.eligibility.minFollowers === null ? '' : String(form.value.brief.eligibility.minFollowers)),
  set: (v: string) => { const n = Number(v.replace(/\D/g, '')); form.value.brief.eligibility.minFollowers = v.trim() ? n : null },
})
function toggleCategory(c: (typeof CREATOR_CATEGORIES)[number]) {
  const list = form.value.brief.eligibility.categories
  form.value.brief.eligibility.categories = list.includes(c) ? list.filter((x) => x !== c) : [...list, c]
}
const cashModel = computed({ get: () => form.value.brief.cashPerCreatorSatang as number | null, set: (v) => { form.value.brief.cashPerCreatorSatang = v ?? 0 } })
const giftModel = computed({ get: () => form.value.brief.giftValueSatang as number | null, set: (v) => { form.value.brief.giftValueSatang = v ?? 0 } })
const closeModel = computed({ get: () => form.value.brief.dates.applicationClosesAt as string | null, set: (v) => { form.value.brief.dates.applicationClosesAt = v ?? '' } })
const publishModel = computed({ get: () => form.value.brief.dates.publishDueDate as string | null, set: (v) => { form.value.brief.dates.publishDueDate = v ?? '' } })
const budgetModel = computed({ get: () => form.value.budgetSatang as number | null, set: (v) => { form.value.budgetSatang = v ?? 0 } })
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="editId ? t('cb.wizard.editTitle') : t('cb.wizard.title')" :subtitle="t('cb.wizard.freeDraft')" />

    <UiSkeletonList v-if="loading" :rows="3" />
    <UiEmptyState v-else-if="!manageable.length && !editId" :title="t('cb.wizard.noBrands')" :message="t('cb.wizard.noBrandsBody')" />
    <template v-else>
      <p v-if="editId && lifecycle !== 'DRAFT'" v-anim class="mb-4 flex items-start gap-2 rounded-2xl bg-sun/10 px-4 py-3 text-sm"><Info class="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-sun" />{{ t('cb.wizard.editPublishedNote') }}</p>

      <!-- steps -->
      <ol v-anim class="h-scroll mb-5" :aria-label="t('cb.wizard.title')">
        <li v-for="(s, i) in STEPS" :key="s">
          <button type="button" class="chip gap-2 px-3.5 py-2 text-sm" :aria-current="step === s ? 'step' : undefined"
            :class="step === s ? 'bg-brand-500 text-white shadow-pop' : i < stepIndex ? 'bg-brand-500/10 text-brand-600 dark:text-brand-300' : 'bg-surface text-muted'" @click="go(s)">
            <span class="grid size-5 place-items-center rounded-full text-[0.6875rem]" :class="step === s ? 'bg-white/25' : 'bg-surface-2'"><Check v-if="i < stepIndex" class="size-3" /><template v-else>{{ i + 1 }}</template></span>
            {{ t(`cb.wizard.steps.${s}`) }}
          </button>
        </li>
      </ol>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section v-anim class="card card-pad space-y-5">
          <!-- 1. basics -->
          <template v-if="step === 'basics'">
            <div class="grid gap-4 sm:grid-cols-2">
              <CbField :label="t('cb.wizard.brand')" for="w-brand" :error="errors.brandId">
                <UiSelect id="w-brand" v-model="form.brandId" :options="brandOpts" :disabled="!!editId || !!form.sourceContentId" :invalid="!!errors.brandId" />
              </CbField>
              <CbField :label="t('cb.wizard.objective')" for="w-obj"><UiSelect id="w-obj" v-model="form.brief.objective" :options="objOpts" /></CbField>
            </div>
            <p v-if="sourceTitle" class="flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm"><Link2 class="size-4 text-brand-500" />{{ t('cb.common.comingFromContent', { title: sourceTitle }) }}</p>
            <div>
              <p class="label">{{ t('cb.wizard.type') }}</p>
              <div class="grid gap-2 sm:grid-cols-3">
                <button v-for="o in typeOpts" :key="o.value" type="button" class="rounded-2xl border p-3 text-left transition" :aria-pressed="form.brief.type === o.value"
                  :class="form.brief.type === o.value ? 'border-brand-500 bg-brand-500/5 ring-4 ring-brand-500/10' : 'border-line hover:border-brand-300'" @click="form.brief.type = o.value">
                  <p class="font-semibold">{{ o.label }}</p><p class="mt-0.5 text-xs text-muted">{{ o.hint }}</p>
                </button>
              </div>
            </div>
            <CbField :label="t('cb.wizard.titleField')" for="w-title" :error="errors.title"><input id="w-title" v-model="form.brief.title" class="input" maxlength="120" :class="errors.title && 'input-error'"></CbField>
            <CbField :label="t('cb.wizard.category')" for="w-cat"><UiSelect id="w-cat" v-model="form.brief.category" :options="catOpts" /></CbField>
            <CbField :label="t('cb.wizard.description')" for="w-desc" :error="errors.description" :hint="t('cb.wizard.descriptionHint')">
              <textarea id="w-desc" v-model="form.brief.description" class="input" rows="7" maxlength="4000" :class="errors.description && 'input-error'" />
            </CbField>
          </template>

          <!-- 2. deliverables -->
          <template v-else-if="step === 'deliverables'">
            <div class="space-y-3">
              <div v-for="(d, i) in form.brief.deliverables" :key="d.key" class="rounded-2xl border border-line p-4">
                <div class="mb-3 flex items-center justify-between">
                  <p class="font-semibold">{{ t('cb.assignment.deliverable', { n: i + 1 }) }}</p>
                  <button v-if="form.brief.deliverables.length > 1" v-tip="t('cb.wizard.removeDeliverable')" type="button" class="btn-ghost btn-icon text-danger" :aria-label="t('cb.wizard.removeDeliverable')" @click="form.brief.deliverables.splice(i, 1)"><Trash2 class="size-4" /></button>
                </div>
                <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <CbField :label="t('cb.wizard.platform')" :for="`w-p-${i}`"><UiSelect :id="`w-p-${i}`" v-model="d.platform" :options="platOpts" /></CbField>
                  <CbField :label="t('cb.wizard.format')" :for="`w-f-${i}`"><UiSelect :id="`w-f-${i}`" v-model="d.format" :options="fmtOpts" /></CbField>
                  <CbField :label="t('cb.wizard.quantity')" :for="`w-q-${i}`"><input :id="`w-q-${i}`" v-model.number="d.quantity" type="number" min="1" max="10" class="input"></CbField>
                  <CbField :label="t('cb.wizard.revisionLimit')" :for="`w-r-${i}`"><input :id="`w-r-${i}`" v-model.number="d.revisionLimit" type="number" min="0" max="5" class="input" :disabled="!d.requiresDraft"></CbField>
                </div>
                <label class="mt-3 flex items-center gap-2 text-sm"><input v-model="d.requiresDraft" type="checkbox" class="switch">{{ t('cb.wizard.requiresDraft') }}</label>
                <CbField class="mt-3" :label="t('cb.wizard.guidance')" :for="`w-g-${i}`" optional><input :id="`w-g-${i}`" v-model="d.guidance" class="input" maxlength="300"></CbField>
              </div>
              <p v-if="errors.deliverables" class="field-error">{{ t(`cb.fieldErrors.${errors.deliverables}`) }}</p>
              <button v-if="form.brief.deliverables.length < CAMPBOARD_CONFIG.maxDeliverables" type="button" class="btn-secondary btn-sm" @click="form.brief.deliverables.push(newSpec(form.brief.type === 'UGC' ? 'ugc' : 'tiktok'))"><Plus class="size-4" />{{ t('cb.wizard.addDeliverable') }}</button>
            </div>
            <CbField :label="t('cb.wizard.disclosure')" for="w-disc" :error="errors.disclosure" :hint="t('cb.wizard.disclosureHint')"><input id="w-disc" v-model="form.brief.disclosure" class="input" maxlength="300" :class="errors.disclosure && 'input-error'"></CbField>
            <CbField :label="t('cb.wizard.permittedClaims')" for="w-claims" optional><textarea id="w-claims" v-model="form.brief.permittedClaims" class="input" rows="2" maxlength="600" /></CbField>
            <div class="grid gap-3 sm:grid-cols-3">
              <CbField :label="t('cb.wizard.rights')" for="w-rights"><UiSelect id="w-rights" v-model="form.brief.rights.scope" :options="rightsOpts" /></CbField>
              <CbField v-if="form.brief.rights.scope !== 'NONE'" :label="t('cb.wizard.rightsDays')" for="w-rdays" :error="errors.rightsTerm"><input id="w-rdays" v-model.number="form.brief.rights.termDays" type="number" min="1" max="730" class="input"></CbField>
              <CbField v-if="form.brief.rights.scope !== 'NONE'" :label="t('cb.wizard.rightsChannels')" for="w-rch"><input id="w-rch" v-model="form.brief.rights.channels" class="input" maxlength="120"></CbField>
            </div>
          </template>

          <!-- 3. eligibility & timeline -->
          <template v-else-if="step === 'eligibility'">
            <div>
              <p class="label">{{ t('cb.wizard.categories') }}</p>
              <div class="flex flex-wrap gap-2">
                <button v-for="c in CREATOR_CATEGORIES" :key="c" type="button" class="chip-toggle" :aria-pressed="form.brief.eligibility.categories.includes(c)" @click="toggleCategory(c)">{{ t(`cb.category.${c}`) }}</button>
              </div>
              <p class="hint">{{ t('cb.wizard.noTraitFilters') }}</p>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <CbField :label="t('cb.wizard.region')" for="w-region"><UiSelect id="w-region" v-model="regionModel" :options="regionOpts" /></CbField>
              <CbField :label="t('cb.wizard.minFollowers')" for="w-minf" :hint="t('cb.wizard.minFollowersHint')" optional><input id="w-minf" v-model="minFollowersText" inputmode="numeric" class="input"></CbField>
              <CbField :label="t('cb.wizard.slots')" for="w-slots" :error="errors.slotLimit"><input id="w-slots" v-model.number="form.slotLimit" type="number" min="1" max="200" class="input" :class="errors.slotLimit && 'input-error'"></CbField>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <CbField :label="t('cb.wizard.closes')" for="w-close" :error="errors.applicationClosesAt"><UiDatePicker id="w-close" v-model="closeModel" :min="today" :clearable="false" :invalid="!!errors.applicationClosesAt" /></CbField>
              <CbField :label="t('cb.wizard.draftDue')" for="w-draft" :error="errors.draftDueDate" optional><UiDatePicker id="w-draft" v-model="form.brief.dates.draftDueDate" :min="form.brief.dates.applicationClosesAt" :invalid="!!errors.draftDueDate" /></CbField>
              <CbField :label="t('cb.wizard.publishDue')" for="w-pub" :error="errors.publishDueDate"><UiDatePicker id="w-pub" v-model="publishModel" :min="form.brief.dates.applicationClosesAt" :clearable="false" :invalid="!!errors.publishDueDate" /></CbField>
            </div>
          </template>

          <!-- 4. compensation -->
          <template v-else-if="step === 'compensation'">
            <div class="grid gap-4 sm:grid-cols-2">
              <CbField :label="t('cb.wizard.cash')" for="w-cash" :error="errors.cash" :hint="t('cb.wizard.cashHint')"><CbMoneyInput id="w-cash" v-model="cashModel" :invalid="!!errors.cash" /></CbField>
              <CbField :label="t('cb.wizard.paymentTerm')" for="w-term" :error="errors.paymentTermDays"><input id="w-term" v-model.number="form.brief.paymentTermDays" type="number" min="0" max="120" class="input"></CbField>
              <CbField :label="t('cb.wizard.gift')" for="w-gift" :error="errors.gift" optional><CbMoneyInput id="w-gift" v-model="giftModel" /></CbField>
              <CbField :label="t('cb.wizard.giftDescription')" for="w-giftd" :error="errors.giftDescription" :optional="!form.brief.giftValueSatang"><input id="w-giftd" v-model="form.brief.giftDescription" class="input" maxlength="200"></CbField>
            </div>
            <label class="flex items-center gap-2 text-sm"><input v-model="form.brief.shippingRequired" type="checkbox" class="switch">{{ t('cb.wizard.shipping') }}</label>
            <CbField :label="t('cb.wizard.withholding')" for="w-wh" :hint="t('cb.wizard.withholdingHint')" optional><input id="w-wh" v-model="form.brief.withholdingNote" class="input" maxlength="300"></CbField>
            <CbField :label="t('cb.wizard.budget')" for="w-budget" :error="errors.budget" :hint="t('cb.wizard.budgetHint')"><CbMoneyInput id="w-budget" v-model="budgetModel" :invalid="!!errors.budget" /></CbField>
            <button v-if="suggestedBudget && suggestedBudget !== form.budgetSatang" type="button" class="btn-ghost btn-sm -mt-3" @click="form.budgetSatang = suggestedBudget">{{ t('cb.wizard.budgetSuggest', { amount: formatTHB(suggestedBudget, locale) }) }}</button>
          </template>

          <!-- 5. review -->
          <template v-else>
            <CbBriefDetails :brief="form.brief" />
            <dl class="grid gap-2 rounded-2xl bg-surface-2 p-4 text-sm sm:grid-cols-3">
              <div><dt class="text-muted">{{ t('cb.wizard.slots') }}</dt><dd class="font-display text-lg font-bold">{{ form.slotLimit }}</dd></div>
              <div><dt class="text-muted">{{ t('cb.wizard.maxBudget') }}</dt><dd class="font-display text-lg font-bold">{{ formatTHB(form.budgetSatang, locale) }}</dd></div>
              <div><dt class="text-muted">{{ t('cb.publish.fee') }}</dt><dd class="font-display text-lg font-bold">{{ lifecycle === 'DRAFT' ? t('cb.common.credits', { n: CAMPBOARD_CONFIG.publishCredits }) : '—' }}</dd></div>
            </dl>
          </template>

          <div class="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <button v-if="stepIndex > 0" type="button" class="btn-ghost" @click="go(STEPS[stepIndex - 1]!)"><ArrowLeft class="size-4" />{{ t('cb.wizard.back') }}</button>
            <span v-else />
            <div class="flex flex-col gap-2 sm:flex-row">
              <button type="button" class="btn-secondary" :disabled="busy" @click="save"><Save class="size-4" />{{ editId ? t('cb.wizard.saveChanges') : t('cb.wizard.saveDraft') }}</button>
              <button v-if="step !== 'review'" type="button" class="btn-primary" @click="next">{{ t('cb.wizard.next') }}<ArrowRight class="size-4" /></button>
            </div>
          </div>
        </section>

        <aside class="space-y-3 xl:sticky xl:top-24">
          <p v-anim class="section-label">{{ t('cb.wizard.reviewTitle') }}</p>
          <CbCampaignCard v-anim :c="preview" preview />
          <p v-anim class="px-1 text-xs text-muted">{{ t('cb.wizard.freeDraft') }} {{ t('cb.wizard.publishAfter', { n: CAMPBOARD_CONFIG.publishCredits }) }}</p>
        </aside>
      </div>
    </template>
  </div>
</template>
