<script setup lang="ts">
import { ArrowRight, BadgeCheck, Ban, CirclePause, CirclePlay, Copy, Download, ExternalLink, Eye, FileLock2, FileText, Hourglass, Lock, MessageCircle, Pencil, Rocket, Send, Share2, Star, Undo2, Users, X } from '@lucide/vue'
import type { Application, ApplicationStatus, Campaign, CreatorDocKind } from '~/types/campboard'

// Hiring side of one campaign (spec §3, §5): brief, applicants, offers, assignments and budget.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const id = computed(() => String(route.params.id))
const api = useApi()
const notify = useNotify()

const q = useQuery(() => api.campboard.campaign(id.value), { watch: [id] })
const apps = useQuery(() => api.campboard.applications(id.value), { watch: [id] })
const asg = useQuery(() => api.campboard.assignments('hiring'), { watch: [id] })
const c = computed(() => q.data.value)
useSeoMeta({ title: () => c.value?.brief.title ?? t('cb.campaigns.title') })
const campaignAsg = computed(() => (asg.data.value ?? []).filter((a) => a.campaignId === id.value))

type Tab = 'overview' | 'applicants' | 'assignments' | 'invitations' | 'share' | 'brief'
// Invitations tab: Discover Creators (server only, its own switch); hidden while it is off.
const discovery = useDiscovery()
// Share & review tab: public link / external reviewers (growth spec; server only, own switches).
const growth = useGrowth()
const shareOn = computed(() => growth.publicApplyOn.value || growth.reviewOn.value)
const tabs = computed<Tab[]>(() => ['overview', 'applicants', 'assignments', ...(discovery.invitationsOn.value ? ['invitations' as const] : []), ...(shareOn.value ? ['share' as const] : []), 'brief'])
const tab = ref<Tab>((route.query.tab as Tab) || 'overview')
watch(() => c.value?.lifecycle, (l) => { if (l === 'DRAFT' && tab.value === 'applicants') tab.value = 'overview' })
const appFilter = ref<'all' | ApplicationStatus>('all')
const shownApps = computed(() => (apps.data.value ?? []).filter((a) => appFilter.value === 'all' || a.status === appFilter.value))
const appStatuses = computed(() => [...new Set((apps.data.value ?? []).map((a) => a.status))])

function refresh() { q.refresh({ silent: true }); apps.refresh({ silent: true }); asg.refresh({ silent: true }); if (docsOn) docsQ.refresh({ silent: true }) }

