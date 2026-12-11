<script setup lang="ts">
import { AlertTriangle, ArrowRightLeft, BadgeCheck, CheckCircle2, CircleDollarSign, FileText, Flag, Gift, MessageCircle, MessagesSquare, Package, PartyPopper, Send, ShieldCheck, Truck, XCircle } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { AmendmentKind, Assignment, AssignmentEvent, DisputeReason } from '~/types/campboard'

// The shared workroom (spec §6–8): only the assigned creator and authorized members of the hiring brand.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const id = computed(() => String(route.params.id))
const api = useApi()
const notify = useNotify()
useHideTabBar()

const q = useQuery(() => api.campboard.assignment(id.value), { watch: [id] })
const a = computed(() => q.data.value)
useSeoMeta({ title: () => a.value?.campaignTitle ?? t('cb.assignment.title') })
function set(next: Assignment) { q.data.value = next }

const isCreator = computed(() => a.value?.role === 'creator')
const closed = computed(() => !!a.value && (!!a.value.completedAt || !!a.value.cancelledAt))
const ready = computed(() => !!a.value && (a.value.shipping.state === 'NOT_REQUIRED' || a.value.shipping.state === 'RECEIVED'))
const totals = computed(() => (a.value ? paymentTotals(a.value.payments) : { confirmed: 0, pending: 0, disputed: 0 }))
const headroom = computed(() => (a.value ? paymentHeadroom(a.value.netDueSatang, a.value.payments) : 0))
const openDispute = computed(() => a.value?.disputes.find((x) => x.status === 'OPEN' || x.status === 'UNDER_REVIEW') ?? null)
const openAmendment = computed(() => a.value?.amendments.find((x) => x.status === 'PROPOSED') ?? null)

// What should *I* do next? (computed label, never a stored state)
const next = computed<{ key: string; mine: boolean }>(() => {
  const x = a.value
  if (!x || closed.value && !headroom.value && !x.payments.some((p) => p.status === 'SUBMITTED')) return { key: 'WAIT', mine: false }
  const ds = x.deliverables
  if (isCreator.value) {
    if (x.shipping.state === 'AWAITING_ADDRESS') return { key: 'AWAITING_ADDRESS', mine: true }
    if (x.shipping.state === 'SHIPPED') return { key: 'SHIPPED', mine: true }
    if (x.payments.some((p) => p.status === 'SUBMITTED')) return { key: 'CONFIRM_PAYMENT', mine: true }
    if (ready.value && ds.some((d) => (d.state === 'NOT_STARTED' || d.state === 'REVISION_REQUESTED') && (d.requiresDraft || !d.requiresPost))) return { key: 'SUBMIT', mine: true }
    if (ready.value && ds.some((d) => d.requiresPost && (d.state === 'APPROVED' || (!d.requiresDraft && d.state === 'NOT_STARTED')))) return { key: 'POST', mine: true }
    return { key: 'WAIT', mine: false }
  }
  if (x.shipping.state === 'ADDRESS_SHARED') return { key: 'ADDRESS_SHARED', mine: true }
  if (ds.some((d) => d.state === 'DRAFT_SUBMITTED')) return { key: 'REVIEW', mine: true }
  if (ds.some((d) => (d.requiresPost && d.state === 'POSTED') || (!d.requiresPost && d.state === 'APPROVED'))) return { key: 'ACCEPT', mine: true }
  // A reported transfer waits for the creator's confirmation before asking for more.
  if ((x.deliveryAcceptedAt || x.cancelledAt) && headroom.value > 0 && !x.payments.some((p) => p.status === 'SUBMITTED')) return { key: 'PAY', mine: true }
  return { key: 'WAIT', mine: false }
})

// Phones: the pending shipping step comes before the work; one sticky button jumps to my next step.
const shipFirst = computed(() => !!a.value && ['AWAITING_ADDRESS', 'ADDRESS_SHARED', 'SHIPPED'].includes(a.value.shipping.state))
const NEXT_ANCHOR: Record<string, string> = { AWAITING_ADDRESS: 'wr-shipping', SHIPPED: 'wr-shipping', ADDRESS_SHARED: 'wr-shipping', SUBMIT: 'wr-deliverables', POST: 'wr-deliverables', REVIEW: 'wr-deliverables', ACCEPT: 'wr-deliverables', CONFIRM_PAYMENT: 'wr-payments', PAY: 'wr-payments' }
const scrollTo = (anchor: string) => document.getElementById(anchor)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
function goNext() {
  if (next.value.key === 'PAY' && a.value?.caps.payment && !payOpen.value) openPay()
  const anchor = NEXT_ANCHOR[next.value.key]
  if (anchor) nextTick(() => scrollTo(anchor))
}

