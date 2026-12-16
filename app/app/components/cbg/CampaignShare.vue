<script setup lang="ts">
import { Copy, ExternalLink, Link2, ShieldCheck, UserRoundCheck } from '@lucide/vue'
import type { Campaign } from '~/types/campboard'
import type { CampaignSource, Payer, ReviewGrant, ReviewScope, ShareSettings } from '~/types/growth'

// "Share & review" tab (growth spec Modules A and C): the public link and result date, the sourcing
// permission record (sourcing brands only) and external reviewer links. Server only.
const props = defineProps<{ campaign: Campaign }>()
const { t, locale } = useLocale()
const g = useGrowth()
const notify = useNotify()
const id = computed(() => props.campaign.id)

const s = useQuery(() => g.share(id.value), { watch: [id] })
const grantsQ = useQuery(() => (g.reviewOn.value ? g.grants(id.value) : Promise.resolve([] as ReviewGrant[])), { watch: [id, g.reviewOn] })
const share = computed<ShareSettings | null>(() => s.data.value ?? null)
const busy = ref(false)
const fmt = (d: string | null | undefined) => (d ? formatDate(d, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const published = computed(() => !['DRAFT', 'CANCELLED'].includes(props.campaign.lifecycle))

// ---------------------------------------------------------------- public link
const utm = reactive({ source: '', campaign: '' })
const link = computed(() => (share.value?.slug && import.meta.client ? shareUrl(location.origin, share.value.slug, { source: utm.source.trim() || undefined, medium: utm.source.trim() ? 'share' : undefined, campaign: utm.campaign.trim() || undefined }) : ''))
const resultDue = ref<string | null>(null)
watch(share, (v) => { resultDue.value = v?.resultDueOn ?? null }, { immediate: true })
const errors = ref<Record<string, string>>({})
async function saveShare(input: { publicLink?: boolean; resultDueOn?: string | null }) {
  busy.value = true
  errors.value = {}
  try { s.data.value = await g.saveShare(id.value, input); notify.success(t('cbg.share.saved')) } catch (e) {
    const err = asApiError(e)
    if (err.code === 'INVALID_INPUT') errors.value = { ...err.fieldErrors }
    else notify.fromError(e)
  } finally { busy.value = false }
}
async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); notify.success(t('cbg.share.copied')) } catch { /* no clipboard */ }
}

// ---------------------------------------------------------------- sourcing record
const src = reactive({ sourceUrl: '', hiringPartyName: '', hiringPartyRef: '', payer: 'HIRING_PARTY' as Payer, payerNote: '', permissionEvidenceRef: '', reviewCommitmentAt: null as string | null, agencyContactName: '', showHiringParty: true, showPayerNote: true, confirm: false })
const srcErrors = ref<Record<string, string>>({})
function fillSource(x: CampaignSource | null) {
  Object.assign(src, {
    sourceUrl: x?.sourceUrl ?? '', hiringPartyName: x?.hiringPartyName ?? '', hiringPartyRef: x?.hiringPartyRef ?? '', payer: x?.payer ?? 'HIRING_PARTY', payerNote: x?.payerNote ?? '',
    permissionEvidenceRef: x?.permissionEvidenceRef ?? '', reviewCommitmentAt: x?.reviewCommitmentAt ?? null, agencyContactName: x?.agencyContactName ?? '',
    showHiringParty: x?.disclosures?.showHiringParty !== false, showPayerNote: x?.disclosures?.showPayerNote !== false, confirm: false,
  })
}
watch(() => share.value?.source, (x) => fillSource(x ?? null), { immediate: true })
const payerOpts = computed(() => (['HIRING_PARTY', 'PUBLISHER', 'OTHER'] as const).map((p) => ({ value: p, label: t(`cbg.payerShort.${p}`) })))
async function saveSource(extra: { confirmPermission?: boolean; revokePermission?: boolean } = {}) {
  busy.value = true
  srcErrors.value = {}
  try {
    await g.saveSource(id.value, {
      sourceUrl: src.sourceUrl.trim(), hiringPartyName: src.hiringPartyName.trim(), hiringPartyRef: src.hiringPartyRef.trim(), payer: src.payer, payerNote: src.payerNote.trim(),
      permissionEvidenceRef: src.permissionEvidenceRef.trim(), reviewCommitmentAt: src.reviewCommitmentAt || null, agencyContactName: src.agencyContactName.trim(),
      disclosures: { showHiringParty: src.showHiringParty, showPayerNote: src.showPayerNote }, expectedVersion: share.value?.source?.version, ...extra,
    })
    notify.success(t('cbg.source.saved'))
    await s.refresh({ silent: true })
  } catch (e) {
    const err = asApiError(e)
    if (err.code === 'INVALID_INPUT') srcErrors.value = { ...err.fieldErrors }
    else { notify.fromError(e); if (err.code === 'VERSION_CONFLICT') s.refresh({ silent: true }) }
  } finally { busy.value = false }
}
const STATUS_TONE = { PENDING: 'bg-warning/10 text-warning', CONFIRMED: 'bg-success/10 text-success', REVOKED: 'bg-danger/10 text-danger' } as const

