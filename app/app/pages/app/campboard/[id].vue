<script setup lang="ts">
import { ArrowRight, BadgeCheck, Clock, Flag, Hourglass, MessageCircle, Send, Settings2, Undo2, Users } from '@lucide/vue'
import type { Application } from '~/types/campboard'
import type { Invitation } from '~/types/discovery'
import { isApiError } from '~/services/api/contract'

// Listing detail: marketplace-safe brief, my eligibility, apply, and my application/offer.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const id = computed(() => String(route.params.id))
const api = useApi()
const notify = useNotify()

const q = useQuery(() => api.campboard.listing(id.value), { watch: [id] })
const el = useQuery(() => api.campboard.eligibility(id.value), { watch: [id] })
const profile = useQuery(() => api.campboard.creator.me())
const apps = useQuery(() => api.campboard.myApplications())
useSeoMeta({ title: () => q.data.value?.title ?? t('cb.board.title') })

const c = computed(() => q.data.value)
const mine = computed<Application | null>(() => (apps.data.value ?? []).find((a) => a.campaignId === id.value) ?? null)
const offer = computed(() => (mine.value?.status === 'OFFERED' && mine.value.offer?.status === 'PENDING' ? mine.value.offer : null))
const applyOpen = ref(false)
// Product analytics: the creator funnel (the server records the submitted application).
const telemetry = useTelemetry()
watch(id, (v) => telemetry.track('campaign_viewed', { entry_point: route.query.from === 'notification' ? 'notification' : 'board' }, { entityId: v }), { immediate: true })
watch(applyOpen, (on) => { if (on) telemetry.track('application_started', { entry_point: 'listing' }, { entityId: id.value }) })
const reportOpen = ref(false)
const busy = ref(false)

function refreshAll() { q.refresh({ silent: true }); el.refresh({ silent: true }); apps.refresh({ silent: true }) }