const busy = ref(false)
const errors = ref<Record<string, string>>({})
async function call(fn: () => Promise<Assignment>, done: string, after?: () => void) {
  busy.value = true
  errors.value = {}
  try { set(await fn()); notify.success(done); after?.() } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e); q.refresh({ silent: true }) } finally { busy.value = false }
}

// ---- shipping ----
const address = ref('')
const carrier = ref('')
const tracking = ref('')
const shareAddress = () => call(() => api.campboard.shipping(id.value, 'share_address', { address: address.value }), t('cb.assignment.addressShared'))
const ship = () => call(() => api.campboard.shipping(id.value, 'ship', { carrier: carrier.value, tracking: tracking.value }), t('cb.assignment.shipped'))
const receive = () => call(() => api.campboard.shipping(id.value, 'receive'), t('cb.assignment.received'))

// ---- payments ----
const payOpen = ref(false)
const payAmount = ref<number | null>(null)
const payDate = ref<string | null>(todayISO())
const payRef = ref('')
const payNote = ref('')
let payKey = ''
function openPay() { payOpen.value = true; payAmount.value = headroom.value; payDate.value = todayISO(); payRef.value = ''; payNote.value = ''; payKey = uid('pay_'); errors.value = {} }
const reportPayment = () => call(() => api.campboard.reportPayment(id.value, { amountSatang: payAmount.value ?? 0, transferDate: payDate.value ?? '', maskedReference: payRef.value, note: payNote.value, idempotencyKey: payKey }), t('cb.assignment.paymentReported'), () => { payOpen.value = false })
async function confirmPayment(pid: string, amount: number) {
  if (!(await notify.confirm({ title: t('cb.assignment.confirmPayment'), message: t('cb.assignment.confirmPaymentBody', { amount: formatTHB(amount, locale.value) }), confirmLabel: t('cb.assignment.confirmPayment') }))) return
  call(() => api.campboard.paymentAction(pid, 'confirm', ''), t('cb.assignment.paymentConfirmed'))
}
const disputingPayment = ref<string | null>(null)
const paymentDisputeNote = ref('')
const disputePayment = () => disputingPayment.value && call(() => api.campboard.paymentAction(disputingPayment.value!, 'dispute', paymentDisputeNote.value), t('cb.assignment.paymentDisputed'), () => { disputingPayment.value = null; paymentDisputeNote.value = '' })

// ---- amendments & disputes ----
const changeOpen = ref(false)
const changeKind = ref<AmendmentKind>('DEADLINE')
const changeReason = ref('')
const changeDate = ref<string | null>(null)
const changeGross = ref<number | null>(null)
const changeSettlement = ref<number | null>(0)
function openChange() { changeOpen.value = true; changeKind.value = 'DEADLINE'; changeReason.value = ''; changeDate.value = a.value?.terms.dates.publishDueDate ?? null; changeGross.value = a.value?.grossSatang ?? null; changeSettlement.value = totals.value.confirmed; errors.value = {} }
const proposeChange = () => call(() => api.campboard.proposeAmendment(id.value, { kind: changeKind.value, reason: changeReason.value, publishDueDate: changeDate.value ?? undefined, grossSatang: changeGross.value ?? undefined, settlementSatang: changeSettlement.value ?? undefined }), t('cb.assignment.changeProposed'), () => { changeOpen.value = false })
const answerChange = (amId: string, action: 'accept' | 'decline' | 'withdraw') => call(() => api.campboard.amendmentAction(amId, action), t('cb.assignment.changeAnswered'))
const kindOpts = computed(() => (['DEADLINE', 'COMPENSATION', 'CANCELLATION'] as const).map((k) => ({ value: k, label: t(`cb.amendmentKind.${k}`) })))

const disputeOpen = ref(false)
const disputeReason = ref<DisputeReason>('NONPAYMENT')
const disputeDetails = ref('')
const reasonOpts = computed(() => (['NONPAYMENT', 'NON_DELIVERY', 'UNAUTHORIZED_CHANGE', 'SAFETY', 'OTHER'] as const).map((k) => ({ value: k, label: t(`cb.disputeReason.${k}`) })))
const openDisputeCase = () => call(() => api.campboard.openDispute(id.value, { reason: disputeReason.value, details: disputeDetails.value }), t('cb.assignment.disputeOpened'), () => { disputeOpen.value = false; disputeDetails.value = '' })

