<script setup lang="ts">
import { ArrowRight, Ban, CircleAlert, CircleCheck, Play, Search } from '@lucide/vue'
import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'
import type { StaffTransfer, TransferBrand, TransferCampaign, TransferPreview } from '~/types/growth'

// Campaign ownership transfer (growth spec Module D). Transfer actions only — campaigns are never
// created or edited here. Propose → destination owner accepts → execute (step-up, atomic).
// Every change is a staff command (idempotency key + audit log on the server).
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cbg.admin.title') })
const admin = useAdmin()
const notify = useNotify()

type Tab = 'new' | 'history' | 'claims'
const tab = ref<Tab>('new')
const error = ref<ApiError | null>(null)
const fail = (e: unknown) => { error.value = isApiError(e) ? e : toApiError(e) }
const busy = ref(false)
const when = (d: string | null | undefined) => (d ? formatDateTime(d, locale.value) : '—')

// ---------------------------------------------------------------- propose
const cq = ref('')
const campaigns = ref<{ sourcingConfigured: boolean; data: TransferCampaign[] } | null>(null)
async function loadCampaigns() {
  error.value = null
  try { campaigns.value = await admin.call(`campboard/transfers/campaigns?q=${encodeURIComponent(cq.value.trim())}`) } catch (e) { fail(e) }
}
const picked = ref<TransferCampaign | null>(null)
const bq = ref('')
const brands = ref<TransferBrand[]>([])
let bt: ReturnType<typeof setTimeout> | undefined
watch(bq, (v) => {
  clearTimeout(bt)
  bt = setTimeout(async () => {
    if (v.trim().length < 2) { brands.value = []; return }
    try { brands.value = await admin.call<TransferBrand[]>(`campboard/transfers/brands?q=${encodeURIComponent(v.trim())}`) } catch (e) { notify.fromError(e) }
  }, 300)
})
const dest = ref<TransferBrand | null>(null)
const preview = ref<TransferPreview | null>(null)
const form = reactive({ authorizationRef: '', destIsHiringParty: false, expiresInDays: 7, claimGrantId: '' })
const fErrors = ref<Record<string, string>>({})