async function withdraw() {
  if (!mine.value) return
  const ok = await notify.confirm({ title: t('cb.listing.withdrawConfirm'), message: t('cb.listing.withdrawBody'), tone: 'danger', confirmLabel: t('cb.listing.withdraw') })
  if (!ok) return
  busy.value = true
  try { await api.campboard.applicationAction(mine.value.id, 'withdraw', mine.value.version); notify.success(t('cb.listing.withdrawn')); refreshAll() } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
async function answer(action: 'accept' | 'decline') {
  if (!mine.value || !offer.value) return
  if (action === 'accept') {
    const ok = await notify.confirm({
      title: t('cb.offer.acceptConfirm'), message: t('cb.offer.acceptBody', { n: offer.value.terms.revisionNumber }), confirmLabel: t('cb.offer.accept'),
      details: [
        { label: t('cb.offer.gross'), value: formatTHB(offer.value.grossSatang, locale.value) },
        { label: t('cb.offer.withholding'), value: formatTHB(offer.value.withholdingSatang, locale.value) },
        { label: t('cb.offer.net'), value: formatTHB(offer.value.netSatang, locale.value), emphasis: true },
      ],
    })
    if (!ok) return
  }
  busy.value = true
  try {
    const a = await api.campboard.offerAction(mine.value.id, action)
    if (action === 'accept' && a.assignmentId) { notify.success(t('cb.offer.accepted')); return navigateTo(`/app/assignments/${a.assignmentId}`) }
    notify.info(t('cb.offer.declined'))
    refreshAll()
  } catch (e) { notify.fromError(e); refreshAll() } finally { busy.value = false }
}
const expiresIn = computed(() => (offer.value ? relativeTime(offer.value.expiresAt, locale.value) : ''))

// Phones: the main action for this listing's state sits in a bottom bar (tab bar steps aside).
useHideTabBar()
const isOpen = computed(() => !!el.data.value?.checks.find((x) => x.key === 'open')?.ok)
const scrollTo = (anchor: string) => document.getElementById(anchor)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
const returnTo = computed(() => route.fullPath)
const closesIn = computed(() => (c.value ? diffDays(c.value.dates.applicationClosesAt, todayISO()) : 0))

// Ask the brand team before applying (the same chat continues if they hire you).
const chat = useChat()
const opening = ref(false)
async function messageBrand() {
  if (!c.value || opening.value) return
  opening.value = true
  try {
    const conv = await chat.ensureInquiry(c.value.id)
    await navigateTo(`/app/messages/${conv.id}`)
  } catch (e) {
    if (isApiError(e) && e.code === 'VERIFICATION_REQUIRED') { notify.info(t('cb.listing.chatNeedsProfile')); await navigateTo('/app/creator/profile') } else notify.fromError(e)
  } finally { opening.value = false }
}
// A brand's invitation to apply (discovery spec §9): ?invite=… from the notice, or any pending one
// for this campaign. Applying while it is pending answers it (same application, same rules).
const discovery = useDiscovery()
const invitations = ref<Invitation[]>([])
async function loadInvitations() {
  if (!discovery.invitationsOn.value) return
  try { invitations.value = await discovery.myInvitations() } catch { /* the listing works without it */ }
}
onMounted(loadInvitations)
const invitation = computed(() => {
  const want = typeof route.query.invite === 'string' ? route.query.invite : null
  const mineHere = invitations.value.filter((i) => i.campaignId === id.value)
  return (want ? mineHere.find((i) => i.id === want) : null) ?? mineHere.find((i) => i.status === 'PENDING') ?? null
})
const pendingInvite = computed(() => (invitation.value?.status === 'PENDING' && !mine.value ? invitation.value : null))
function invitationChanged(next: Invitation) {
  invitations.value = invitations.value.map((i) => (i.id === next.id ? next : i))
}
const brandSince = computed(() => (c.value?.brand?.memberSince ? formatDate(c.value.brand.memberSince.slice(0, 10), locale.value, { month: 'short', year: 'numeric' }) : null))
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <div v-else-if="!c" class="grid gap-4 lg:grid-cols-[1fr_22rem]"><div class="skeleton h-96" /><div class="skeleton h-72" /></div>
    <template v-else>
      <header v-anim class="mb-5 sm:mb-6">
        <CbBrandMark :name="c.brandName" :color="c.brandColor" :logo="c.brandLogoUrl" :verified="c.brandVerified" :size="28" />
        <h1 class="mt-2 font-display text-[1.625rem] font-bold leading-tight sm:text-4xl">{{ c.title }}</h1>
        <div class="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ t(`cb.type.${c.type}`) }}</span>
          <span class="chip bg-surface-2 text-muted">{{ t(`cb.objective.${c.objective}`) }}</span>
          <span class="chip bg-surface-2 text-muted">{{ t(`cb.category.${c.category}`) }}</span>
          <CbPlatform v-for="p in c.platforms" :key="p" :platform="p" with-label class="chip bg-surface-2" />
          <span class="chip bg-surface-2 text-muted">{{ t('cb.campaign.briefRevision', { n: c.briefRevision }) }}</span>
        </div>
        <!-- phones: what it pays, how many places are left and when it closes, before the brief -->
        <dl class="mt-4 grid grid-cols-3 gap-2 lg:hidden">
          <div class="col-span-3 rounded-2xl bg-surface px-4 py-3 shadow-soft">
            <dt class="text-xs text-muted">{{ t('cb.common.perCreator') }}</dt>
            <dd v-if="hasCash(c)" class="font-display text-2xl font-bold tabular-nums">{{ formatCashRange(c.cashPerCreatorSatang, c.cashMaxPerCreatorSatang, locale) }}</dd>
            <dd v-else class="font-display text-lg font-bold text-amber-700 dark:text-sun">{{ t('cb.common.noCash') }}</dd>
            <dd v-if="c.giftValueSatang" class="text-sm text-muted">{{ t('cb.common.giftValue', { amount: formatTHB(c.giftValueSatang, locale) }) }}</dd>
          </div>
          <div class="col-span-3 grid grid-cols-2 gap-2 text-sm">
            <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2"><Users class="size-4 shrink-0 text-muted" />{{ t('cb.common.slots', { open: c.slotsOpen, total: c.slotLimit }) }}</p>
            <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2" :class="closesIn <= 3 && 'font-semibold text-danger'"><Clock class="size-4 shrink-0" :class="closesIn > 3 && 'text-muted'" />{{ t('cb.common.closes', { date: formatDate(c.dates.applicationClosesAt, locale, { day: 'numeric', month: 'short' }) }) }}</p>
          </div>
        </dl>
      </header>

      <CbInvitationBanner v-if="pendingInvite && !c.isOwnBrand" :invitation="pendingInvite" :can-apply="!!el.data.value?.eligible" @apply="applyOpen = true" @changed="invitationChanged" />
      <p v-else-if="invitation && invitation.status !== 'PENDING' && !mine && typeof route.query.invite === 'string'" v-anim class="mb-5 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-muted">{{ t(`cbd.invitations.statusNote.${invitation.status}`) }}</p>

      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section v-anim class="card card-pad">
          <CbBriefDetails :brief="c" />
        </section>

        <aside class="space-y-4 lg:sticky lg:top-24">
          <!-- pay & capacity (phones show it in the header) -->
          <section v-anim class="card card-pad max-lg:hidden">
            <p v-if="hasCash(c)" class="font-display text-3xl font-bold tabular-nums">{{ formatCashRange(c.cashPerCreatorSatang, c.cashMaxPerCreatorSatang, locale) }}</p>
            <p v-else class="font-display text-xl font-bold text-amber-700 dark:text-sun">{{ t('cb.common.noCash') }}</p>
            <p class="text-xs text-muted">{{ t('cb.common.perCreator') }}<template v-if="c.giftValueSatang"> · {{ t('cb.common.giftValue', { amount: formatTHB(c.giftValueSatang, locale) }) }}</template></p>
            <div class="mt-3 grid grid-cols-2 gap-2 text-sm">
              <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2"><Users class="size-4 text-muted" />{{ t('cb.common.slots', { open: c.slotsOpen, total: c.slotLimit }) }}</p>
              <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2"><Clock class="size-4 text-muted" />{{ formatDate(c.dates.applicationClosesAt, locale, { day: 'numeric', month: 'short' }) }}</p>
            </div>
          </section>

          <!-- own brand -->
          <section v-if="c.isOwnBrand" v-anim class="card card-pad space-y-3">
            <p class="text-sm text-muted">{{ t('cb.board.ownBrand') }}</p>
            <NuxtLink :to="`/app/campaigns/${c.id}`" class="btn-primary w-full"><Settings2 class="size-4" />{{ t('cb.listing.manageOwn') }}</NuxtLink>
          </section>

          <!-- my application / offer -->
          <section v-else-if="mine" id="my-application" v-anim class="card card-pad scroll-mt-20 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-display text-lg font-bold">{{ t('cb.listing.yourApplication') }}</h2>
              <CbBadge :tone="APPLICATION_TONE[mine.status]" :label="t(`cb.appStatus.${mine.status}`)" />
            </div>
            <p v-if="mine.state === 'selected'" class="rounded-xl bg-success/10 px-3 py-2 text-sm font-semibold text-success">{{ t('cbg.state.selected') }}</p>
            <p v-else-if="mine.state === 'result_unconfirmed'" class="rounded-xl bg-sun/10 px-3 py-2 text-sm">{{ t('cbg.state.result_unconfirmed') }}</p>
            <p v-if="mine.quickApply && ['APPLIED', 'SHORTLISTED'].includes(mine.status)" class="text-xs text-muted">{{ t('cbg.apply.receipt.verifyLater') }} <NuxtLink to="/app/creator/profile" class="font-semibold text-brand-600 underline dark:text-brand-300">{{ t('cbg.apply.receipt.profile') }}</NuxtLink></p>
            <p v-if="mine.briefRevision !== c.briefRevision" class="rounded-xl bg-sun/10 px-3 py-2 text-xs">{{ t('cb.listing.briefChanged', { from: mine.briefRevision, to: c.briefRevision }) }}</p>
            <template v-if="offer">
              <div class="rounded-2xl border border-brand-300 bg-brand-500/5 p-3">
                <p class="text-sm font-bold">{{ t('cb.offer.title') }}</p>
                <p v-if="offer.message" class="mt-1 text-sm">“{{ offer.message }}”</p>
                <dl class="mt-2 grid grid-cols-[1fr_auto] gap-y-1 text-sm">
                  <dt class="text-muted">{{ t('cb.offer.gross') }}</dt><dd class="text-right tabular-nums">{{ formatTHB(offer.grossSatang, locale) }}</dd>
                  <dt class="text-muted">{{ t('cb.offer.withholding') }}</dt><dd class="text-right tabular-nums">− {{ formatTHB(offer.withholdingSatang, locale) }}</dd>
                  <dt class="font-semibold">{{ t('cb.offer.net') }}</dt><dd class="text-right font-display text-lg font-bold tabular-nums">{{ formatTHB(offer.netSatang, locale) }}</dd>
                </dl>
                <p class="mt-2 flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-sun"><Hourglass class="size-3.5" />{{ t('cb.offer.expires', { time: expiresIn }) }}</p>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button type="button" class="btn-secondary" :disabled="busy" @click="answer('decline')">{{ t('cb.offer.decline') }}</button>
                <button type="button" class="btn-primary" :disabled="busy" @click="answer('accept')">{{ t('cb.offer.accept') }}</button>
              </div>
            </template>
            <NuxtLink v-if="mine.assignmentId" :to="`/app/assignments/${mine.assignmentId}`" class="btn-primary w-full">{{ t('cb.listing.goAssignment') }}<ArrowRight class="size-4" /></NuxtLink>
            <button v-if="['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(mine.status)" type="button" class="btn-ghost w-full text-danger" :disabled="busy" @click="withdraw"><Undo2 class="size-4" />{{ t('cb.listing.withdraw') }}</button>
            <CbDemoPanel v-if="['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(mine.status)" :target="{ kind: 'application', id: mine.id }" @done="refreshAll" />
          </section>

          <!-- eligibility + apply -->
          <section v-else id="eligibility" v-anim class="card card-pad scroll-mt-20 space-y-3">
            <h2 class="font-display text-lg font-bold">{{ t('cb.eligibility.title') }}</h2>
            <div v-if="!el.data.value" class="skeleton h-40" />
            <template v-else>
              <CbEligibility :value="el.data.value" :return-to="returnTo" />
              <button v-if="el.data.value.eligible" type="button" class="btn-primary w-full max-lg:hidden" @click="applyOpen = true"><Send class="size-4" />{{ t('cb.listing.applyTitle') }}</button>
              <NuxtLink v-else-if="el.data.value.checks.find((x) => x.key === 'open')?.ok" to="/app/creator/profile" class="btn-secondary w-full">{{ t('cb.eligibility.fix') }}<ArrowRight class="size-4" /></NuxtLink>
              <p v-else class="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted">{{ t('cb.listing.notOpen') }}</p>
              <p class="text-xs text-muted">{{ t('cb.listing.fee') }}: {{ el.data.value.feeCredits ? t('cb.common.credits', { n: el.data.value.feeCredits }) : t('cb.listing.feeFree') }}</p>
            </template>
          </section>
          <!-- about the brand: what it wrote for the public + its record here; ask before applying -->
          <section v-if="!c.isOwnBrand" v-anim class="card card-pad space-y-3">
            <div class="flex items-center gap-3">
              <UiAvatar :name="c.brandName" :url="c.brandLogoUrl" :size="44" shape="square" />
              <div class="min-w-0">
                <h2 class="flex items-center gap-1.5 font-display font-bold"><span class="truncate">{{ c.brandName }}</span><BadgeCheck v-if="c.brandVerified" class="size-4 shrink-0 text-sky" :aria-label="t('cb.brandInfo.verified')" /></h2>
                <p class="text-xs text-muted">{{ [c.brand?.industry, brandSince ? t('cb.brandInfo.since', { date: brandSince }) : null].filter(Boolean).join(' · ') || t('cb.brandInfo.title') }}</p>
              </div>
            </div>
            <p v-if="c.brand?.description" class="whitespace-pre-line text-sm">{{ c.brand.description }}</p>
            <p v-if="c.brand?.products" class="text-sm"><span class="font-semibold">{{ t('cb.brandInfo.products') }}:</span> {{ c.brand.products }}</p>
            <div v-if="c.brand?.platforms?.length" class="flex flex-wrap gap-1.5">
              <CbPlatform v-for="p in c.brand.platforms" :key="p" :platform="(p as never)" with-label class="chip bg-surface-2" />
            </div>
            <dl v-if="c.brand" class="grid grid-cols-2 gap-2 text-sm">
              <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{{ t('cb.brandInfo.campaigns') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ c.brand.campaignsPosted }}</dd></div>
              <div class="rounded-xl bg-surface-2 px-3 py-2"><dt class="text-xs text-muted">{{ t('cb.brandInfo.completed') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ c.brand.collaborationsCompleted }}</dd></div>
            </dl>
            <button v-if="chat.enabled.value" type="button" class="btn-secondary w-full" :disabled="opening" @click="messageBrand"><MessageCircle class="size-4" />{{ mine?.assignmentId ? t('cb.listing.openChat') : t('cb.listing.askBrand') }}</button>
            <p v-if="chat.enabled.value && !mine" class="text-xs text-muted">{{ t('cb.listing.askBrandHint') }}</p>
          </section>
          <p v-anim class="px-1 text-xs text-muted">{{ t('cb.board.disclaimer') }}</p>
          <button v-if="!c.isOwnBrand" v-anim type="button" class="btn-ghost btn-sm w-full text-muted" @click="reportOpen = true"><Flag class="size-4" />{{ t('feedback.report') }}</button>
        </aside>
      </div>

      <!-- phones: one action for the listing's state -->
      <CbStickyActions mobile-only>
        <NuxtLink v-if="c.isOwnBrand" :to="`/app/campaigns/${c.id}`" class="btn-primary h-[3.25rem] w-full text-base"><Settings2 class="size-5" />{{ t('cb.listing.manageOwn') }}</NuxtLink>
        <NuxtLink v-else-if="mine?.assignmentId" :to="`/app/assignments/${mine.assignmentId}`" class="btn-primary h-[3.25rem] w-full text-base">{{ t('cb.listing.goAssignment') }}<ArrowRight class="size-5" /></NuxtLink>
        <button v-else-if="offer" type="button" class="btn-primary h-[3.25rem] w-full text-base" @click="scrollTo('my-application')">{{ t('cb.listing.viewOffer') }}</button>
        <button v-else-if="mine" type="button" class="btn-secondary h-[3.25rem] w-full text-base" @click="scrollTo('my-application')">{{ t('cb.listing.viewApplication', { status: t(`cb.appStatus.${mine.status}`) }) }}</button>
        <template v-else-if="el.data.value">
          <button v-if="el.data.value.eligible" type="button" class="btn-primary h-[3.25rem] w-full text-base" @click="applyOpen = true"><Send class="size-5" />{{ t('cb.listing.applyTitle') }}</button>
          <button v-else-if="isOpen" type="button" class="btn-secondary h-[3.25rem] w-full text-base" @click="scrollTo('eligibility')">{{ t('cb.listing.seeMissing', { n: el.data.value.checks.filter((x) => !x.ok).length }) }}</button>
          <p v-else class="flex h-[3.25rem] items-center justify-center rounded-2xl bg-surface-2 text-sm font-semibold text-muted">{{ t('cb.listing.notOpen') }}</p>
          <p class="text-center text-xs text-muted">{{ t('cb.listing.fee') }}: {{ el.data.value.feeCredits ? t('cb.common.credits', { n: el.data.value.feeCredits }) : t('cb.listing.feeFree') }}</p>
        </template>
      </CbStickyActions>

      <AppFeedbackPanel :open="reportOpen" :campaign-id="c.id" initial-type="CAMPAIGN_ISSUE" @close="reportOpen = false" />
      <CbApplyPanel v-if="el.data.value" :open="applyOpen" :campaign="c" :eligibility="el.data.value" :profile="profile.data.value ?? null" :invitation-id="pendingInvite?.id ?? null" @close="applyOpen = false" @applied="applyOpen = false; refreshAll(); loadInvitations()" />
    </template>
  </div>
</template>
