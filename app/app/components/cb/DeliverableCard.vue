<script setup lang="ts">
import { CheckCircle2, ExternalLink, Link2, MessageSquareWarning, Send, ThumbsUp } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { Assignment, AssignmentDeliverable, AssignmentRole } from '~/types/campboard'

// One deliverable: versioned submissions, review against the agreed revision limit, manual-post evidence.
const props = defineProps<{ d: AssignmentDeliverable; role: AssignmentRole; canReview: boolean; disclosure: string; ready: boolean; closed: boolean }>()
const emit = defineEmits<{ changed: [Assignment] }>()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()
const busy = ref(false)
const errors = ref<Record<string, string>>({})
const mode = ref<null | 'submit' | 'revise' | 'post'>(null)
const url = ref('')
const notes = ref('')
const postedAt = ref<string | null>(todayISO())
const ack = ref(false)
function openMode(m: typeof mode.value) { mode.value = m; url.value = ''; notes.value = ''; ack.value = false; errors.value = {}; postedAt.value = todayISO() }

const canSubmit = computed(() => props.role === 'creator' && !props.closed && props.ready && (props.d.state === 'NOT_STARTED' || props.d.state === 'REVISION_REQUESTED') && (props.d.requiresDraft || !props.d.requiresPost))
const canPost = computed(() => props.role === 'creator' && !props.closed && props.ready && props.d.requiresPost && (props.d.state === 'APPROVED' || (!props.d.requiresDraft && props.d.state === 'NOT_STARTED')))
const reviewable = computed(() => props.role === 'hiring' && props.canReview && !props.closed && props.d.state === 'DRAFT_SUBMITTED')
const acceptable = computed(() => props.role === 'hiring' && props.canReview && !props.closed && (props.d.requiresPost ? props.d.state === 'POSTED' : props.d.state === 'APPROVED'))
const revisionsLeft = computed(() => props.d.revisionLimit - props.d.revisionsRequested)

async function call(fn: () => Promise<Assignment>, done: string) {
  busy.value = true
  errors.value = {}
  try { emit('changed', await fn()); notify.success(done); mode.value = null } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e) } finally { busy.value = false }
}
const submit = () => call(() => api.campboard.submitRevision(props.d.id, { url: url.value, notes: notes.value }), t('cb.assignment.submitted'))
const approve = () => call(() => api.campboard.review(props.d.id, 'approve', ''), t('cb.assignment.approved'))
const requestRevision = () => call(() => api.campboard.review(props.d.id, 'request_revision', notes.value), t('cb.assignment.revisionRequested'))
const post = () => call(() => api.campboard.submitEvidence(props.d.id, { url: url.value, publishedAt: postedAt.value ?? '', disclosureAcknowledged: ack.value }), t('cb.assignment.posted'))
const accept = () => call(() => api.campboard.acceptDelivery(props.d.id), t('cb.assignment.deliveryAccepted'))
const fieldErr = (k: string) => (errors.value[k] ? t(`cb.fieldErrors.${errors.value[k]}`) : null)
</script>