const publishOpen = ref(false)
const shareOpen = ref(false)
const justPublished = ref(false)
const offerFor = ref<Application | null>(null)
const busy = ref(false)
async function run(fn: () => Promise<unknown>, done?: string) {
  busy.value = true
  try { await fn(); if (done) notify.success(done); refresh() } catch (e) { notify.fromError(e); refresh() } finally { busy.value = false }
}
const recruitment = (a: 'pause' | 'resume' | 'close') => run(() => api.campboard.recruitment(id.value, a), t('cb.campaign.recruitmentChanged'))
async function closeRecruitment() {
  if (await notify.confirm({ title: t('cb.campaign.closeConfirm'), message: t('cb.campaign.closeBody'), tone: 'warning', confirmLabel: t('cb.campaign.close') })) recruitment('close')
}
async function cancelCampaign() {
  if (!(await notify.confirm({ title: t('cb.campaign.cancelConfirm'), message: t('cb.campaign.cancelBody'), tone: 'danger', confirmLabel: t('cb.campaign.cancel') }))) return
  run(() => api.campboard.cancel(id.value, 'Cancelled by the brand'), t('cb.campaign.cancelled'))
}
async function duplicate() {
  busy.value = true
  try { const n = await api.campboard.duplicate(id.value); notify.success(t('cb.campaign.duplicated')); await navigateTo(`/app/campaigns/${n.id}`) } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
const act = (a: Application, action: 'shortlist' | 'reject') => run(() => api.campboard.applicationAction(a.id, action, a.version), action === 'shortlist' ? t('cb.campaign.shortlisted') : t('cb.campaign.rejected'))
const revoke = (a: Application) => run(() => api.campboard.offerAction(a.id, 'revoke'), t('cb.offer.revoked'))
function onPublished(n: Campaign) { publishOpen.value = false; q.data.value = n; refresh(); justPublished.value = true; shareOpen.value = true }
function openShare() { justPublished.value = false; shareOpen.value = true }

// ---- chat with an applicant + private document requests (server only; not in the mock contract) ----
const chat = useChat()
const docsApi = useCreatorDocs()
const docsOn = !useIsMock()
const docsQ = useQuery(() => docsApi.forCampaign(id.value), { watch: docsOn ? [id] : [], immediate: docsOn })
const docsBy = computed(() => new Map((docsQ.data.value?.items ?? []).map((x) => [x.applicationId, x])))
const canRequestDocs = computed(() => docsOn && !!docsQ.data.value?.canRequest)
const LIVE = ['PENDING', 'APPROVED']
const askable = (appId: string) => { const x = docsBy.value.get(appId); return !!x?.requestable && !LIVE.includes(x.request?.status ?? '') }
const askableCount = computed(() => (docsQ.data.value?.items ?? []).filter((x) => askable(x.applicationId)).length)
const docTarget = ref<{ applicationId: string; name: string } | null>(null)
const docPanel = ref(false)
function askDocs(a: Application | null) { docTarget.value = a ? { applicationId: a.id, name: a.creator.displayName } : null; docPanel.value = true }
function docsSent() { docPanel.value = false; docsQ.refresh({ silent: true }) }
const kindsText = (kinds: CreatorDocKind[]) => kinds.map((k) => t(`cb.docs.kinds.${k}`)).join(', ')
const DOC_TONE: Record<string, string> = { PENDING: 'sun', APPROVED: 'success', EXPIRED: 'muted', DECLINED: 'muted', CANCELLED: 'muted', REVOKED: 'danger' }
async function cancelDocs(requestId: string) {
  busy.value = true
  try { await docsApi.cancel(requestId); notify.success(t('cb.docs.cancelled')) } catch (e) { notify.fromError(e) } finally { busy.value = false; docsQ.refresh({ silent: true }) }
}
const chatting = ref<string | null>(null)
async function chatWith(a: Application) {
  chatting.value = a.id
  try { const conv = await chat.ensureInquiry(id.value, a.id); await navigateTo(`/app/messages/${conv.id}`) } catch (e) { notify.fromError(e) } finally { chatting.value = null }
}

const open = computed(() => !!c.value && c.value.lifecycle !== 'DRAFT' && c.value.lifecycle !== 'COMPLETED' && c.value.lifecycle !== 'CANCELLED')
const fill = computed(() => (c.value?.slotLimit ? ratio(c.value.slots.committed, c.value.slotLimit) : null))
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!c" :rows="3" />
    <template v-else>
      <UiPageHeader :title="c.brief.title">
        <template #eyebrow>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <CbBrandMark :name="c.brandName" :color="c.brandColor" :logo="c.brandLogoUrl" :verified="c.brandVerification === 'VERIFIED'" class="text-sm" :size="20" />
            <CbBadge :tone="LIFECYCLE_TONE[c.lifecycle]" :label="t(`cb.lifecycle.${c.lifecycle}`)" />
            <CbBadge v-if="open" :tone="c.recruitmentState === 'OPEN' ? 'brand' : 'muted'" :label="t(`cb.recruitment.${c.recruitmentState}`)" />
          </div>
        </template>
        <button v-if="c.lifecycle === 'DRAFT' && c.caps.manage" type="button" class="btn-primary" @click="publishOpen = true"><Rocket class="size-4" />{{ t('cb.publish.action') }}<template v-if="CAMPBOARD_CONFIG.publishCredits"> · {{ CAMPBOARD_CONFIG.publishCredits }}</template></button>
        <NuxtLink v-if="c.caps.manage && c.lifecycle !== 'COMPLETED' && c.lifecycle !== 'CANCELLED'" :to="`/app/campaigns/new?id=${c.id}`" class="btn-secondary"><Pencil class="size-4" />{{ t('cb.campaign.edit') }}</NuxtLink>
        <button v-if="c.caps.manage && ['RECRUITING', 'ACTIVE'].includes(c.lifecycle)" type="button" class="btn-primary" @click="openShare"><Share2 class="size-4" />{{ t('cbg.shareDialog.button') }}</button>
        <NuxtLink v-if="c.lifecycle !== 'DRAFT'" :to="`/app/campboard/${c.id}`" class="btn-secondary"><Eye class="size-4" />{{ t('cb.campaign.viewListing') }}</NuxtLink>
      </UiPageHeader>

      <!-- recruiting controls -->
      <div v-if="c.caps.manage" v-anim class="-mt-2 mb-5 flex flex-wrap gap-2">
        <button v-if="open && c.recruitmentState === 'OPEN'" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="recruitment('pause')"><CirclePause class="size-4" />{{ t('cb.campaign.pause') }}</button>
        <button v-if="open && c.recruitmentState !== 'OPEN'" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="recruitment('resume')"><CirclePlay class="size-4" />{{ t('cb.campaign.resume') }}</button>
        <button v-if="open && c.recruitmentState !== 'CLOSED'" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="closeRecruitment"><Lock class="size-4" />{{ t('cb.campaign.close') }}</button>
        <button type="button" class="btn-ghost btn-sm" :disabled="busy" @click="duplicate"><Copy class="size-4" />{{ t('cb.campaign.duplicate') }}</button>
        <button v-if="c.lifecycle !== 'COMPLETED' && c.lifecycle !== 'CANCELLED'" type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="cancelCampaign"><Ban class="size-4" />{{ t('cb.campaign.cancel') }}</button>
      </div>

      <nav v-anim class="segmented mb-5 w-full max-w-full overflow-x-auto sm:w-auto" role="tablist">
        <button v-for="x in tabs" :key="x" type="button" role="tab" :aria-selected="tab === x" :aria-pressed="tab === x" @click="tab = x">
          {{ x === 'invitations' ? t('cbd.invitations.tab') : x === 'share' ? t('cbg.share.tab') : t(`cb.campaign.tabs.${x}`) }}
          <span v-if="x === 'applicants' && c.counts.applied" class="ml-1 rounded-full bg-pink/15 px-1.5 text-[0.6875rem] text-pink">{{ c.counts.applied }}</span>
          <span v-if="x === 'assignments' && campaignAsg.length" class="ml-1 rounded-full bg-surface-2 px-1.5 text-[0.6875rem]">{{ campaignAsg.length }}</span>
        </button>
      </nav>

      <!-- ===== overview ===== -->
      <div v-if="tab === 'overview'" class="space-y-4">
        <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <CbMoneyStat :label="t('cb.campaign.slots')" :text="`${c.slots.committed}/${c.slotLimit}`" :icon="Users" tint="#6C4CF5" :hint="t('cb.campaign.slotsLine', { committed: c.slots.committed, reserved: c.slots.reserved, total: c.slotLimit })" />
          <CbMoneyStat :label="t('cb.report.applicants')" :count="c.counts.total" :icon="FileText" tint="#FF6FAE" :hint="`${t('cb.appStatus.APPLIED')} ${c.counts.applied} · ${t('cb.appStatus.SHORTLISTED')} ${c.counts.shortlisted} · ${t('cb.appStatus.OFFERED')} ${c.counts.offered}`" />
          <CbMoneyStat :label="t('cb.campaign.fillRate')" :text="fill === null ? t('cb.common.na') : `${Math.round(fill * 100)}%`" :icon="Star" tint="#2FA86A" />
          <CbMoneyStat :label="t('cb.publish.fee')" :text="c.feeCredits ? t('cb.common.credits', { n: c.feeCredits }) : c.publishedAt || !CAMPBOARD_CONFIG.publishCredits ? t('cb.publish.free') : t('cb.campaign.notPublished')" :icon="Rocket" tint="#FFB23F" :hint="c.publishedAt ? t('cb.campaign.publishedAt', { date: formatDate(c.publishedAt.slice(0, 10), locale) }) : CAMPBOARD_CONFIG.publishCredits ? t('cb.wizard.publishAfter', { n: CAMPBOARD_CONFIG.publishCredits }) : t('cb.wizard.publishAfterFree')" />
        </div>
        <section class="card card-pad">
          <h2 class="font-display text-lg font-bold">{{ t('cb.campaign.money.title') }}</h2>
          <p v-if="!c.caps.finance" class="mt-2 text-sm text-muted">{{ t('cb.campaign.money.financeHidden') }}</p>
          <template v-else>
            <div class="mt-3 flex h-3 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <span class="bg-success" :style="{ width: `${(c.money.paidNetSatang / Math.max(1, c.money.budgetSatang)) * 100}%` }" />
              <span class="bg-sky" :style="{ width: `${(Math.max(0, c.money.committedSatang - c.money.paidNetSatang - c.money.withholdingSatang) / Math.max(1, c.money.budgetSatang)) * 100}%` }" />
              <span class="bg-sun" :style="{ width: `${(c.money.reservedSatang / Math.max(1, c.money.budgetSatang)) * 100}%` }" />
            </div>
            <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 xl:grid-cols-6">
              <div><dt class="text-muted">{{ t('cb.campaign.money.budget') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(c.money.budgetSatang, locale) }}</dd></div>
              <div><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-sun" />{{ t('cb.campaign.money.reserved') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(c.money.reservedSatang, locale) }}</dd></div>
              <div><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-sky" />{{ t('cb.campaign.money.committed') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(c.money.committedSatang, locale) }}</dd></div>
              <div><dt class="flex items-center gap-1.5 text-muted"><span class="size-2 rounded-full bg-success" />{{ t('cb.campaign.money.paid') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(c.money.paidNetSatang, locale) }}</dd></div>
              <div><dt class="text-muted">{{ t('cb.campaign.money.withholding') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(c.money.withholdingSatang, locale) }}</dd></div>
              <div><dt class="text-muted">{{ t('cb.campaign.money.remaining') }}</dt><dd class="font-display text-lg font-bold tabular-nums">{{ formatTHB(c.money.remainingSatang, locale) }}</dd></div>
            </dl>
          </template>
        </section>
        <section class="card card-pad grid gap-3 text-sm sm:grid-cols-3">
          <p><span class="text-muted">{{ t('cb.campaign.briefRevision', { n: c.brief.revisionNumber }) }}</span></p>
          <p v-if="c.sourceContentId"><span class="text-muted">{{ t('cb.campaign.sourceContent') }}:</span> <NuxtLink :to="`/app/content/${c.sourceContentId}`" class="font-semibold text-brand-600 hover:underline dark:text-brand-300">{{ c.sourceContentTitle }}</NuxtLink></p>
          <p><span class="text-muted">{{ t('cb.common.closes', { date: formatDate(c.brief.dates.applicationClosesAt, locale) }) }}</span></p>
        </section>
      </div>

      <!-- ===== applicants ===== -->
      <div v-else-if="tab === 'applicants'">
        <div v-if="appStatuses.length > 1" class="h-scroll mb-3">
          <button type="button" class="chip-toggle" :aria-pressed="appFilter === 'all'" @click="appFilter = 'all'">{{ t('cb.campaign.filterAll') }} · {{ apps.data.value?.length }}</button>
          <button v-for="s in appStatuses" :key="s" type="button" class="chip-toggle" :aria-pressed="appFilter === s" @click="appFilter = s">{{ t(`cb.appStatus.${s}`) }} · {{ apps.data.value?.filter((a) => a.status === s).length }}</button>
        </div>
        <div v-if="canRequestDocs && askableCount" class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3">
          <p class="flex min-w-0 items-center gap-2 text-sm text-muted"><FileLock2 class="size-4 shrink-0 text-brand-600 dark:text-brand-300" />{{ t('cb.docs.privacy', { days: docsQ.data.value?.documentAccessDays ?? 7 }) }}</p>
          <button type="button" class="btn-secondary btn-sm shrink-0" @click="askDocs(null)"><FileLock2 class="size-4" />{{ t('cb.docs.requestAll') }} · {{ askableCount }}</button>
        </div>
        <UiErrorState v-if="apps.error.value" :error="apps.error.value" @retry="apps.refresh()" />
        <UiSkeletonList v-else-if="!apps.data.value" :rows="3" />
        <UiEmptyState v-else-if="!shownApps.length" :icon="Users" :title="t('cb.campaign.noApplicants')" />
        <ul v-else class="grid gap-3 2xl:grid-cols-2">
          <li v-for="(a, i) in shownApps" :key="a.id" v-anim="i" class="card flex flex-col gap-3 p-4 sm:p-5">
            <div class="flex items-start gap-3">
              <UiAvatar :name="a.creator.displayName" :url="a.creator.avatarUrl" :size="44" />
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-center gap-2 font-semibold">{{ a.creator.displayName }}
                  <span v-if="a.creator.identityVerified" class="chip bg-success/12 py-0.5 text-[0.625rem] text-success"><BadgeCheck class="size-3" />{{ t('cb.campaign.identityOk') }}</span>
                </p>
                <p class="text-xs text-muted">{{ a.creator.categories.map((x) => t(`cb.category.${x}`)).join(' · ') }}<template v-if="a.creator.region"> · {{ t(`cb.region.${a.creator.region}`) }}</template></p>
                <p class="mt-0.5 text-xs text-muted">{{ t('cb.campaign.appliedOn', { date: formatDateTime(a.submittedAt, locale), n: a.briefRevision }) }}</p>
              </div>
              <CbBadge :tone="APPLICATION_TONE[a.status]" :label="t(`cb.appStatus.${a.status}`)" />
            </div>
            <div class="flex flex-wrap gap-1.5">
              <a v-for="s in a.creator.socials.filter((x) => a.selectedSocialIds.includes(x.id) || x.ownership === 'VERIFIED')" :key="s.id" :href="s.profileUrl" target="_blank" rel="noopener noreferrer nofollow"
                class="chip border border-line bg-surface py-1 hover:border-brand-300">
                <CbPlatform :platform="s.platform" size="xs" />@{{ s.handle }}
                <span v-if="s.followers !== null" class="text-muted">· {{ compactNumber(s.followers, locale) }} <span class="text-[0.625rem]">({{ t('cb.common.userReported') }})</span></span>
                <BadgeCheck v-if="s.ownership === 'VERIFIED'" class="size-3 text-sky" /><ExternalLink class="size-3 text-muted" />
              </a>
            </div>
            <p v-if="a.pitch" class="rounded-2xl bg-surface-2 px-3 py-2 text-sm">“{{ a.pitch }}”</p>
            <CbgScreeningBox v-if="docsOn" :a="a" :brief="c.brief" :can-review="!!c.caps.review" @changed="refresh" />
            <div v-if="a.offer && (a.status === 'OFFERED' || a.status === 'OFFER_EXPIRED')" class="flex flex-wrap items-center gap-2 rounded-2xl border border-line px-3 py-2 text-sm">
              <CbBadge :tone="OFFER_TONE[a.offer.status]" :label="t(`cb.offerStatus.${a.offer.status}`)" small />
              <b class="tabular-nums">{{ formatTHB(a.offer.netSatang, locale) }}</b><span class="text-xs text-muted">{{ t('cb.offer.net') }}</span>
              <span v-if="a.offer.status === 'PENDING'" class="ml-auto flex items-center gap-1 text-xs text-muted"><Hourglass class="size-3.5" />{{ relativeTime(a.offer.expiresAt, locale) }}</span>
            </div>
            <!-- private documents: what they have on file, and the latest request -->
            <div v-if="docsBy.get(a.id)" class="rounded-2xl border border-line px-3 py-2 text-sm">
              <template v-for="x in [docsBy.get(a.id)!]" :key="x.applicationId">
                <p class="flex flex-wrap items-center gap-2">
                  <FileLock2 class="size-4 shrink-0 text-muted" />
                  <span class="min-w-0 flex-1 text-muted">{{ x.availableKinds.length ? t('cb.docs.has', { kinds: kindsText(x.availableKinds) }) : t('cb.docs.hasNone') }}</span>
                  <CbBadge v-if="x.request" :tone="DOC_TONE[x.request.status] ?? 'muted'" :label="t(`cb.docs.status.${x.request.status}`)" small />
                </p>
                <template v-if="x.request?.status === 'APPROVED'">
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    <a v-for="f in x.request.files" :key="f.id" :href="sharedDocUrl(x.request.id, f.id)" class="chip border border-line bg-surface py-1 hover:border-brand-300" :download="f.filename">
                      <Download class="size-3.5" />{{ f.label || t(`cb.docs.kinds.${f.kind}`) }}
                    </a>
                  </div>
                  <p v-if="x.request.accessExpiresAt" class="mt-1 text-xs text-muted">{{ t('cb.docs.until', { date: formatDateTime(x.request.accessExpiresAt, locale) }) }}</p>
                </template>
                <p v-else-if="x.request?.status === 'PENDING'" class="mt-1 text-xs text-muted">{{ x.request.kinds.length ? t('cb.docs.asks', { kinds: kindsText(x.request.kinds) }) : t('cb.docs.asksAll') }}</p>
              </template>
            </div>
            <div class="flex flex-wrap gap-2">
              <button v-if="chat.enabled.value" type="button" class="btn-secondary btn-sm" :disabled="chatting === a.id" @click="chatWith(a)"><MessageCircle class="size-4" />{{ t('cb.docs.chat') }}</button>
              <template v-if="canRequestDocs && docsBy.get(a.id)">
                <button v-if="askable(a.id)" type="button" class="btn-secondary btn-sm" @click="askDocs(a)"><FileLock2 class="size-4" />{{ docsBy.get(a.id)?.request ? t('cb.docs.askAgain') : t('cb.docs.request') }}</button>
                <button v-else-if="docsBy.get(a.id)?.request?.status === 'PENDING'" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="cancelDocs(docsBy.get(a.id)!.request!.id)">{{ t('cb.docs.cancel') }}</button>
              </template>
              <template v-if="c.caps.review">
                <button v-if="a.status === 'APPLIED'" type="button" class="btn-secondary btn-sm" :disabled="busy" @click="act(a, 'shortlist')"><Star class="size-4" />{{ t('cb.campaign.shortlist') }}</button>
                <button v-if="['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(a.status) && c.lifecycle !== 'CANCELLED'" type="button" class="btn-primary btn-sm" :disabled="busy" @click="offerFor = a"><Send class="size-4" />{{ t('cb.offer.send') }}</button>
                <button v-if="a.status === 'OFFERED'" type="button" class="btn-secondary btn-sm" :disabled="busy" @click="revoke(a)"><Undo2 class="size-4" />{{ t('cb.offer.revoke') }}</button>
                <button v-if="['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(a.status)" type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="act(a, 'reject')"><X class="size-4" />{{ t('cb.campaign.reject') }}</button>
              </template>
              <NuxtLink v-if="a.assignmentId" :to="`/app/assignments/${a.assignmentId}`" class="btn-primary btn-sm">{{ t('cb.campaign.openAssignment') }}<ArrowRight class="size-4" /></NuxtLink>
              <CbDemoPanel v-if="a.status === 'OFFERED'" compact :label="t('cb.demo.simulate')" :target="{ kind: 'application', id: a.id }" @done="refresh" />
            </div>
          </li>
        </ul>
      </div>

      <!-- ===== assignments ===== -->
      <div v-else-if="tab === 'assignments'">
        <UiSkeletonList v-if="!asg.data.value" :rows="2" />
        <UiEmptyState v-else-if="!campaignAsg.length" :icon="Users" :title="t('cb.campaign.noAssignments')" />
        <ul v-else class="grid gap-3 xl:grid-cols-2">
          <li v-for="(a, i) in campaignAsg" :key="a.id" v-anim="i">
            <NuxtLink :to="`/app/assignments/${a.id}`" class="card pressable flex items-center gap-3 p-4 hover:border-brand-300" :class="a.overdue && 'ring-2 ring-danger/30'">
              <UiAvatar :name="a.creatorName" :url="a.creatorAvatarUrl" :size="40" />
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ a.creatorName }}</p>
                <div class="mt-1 flex flex-wrap gap-1.5">
                  <CbBadge small :tone="WORK_TONE[a.workState]" :label="t(`cb.workState.${a.workState}`)" />
                  <CbBadge v-if="a.paymentState !== 'NOT_DUE'" small :tone="PAYMENT_TONE[a.paymentState]" :label="t(`cb.paymentState.${a.paymentState}`)" />
                  <CbBadge v-if="a.overdue" small tone="danger" :label="t('cb.common.overdue')" />
                </div>
              </div>
              <div class="text-right text-xs text-muted">
                <p class="font-display text-base font-bold text-fg tabular-nums">{{ formatTHB(a.netDueSatang, locale) }}</p>
                <p>{{ t('cb.campaign.deliveryLine', { done: a.deliverablesDone, total: a.deliverablesTotal }) }}</p>
              </div>
            </NuxtLink>
          </li>
        </ul>
      </div>

      <!-- ===== invitations (discovery) ===== -->
      <CbCampaignInvitations v-else-if="tab === 'invitations'" :campaign="c" />

      <!-- ===== share & review (growth) ===== -->
      <CbgCampaignShare v-else-if="tab === 'share'" :campaign="c" />

      <!-- ===== brief ===== -->
      <section v-else v-anim class="card card-pad">
        <p class="mb-4 text-xs text-muted">{{ t('cb.campaign.briefRevision', { n: c.brief.revisionNumber }) }}</p>
        <CbBriefDetails :brief="c.brief" />
      </section>

      <CbPublishPanel :open="publishOpen" :campaign="c" @close="publishOpen = false" @published="onPublished" />
      <CbgShareDialog v-if="shareOpen" :open="shareOpen" :campaign="c" :just-published="justPublished" @close="shareOpen = false" />
      <CbDocRequestPanel v-if="docsQ.data.value" :open="docPanel" :campaign-id="c.id" :target="docTarget" :count="askableCount" :days="docsQ.data.value.documentAccessDays" :kinds="docsQ.data.value.kinds" @close="docPanel = false" @sent="docsSent" />
      <CbOfferPanel :open="!!offerFor" :campaign="c" :application="offerFor" @close="offerFor = null" @sent="offerFor = null; refresh()" />
    </template>
  </div>
</template>