async function runPreview() {
  if (!picked.value) return
  busy.value = true
  try { preview.value = await admin.call<TransferPreview>('campboard/transfers/preview', { method: 'POST', body: { campaignId: picked.value.id, destinationBrandId: dest.value?.id } }) } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
function pickCampaign(c: TransferCampaign) { picked.value = c; dest.value = null; preview.value = null; form.claimGrantId = ''; runPreview() }
function pickBrand(b: TransferBrand) { dest.value = b; bq.value = ''; brands.value = []; runPreview() }
function resetProposal() { picked.value = null; dest.value = null; preview.value = null; Object.assign(form, { authorizationRef: '', destIsHiringParty: false, expiresInDays: 7, claimGrantId: '' }); fErrors.value = {} }

async function propose() {
  if (!picked.value || !dest.value) return
  busy.value = true
  fErrors.value = {}
  try {
    await admin.call('campboard/transfers', { method: 'POST', command: true, body: { campaignId: picked.value.id, destinationBrandId: dest.value.id, authorizationRef: form.authorizationRef.trim(), destinationIsHiringParty: form.destIsHiringParty, expiresInDays: Number(form.expiresInDays), claimGrantId: form.claimGrantId || undefined } })
    notify.success(t('cbg.admin.proposed'))
    resetProposal()
    tab.value = 'history'
  } catch (e) {
    const err = asApiError(e)
    if (err.code === 'INVALID_INPUT') fErrors.value = { ...err.fieldErrors }
    else { notify.fromError(e); runPreview() }
  } finally { busy.value = false }
}

// ---------------------------------------------------------------- history + claims
const history = ref<{ transfers: StaffTransfer[]; claims: { grantId: string; campaignId: string; brandId: string; requestedAt: string }[] } | null>(null)
async function loadHistory() { error.value = null; try { history.value = await admin.call('campboard/transfers') } catch (e) { fail(e) } }
const STATUS_TONE: Record<string, string> = { PROPOSED: 'sun', ACCEPTED: 'sky', COMPLETED: 'success', DECLINED: 'muted', EXPIRED: 'muted', CANCELLED: 'muted', FAILED: 'danger' }

async function execute(x: StaffTransfer) {
  if (!(await notify.confirm({ title: t('cbg.admin.executeConfirm'), message: t('cbg.admin.executeBody'), tone: 'warning', confirmLabel: t('cbg.admin.execute'), details: [{ label: x.campaignTitle, value: `${x.sourceBrandName} → ${x.destinationBrandName}`, emphasis: true }] }))) return
  busy.value = true
  try { await admin.call(`campboard/transfers/${x.id}/execute`, { method: 'POST', command: true, body: { expectedVersion: x.campaignVersion } }); notify.success(t('cbg.admin.executed')) } catch (e) {
    const err = asApiError(e)
    notify.push('error', t('cbg.admin.failed', { code: err.code }), err.message)
  } finally { busy.value = false; loadHistory() }
}
async function cancel(x: StaffTransfer) {
  if (!(await notify.confirm({ title: t('cbg.admin.cancelConfirm'), tone: 'danger', confirmLabel: t('cbg.admin.cancel') }))) return
  busy.value = true
  try { await admin.call(`campboard/transfers/${x.id}/cancel`, { method: 'POST', command: true, body: {} }); notify.success(t('cbg.admin.cancelled')) } catch (e) { notify.fromError(e) } finally { busy.value = false; loadHistory() }
}
async function useClaim(c: { grantId: string; campaignId: string; brandId: string }) {
  tab.value = 'new'
  busy.value = true
  try {
    preview.value = await admin.call<TransferPreview>('campboard/transfers/preview', { method: 'POST', body: { campaignId: c.campaignId, destinationBrandId: c.brandId } })
    const p = preview.value
    picked.value = { id: p.campaign.id, title: p.campaign.title, brandId: p.campaign.brandId, brandName: p.campaign.brandName, lifecycle: p.campaign.lifecycle, recruitmentState: '', slug: p.campaign.slug, version: p.campaign.version, hiringParty: p.source?.hiringPartyName ?? null, permissionStatus: p.source?.permissionStatus ?? null, applications: p.counts.applications.total ?? 0, blockers: [] }
    dest.value = p.destination ? { id: p.destination.documentId, name: p.destination.name, verification: p.destination.campboardVerification, archived: false, ownerName: p.destination.ownerName, sourcing: false } : null
    form.claimGrantId = c.grantId
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}

const loaders: Record<Tab, () => void> = { new: loadCampaigns, history: loadHistory, claims: loadHistory }
watch(tab, (x) => loaders[x](), { immediate: true })
const countKeys = ['applications', 'offers', 'hired', 'assignments', 'payments', 'disputes', 'inquiryConversations', 'liveDocumentRequests', 'activeReviewLinks', 'pendingInvitations'] as const
const countOf = (p: TransferPreview, k: typeof countKeys[number]) => (k === 'applications' ? p.counts.applications.total ?? 0 : p.counts[k])
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cbg.admin.title')" :subtitle="t('cbg.admin.subtitle')" />
    <nav class="segmented mb-5 w-full max-w-full overflow-x-auto sm:w-auto" role="tablist">
      <button v-for="x in (['new', 'history', 'claims'] as const)" :key="x" type="button" role="tab" :aria-selected="tab === x" :aria-pressed="tab === x" @click="tab = x">{{ t(`cbg.admin.tabs.${x}`) }}</button>
    </nav>
    <UiErrorState v-if="error" :error="error" @retry="loaders[tab]()" />

    <!-- propose -->
    <div v-else-if="tab === 'new'" class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section class="card card-pad space-y-3">
        <form class="flex gap-2" @submit.prevent="loadCampaigns">
          <input v-model="cq" class="input flex-1" :placeholder="t('cbg.admin.searchCampaign')" :aria-label="t('cbg.admin.searchCampaign')">
          <button type="submit" class="btn-secondary"><Search class="size-4" /></button>
        </form>
        <UiSkeletonList v-if="!campaigns" :rows="3" />
        <p v-else-if="!campaigns.sourcingConfigured" class="rounded-xl bg-warning/10 px-4 py-3 text-sm text-warning">{{ t('cbg.admin.notSourcing') }}</p>
        <p v-else-if="!campaigns.data.length" class="text-sm text-muted">{{ t('cbg.admin.noCampaigns') }}</p>
        <ul v-else class="divide-y divide-line">
          <li v-for="c in campaigns.data" :key="c.id">
            <button type="button" class="w-full px-1 py-2.5 text-left text-sm hover:bg-surface-2" :class="picked?.id === c.id && 'bg-brand-500/5'" @click="pickCampaign(c)">
              <p class="font-semibold">{{ c.title }}</p>
              <p class="text-xs text-muted">{{ c.brandName }} · {{ c.lifecycle }} · {{ c.applications }} {{ t('cbg.admin.count.applications') }}<template v-if="c.hiringParty"> · {{ c.hiringParty }}</template></p>
              <p v-if="c.blockers.length" class="mt-0.5 text-xs text-danger">{{ c.blockers.map((b) => t(`cbg.admin.blocker.${b}`)).join(' · ') }}</p>
            </button>
          </li>
        </ul>
      </section>

      <section v-if="picked" class="card card-pad space-y-4">
        <div>
          <p class="text-xs text-muted">{{ picked.brandName }}</p>
          <h2 class="font-display text-lg font-bold">{{ picked.title }}</h2>
        </div>
        <div>
          <label class="label" for="dest-q">{{ t('cbg.admin.destination') }}</label>
          <p v-if="dest" class="mb-2 flex items-center gap-2 text-sm"><b>{{ dest.name }}</b><span class="text-xs text-muted">{{ dest.ownerName ?? '—' }} · {{ dest.verification }}</span><button type="button" class="btn-ghost btn-sm" @click="dest = null; runPreview()">×</button></p>
          <input id="dest-q" v-model="bq" class="input" :placeholder="t('cbg.admin.searchBrand')">
          <ul v-if="brands.length" class="mt-1 divide-y divide-line rounded-xl border border-line">
            <li v-for="b in brands" :key="b.id"><button type="button" class="w-full px-3 py-2 text-left text-sm hover:bg-surface-2" @click="pickBrand(b)">{{ b.name }} <span class="text-xs text-muted">· {{ b.ownerName ?? '—' }} · {{ b.verification }}<template v-if="b.sourcing"> · {{ t('cbg.admin.sourcing') }}</template><template v-if="b.archived"> · archived</template></span></button></li>
          </ul>
        </div>

        <UiSkeletonList v-if="busy && !preview" :rows="2" />
        <template v-if="preview">
          <div v-if="preview.blockers.length" class="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
            <p class="mb-1 flex items-center gap-1.5 font-semibold"><CircleAlert class="size-4" />{{ t('cbg.admin.blockers') }}</p>
            <ul class="list-disc pl-5"><li v-for="b in preview.blockers" :key="b">{{ t(`cbg.admin.blocker.${b}`) }}</li></ul>
          </div>
          <p v-else class="flex items-center gap-1.5 rounded-2xl bg-success/10 p-3 text-sm font-semibold text-success"><CircleCheck class="size-4" />{{ t('cbg.admin.eligible') }}</p>

          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <h3 class="mb-1 text-sm font-bold">{{ t('cbg.admin.plan') }}</h3>
              <dl class="space-y-0.5 text-xs">
                <div v-for="p in preview.plan" :key="p.object" class="flex justify-between gap-2"><dt class="text-muted">{{ t(`cbg.admin.object.${p.object}`) }}</dt><dd class="font-medium">{{ t(`cbg.admin.rule.${p.rule}`) }}</dd></div>
              </dl>
            </div>
            <div>
              <h3 class="mb-1 text-sm font-bold">{{ t('cbg.admin.counts') }}</h3>
              <dl class="space-y-0.5 text-xs">
                <div v-for="k in countKeys" :key="k" class="flex justify-between gap-2"><dt class="text-muted">{{ t(`cbg.admin.count.${k}`) }}</dt><dd class="tabular-nums">{{ countOf(preview, k) }}</dd></div>
              </dl>
            </div>
          </div>
          <p v-if="preview.source" class="text-xs text-muted">{{ preview.source.hiringPartyName ?? '—' }} · {{ t(`cbg.payerShort.${preview.source.payer}`) }} · {{ t(`cbg.source.status.${preview.source.permissionStatus}`) }}</p>

          <form v-if="dest && !preview.blockers.length" class="space-y-3 border-t border-line pt-4" novalidate @submit.prevent="propose">
            <CbField :label="t('cbg.admin.authorizationRef')" for="auth-ref" :hint="t('cbg.admin.authorizationHint')" :error="fErrors.authorizationRef"><input id="auth-ref" v-model="form.authorizationRef" class="input" maxlength="500"></CbField>
            <CbField :label="t('cbg.admin.expiresDays')" for="exp-days" :error="fErrors.expiresInDays"><input id="exp-days" v-model.number="form.expiresInDays" type="number" min="1" max="30" class="input w-28"></CbField>
            <label class="flex items-start gap-3 rounded-2xl border border-line p-3 text-sm" :class="fErrors.destinationIsHiringParty && 'border-danger'">
              <input v-model="form.destIsHiringParty" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cbg.admin.destIsHiringParty') }}</span>
            </label>
            <button type="submit" class="btn-primary" :disabled="busy || !form.authorizationRef.trim() || !form.destIsHiringParty">{{ t('cbg.admin.propose') }}<ArrowRight class="size-4" /></button>
          </form>
        </template>
      </section>
    </div>

    <!-- history -->
    <template v-else-if="tab === 'history'">
      <UiSkeletonList v-if="!history" :rows="4" />
      <p v-else-if="!history.transfers.length" class="text-sm text-muted">{{ t('cbg.admin.noTransfers') }}</p>
      <div v-else class="card overflow-x-auto">
        <table class="w-full text-sm">
          <tbody class="divide-y divide-line">
            <tr v-for="x in history.transfers" :key="x.id">
              <td class="p-3">
                <p class="font-semibold">{{ x.campaignTitle }}</p>
                <p class="text-xs text-muted">{{ x.sourceBrandName }} → {{ x.destinationBrandName }} · {{ when(x.createdAt) }}</p>
                <p v-if="x.authorizationRef" class="text-xs text-muted">{{ x.authorizationRef }}</p>
                <p v-if="x.dependencySnapshot?.executed" class="text-xs text-muted">{{ t('cbg.admin.executedInfo', { links: x.dependencySnapshot.executed.revokedReviewLinks, invites: x.dependencySnapshot.executed.movedInvitations }) }}</p>
                <p v-if="x.failureCode" class="text-xs text-danger">{{ t('cbg.admin.failed', { code: x.failureCode }) }}</p>
              </td>
              <td class="p-3"><CbBadge :tone="STATUS_TONE[x.status] ?? 'muted'" :label="t(`cbg.transfer.status.${x.status}`)" small /></td>
              <td class="p-3">
                <div class="flex justify-end gap-1">
                  <button v-if="x.status === 'ACCEPTED'" type="button" class="btn-primary btn-sm" :disabled="busy" @click="execute(x)"><Play class="size-4" />{{ t('cbg.admin.execute') }}</button>
                  <button v-if="x.status === 'PROPOSED' || x.status === 'ACCEPTED'" type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="cancel(x)"><Ban class="size-4" />{{ t('cbg.admin.cancel') }}</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <!-- claims -->
    <template v-else>
      <UiSkeletonList v-if="!history" :rows="3" />
      <p v-else-if="!history.claims.length" class="text-sm text-muted">{{ t('cbg.admin.noClaims') }}</p>
      <ul v-else class="card divide-y divide-line">
        <li v-for="c in history.claims" :key="c.grantId" class="flex flex-wrap items-center gap-2 p-3 text-sm">
          <div class="min-w-0 flex-1"><p class="font-mono text-xs">{{ c.campaignId }}</p><p class="text-xs text-muted">{{ t('cbg.admin.claimFrom', { brand: c.brandId }) }} · {{ when(c.requestedAt) }}</p></div>
          <button type="button" class="btn-secondary btn-sm" :disabled="busy" @click="useClaim(c)">{{ t('cbg.admin.useClaim') }}</button>
        </li>
      </ul>
    </template>
  </div>
</template>
