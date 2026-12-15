<script setup lang="ts">
import { CalendarClock, Check, CircleCheck, Copy, Gift, Hourglass, Info, LoaderCircle, Lock, PartyPopper, Share2, Target, Ticket, TimerOff, Users, Wallet } from '@lucide/vue'
import type { RewardCard, RewardGrant } from '~/types/rewards'
import { isApiError } from '~/services/api/contract'

// Rewards Center (02-rewards-events.md §2): Events, Missions, My rewards, Invite friends.
// The server decides eligibility and amounts; buttons only block double taps.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const planLabel = usePlans().name
useSeoMeta({ title: () => t('rw.title') })
const route = useRoute()
const router = useRouter()
const notify = useNotify()
const rw = useRewards()
const text = useRewardText()
const l10n = useL10n()
const features = useFeatures()
const { refresh: refreshWallet } = useWallet()
const badge = useRewardsBadge()

const TABS = ['events', 'missions', 'my-rewards', 'referrals'] as const
type Tab = typeof TABS[number]
const tab = computed<Tab>(() => (TABS.includes(route.query.tab as Tab) ? route.query.tab as Tab : 'events'))
const setTab = (k: Tab) => router.replace({ query: { ...route.query, tab: k === 'events' ? undefined : k } })

const events = useQuery(() => rw.events(), { immediate: false })
const mine = useQuery(() => rw.mine(), { immediate: false })
const referral = useQuery(() => rw.referral(), { immediate: false })
const date = (iso: string | null | undefined) => formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const day = (iso: string | null | undefined) => formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric' })

onMounted(async () => {
  // Automatic rewards are added by the server first, then everything loads.
  try {
    const r = await rw.sync()
    if (r.claimed.length) { notify.success(t('rw.toast.autoClaimed', { n: r.claimed.length })); refreshWallet() }
  } catch { /* the lists below still load */ }
  events.refresh()
  mine.refresh()
  if (features.referrals) referral.refresh()
  // Opening Rewards = every running event is seen; the number updates after the auto-claims above.
  await badge.refresh()
  badge.markSeen()
})

// ---- events -------------------------------------------------------------------
const busy = ref<string | null>(null)
async function claim(card: RewardCard) {
  if (busy.value) return
  busy.value = card.id
  try {
    const g = await rw.claim(card.id)
    if (g.kind === 'CREDIT') { notify.success(t('rw.toast.claimed'), t('rw.toast.claimedCredit', { n: g.reward.amount ?? 0 })); refreshWallet() }
    else notify.success(t('rw.toast.claimed'), t('rw.toast.claimedCard'))
  } catch (e) {
    explain(e)
  } finally {
    busy.value = null
    events.refresh({ silent: true })
    mine.refresh({ silent: true })
    badge.refresh()
  }
}
function explain(e: unknown) {
  if (isApiError(e)) {
    const key = `rw.reasons.${e.code}`
    const msg = t(key)
    if (msg !== key) return notify.warning(msg)
  }
  notify.fromError(e)
}
const STATUS_META: Record<RewardCard['status'], { icon: typeof Gift; cls: string; label: (c: RewardCard) => string }> = {
  AVAILABLE: { icon: Gift, cls: 'bg-brand-500/12 text-brand-600 dark:text-brand-300', label: (c) => (c.claimMode === 'automatic' ? t('rw.card.autoClaim') : t('rw.card.ends', { date: day(c.endAt) })) },
  CLAIMED: { icon: CircleCheck, cls: 'bg-success/12 text-success', label: () => t('rw.card.claimed') },
  NOT_ELIGIBLE: { icon: Lock, cls: 'bg-slate-500/10 text-muted', label: () => t('rw.card.notEligible') },
  SOLD_OUT: { icon: TimerOff, cls: 'bg-slate-500/10 text-muted', label: () => t('rw.card.soldOut') },
  SCHEDULED: { icon: CalendarClock, cls: 'bg-sky/15 text-sky-700 dark:text-sky', label: (c) => t('rw.card.scheduled', { date: day(c.startAt) }) },
  PAUSED: { icon: Hourglass, cls: 'bg-sun/15 text-amber-700 dark:text-sun', label: () => t('rw.card.paused') },
  ENDED: { icon: TimerOff, cls: 'bg-slate-500/10 text-muted', label: () => t('rw.card.ended') },
}
const KIND_TINT: Record<string, string> = { CREDIT: 'from-sun to-pink', SUBSCRIPTION_TRIAL: 'from-brand-500 to-pink', COUPON: 'from-sky to-brand-500' }
const recurrenceLabel = (c: RewardCard) => t(`rw.card.${c.recurrence}`)
const openTerms = ref<string | null>(null)