// ---------------------------------------------------------------- reviewer links
const SCOPES: ReviewScope[] = ['read', 'note', 'overlap', 'decide']
const gf = reactive({ email: '', name: '', days: 7, scopes: ['read', 'note', 'overlap', 'decide'] as ReviewScope[] })
const grantErrors = ref<Record<string, string>>({})
const issued = ref<{ link: string; emailed: boolean } | null>(null)
async function issue() {
  busy.value = true
  grantErrors.value = {}
  issued.value = null
  try {
    const r = await g.issueGrant(id.value, { email: gf.email.trim(), name: gf.name.trim() || undefined, scopes: gf.scopes, days: Number(gf.days) })
    issued.value = { link: r.link, emailed: r.emailed }
    gf.email = ''
    gf.name = ''
    grantsQ.refresh({ silent: true })
  } catch (e) {
    const err = asApiError(e)
    if (err.code === 'INVALID_INPUT') grantErrors.value = { ...err.fieldErrors }
    else notify.fromError(e)
  } finally { busy.value = false }
}
async function revoke(gr: ReviewGrant) {
  if (!(await notify.confirm({ title: t('cbg.grants.revokeConfirm'), message: t('cbg.grants.revokeBody'), tone: 'danger', confirmLabel: t('cbg.grants.revoke') }))) return
  busy.value = true
  try { await g.revokeGrant(id.value, gr.id); notify.success(t('cbg.grants.revoked')); grantsQ.refresh({ silent: true }) } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
const GRANT_TONE = { PENDING: 'bg-surface-2 text-muted', ACTIVE: 'bg-success/10 text-success', EXPIRED: 'bg-surface-2 text-muted', REVOKED: 'bg-danger/10 text-danger' } as const
</script>

<template>
  <UiErrorState v-if="s.error.value" :error="s.error.value" @retry="s.refresh()" />
  <UiSkeletonList v-else-if="!share" :rows="3" />
  <div v-else class="space-y-4">
    <p v-if="share.transferred" class="rounded-xl bg-sky/10 px-4 py-3 text-sm">{{ t('cbg.share.transferred') }}</p>

    <!-- A. public link -->
    <section v-if="g.publicApplyOn.value" class="card card-pad space-y-4">
      <div class="flex items-start gap-3">
        <Link2 class="mt-0.5 size-5 shrink-0 text-brand-500" />
        <div class="min-w-0 flex-1">
          <h2 class="font-display text-lg font-bold">{{ t('cbg.share.publicTitle') }}</h2>
          <p class="text-sm text-muted">{{ t('cbg.share.publicHint') }}</p>
        </div>
        <input v-if="share.canManage" type="checkbox" class="switch mt-1" :checked="share.publicLink" :disabled="busy" :aria-label="share.publicLink ? t('cbg.share.disable') : t('cbg.share.enable')" @change="saveShare({ publicLink: !share.publicLink })">
      </div>
      <template v-if="share.publicLink && share.slug">
        <p v-if="!published" class="text-sm text-warning">{{ t('cbg.share.publishFirst') }}</p>
        <div class="flex flex-wrap items-center gap-2">
          <code class="min-w-0 flex-1 truncate rounded-xl bg-surface-2 px-3 py-2 text-sm">{{ link }}</code>
          <button type="button" class="btn-secondary btn-sm" @click="copy(link)"><Copy class="size-4" />{{ t('cbg.share.copy') }}</button>
          <a :href="link" target="_blank" rel="noopener" class="btn-ghost btn-sm"><ExternalLink class="size-4" />{{ t('cbg.share.open') }}</a>
        </div>
        <details class="text-sm">
          <summary class="cursor-pointer text-muted">{{ t('cbg.share.utm') }}</summary>
          <div class="mt-2 grid gap-2 sm:grid-cols-2">
            <CbField :label="t('cbg.share.utmSource')" for="utm-s"><input id="utm-s" v-model="utm.source" class="input" maxlength="40"></CbField>
            <CbField :label="t('cbg.share.utmCampaign')" for="utm-c"><input id="utm-c" v-model="utm.campaign" class="input" maxlength="40"></CbField>
          </div>
        </details>
      </template>
      <div class="flex flex-wrap items-end gap-2 border-t border-line pt-4">
        <div class="min-w-56 flex-1">
          <CbField :label="t('cbg.share.resultDue')" for="result-due" :hint="t('cbg.share.resultDueHint')" :error="errors.resultDueOn" optional>
            <UiDatePicker id="result-due" v-model="resultDue" :min="campaign.brief.dates.applicationClosesAt" :disabled="!share.canManage" :invalid="!!errors.resultDueOn" />
          </CbField>
        </div>
        <button v-if="share.canManage && (resultDue ?? null) !== (share.resultDueOn ?? null)" type="button" class="btn-secondary" :disabled="busy" @click="saveShare({ resultDueOn: resultDue || null })">{{ t('cbg.share.save') }}</button>
      </div>
    </section>

    <!-- Sourcing record (sourcing brands only) -->
    <section v-if="share.sourcingBrand && share.canManage" class="card card-pad space-y-4">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="font-display text-lg font-bold">{{ t('cbg.source.title') }}</h2>
          <p class="text-sm text-muted">{{ t('cbg.source.hint') }}</p>
        </div>
        <span class="chip text-xs" :class="STATUS_TONE[share.source?.permissionStatus ?? 'PENDING']">{{ t(`cbg.source.status.${share.source?.permissionStatus ?? 'PENDING'}`) }}</span>
      </div>
      <p v-if="share.source?.confirmedAt && share.source.permissionStatus === 'CONFIRMED'" class="text-xs text-muted">{{ t('cbg.source.confirmedOn', { date: fmt(share.source.confirmedAt) }) }}</p>
      <div class="grid gap-3 sm:grid-cols-2">
        <CbField :label="t('cbg.source.hiringPartyName')" for="src-hp" :error="srcErrors.hiringPartyName"><input id="src-hp" v-model="src.hiringPartyName" class="input" maxlength="120"></CbField>
        <CbField :label="t('cbg.source.hiringPartyRef')" for="src-ref" optional><input id="src-ref" v-model="src.hiringPartyRef" class="input" maxlength="120"></CbField>
        <CbField :label="t('cbg.source.sourceUrl')" for="src-url" :error="srcErrors.sourceUrl" optional><input id="src-url" v-model="src.sourceUrl" class="input" maxlength="500" inputmode="url" placeholder="https://"></CbField>
        <CbField :label="t('cbg.source.contact')" for="src-contact" optional><input id="src-contact" v-model="src.agencyContactName" class="input" maxlength="120"></CbField>
        <CbField :label="t('cbg.source.payer')" for="src-payer"><UiSelect id="src-payer" v-model="src.payer" :options="payerOpts" /></CbField>
        <CbField :label="t('cbg.source.payerNote')" for="src-pn" optional><input id="src-pn" v-model="src.payerNote" class="input" maxlength="200"></CbField>
        <CbField :label="t('cbg.source.evidence')" for="src-ev" :hint="t('cbg.source.evidenceHint')" :error="srcErrors.permissionEvidenceRef"><input id="src-ev" v-model="src.permissionEvidenceRef" class="input" maxlength="500"></CbField>
        <CbField :label="t('cbg.source.commitment')" for="src-commit" :error="srcErrors.reviewCommitmentAt" optional><UiDatePicker id="src-commit" v-model="src.reviewCommitmentAt" /></CbField>
      </div>
      <div class="space-y-1.5 text-sm">
        <label class="flex items-center gap-2"><input v-model="src.showHiringParty" type="checkbox" class="size-4 accent-brand-500">{{ t('cbg.source.showHiringParty') }}</label>
        <label class="flex items-center gap-2"><input v-model="src.showPayerNote" type="checkbox" class="size-4 accent-brand-500">{{ t('cbg.source.showPayerNote') }}</label>
      </div>
      <label v-if="share.source?.permissionStatus !== 'CONFIRMED'" class="flex items-start gap-3 rounded-2xl border border-line p-3 text-sm">
        <input v-model="src.confirm" type="checkbox" class="mt-0.5 size-4 accent-brand-500">
        <span><b>{{ t('cbg.source.confirm') }}</b><span class="block text-xs text-muted">{{ t('cbg.source.confirmHint') }}</span></span>
      </label>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="btn-primary" :disabled="busy" @click="saveSource(src.confirm ? { confirmPermission: true } : {})"><ShieldCheck class="size-4" />{{ t('cbg.source.save') }}</button>
        <button v-if="share.source?.permissionStatus === 'CONFIRMED'" type="button" class="btn-ghost text-danger" :disabled="busy" @click="saveSource({ revokePermission: true })">{{ t('cbg.source.revoke') }}</button>
      </div>
    </section>

    <!-- C. external reviewers -->
    <section v-if="!g.reviewOn.value" class="card card-pad flex items-start gap-3">
      <UserRoundCheck class="mt-0.5 size-5 shrink-0 text-muted" />
      <div>
        <h2 class="font-display text-lg font-bold">{{ t('cbg.grants.title') }}</h2>
        <p class="text-sm text-muted">{{ t('cbg.grants.off') }}</p>
      </div>
    </section>
    <section v-if="g.reviewOn.value" class="card card-pad space-y-4">
      <div class="flex items-start gap-3">
        <UserRoundCheck class="mt-0.5 size-5 shrink-0 text-brand-500" />
        <div>
          <h2 class="font-display text-lg font-bold">{{ t('cbg.grants.title') }}</h2>
          <p class="text-sm text-muted">{{ t('cbg.grants.hint') }}</p>
        </div>
      </div>

      <div v-if="issued" class="space-y-2 rounded-2xl border border-brand-300 bg-brand-500/5 p-3 text-sm">
        <p class="font-semibold">{{ t('cbg.grants.issued') }} · {{ issued.emailed ? t('cbg.grants.emailed') : t('cbg.grants.notEmailed') }}</p>
        <p class="text-xs text-muted">{{ t('cbg.grants.linkOnce') }}</p>
        <div class="flex items-center gap-2">
          <code class="min-w-0 flex-1 truncate rounded-xl bg-surface-2 px-3 py-2">{{ issued.link }}</code>
          <button type="button" class="btn-secondary btn-sm" @click="copy(issued.link)"><Copy class="size-4" />{{ t('cbg.grants.copyLink') }}</button>
        </div>
      </div>

      <form v-if="share.canManage && published" class="grid gap-3 sm:grid-cols-2" novalidate @submit.prevent="issue">
        <CbField :label="t('cbg.grants.email')" for="gr-email" :error="grantErrors.email"><input id="gr-email" v-model="gf.email" class="input" type="email" autocomplete="off" maxlength="200"></CbField>
        <CbField :label="t('cbg.grants.name')" for="gr-name" :error="grantErrors.name" optional><input id="gr-name" v-model="gf.name" class="input" maxlength="120"></CbField>
        <CbField :label="t('cbg.grants.days')" for="gr-days" :error="grantErrors.days"><input id="gr-days" v-model.number="gf.days" class="input" type="number" min="1" max="30"></CbField>
        <fieldset>
          <legend class="label">{{ t('cbg.grants.scopes') }}</legend>
          <div class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <label v-for="sc in SCOPES" :key="sc" class="flex items-center gap-1.5"><input v-model="gf.scopes" type="checkbox" :value="sc" :disabled="sc === 'read'" class="size-4 accent-brand-500">{{ t(`cbg.grants.scope.${sc}`) }}</label>
          </div>
        </fieldset>
        <div class="sm:col-span-2"><button type="submit" class="btn-primary" :disabled="busy || !gf.email.trim()">{{ t('cbg.grants.issue') }}</button></div>
      </form>
      <p v-else-if="!published" class="text-sm text-muted">{{ t('cbg.share.publishFirst') }}</p>

      <UiSkeletonList v-if="!grantsQ.data.value" :rows="2" />
      <p v-else-if="!grantsQ.data.value.length" class="text-sm text-muted">{{ t('cbg.grants.empty') }}</p>
      <ul v-else class="divide-y divide-line">
        <li v-for="gr in grantsQ.data.value" :key="gr.id" class="flex flex-wrap items-center gap-2 py-2.5 text-sm">
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium">{{ gr.name ?? gr.email }}<span v-if="gr.name" class="text-muted"> · {{ gr.email }}</span></p>
            <p class="text-xs text-muted">
              {{ gr.lastAccessAt ? t('cbg.grants.lastAccess', { date: fmt(gr.lastAccessAt) }) : t('cbg.grants.never') }} · {{ t('cbg.grants.expires', { date: fmt(gr.expiresAt) }) }}
              <template v-if="gr.claim"> · {{ t('cbg.grants.claim', { date: fmt(gr.claim.requestedAt) }) }}</template>
            </p>
          </div>
          <span class="chip text-xs" :class="GRANT_TONE[gr.state]">{{ t(`cbg.grants.state.${gr.state}`) }}</span>
          <button v-if="share.canManage && (gr.state === 'ACTIVE' || gr.state === 'PENDING')" type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="revoke(gr)">{{ t('cbg.grants.revoke') }}</button>
        </li>
      </ul>
    </section>
  </div>
</template>