<template>
  <article class="rounded-2xl border p-4" :class="d.overdue ? 'border-danger/40 bg-danger/5' : 'border-line'">
    <header class="flex flex-wrap items-center gap-2">
      <CbPlatform :platform="d.platform" with-label />
      <span class="text-sm font-semibold">· {{ t(`cb.format.${d.format}`) }} · {{ t('cb.assignment.deliverable', { n: d.ordinal }) }}</span>
      <span class="ml-auto flex items-center gap-1.5">
        <span class="chip bg-surface-2 py-0.5 text-[0.625rem]" :class="d.overdue ? 'font-bold text-danger' : 'text-muted'">{{ d.overdue ? t('cb.common.overdue') : t('cb.common.due', { date: formatDate(d.dueDate, locale, { day: 'numeric', month: 'short' }) }) }}</span>
        <CbBadge :tone="DELIVERABLE_TONE[d.state]" :label="t(`cb.deliverableState.${d.state}`)" small />
      </span>
    </header>
    <p v-if="d.requiresDraft" class="mt-1 text-xs text-muted">{{ t('cb.assignment.revisionsLeft', { n: Math.max(0, revisionsLeft) }) }}</p>

    <!-- submissions, newest first -->
    <ol v-if="d.revisions.length" class="mt-3 space-y-2">
      <li v-for="r in [...d.revisions].reverse()" :key="r.revisionNumber" class="rounded-xl bg-surface-2 px-3 py-2 text-sm">
        <p class="flex flex-wrap items-center gap-2">
          <b>{{ t('cb.common.revision', { n: r.revisionNumber }) }}</b>
          <a :href="r.url" target="_blank" rel="noopener noreferrer nofollow" class="inline-flex min-w-0 items-center gap-1 truncate text-brand-600 hover:underline dark:text-brand-300"><Link2 class="size-3.5 shrink-0" /><span class="truncate">{{ r.url }}</span></a>
          <span class="ml-auto text-xs text-muted">{{ formatDateTime(r.submittedAt, locale) }}</span>
        </p>
        <p v-if="r.notes" class="mt-1 text-xs">{{ r.notes }}</p>
        <p v-if="r.review" class="mt-1.5 flex items-start gap-1.5 text-xs" :class="r.review.action === 'APPROVE' ? 'text-success' : 'text-pink'">
          <ThumbsUp v-if="r.review.action === 'APPROVE'" class="mt-0.5 size-3.5 shrink-0" /><MessageSquareWarning v-else class="mt-0.5 size-3.5 shrink-0" />
          <span><b>{{ r.review.reviewerName }}</b>: {{ r.review.notes || t('cb.assignment.approved') }}</span>
        </p>
      </li>
    </ol>

    <!-- publication evidence -->
    <div v-if="d.evidence" class="mt-3 rounded-xl border border-line px-3 py-2 text-sm">
      <p class="flex flex-wrap items-center gap-2"><b>{{ t('cb.assignment.evidence') }}</b>
        <a :href="d.evidence.url" target="_blank" rel="noopener noreferrer nofollow" class="inline-flex min-w-0 items-center gap-1 text-brand-600 hover:underline dark:text-brand-300"><ExternalLink class="size-3.5 shrink-0" /><span class="truncate">{{ d.evidence.url }}</span></a>
      </p>
      <p class="mt-1 text-xs text-muted">{{ formatDate(d.evidence.publishedAt, locale) }} · {{ t('cb.assignment.evidenceNote') }}</p>
    </div>
    <p v-if="d.state === 'ACCEPTED'" class="mt-3 flex items-center gap-1.5 text-sm font-semibold text-success"><CheckCircle2 class="size-4" />{{ t('cb.assignment.deliveryAccepted') }}</p>

    <!-- actions -->
    <div v-if="!mode" class="mt-3 flex flex-wrap gap-2">
      <button v-if="canSubmit" type="button" class="btn-primary btn-sm" @click="openMode('submit')"><Send class="size-4" />{{ d.state === 'REVISION_REQUESTED' ? t('cb.assignment.resubmit') : d.requiresPost ? t('cb.assignment.submitDraft') : t('cb.assignment.submitFinal') }}</button>
      <button v-if="canPost" type="button" class="btn-primary btn-sm" @click="openMode('post')"><Link2 class="size-4" />{{ t('cb.assignment.postIt') }}</button>
      <template v-if="reviewable">
        <button type="button" class="btn-primary btn-sm" :disabled="busy" @click="approve"><ThumbsUp class="size-4" />{{ t('cb.assignment.approve') }}</button>
        <button type="button" class="btn-secondary btn-sm" :disabled="busy || revisionsLeft <= 0" @click="openMode('revise')"><MessageSquareWarning class="size-4" />{{ t('cb.assignment.requestRevision') }}</button>
      </template>
      <button v-if="acceptable" type="button" class="btn-primary btn-sm" :disabled="busy" @click="accept"><CheckCircle2 class="size-4" />{{ t('cb.assignment.acceptDelivery') }}</button>
    </div>
    <p v-if="role === 'creator' && !ready && !closed && d.state !== 'ACCEPTED'" class="mt-3 text-xs text-muted">{{ t('cb.assignment.awaitProduct') }}</p>

    <!-- inline forms -->
    <form v-if="mode === 'submit'" class="mt-3 space-y-3 rounded-2xl bg-surface-2 p-3" novalidate @submit.prevent="submit">
      <CbField :label="t('cb.assignment.draftLink')" :for="`dl-url-${d.id}`" :hint="t('cb.common.linkHint')" :error="errors.url"><input :id="`dl-url-${d.id}`" v-model="url" type="url" class="input" placeholder="https://drive.google.com/…" :class="errors.url && 'input-error'"></CbField>
      <CbField :label="t('cb.common.notes')" :for="`dl-notes-${d.id}`" optional><textarea :id="`dl-notes-${d.id}`" v-model="notes" class="input" rows="2" maxlength="1000" /></CbField>
      <div class="flex justify-end gap-2"><button type="button" class="btn-ghost btn-sm" @click="mode = null">{{ t('common.cancel') }}</button><button class="btn-primary btn-sm" :disabled="busy || !url">{{ t('cb.common.submit') }}</button></div>
    </form>
    <form v-if="mode === 'revise'" class="mt-3 space-y-3 rounded-2xl bg-surface-2 p-3" novalidate @submit.prevent="requestRevision">
      <CbField :label="t('cb.assignment.revisionNotes')" :for="`dl-rev-${d.id}`" :error="errors.notes"><textarea :id="`dl-rev-${d.id}`" v-model="notes" class="input" rows="3" maxlength="1000" /></CbField>
      <div class="flex justify-end gap-2"><button type="button" class="btn-ghost btn-sm" @click="mode = null">{{ t('common.cancel') }}</button><button class="btn-primary btn-sm" :disabled="busy">{{ t('cb.assignment.requestRevision') }}</button></div>
    </form>
    <form v-if="mode === 'post'" class="mt-3 space-y-3 rounded-2xl bg-surface-2 p-3" novalidate @submit.prevent="post">
      <p class="text-xs text-muted">{{ t('cb.assignment.manualPost') }}</p>
      <CbField :label="t('cb.assignment.postUrl')" :for="`dl-post-${d.id}`" :error="errors.url"><input :id="`dl-post-${d.id}`" v-model="url" type="url" class="input" placeholder="https://www.tiktok.com/@…/video/…" :class="errors.url && 'input-error'"></CbField>
      <CbField :label="t('cb.assignment.postedAt')" :for="`dl-date-${d.id}`" :error="errors.publishedAt"><UiDatePicker :id="`dl-date-${d.id}`" v-model="postedAt" :max="todayISO()" :clearable="false" /></CbField>
      <label class="flex items-start gap-2 text-sm"><input v-model="ack" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cb.assignment.disclosureAck', { text: disclosure }) }}</span></label>
      <p v-if="fieldErr('disclosure')" class="field-error">{{ fieldErr('disclosure') }}</p>
      <div class="flex justify-end gap-2"><button type="button" class="btn-ghost btn-sm" @click="mode = null">{{ t('common.cancel') }}</button><button class="btn-primary btn-sm" :disabled="busy || !url || !ack">{{ t('cb.common.submit') }}</button></div>
    </form>
  </article>
</template>