// ---- timeline ----
const comment = ref('')
const sendComment = () => call(() => api.campboard.comment(id.value, comment.value), t('cb.assignment.commentSend'), () => { comment.value = '' })
function eventText(e: AssignmentEvent) {
  const p: Record<string, string | number> = { ...(e.params ?? {}) }
  if (typeof p.amount === 'number') p.amount = formatTHB(p.amount, locale.value)
  if (typeof p.kind === 'string') p.kind = t(`cb.amendmentKind.${p.kind}`)
  if (typeof p.reason === 'string') p.reason = t(`cb.disputeReason.${p.reason}`)
  return t(`cb.events.${e.type}`, p)
}
const fieldErr = (k: string) => (errors.value[k] ? t(`cb.fieldErrors.${errors.value[k]}`) : null)

// ---- workroom chat (04-realtime-chat.md): the room opens with the assignment; ensure covers older ones.
const chat = useChat()
const chatId = ref<string | null>(null)
const chatUnread = ref(0)
const chatOpen = computed({
  get: () => route.query.chat === '1' && Boolean(chatId.value),
  set: (v: boolean) => { navigateTo({ query: { ...route.query, chat: v ? '1' : undefined } }, { replace: true }) },
})
async function loadChat() {
  if (!chat.enabled.value) return
  try {
    const c = await chat.ensure(id.value)
    chatId.value = c.id
    chatUnread.value = c.unread
  } catch { chatId.value = null }
}
watch(id, loadChat)
onMounted(loadChat)
// Unread changes (new message here or read in another tab) refresh the badge.
watch([chat.version, chat.unread], () => { if (chatId.value && !chatOpen.value) loadChat() })
watch(chatOpen, (open) => { if (!open) loadChat() })
const termsOpen = ref(false)
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!a" :rows="4" />
    <template v-else>
      <UiPageHeader :title="a.campaignTitle" :subtitle="isCreator ? a.brandName : a.creatorName">
        <template #eyebrow>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <span class="eyebrow">{{ t('cb.assignment.title') }}</span>
            <CbBadge :tone="WORK_TONE[a.workState]" :label="t(`cb.workState.${a.workState}`)" />
            <CbBadge :tone="PAYMENT_TONE[a.paymentState]" :label="t(`cb.paymentState.${a.paymentState}`)" />
            <CbBadge v-if="a.overdue" tone="danger" :label="t('cb.common.overdue')" />
          </div>
        </template>
        <button v-if="chatId" type="button" class="btn-primary relative max-lg:hidden" @click="chatOpen = true">
          <MessagesSquare class="size-4" />{{ t('ch.workroomChat') }}
          <span v-if="chatUnread" class="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-pink px-1.5 text-[0.6875rem] font-bold text-white ring-2 ring-bg" :aria-label="t('ch.unreadN', { n: chatUnread })">{{ badgeText(chatUnread) }}</span>
        </button>
        <NuxtLink v-if="!isCreator" :to="`/app/campaigns/${a.campaignId}`" class="btn-secondary"><FileText class="size-4" />{{ t('cb.campaign.tabs.overview') }}</NuxtLink>
      </UiPageHeader>

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="flex min-w-0 flex-col gap-4">
          <!-- status banners -->
          <section v-if="a.completedAt" v-anim class="card card-pad flex items-center gap-3 border-success/40 bg-success/5">
            <PartyPopper class="size-6 text-success" /><div><p class="font-bold">{{ t('cb.assignment.completed') }}</p><p class="text-sm text-muted">{{ t('cb.assignment.completedBody') }}</p></div>
          </section>
          <section v-else-if="a.cancelledAt" v-anim class="card card-pad flex items-center gap-3"><XCircle class="size-6 text-muted" /><p class="font-semibold">{{ t('cb.assignment.cancelled') }}</p></section>
          <section v-else v-anim class="card card-pad flex flex-col gap-3 sm:flex-row sm:items-center" :class="next.mine && 'border-brand-300 bg-brand-500/5'">
            <div class="flex-1">
              <p class="text-xs font-bold uppercase tracking-wider text-muted">{{ next.mine ? t('cb.assignment.nextAction') : t('cb.assignment.waitingOther') }}</p>
              <p class="mt-0.5 font-display text-lg font-bold">{{ t(`cb.assignment.next.${a.role}.${next.key}`) }}</p>
            </div>
            <div class="sm:w-72"><CbDemoPanel v-if="!next.mine || openAmendment || openDispute" :target="{ kind: 'assignment', id: a.id }" @done="q.refresh({ silent: true })" /></div>
          </section>
          <p v-if="openDispute" class="flex items-start gap-2 rounded-2xl bg-danger/10 px-4 py-3 text-sm"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-danger" />{{ t('cb.assignment.disputeNote') }}</p>

          <!-- shipping -->
          <section v-if="a.shipping.state !== 'NOT_REQUIRED'" id="wr-shipping" v-anim class="card card-pad scroll-mt-24 space-y-3" :class="shipFirst ? 'order-1' : 'order-4'">
            <div class="flex items-center justify-between gap-2">
              <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Package class="size-5 text-sun" />{{ t('cb.assignment.shipping') }}</h2>
              <CbBadge :tone="a.shipping.state === 'RECEIVED' ? 'success' : 'sun'" :label="t(`cb.shippingState.${a.shipping.state}`)" />
            </div>
            <p v-if="a.shipping.carrier" class="flex items-center gap-2 text-sm"><Truck class="size-4 text-muted" />{{ a.shipping.carrier }} · {{ a.shipping.tracking || '—' }}</p>
            <p v-if="a.shipping.address" class="whitespace-pre-line rounded-xl bg-surface-2 px-3 py-2 text-sm">{{ a.shipping.address }}</p>
            <template v-if="!closed">
              <form v-if="isCreator && (a.shipping.state === 'AWAITING_ADDRESS')" class="space-y-2" novalidate @submit.prevent="shareAddress">
                <CbField :label="t('cb.assignment.address')" for="sh-addr" :hint="t('cb.assignment.addressPrivate')" :error="errors.address"><textarea id="sh-addr" v-model="address" class="input" rows="3" maxlength="500" autocomplete="street-address" /></CbField>
                <button class="btn-primary btn-sm" :disabled="busy">{{ t('cb.assignment.shareAddress') }}</button>
              </form>
              <button v-if="isCreator && a.shipping.state === 'SHIPPED'" type="button" class="btn-primary btn-sm" :disabled="busy" @click="receive"><CheckCircle2 class="size-4" />{{ t('cb.assignment.receive') }}</button>
              <form v-if="!isCreator && a.caps.review && a.shipping.state === 'ADDRESS_SHARED'" class="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" novalidate @submit.prevent="ship">
                <CbField :label="t('cb.assignment.carrier')" for="sh-car"><input id="sh-car" v-model="carrier" class="input" maxlength="60"></CbField>
                <CbField :label="t('cb.assignment.tracking')" for="sh-trk"><input id="sh-trk" v-model="tracking" class="input" maxlength="80"></CbField>
                <button class="btn-primary" :disabled="busy"><Truck class="size-4" />{{ t('cb.assignment.ship') }}</button>
              </form>
            </template>
          </section>

          <!-- deliverables -->
          <section id="wr-deliverables" v-anim class="card card-pad order-2 scroll-mt-24 space-y-3">
            <h2 class="font-display text-lg font-bold">{{ t('cb.assignment.deliverables') }} <span class="text-sm font-medium text-muted">{{ t('cb.campaign.deliveryLine', { done: a.deliverablesDone, total: a.deliverablesTotal }) }}</span></h2>
            <CbDeliverableCard v-for="d in a.deliverables" :key="d.id" :d="d" :role="a.role" :can-review="a.caps.review" :disclosure="a.terms.disclosure" :ready="ready" :closed="closed" @changed="set" />
          </section>

          <!-- terms, compact (phones/tablets; the aside shows them from xl) -->
          <section v-anim class="card card-pad order-3 space-y-3 xl:hidden">
            <div class="flex items-center gap-3">
              <UiAvatar v-if="!isCreator" :name="a.creatorName" :url="a.creatorAvatarUrl" :size="36" />
              <UiBrandDot v-else :name="a.brandName" :color="a.brandColor" :logo="a.brandLogoUrl" :size="36" />
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ isCreator ? a.brandName : a.creatorName }}</p>
                <p class="text-xs text-muted">{{ t('cb.listing.publishDue') }}: <b class="text-fg">{{ formatDate(a.terms.dates.publishDueDate, locale) }}</b></p>
              </div>
              <div class="text-right">
                <p class="text-xs text-muted">{{ t('cb.assignment.net') }}</p>
                <p class="font-display text-lg font-bold tabular-nums">{{ formatTHB(a.netDueSatang, locale) }}</p>
              </div>
            </div>
            <p v-if="a.giftValueSatang" class="flex items-center gap-1.5 text-xs text-muted"><Gift class="size-3.5 shrink-0 text-pink" />{{ a.terms.giftDescription }} · {{ t('cb.common.giftValue', { amount: formatTHB(a.giftValueSatang, locale) }) }}</p>
            <button type="button" class="btn-secondary btn-sm w-full" @click="termsOpen = true"><FileText class="size-4" />{{ t('cb.assignment.termsBrief', { n: a.terms.revisionNumber }) }}</button>
          </section>

          <!-- payments -->
          <section id="wr-payments" v-anim class="card card-pad order-5 scroll-mt-24 space-y-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><CircleDollarSign class="size-5 text-success" />{{ t('cb.assignment.payments') }}</h2>
            <p class="text-xs text-muted">{{ t('cb.assignment.directPayment') }}</p>
            <p v-if="!a.netDueSatang && !a.cancelledAt" class="rounded-xl bg-surface-2 px-3 py-2 text-sm">{{ t('cb.assignment.giftOnly') }}</p>
            <template v-else>
              <dl class="grid grid-cols-2 gap-3 rounded-2xl bg-surface-2 p-3 text-sm sm:grid-cols-4">
                <div><dt class="text-muted">{{ t('cb.assignment.net') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(a.netDueSatang, locale) }}</dd></div>
                <div><dt class="text-muted">{{ t('cb.assignment.paid') }}</dt><dd class="font-display text-lg font-bold tabular-nums text-success">{{ formatTHB(totals.confirmed, locale) }}</dd></div>
                <div><dt class="text-muted">{{ t('cb.assignment.pending') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(totals.pending, locale) }}</dd></div>
                <div><dt class="text-muted">{{ t('cb.assignment.remaining') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(Math.max(0, a.netDueSatang - totals.confirmed), locale) }}</dd></div>
              </dl>
              <p v-if="a.paymentDueDate && !a.completedAt" class="text-sm" :class="a.paymentDueDate < todayISO() && 'font-semibold text-danger'">{{ t('cb.assignment.paymentDue', { date: formatDate(a.paymentDueDate, locale) }) }}</p>
              <ul v-if="a.payments.length" class="divide-y divide-line rounded-2xl border border-line">
                <li v-for="p in a.payments" :key="p.id" class="flex flex-col gap-2 px-3 py-3 text-sm sm:flex-row sm:items-center">
                  <div class="min-w-0 flex-1">
                    <p class="font-semibold tabular-nums">{{ formatTHB(p.amountSatang, locale) }} <span class="font-normal text-muted">· {{ formatDate(p.transferDate, locale) }}<template v-if="p.maskedReference"> · {{ p.maskedReference }}</template></span></p>
                    <p class="text-xs text-muted">{{ p.submittedByName }}<template v-if="p.note"> · {{ p.note }}</template><template v-if="p.responseNote"> · “{{ p.responseNote }}”</template></p>
                  </div>
                  <CbBadge small :tone="p.status === 'CONFIRMED' ? 'success' : p.status === 'DISPUTED' ? 'danger' : 'sky'" :label="t(`cb.paymentRecord.${p.status}`)" />
                  <div v-if="isCreator && p.status === 'SUBMITTED'" class="flex gap-2">
                    <button type="button" class="btn-primary btn-sm" :disabled="busy" @click="confirmPayment(p.id, p.amountSatang)">{{ t('cb.assignment.confirmPayment') }}</button>
                    <button type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="disputingPayment = p.id">{{ t('cb.assignment.disputePayment') }}</button>
                  </div>
                </li>
              </ul>
              <p v-else class="text-sm text-muted">{{ t('cb.assignment.noPayments') }}</p>
              <form v-if="disputingPayment" class="space-y-2 rounded-2xl bg-danger/5 p-3" novalidate @submit.prevent="disputePayment">
                <CbField :label="t('cb.assignment.disputePaymentNote')" for="pd-note" :error="errors.note"><textarea id="pd-note" v-model="paymentDisputeNote" class="input" rows="2" maxlength="300" /></CbField>
                <div class="flex justify-end gap-2"><button type="button" class="btn-ghost btn-sm" @click="disputingPayment = null">{{ t('common.cancel') }}</button><button class="btn-danger btn-sm" :disabled="busy">{{ t('cb.assignment.disputePayment') }}</button></div>
              </form>
              <template v-if="!isCreator && a.caps.payment && headroom > 0 && !a.completedAt">
                <button v-if="!payOpen" type="button" class="btn-primary btn-sm" @click="openPay"><Send class="size-4" />{{ t('cb.assignment.reportPayment') }}</button>
                <form v-else class="grid gap-3 rounded-2xl bg-surface-2 p-3 sm:grid-cols-2" novalidate @submit.prevent="reportPayment">
                  <CbField :label="t('cb.common.amount')" for="pay-amt" :error="errors.amount"><CbMoneyInput id="pay-amt" v-model="payAmount" :invalid="!!errors.amount" /></CbField>
                  <CbField :label="t('cb.assignment.transferDate')" for="pay-date" :error="errors.transferDate"><UiDatePicker id="pay-date" v-model="payDate" :max="todayISO()" :clearable="false" /></CbField>
                  <CbField :label="t('cb.assignment.maskedRef')" for="pay-ref" :hint="t('cb.assignment.maskedRefHint')" :error="errors.reference" optional><input id="pay-ref" v-model="payRef" class="input" maxlength="24" placeholder="xxx-x-x1234"></CbField>
                  <CbField :label="t('cb.common.notes')" for="pay-note" optional><input id="pay-note" v-model="payNote" class="input" maxlength="300"></CbField>
                  <div class="flex justify-end gap-2 sm:col-span-2"><button type="button" class="btn-ghost btn-sm" @click="payOpen = false">{{ t('common.cancel') }}</button><button class="btn-primary btn-sm" :disabled="busy">{{ t('cb.assignment.reportPayment') }}</button></div>
                </form>
              </template>
            </template>
          </section>

          <!-- change requests & disputes -->
          <section v-anim class="card card-pad order-6 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ArrowRightLeft class="size-5 text-brand-500" />{{ t('cb.assignment.changes') }}</h2>
              <div v-if="!closed && (isCreator || a.caps.review)" class="flex gap-2">
                <button v-if="!openAmendment && !changeOpen" type="button" class="btn-secondary btn-sm" @click="openChange">{{ t('cb.assignment.proposeChange') }}</button>
                <button v-if="!openDispute && !disputeOpen" type="button" class="btn-ghost btn-sm text-danger" @click="disputeOpen = true"><Flag class="size-4" />{{ t('cb.assignment.openDispute') }}</button>
              </div>
            </div>
            <p v-if="openAmendment" class="text-xs text-muted">{{ t('cb.assignment.frozen') }}</p>
            <ul v-if="a.amendments.length" class="space-y-2">
              <li v-for="m in [...a.amendments].reverse()" :key="m.id" class="rounded-2xl border border-line px-3 py-2.5 text-sm">
                <div class="flex flex-wrap items-center gap-2">
                  <b>{{ t(`cb.amendmentKind.${m.kind}`) }}</b>
                  <CbBadge small :tone="m.status === 'ACCEPTED' ? 'success' : m.status === 'PROPOSED' ? 'sun' : 'muted'" :label="t(`cb.amendmentStatus.${m.status}`)" />
                  <span class="ml-auto text-xs text-muted">{{ t(`cb.view.${m.proposedBy}`) }} · {{ formatDateTime(m.createdAt, locale) }}</span>
                </div>
                <p class="mt-1 tabular-nums">
                  <template v-if="m.kind === 'DEADLINE'">{{ formatDate(m.from.publishDueDate, locale) }} → <b>{{ formatDate(m.to.publishDueDate, locale) }}</b></template>
                  <template v-else-if="m.kind === 'COMPENSATION'">{{ formatTHB(m.from.grossSatang ?? 0, locale) }} → <b>{{ formatTHB(m.to.grossSatang ?? 0, locale) }}</b></template>
                  <template v-else>{{ t('cb.assignment.settlement') }}: <b>{{ formatTHB(m.to.settlementSatang ?? 0, locale) }}</b></template>
                </p>
                <p class="text-xs text-muted">{{ m.reason }}</p>
                <div v-if="m.status === 'PROPOSED'" class="mt-2 flex gap-2">
                  <template v-if="m.proposedBy !== a.role && (isCreator || a.caps.review)">
                    <button type="button" class="btn-primary btn-sm" :disabled="busy" @click="answerChange(m.id, 'accept')">{{ t('cb.assignment.acceptChange') }}</button>
                    <button type="button" class="btn-secondary btn-sm" :disabled="busy" @click="answerChange(m.id, 'decline')">{{ t('cb.assignment.declineChange') }}</button>
                  </template>
                  <button v-else-if="m.proposedBy === a.role" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="answerChange(m.id, 'withdraw')">{{ t('cb.assignment.withdrawChange') }}</button>
                </div>
              </li>
            </ul>
            <form v-if="changeOpen" class="grid gap-3 rounded-2xl bg-surface-2 p-3 sm:grid-cols-2" novalidate @submit.prevent="proposeChange">
              <CbField :label="t('cb.assignment.changeKind')" for="ch-kind"><UiSelect id="ch-kind" v-model="changeKind" :options="kindOpts" /></CbField>
              <CbField v-if="changeKind === 'DEADLINE'" :label="t('cb.assignment.newDate')" for="ch-date" :error="errors.publishDueDate"><UiDatePicker id="ch-date" v-model="changeDate" :min="todayISO()" :clearable="false" /></CbField>
              <CbField v-if="changeKind === 'COMPENSATION'" :label="t('cb.assignment.newGross')" for="ch-gross" :error="errors.grossSatang"><CbMoneyInput id="ch-gross" v-model="changeGross" /></CbField>
              <CbField v-if="changeKind === 'CANCELLATION'" :label="t('cb.assignment.settlement')" for="ch-set" :hint="t('cb.assignment.settlementHint')" :error="errors.settlementSatang"><CbMoneyInput id="ch-set" v-model="changeSettlement" /></CbField>
              <CbField class="sm:col-span-2" :label="t('cb.common.reason')" for="ch-reason" :error="errors.reason"><textarea id="ch-reason" v-model="changeReason" class="input" rows="2" maxlength="500" /></CbField>
              <div class="flex justify-end gap-2 sm:col-span-2"><button type="button" class="btn-ghost btn-sm" @click="changeOpen = false">{{ t('common.cancel') }}</button><button class="btn-primary btn-sm" :disabled="busy">{{ t('cb.common.send') }}</button></div>
            </form>

            <ul v-if="a.disputes.length" class="space-y-2">
              <li v-for="x in a.disputes" :key="x.id" class="rounded-2xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-sm">
                <p class="flex flex-wrap items-center gap-2"><Flag class="size-4 text-danger" /><b>{{ t(`cb.disputeReason.${x.reason}`) }}</b><CbBadge small :tone="x.status === 'RESOLVED' || x.status === 'CLOSED' ? 'success' : 'danger'" :label="t(`cb.disputeStatus.${x.status}`)" /><span class="ml-auto text-xs text-muted">{{ formatDateTime(x.createdAt, locale) }}</span></p>
                <p class="mt-1 text-xs">{{ x.details }}</p>
                <p v-if="x.outcome" class="mt-1 text-xs text-success">{{ x.outcome }}</p>
              </li>
            </ul>
            <form v-if="disputeOpen" class="grid gap-3 rounded-2xl bg-danger/5 p-3" novalidate @submit.prevent="openDisputeCase">
              <p class="text-xs text-muted">{{ t('cb.assignment.disputeNote') }}</p>
              <CbField :label="t('cb.common.reason')" for="dp-reason"><UiSelect id="dp-reason" v-model="disputeReason" :options="reasonOpts" /></CbField>
              <CbField :label="t('cb.assignment.disputeDetails')" for="dp-details" :error="errors.details"><textarea id="dp-details" v-model="disputeDetails" class="input" rows="3" maxlength="2000" /></CbField>
              <div class="flex justify-end gap-2"><button type="button" class="btn-ghost btn-sm" @click="disputeOpen = false">{{ t('common.cancel') }}</button><button class="btn-danger btn-sm" :disabled="busy">{{ t('cb.assignment.openDispute') }}</button></div>
            </form>
          </section>

          <!-- timeline -->
          <section v-anim class="card card-pad order-7 space-y-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><MessageCircle class="size-5 text-sky" />{{ t('cb.assignment.timeline') }}</h2>
            <form class="flex flex-col gap-2 sm:flex-row" novalidate @submit.prevent="sendComment">
              <label class="sr-only" for="cm-text">{{ t('cb.assignment.comment') }}</label>
              <input id="cm-text" v-model="comment" class="input flex-1" maxlength="1000" :placeholder="t('cb.assignment.comment')">
              <button class="btn-secondary" :disabled="busy || !comment.trim()"><Send class="size-4" />{{ t('cb.assignment.commentSend') }}</button>
            </form>
            <p class="text-xs text-muted">{{ t('cb.assignment.commentHint') }}</p>
            <ol class="relative space-y-3 before:absolute before:bottom-2 before:left-[0.9375rem] before:top-2 before:w-px before:bg-line">
              <li v-for="e in a.events" :key="e.id" class="relative flex gap-3 text-sm">
                <!-- Who acted: their current photo (brand-side actions show the team member). -->
                <span v-if="e.actor === 'system'" class="relative z-[1] grid size-8 shrink-0 place-items-center rounded-full bg-success/15 text-success ring-4 ring-surface"><CheckCircle2 class="size-4" /></span>
                <UiAvatar v-else :name="e.actorPersonName || e.actorName" :url="e.actorAvatarUrl" :size="32" class="relative z-[1] shrink-0 rounded-full ring-4 ring-surface" />
                <div class="min-w-0 flex-1">
                  <p><b>{{ e.actorPersonName || e.actorName }}</b><span v-if="e.actorPersonName" class="text-muted"> · {{ e.actorName }}</span> · <span :class="e.type === 'comment' ? 'text-muted' : ''">{{ eventText(e) }}</span></p>
                  <p v-if="e.comment" class="mt-1 whitespace-pre-line rounded-xl bg-surface-2 px-3 py-2">{{ e.comment }}</p>
                  <p class="text-xs text-muted">{{ formatDateTime(e.at, locale) }}</p>
                </div>
              </li>
            </ol>
          </section>
        </div>

        <!-- terms aside -->
        <aside class="space-y-4 max-xl:hidden xl:sticky xl:top-24">
          <section v-anim class="card card-pad space-y-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><ShieldCheck class="size-5 text-success" />{{ t('cb.assignment.terms') }}</h2>
            <div class="flex items-center gap-3">
              <UiAvatar v-if="!isCreator" :name="a.creatorName" :url="a.creatorAvatarUrl" :size="40" />
              <UiBrandDot v-else :name="a.brandName" :color="a.brandColor" :logo="a.brandLogoUrl" :size="40" />
              <div class="min-w-0">
                <p class="truncate font-semibold">{{ isCreator ? a.brandName : a.creatorName }}</p>
                <p v-if="!isCreator && a.creator.identityVerified" class="flex items-center gap-1 text-xs text-success"><BadgeCheck class="size-3.5" />{{ t('cb.campaign.identityOk') }}</p>
              </div>
            </div>
            <dl class="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
              <dt class="text-muted">{{ t('cb.assignment.gross') }}</dt><dd class="text-right tabular-nums">{{ formatTHB(a.grossSatang, locale) }}</dd>
              <dt class="text-muted">{{ t('cb.assignment.withholding') }}</dt><dd class="text-right tabular-nums">− {{ formatTHB(a.withholdingSatang, locale) }}</dd>
              <dt class="font-semibold">{{ t('cb.assignment.net') }}</dt><dd class="text-right font-display text-lg font-bold tabular-nums">{{ formatTHB(a.netDueSatang, locale) }}</dd>
            </dl>
            <p v-if="a.giftValueSatang" class="flex items-center gap-1.5 text-xs text-muted"><Gift class="size-3.5 text-pink" />{{ a.terms.giftDescription }} · {{ t('cb.common.giftValue', { amount: formatTHB(a.giftValueSatang, locale) }) }}</p>
            <p class="text-xs text-muted">{{ t('cb.listing.publishDue') }}: <b class="text-fg">{{ formatDate(a.terms.dates.publishDueDate, locale) }}</b></p>
            <button type="button" class="btn-secondary btn-sm w-full" @click="termsOpen = true"><FileText class="size-4" />{{ t('cb.assignment.termsBrief', { n: a.terms.revisionNumber }) }}</button>
            <p class="text-xs text-muted">{{ t('cb.assignment.hiringNote') }}</p>
          </section>
        </aside>
      </div>

      <SidePanel :open="termsOpen" :title="t('cb.assignment.terms')" :subtitle="t('cb.assignment.termsBrief', { n: a.terms.revisionNumber })" size="lg" @close="termsOpen = false">
        <CbBriefDetails :brief="a.terms" compact />
      </SidePanel>

      <CbStickyActions v-if="next.mine || chatId" mobile-only>
        <div class="flex gap-2">
          <button v-if="next.mine" type="button" class="btn-primary h-[3.25rem] min-w-0 flex-1 text-base" @click="goNext"><span class="truncate">{{ t(`cb.assignment.next.${a.role}.${next.key}`) }}</span></button>
          <button v-if="chatId" type="button" class="relative h-[3.25rem] shrink-0" :class="next.mine ? 'btn-secondary w-[3.25rem] px-0' : 'btn-primary flex-1 text-base'" :aria-label="t('ch.workroomChat')" @click="chatOpen = true">
            <MessagesSquare class="size-5" /><span v-if="!next.mine">{{ t('ch.workroomChat') }}</span>
            <span v-if="chatUnread" class="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-pink px-1.5 text-[0.6875rem] font-bold text-white ring-2 ring-surface" :aria-label="t('ch.unreadN', { n: chatUnread })">{{ badgeText(chatUnread) }}</span>
          </button>
        </div>
      </CbStickyActions>
    </template>
    <SidePanel :open="chatOpen" size="lg" :title="t('ch.workroomChat')" :subtitle="a?.campaignTitle" :guard="false" @close="chatOpen = false">
      <div class="-mx-5 -my-5 h-[calc(100dvh-7.5rem)] sm:-mx-7 sm:h-[calc(100dvh-8.5rem)]">
        <ChatThread :conversation-id="chatId" :show-assignment-link="false" />
      </div>
    </SidePanel>
  </div>
</template>