// ---- my rewards ---------------------------------------------------------------
const cards = computed(() => (mine.data.value?.grants ?? []).filter((g) => g.kind !== 'CREDIT'))
const creditGrants = computed(() => (mine.data.value?.grants ?? []).filter((g) => g.kind === 'CREDIT'))
const split = computed(() => mine.data.value?.wallet)
const expiringSoon = computed(() => (split.value?.promoLots ?? []).filter((l) => l.expiringSoon))
const GRANT_STYLE: Record<RewardGrant['status'], string> = {
  AVAILABLE: 'bg-success/12 text-success', RESERVED: 'bg-sun/15 text-amber-700 dark:text-sun', REDEEMED: 'bg-brand-500/12 text-brand-600 dark:text-brand-300', EXPIRED: 'bg-slate-500/10 text-muted', REVOKED: 'bg-danger/12 text-danger',
}
async function activate(g: RewardGrant) {
  const days = g.reward.trialDays ?? 30
  const plan = planLabel(g.reward.planKey ?? 'team')
  const until = day(new Date(Date.now() + days * 864e5).toISOString())
  const ok = await notify.confirm({ title: t('rw.confirmActivate.title', { plan }), message: t('rw.confirmActivate.body', { n: days, date: until }), confirmLabel: t('rw.confirmActivate.ok') })
  if (!ok) return
  busy.value = g.id
  try {
    await rw.activate(g.id)
    notify.success(t('rw.toast.activated', { plan }), t('rw.toast.activatedBody', { date: until }))
    useEntitlements().load(true)
  } catch (e) {
    explain(e)
  } finally {
    busy.value = null
    mine.refresh({ silent: true })
    badge.refresh()
  }
}
const useCoupon = (g: RewardGrant) => navigateTo({ path: '/app/plan', query: { coupon: g.couponId ?? undefined } })

