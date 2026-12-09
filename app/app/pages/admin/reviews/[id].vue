<script setup lang="ts">
import { Eye, Hand, ShieldAlert } from '@lucide/vue'
import type { CaseAction, ReviewDetail, SafeUser } from '~/types/admin'

// One case: safe subject summary, restricted evidence on explicit click, history, assignment lease
// and the decision (expected case version + the submission version shown here).
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const route = useRoute()
const admin = useAdmin()
const notify = useNotify()
const id = computed(() => String(route.params.id))
const q = useQuery(() => admin.call<ReviewDetail>(`reviews/${id.value}`), { watch: [id] })
const d = computed(() => q.data.value)
useSeoMeta({ title: () => d.value?.case.title || t('adm.reviews.title') })

const me = computed(() => String(admin.me.value?.userId ?? ''))
const mine = computed(() => d.value?.case.assignedStaffId === me.value)
const heldByOther = computed(() => Boolean(d.value?.case.assignedStaffId && !mine.value && d.value.case.assignedUntil && new Date(d.value.case.assignedUntil) > new Date()))

// ------------------------------------------------------------ subject rendering
const HIDDEN = new Set(['kind', 'reports'])
const rows = computed(() => Object.entries(d.value?.subject ?? {}).filter(([k, v]) => !HIDDEN.has(k) && v !== null && v !== undefined && v !== ''))
const isUser = (v: unknown): v is SafeUser => Boolean(v && typeof v === 'object' && 'id' in (v as object) && ('emailMasked' in (v as object) || 'username' in (v as object)))
function show(key: string, v: unknown): string {
  if (typeof v === 'boolean') return v ? t('adm.shell.yes') : t('adm.shell.no')
  if (key === 'amountSatang' && typeof v === 'number') return formatTHB(v, locale.value)
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  if (v && typeof v === 'object') return Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== null && x !== '').map(([k, x]) => `${k}: ${typeof x === 'object' ? JSON.stringify(x) : x}`).join(' · ')
  return String(v)
}
const label = (k: string) => { const key = `adm.case.field.${k}`; const s = t(key); return s === key ? k : s }
const safeHref = (v: unknown) => (typeof v === 'string' && /^https:\/\//.test(v) ? v : null)
const reports = computed(() => (d.value?.subject?.reports as { id: string; subject: string | null; description: string | null; createdAt: string }[] | undefined) ?? [])

// ------------------------------------------------------------ assignment
const busy = ref(false)
async function assign(release = false) {
  if (!d.value) return
  busy.value = true
  try {
    await admin.call(`reviews/${id.value}/assign`, { method: 'POST', body: { expectedVersion: d.value.case.version, release } })
    await q.refresh({ silent: true })
  } catch (e) { admin.explain(e); await q.refresh({ silent: true }) } finally { busy.value = false }
}

// ------------------------------------------------------------ decision
const action = ref<CaseAction | ''>('')
const reasonCode = ref('')
const publicReason = ref('')
const privateNote = ref('')
const REASONS = ['DOCS_OK', 'DOCS_MISMATCH', 'DOCS_UNREADABLE', 'NEEDS_MORE_INFO', 'POLICY_VIOLATION', 'MISLEADING', 'DUPLICATE', 'NO_ISSUE', 'OTHER']
const reasonOptions = computed(() => [{ value: '', label: t('adm.case.reasonPick') }, ...REASONS.map((r) => ({ value: r, label: t(`adm.case.reasons.${r}`) }))])
watch(() => d.value?.case.version, () => { action.value = ''; reasonCode.value = ''; publicReason.value = ''; privateNote.value = '' })
const needsPublic = computed(() => ['REJECT', 'REQUEST_CHANGES', 'RECORD_OUTCOME'].includes(action.value))
const canSubmit = computed(() => !!action.value && !!reasonCode.value && (!needsPublic.value || publicReason.value.trim().length >= 5))
const danger = (a: CaseAction) => ['REJECT', 'HIDE_LISTING'].includes(a)

async function decide() {
  if (!d.value || !action.value) return
  busy.value = true
  try {
    await admin.call(`reviews/${id.value}/decision`, {
      method: 'POST', command: true,
      body: { action: action.value, reasonCode: reasonCode.value, publicReason: publicReason.value.trim() || undefined, privateNote: privateNote.value.trim() || undefined, expectedVersion: d.value.case.version, sourceVersion: d.value.sourceVersion ?? undefined },
    })
    notify.success(t('adm.case.decided'))
    await q.refresh({ silent: true })
  } catch (e) {
    admin.explain(e)
    await q.refresh({ silent: true })
  } finally { busy.value = false }
}

// ------------------------------------------------------------ restricted evidence
const evidence = ref<Record<string, unknown> | null>(null)
const evidenceReason = ref('')
async function reveal() {
  busy.value = true
  try {
    const r = await admin.call<{ evidence: Record<string, unknown> }>(`reviews/${id.value}/evidence`, { method: 'POST', body: { reason: evidenceReason.value.trim() } })
    evidence.value = r.evidence
  } catch (e) { admin.explain(e) } finally { busy.value = false }
}
const when = (iso: string) => new Date(iso).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <div class="w-full">
    <NuxtLink v-anim="{ from: 'left' }" to="/admin/reviews" class="btn-ghost btn-sm mb-3">← {{ t('adm.case.back') }}</NuxtLink>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!d" :rows="4" />
    <div v-else class="grid w-full gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div class="grid min-w-0 gap-4">
        <section v-anim class="card w-full p-5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`adm.caseType.${d.case.caseType}`) }} · {{ t('adm.reviews.cycle', { n: d.case.reviewCycle }) }}</span>
            <span class="chip" :class="CASE_STATUS_META[d.case.status].chip"><span class="size-1.5 rounded-full" :class="CASE_STATUS_META[d.case.status].dot" />{{ t(`adm.caseStatus.${d.case.status}`) }}</span>
            <span class="text-xs font-semibold" :class="PRIORITY_META[d.case.priority]">{{ t(`adm.priority.${d.case.priority}`) }}</span>
          </div>
          <h1 class="mt-2 font-display text-2xl font-bold">{{ d.case.title || d.case.subjectId }}</h1>
          <p v-if="!d.available" class="mt-3 rounded-xl bg-sun/15 px-3 py-2 text-sm">{{ t('adm.case.unavailable') }}</p>
          <p v-else-if="!d.stillNeedsReview && ['OPEN', 'IN_REVIEW', 'NEEDS_INFORMATION'].includes(d.case.status)" class="mt-3 rounded-xl bg-sun/15 px-3 py-2 text-sm">{{ t('adm.case.notWaiting') }}</p>

          <h2 class="mt-5 text-sm font-semibold text-muted">{{ t('adm.case.subject') }}</h2>
          <dl class="mt-2 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[180px_minmax(0,1fr)]">
            <template v-for="[k, v] in rows" :key="k">
              <dt class="text-muted">{{ label(k) }}</dt>
              <dd class="min-w-0 break-words">
                <span v-if="isUser(v)" class="inline-flex items-center gap-2">
                  <UiAvatar :name="v.name || v.username" :url="v.avatarUrl" :size="24" />
                  <NuxtLink v-if="admin.can('platform.users.read')" :to="`/admin/users/${v.id}`" class="font-semibold hover:underline">{{ v.name || v.username }}</NuxtLink>
                  <span v-else class="font-semibold">{{ v.name || v.username }}</span>
                  <span class="text-muted">{{ v.emailMasked }}</span>
                </span>
                <a v-else-if="safeHref(v)" :href="safeHref(v)!" target="_blank" rel="noopener noreferrer nofollow" class="font-semibold text-brand-500 hover:underline">{{ v }}</a>
                <span v-else :class="k === 'challengeCode' ? 'font-mono font-bold' : ''" class="whitespace-pre-line">{{ show(k, v) }}</span>
              </dd>
            </template>
          </dl>
          <div v-if="reports.length" class="mt-5">
            <h2 class="text-sm font-semibold text-muted">{{ t('adm.case.reportList') }}</h2>
            <ul class="mt-2 grid gap-2">
              <li v-for="r in reports" :key="r.id" v-anim class="rounded-xl bg-surface-2 p-3 text-sm">
                <p class="font-semibold">{{ r.subject || '—' }}</p>
                <p class="whitespace-pre-line">{{ r.description }}</p>
                <p class="mt-1 text-xs text-muted">{{ when(r.createdAt) }}</p>
              </li>
            </ul>
          </div>
        </section>

        <section v-anim v-if="admin.can('platform.sensitive.read') && d.available" class="card w-full p-5">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ShieldAlert class="size-5 text-warning" />{{ t('adm.case.evidence') }}</h2>
          <p class="mt-1 text-sm text-muted">{{ t('adm.case.evidenceBody') }}</p>
          <dl v-if="evidence" class="mt-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[180px_minmax(0,1fr)]">
            <template v-for="(v, k) in evidence" :key="k"><dt class="text-muted">{{ label(String(k)) }}</dt><dd class="break-words font-mono">{{ v === null ? '—' : show(String(k), v) }}</dd></template>
            <p v-if="!Object.keys(evidence).length" class="text-muted">{{ t('adm.case.empty') }}</p>
          </dl>
          <form v-else class="mt-3 flex flex-col gap-2 sm:flex-row" @submit.prevent="reveal">
            <input v-model="evidenceReason" class="input flex-1" maxlength="500" :placeholder="t('adm.case.revealReason')" :aria-label="t('adm.case.revealReason')">
            <button type="submit" class="btn-secondary" :disabled="busy || evidenceReason.trim().length < 5"><Eye class="size-4" />{{ t('adm.case.reveal') }}</button>
          </form>
        </section>

        <section v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.case.history') }}</h2>
          <p v-if="!d.history.length" class="mt-2 text-sm text-muted">{{ t('adm.case.noHistory') }}</p>
          <ol v-else class="mt-3 grid gap-3">
            <li v-for="h in d.history" :key="h.id" v-anim="{ from: 'left' }" class="border-l-2 border-brand-300 pl-3 text-sm">
              <p class="font-semibold">{{ t(`adm.case.action.${h.action}`) }} · {{ t(`adm.case.reasons.${h.reasonCode}`) === `adm.case.reasons.${h.reasonCode}` ? h.reasonCode : t(`adm.case.reasons.${h.reasonCode}`) }}</p>
              <p class="text-xs text-muted">{{ t('adm.shell.userId', { id: h.actorUserId }) }} · {{ when(h.occurredAt) }}</p>
              <p v-if="h.publicReason" class="mt-1">“{{ h.publicReason }}”</p>
              <p v-if="h.privateNote" class="mt-1 rounded-lg bg-surface-2 px-2 py-1 text-xs"><span class="font-semibold">{{ t('adm.fb.internal') }}:</span> {{ h.privateNote }}</p>
            </li>
          </ol>
        </section>
      </div>

      <aside class="grid content-start gap-4">
        <section v-anim v-if="['OPEN', 'IN_REVIEW', 'NEEDS_INFORMATION', 'ESCALATED', 'PENDING_ACTION'].includes(d.case.status)" class="card w-full p-5">
          <p v-if="mine" class="text-sm font-semibold text-success">{{ t('adm.case.assignedYou') }}</p>
          <p v-else-if="heldByOther" class="text-sm font-semibold text-warning">{{ t('adm.case.assignedOther', { id: d.case.assignedStaffId ?? '' }) }}</p>
          <button v-if="!mine" type="button" class="btn-secondary mt-2 w-full" :disabled="busy || (heldByOther && admin.me.value?.roleKey !== 'SUPER_ADMIN')" @click="assign()"><Hand class="size-4" />{{ t('adm.case.take') }}</button>
          <button v-else type="button" class="btn-ghost btn-sm mt-2 w-full" :disabled="busy" @click="assign(true)">{{ t('adm.case.release') }}</button>
        </section>

        <form v-if="d.actions.length" v-anim class="card w-full p-5" @submit.prevent="decide">
          <h2 class="font-display text-lg font-bold">{{ t('adm.case.decision') }}</h2>
          <p v-if="d.case.caseType === 'PAYMENT_EXCEPTION'" class="mt-1 text-xs text-muted">{{ t('adm.case.billingHint') }} <NuxtLink to="/admin/billing" class="font-semibold text-brand-500 hover:underline">{{ t('adm.nav.billing') }} →</NuxtLink></p>
          <div class="mt-3 grid gap-2" role="radiogroup" :aria-label="t('adm.case.decision')">
            <button v-for="a in d.actions" :key="a" v-anim="{ from: 'left' }" type="button" role="radio" :aria-checked="action === a" class="rounded-xl border px-3 py-2 text-left text-sm font-semibold transition"
              :class="action === a ? (danger(a) ? 'border-danger bg-danger/10 text-danger' : 'border-brand-500 bg-brand-500/10 text-brand-600 dark:text-brand-300') : 'border-line hover:bg-surface-2'" @click="action = a">
              {{ t(`adm.case.action.${a}`) }}
            </button>
          </div>
          <template v-if="action">
            <label class="label mt-4" for="case-reason">{{ t('adm.case.reason') }}</label>
            <UiSelect id="case-reason" v-model="reasonCode" :options="reasonOptions" :aria-label="t('adm.case.reason')" />
            <label class="label mt-3" for="case-public">{{ t('adm.case.publicReason') }}<span v-if="!needsPublic" class="font-normal text-muted"> · {{ t('common.optional') }}</span></label>
            <textarea id="case-public" v-model="publicReason" class="input" rows="3" maxlength="1000" />
            <p class="mt-1 text-xs text-muted">{{ t('adm.case.publicReasonHint') }}</p>
            <label class="label mt-3" for="case-note">{{ t('adm.case.privateNote') }}<span class="font-normal text-muted"> · {{ t('common.optional') }}</span></label>
            <textarea id="case-note" v-model="privateNote" class="input" rows="2" maxlength="2000" />
            <p class="mt-1 text-xs text-muted">{{ t('adm.case.privateNoteHint') }}</p>
            <button type="submit" class="mt-4 w-full" :class="danger(action) ? 'btn-danger' : 'btn-primary'" :disabled="busy || !canSubmit">{{ t('adm.case.confirm') }}</button>
          </template>
        </form>
      </aside>
    </div>
  </div>
</template>