// ---- referrals ----------------------------------------------------------------
const copied = ref<'code' | 'link' | null>(null)
async function copy(what: 'code' | 'link') {
  const v = what === 'code' ? referral.data.value?.code : referral.data.value?.link
  if (!v) return
  try { await navigator.clipboard.writeText(v); copied.value = what; setTimeout(() => { copied.value = null }, 1600) } catch { notify.warning(v) }
}
const canShare = computed(() => import.meta.client && typeof navigator !== 'undefined' && 'share' in navigator)
async function share() {
  const r = referral.data.value
  if (!r?.link || !r.code) return
  try { await navigator.share({ title: 'Plannity', text: t('rw.ref.shareText', { code: r.code }), url: r.link }) } catch { /* cancelled */ }
}
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('rw.title')" :subtitle="t('rw.subtitle')" />

    <!-- Tabs -->
    <div v-anim role="tablist" :aria-label="t('rw.title')" class="mb-6 flex gap-1 overflow-x-auto rounded-2xl bg-surface-2 p-1 sm:inline-flex">
      <button v-for="k in TABS" :key="k" type="button" role="tab" :aria-selected="tab === k"
        class="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition"
        :class="tab === k ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="setTab(k)">
        <component :is="{ events: PartyPopper, missions: Target, 'my-rewards': Ticket, referrals: Users }[k]" class="size-4" />{{ t(`rw.tabs.${k}`) }}
      </button>
    </div>

    <!-- Events -->
    <section v-if="tab === 'events'" role="tabpanel">
      <UiErrorState v-if="events.error.value" :error="events.error.value" @retry="events.refresh()" />
      <UiSkeletonList v-else-if="!events.loaded.value" :rows="3" />
      <UiEmptyState v-else-if="!events.data.value?.length" :icon="PartyPopper" :title="t('rw.empty.events')" :message="t('rw.empty.eventsBody')" />
      <ul v-else class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <li v-for="(c, i) in events.data.value" :key="c.id" v-anim="i" class="card flex flex-col overflow-hidden">
          <div class="relative bg-gradient-to-br p-5 text-white" :class="KIND_TINT[c.reward.kind] ?? 'from-brand-500 to-pink'">
            
            <p class="text-xs font-semibold uppercase tracking-wide text-white/80">{{ recurrenceLabel(c) }}</p>
            <p class="mt-1 font-display text-2xl font-bold leading-tight">{{ text.reward(c.reward) }}</p>
          </div>
          <div class="flex flex-1 flex-col gap-3 p-5">
            <div>
              <h2 class="font-display text-lg font-bold leading-snug">{{ l10n(c.title) }}</h2>
              <p v-if="l10n(c.description)" class="mt-1 text-sm text-muted">{{ l10n(c.description) }}</p>
            </div>
            <ul class="grid gap-1 text-xs text-muted">
              <li v-for="d in text.details(c.reward)" :key="d" class="flex items-start gap-1.5"><Info class="mt-0.5 size-3.5 shrink-0" />{{ d }}</li>
              <li class="flex items-start gap-1.5"><CalendarClock class="mt-0.5 size-3.5 shrink-0" />{{ t('rw.card.claimBy', { date: date(c.claimUntil) }) }}</li>
            </ul>
            <!-- What you need: met ones are ticked, unmet ones explain why the card is locked. -->
            <div v-if="c.requirements.some((r) => r.type !== 'open')" class="rounded-2xl bg-surface-2 p-3">
              <p class="text-xs font-semibold text-muted">{{ c.ruleOp === 'OR' ? t('rw.card.anyOf') : t('rw.card.requirements') }}</p>
              <ul class="mt-1.5 grid gap-1 text-sm">
                <li v-for="r in c.requirements.filter((x) => x.type !== 'open')" :key="r.type" class="flex items-center gap-2" :class="c.unmet.includes(r.type) ? 'text-muted' : ''">
                  <component :is="c.unmet.includes(r.type) ? Lock : Check" class="size-4 shrink-0" :class="c.unmet.includes(r.type) ? '' : 'text-success'" />{{ text.requirement(r.type, r.params) }}
                </li>
              </ul>
            </div>
            <div class="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
              <span class="chip" :class="STATUS_META[c.status].cls"><component :is="STATUS_META[c.status].icon" class="size-3.5" />{{ STATUS_META[c.status].label(c) }}</span>
              <span v-if="c.remaining !== null && c.status === 'AVAILABLE'" class="text-xs font-semibold text-amber-700 dark:text-sun">{{ t('rw.card.remaining', { n: c.remaining }) }}</span>
            </div>
            <button v-if="c.status === 'AVAILABLE' && c.claimMode === 'manual'" type="button" class="btn-primary w-full" :disabled="busy !== null" :aria-busy="busy === c.id" @click="claim(c)">
              <LoaderCircle v-if="busy === c.id" class="size-4 animate-spin" />{{ busy === c.id ? t('rw.card.claiming') : t('rw.card.claim') }}
            </button>
            <NuxtLink v-else-if="c.status === 'CLAIMED' && c.reward.kind !== 'CREDIT'" :to="{ query: { tab: 'my-rewards' } }" class="btn-secondary w-full">{{ t('rw.tabs.my-rewards') }}</NuxtLink>
            <details v-if="l10n(c.terms)" class="text-xs text-muted" :open="openTerms === c.id" @toggle="openTerms = ($event.target as HTMLDetailsElement).open ? c.id : null">
              <summary class="cursor-pointer font-semibold">{{ t('rw.card.terms') }} · {{ t('rw.card.termsVersion', { v: c.termsVersion }) }}</summary>
              <p class="mt-1 whitespace-pre-line">{{ l10n(c.terms) }}</p>
            </details>
          </div>
        </li>
      </ul>
    </section>

    <!-- Missions (P1) -->
    <section v-else-if="tab === 'missions'" role="tabpanel">
      <UiEmptyState :icon="Target" :title="t('rw.empty.missions')" :message="t('rw.empty.missionsBody')" />
    </section>

    <!-- My rewards -->
    <section v-else-if="tab === 'my-rewards'" role="tabpanel" class="grid gap-6">
      <UiErrorState v-if="mine.error.value" :error="mine.error.value" @retry="mine.refresh()" />
      <UiSkeletonList v-else-if="!mine.loaded.value" :rows="3" />
      <template v-else>
        <div v-if="split" class="grid grid-cols-2 gap-3 sm:gap-4">
          <div v-anim class="card card-pad">
            <p class="flex items-center gap-2 text-sm font-semibold text-muted"><Wallet class="size-4" />{{ t('rw.mine.purchased') }}</p>
            <p class="mt-1 font-display text-3xl font-bold tabular-nums">{{ split.purchasedAvailable }}</p>
            <p class="text-xs text-muted">{{ t('rw.mine.purchasedHint') }}</p>
          </div>
          <div v-anim="1" class="card card-pad">
            <p class="flex items-center gap-2 text-sm font-semibold text-muted"><Gift class="size-4" />{{ t('rw.mine.promo') }}</p>
            <p class="mt-1 font-display text-3xl font-bold tabular-nums">{{ split.promoAvailable }}</p>
            <p class="text-xs text-muted">{{ t('rw.mine.promoHint') }}</p>
            <p v-for="l in expiringSoon" :key="l.id" class="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-sun"><Hourglass class="size-3.5" />{{ t('rw.mine.expiring', { n: l.available, date: date(l.expiresAt) }) }}</p>
          </div>
        </div>

        <UiEmptyState v-if="!mine.data.value?.grants.length" :icon="Ticket" :title="t('rw.empty.mine')" :message="t('rw.empty.mineBody')" />
        <div v-if="cards.length">
          <h2 v-anim class="mb-3 font-display text-xl font-bold">{{ t('rw.mine.cards') }}</h2>
          <ul class="grid gap-3 md:grid-cols-2">
            <li v-for="(g, i) in cards" :key="g.id" v-anim="i" class="card flex flex-col gap-3 p-5">
              <div class="flex items-start gap-3">
                <span class="grid size-11 shrink-0 place-items-center rounded-2xl" :class="g.kind === 'COUPON' ? 'bg-sky/15 text-sky-700 dark:text-sky' : 'bg-brand-500/12 text-brand-500'"><component :is="g.kind === 'COUPON' ? Ticket : Gift" class="size-5" /></span>
                <div class="min-w-0 flex-1">
                  <p class="font-display text-lg font-bold leading-snug">{{ text.reward(g.reward) }}</p>
                  <p v-if="g.title" class="truncate text-sm text-muted">{{ l10n(g.title) }}</p>
                </div>
                <span class="chip shrink-0" :class="GRANT_STYLE[g.status]">{{ t(`rw.mine.status.${g.status}`) }}</span>
              </div>
              <ul class="grid gap-1 text-xs text-muted">
                <li v-for="d in text.details(g.reward)" :key="d">{{ d }}</li>
                <li v-if="g.status === 'AVAILABLE' && g.redeemBy" class="font-semibold text-fg">{{ t('rw.mine.useBy', { date: date(g.redeemBy) }) }}</li>
                <li v-if="g.redeemedAt">{{ t('rw.mine.usedOn', { date: day(g.redeemedAt) }) }}</li>
              </ul>
              <template v-if="g.status === 'AVAILABLE'">
                <button v-if="g.kind === 'SUBSCRIPTION_TRIAL'" type="button" class="btn-primary w-full" :disabled="busy !== null" @click="activate(g)">
                  <LoaderCircle v-if="busy === g.id" class="size-4 animate-spin" />{{ t('rw.card.activate') }}
                </button>
                <button v-else-if="g.kind === 'COUPON'" type="button" class="btn-primary w-full" @click="useCoupon(g)">{{ t('rw.card.use') }}</button>
              </template>
            </li>
          </ul>
        </div>
        <div v-if="creditGrants.length">
          <h2 v-anim class="mb-3 font-display text-xl font-bold">{{ t('rw.mine.history') }}</h2>
          <ul class="card divide-y divide-line">
            <li v-for="g in creditGrants" :key="g.id" class="flex items-center gap-3 p-4">
              <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-sun/20 text-amber-700 dark:text-sun"><Gift class="size-4" /></span>
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ g.title ? l10n(g.title) : g.source === 'REFERRAL' ? t(`rw.ref.role.${g.reward.role ?? 'invitee'}`) : t('rw.mine.fromEvent') }}</p>
                <p class="text-xs text-muted">{{ day(g.createdAt) }} · {{ t('rw.mine.addedToWallet', { date: day(g.redeemBy) }) }}</p>
              </div>
              <span class="font-display text-lg font-bold tabular-nums text-success">+{{ g.reward.amount }}</span>
            </li>
          </ul>
        </div>
      </template>
    </section>

    <!-- Invite friends -->
    <section v-else role="tabpanel">
      <UiEmptyState v-if="!features.referrals" :icon="Users" :title="t('rw.ref.off')" />
      <UiErrorState v-else-if="referral.error.value" :error="referral.error.value" @retry="referral.refresh()" />
      <UiSkeletonList v-else-if="!referral.loaded.value" :rows="3" />
      <UiEmptyState v-else-if="!referral.data.value?.enabled || !referral.data.value.program" :icon="Users" :title="t('rw.ref.off')" />
      <div v-else class="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div v-anim class="relative overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-brand-500 to-pink p-6 text-white">
          <Doodle variant="petal" class="absolute -right-8 -top-8 size-36 text-white/15" />
          <p class="relative font-display text-2xl font-bold">{{ l10n(referral.data.value.program.title) || t('rw.ref.title') }}</p>
          <p class="relative mt-2 text-sm text-white/90">{{ t('rw.ref.how', { days: referral.data.value.program.windowDays, you: referral.data.value.program.referrerCredits, friend: referral.data.value.program.inviteeCredits, cap: referral.data.value.program.monthlyInviterCap }) }}</p>
          <p class="relative mt-2 text-xs text-white/75">{{ t('rw.ref.real') }}</p>
          <div class="relative mt-5 grid gap-2">
            <p class="text-xs font-semibold uppercase tracking-wide text-white/80">{{ t('rw.ref.code') }}</p>
            <div class="flex items-center gap-2">
              <span class="rounded-2xl bg-white/15 px-4 py-2 font-mono text-2xl font-bold tracking-wider">{{ referral.data.value.code }}</span>
              <button type="button" class="grid size-11 place-items-center rounded-2xl bg-white/15 transition hover:bg-white/25" :aria-label="t('rw.ref.copy')" @click="copy('code')">
                <component :is="copied === 'code' ? Check : Copy" class="size-5" />
              </button>
            </div>
            <p class="mt-2 text-xs font-semibold uppercase tracking-wide text-white/80">{{ t('rw.ref.link') }}</p>
            <div class="flex flex-wrap items-center gap-2">
              <span class="min-w-0 flex-1 truncate rounded-2xl bg-white/15 px-4 py-2.5 text-sm">{{ referral.data.value.link }}</span>
              <button type="button" class="btn-sm rounded-2xl bg-white px-4 py-2.5 font-semibold text-brand-700" @click="copy('link')">{{ copied === 'link' ? t('rw.ref.copied') : t('rw.ref.copy') }}</button>
              <button v-if="canShare" type="button" class="grid size-11 place-items-center rounded-2xl bg-white/15 transition hover:bg-white/25" :aria-label="t('rw.ref.share')" @click="share"><Share2 class="size-5" /></button>
            </div>
          </div>
        </div>
        <div class="grid content-start gap-4">
          <div v-anim="1" class="grid grid-cols-3 gap-2">
            <div class="card card-pad text-center"><p class="font-display text-2xl font-bold tabular-nums">{{ referral.data.value.counts.pending }}</p><p class="text-xs text-muted">{{ t('rw.ref.pending') }}</p></div>
            <div class="card card-pad text-center"><p class="font-display text-2xl font-bold tabular-nums">{{ referral.data.value.counts.qualified }}</p><p class="text-xs text-muted">{{ t('rw.ref.qualified') }}</p></div>
            <div class="card card-pad text-center"><p class="font-display text-2xl font-bold tabular-nums">{{ referral.data.value.counts.rewarded }}</p><p class="text-xs text-muted">{{ t('rw.ref.rewarded') }}</p></div>
          </div>
          <div v-anim="2" class="card card-pad">
            <p class="text-sm font-semibold">{{ t('rw.ref.thisMonth', { n: referral.data.value.earnedThisMonth, cap: referral.data.value.program.monthlyInviterCap }) }}</p>
            <div class="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"><span class="block h-full rounded-full bg-gradient-to-r from-sun to-pink" :style="{ width: `${Math.min(100, (referral.data.value.earnedThisMonth / Math.max(1, referral.data.value.program.monthlyInviterCap)) * 100)}%` }" /></div>
            <p v-if="referral.data.value.invitedStatus" class="mt-3 text-xs text-muted">{{ t('rw.ref.invitedBy') }} · {{ t(`rw.ref.invitedStatus.${referral.data.value.invitedStatus}`) }}</p>
          </div>
          <div v-anim="3" class="card card-pad">
            <p class="font-semibold">{{ t('rw.ref.history') }}</p>
            <p v-if="!referral.data.value.history.length" class="mt-1 text-sm text-muted">{{ t('rw.ref.none') }}</p>
            <ul v-else class="mt-2 grid gap-2 text-sm">
              <li v-for="h in referral.data.value.history" :key="h.id" class="flex items-center justify-between gap-2">
                <span class="text-muted">{{ day(h.createdAt) }} · {{ t(`rw.ref.role.${h.role ?? 'inviter'}`) }}</span><span class="font-semibold tabular-nums text-success">+{{ h.amount }}</span>
              </li>
            </ul>
          </div>
          <p v-anim class="text-xs text-muted">{{ t('rw.ref.privacy') }}</p>
          <p v-anim class="text-xs text-muted">{{ t('rw.ref.terms', { n: referral.data.value.program.creditExpiresInDays }) }}</p>
        </div>
      </div>
    </section>
  </div>
</template>
