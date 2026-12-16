<script setup lang="ts">
import { ArrowRight, BarChart3, Briefcase, CalendarClock, ClipboardList, Plus, Search, Store, UserRound, Users, Wallet } from '@lucide/vue'
import type { Application, AssignmentSummary, Campaign, CampaignLifecycle } from '~/types/campboard'

// My Campaigns (spec §3): hiring side (brand-scoped) or creator side, switchable without signing out.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('cb.campaigns.title') })
const api = useApi()
const cb = useCampboard()
const brands = useBrands()
const route = useRoute()
onMounted(() => { cb.load(); brands.load() })

const view = computed(() => cb.view.value)

// ---------------------------------------------------------------- hiring
const brandFilter = ref<string>('all')
const brandId = computed(() => (brandFilter.value === 'all' ? null : brandFilter.value))
const campaigns = useQuery(() => api.campboard.campaigns(brandId.value), { watch: [brandId] })
const hiringAsg = useQuery(() => api.campboard.assignments('hiring', brandId.value), { watch: [brandId] })
const overview = useQuery(() => api.campboard.overview(brandId.value), { watch: [brandId] })
const showOverview = ref(false)
type HTab = CampaignLifecycle
const H_TABS: HTab[] = ['RECRUITING', 'ACTIVE', 'DRAFT', 'COMPLETED', 'CANCELLED']
const tabQuery = typeof route.query.tab === 'string' ? route.query.tab : ''
const hTab = ref<HTab>((H_TABS as string[]).includes(tabQuery) ? (tabQuery as HTab) : 'RECRUITING')
const tabOf = (c: Campaign): HTab => (c.lifecycle === 'PAUSED' ? 'RECRUITING' : c.lifecycle === 'ACTIVE' && c.recruitmentState === 'OPEN' ? 'RECRUITING' : c.lifecycle)
const hCount = (tab: HTab) => (campaigns.data.value ?? []).filter((c) => tabOf(c) === tab).length
const hShown = computed(() => (campaigns.data.value ?? []).filter((c) => tabOf(c) === hTab.value))
const reviewCount = (id: string) => (hiringAsg.data.value ?? []).filter((a) => a.campaignId === id && a.workState === 'IN_REVIEW').length
const manageable = computed(() => brands.active.value.filter((b) => ['owner', 'admin', 'editor'].includes(b.myRole)))
const brandOpts = computed(() => [{ value: 'all', label: t('cb.campaigns.allBrands') }, ...brands.active.value.map((b) => ({ value: b.id, label: b.name, color: b.color }))])
watch(() => campaigns.data.value, (list) => {
  // Land on the first tab that has something.
  if (list?.length && !hCount(hTab.value) && !route.query.tab) hTab.value = H_TABS.find((x) => hCount(x)) ?? hTab.value
}, { once: true })

// ---------------------------------------------------------------- creator
type CTab = 'applied' | 'offers' | 'active' | 'awaitingPayment' | 'completed' | 'external'
const C_TABS: CTab[] = ['applied', 'offers', 'active', 'awaitingPayment', 'completed', 'external']
const cTab = ref<CTab>((C_TABS as string[]).includes(tabQuery) ? (tabQuery as CTab) : 'active')
const myApps = useQuery(() => api.campboard.myApplications(), { immediate: false })
const myAsg = useQuery(() => api.campboard.assignments('creator'), { immediate: false })
const jobs = useQuery(() => api.campboard.externalJobs(), { immediate: false })
const profile = useQuery(() => api.campboard.creator.me(), { immediate: false })
watch(view, (v) => { if (v === 'creator') { myApps.refresh(); myAsg.refresh(); jobs.refresh(); profile.refresh() } }, { immediate: true })
const settled = (a: AssignmentSummary) => a.paymentState === 'CONFIRMED' || a.paymentState === 'NOT_REQUIRED'
const cTabOfAsg = (a: AssignmentSummary): CTab => a.workState === 'COMPLETED' || (a.workState === 'CANCELLED' && settled(a)) ? 'completed'
  : a.workState === 'DELIVERED' || a.workState === 'CANCELLED' ? 'awaitingPayment' : 'active'
const appsIn = (tab: CTab): Application[] => (myApps.data.value ?? []).filter((a) => (tab === 'applied' ? ['APPLIED', 'SHORTLISTED'].includes(a.status) : tab === 'offers' ? a.status === 'OFFERED' : false))
const asgIn = (tab: CTab) => (myAsg.data.value ?? []).filter((a) => cTabOfAsg(a) === tab)
const cCount = (tab: CTab) => (tab === 'external' ? jobs.data.value?.length ?? 0 : appsIn(tab).length + asgIn(tab).length)
const creatorLoading = computed(() => !myApps.loaded.value || !myAsg.loaded.value)
watch(creatorLoading, (l) => { if (!l && !cCount(cTab.value) && !route.query.tab) cTab.value = C_TABS.find((x) => cCount(x)) ?? cTab.value })
// The open tab lives in the URL, so Back from a workroom or campaign lands on the same tab.
// Picking a tab writes it; the automatic "first tab with something" choice does not.
function pickTab(tab: HTab | CTab) {
  if (view.value === 'hiring') hTab.value = tab as HTab
  else cTab.value = tab as CTab
  navigateTo({ query: { ...route.query, tab } }, { replace: true })
}
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('cb.campaigns.title')" :subtitle="view === 'creator' ? t('cb.campaigns.subtitleCreator') : t('cb.campaigns.subtitleHiring')">
      <CbViewSwitch class="max-sm:hidden" />
      <NuxtLink v-if="view === 'hiring' && manageable.length" to="/app/campaigns/new" class="btn-primary"><Plus class="size-4" />{{ t('cb.campaigns.new') }}</NuxtLink>
      <NuxtLink v-else-if="view === 'creator'" to="/app/campboard" class="btn-primary"><Search class="size-4" />{{ t('cb.campaigns.browse') }}</NuxtLink>
    </UiPageHeader>
    <CbViewSwitch class="mb-4 w-full sm:hidden" />

    <!-- ============================ HIRING ============================ -->
    <template v-if="view === 'hiring'">
      <div v-anim class="mb-4 flex flex-wrap items-center gap-2">
        <div class="flex min-w-0 flex-1 flex-wrap gap-2 max-sm:basis-full sm:flex-nowrap sm:overflow-x-auto sm:overscroll-x-contain [scrollbar-width:none]" role="tablist" :aria-label="t('cb.campaigns.title')">
          <button v-for="x in H_TABS" :key="x" type="button" role="tab" :aria-selected="hTab === x" class="chip shrink-0 gap-1.5 px-3.5 py-2 text-sm"
            :class="hTab === x ? 'bg-brand-500 text-white shadow-pop' : 'bg-surface text-muted hover:text-fg'" @click="pickTab(x)">
            {{ t(`cb.campaigns.tabs.${x}`) }}<span class="rounded-full px-1.5 text-[0.6875rem]" :class="hTab === x ? 'bg-white/25' : 'bg-surface-2'">{{ hCount(x) }}</span>
          </button>
        </div>
        <UiSelect v-if="brands.active.value.length > 1" v-model="brandFilter" size="pill" :active="brandFilter !== 'all'" :options="brandOpts" :aria-label="t('cb.campaigns.allBrands')" />
        <button type="button" class="chip-toggle py-2" :aria-pressed="showOverview" @click="showOverview = !showOverview"><BarChart3 class="size-4" />{{ t('cb.campaigns.overview') }}</button>
      </div>

      <div v-if="showOverview" v-anim class="mb-6">
        <UiErrorState v-if="overview.error.value" :error="overview.error.value" compact @retry="overview.refresh()" />
        <div v-else-if="!overview.data.value" class="skeleton h-48" />
        <CbHiringOverview v-else :o="overview.data.value" />
      </div>

      <UiErrorState v-if="campaigns.error.value" :error="campaigns.error.value" @retry="campaigns.refresh()" />
      <UiSkeletonList v-else-if="!campaigns.ready.value" :rows="3" />
      <UiEmptyState v-else-if="!hShown.length" :icon="Briefcase" :title="t('cb.campaigns.empty')" :message="CAMPBOARD_CONFIG.publishCredits ? t('cb.campaigns.emptyHiring', { n: CAMPBOARD_CONFIG.publishCredits }) : t('cb.campaigns.emptyHiringFree')">
        <NuxtLink v-if="manageable.length" to="/app/campaigns/new" class="btn-primary"><Plus class="size-4" />{{ t('cb.campaigns.new') }}</NuxtLink>
      </UiEmptyState>
      <ul v-else class="grid gap-3 xl:grid-cols-2">
        <li v-for="(c, i) in hShown" :key="c.id" v-anim="i">
          <NuxtLink :to="`/app/campaigns/${c.id}`" class="card pressable flex h-full flex-col gap-3 p-4 transition hover:border-brand-300 sm:p-5">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <CbBrandMark :name="c.brandName" :color="c.brandColor" :logo="c.brandLogoUrl" class="text-xs text-muted" :size="18" />
                <p class="mt-1 truncate font-display text-lg font-bold">{{ c.brief.title }}</p>
              </div>
              <div class="flex shrink-0 flex-col items-end gap-1">
                <CbBadge :tone="LIFECYCLE_TONE[c.lifecycle]" :label="t(`cb.lifecycle.${c.lifecycle}`)" />
                <CbBadge v-if="c.lifecycle !== 'DRAFT' && c.lifecycle !== 'COMPLETED' && c.lifecycle !== 'CANCELLED'" small :tone="c.recruitmentState === 'OPEN' ? 'brand' : 'muted'" :label="t(`cb.recruitment.${c.recruitmentState}`)" />
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <span class="flex items-center gap-1"><CbPlatform v-for="p in platformsOfBrief(c.brief)" :key="p" :platform="p" size="xs" /></span>
              <span class="flex items-center gap-1"><Users class="size-3.5" />{{ t('cb.campaigns.applicants', { n: c.counts.total }) }}<b v-if="c.counts.applied" class="text-pink">· {{ t('cb.campaigns.newApplicants', { n: c.counts.applied }) }}</b></span>
              <span>{{ t('cb.common.slots', { open: c.slotLimit - c.slots.committed - c.slots.reserved, total: c.slotLimit }) }}</span>
              <span v-if="c.caps.finance" class="flex items-center gap-1"><Wallet class="size-3.5" />{{ t('cb.campaigns.budget', { amount: formatTHB(c.money.budgetSatang, locale) }) }}</span>
              <span class="flex items-center gap-1"><CalendarClock class="size-3.5" />{{ t('cb.common.closes', { date: formatDate(c.brief.dates.applicationClosesAt, locale, { day: 'numeric', month: 'short' }) }) }}</span>
              <b v-if="reviewCount(c.id)" class="chip bg-sky/15 py-0.5 text-sky-700 dark:text-sky">{{ t('cb.campaigns.toReview', { n: reviewCount(c.id) }) }}</b>
            </div>
            <div v-if="c.slotLimit" class="flex h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <span class="bg-success" :style="{ width: `${(c.slots.committed / c.slotLimit) * 100}%` }" />
              <span class="bg-sun" :style="{ width: `${(c.slots.reserved / c.slotLimit) * 100}%` }" />
            </div>
          </NuxtLink>
        </li>
      </ul>
    </template>

    <!-- ============================ CREATOR ============================ -->
    <template v-else>
      <UiEmptyState v-if="profile.loaded.value && !profile.data.value" :icon="UserRound" :title="t('cb.campaigns.noCreatorProfile')" :message="t('cb.campaigns.noCreatorProfileBody')">
        <NuxtLink to="/app/creator/profile" class="btn-primary">{{ t('cb.campaigns.createProfile') }}</NuxtLink>
      </UiEmptyState>
      <template v-else>
        <div v-anim class="mb-4 flex flex-wrap gap-2 sm:flex-nowrap sm:overflow-x-auto sm:overscroll-x-contain [scrollbar-width:none]" role="tablist" :aria-label="t('cb.campaigns.title')">
          <button v-for="x in C_TABS" :key="x" type="button" role="tab" :aria-selected="cTab === x" class="chip shrink-0 gap-1.5 px-3.5 py-2 text-sm"
            :class="cTab === x ? 'bg-brand-500 text-white shadow-pop' : 'bg-surface text-muted hover:text-fg'" @click="pickTab(x)">
            {{ t(`cb.campaigns.creatorTabs.${x}`) }}<span class="rounded-full px-1.5 text-[0.6875rem]" :class="cTab === x ? 'bg-white/25' : 'bg-surface-2'">{{ cCount(x) }}</span>
          </button>
        </div>

        <UiErrorState v-if="myApps.error.value || myAsg.error.value" :error="myApps.error.value ?? myAsg.error.value" @retry="myApps.refresh(); myAsg.refresh()" />
        <UiSkeletonList v-else-if="creatorLoading" :rows="3" />

        <template v-else-if="cTab === 'external'">
          <div class="mb-3 flex justify-end"><NuxtLink to="/app/creator/external-jobs/new" class="btn-secondary btn-sm"><Plus class="size-4" />{{ t('cb.campaigns.addExternal') }}</NuxtLink></div>
          <UiEmptyState v-if="!jobs.data.value?.length" :icon="ClipboardList" :title="t('cb.earnings.noJobs')" :message="t('cb.earnings.noJobsBody')" />
          <ul v-else class="grid gap-3 xl:grid-cols-2">
            <li v-for="(j, i) in jobs.data.value" :key="j.id" v-anim="i">
              <NuxtLink :to="`/app/creator/external-jobs/${j.id}`" class="card pressable flex items-center gap-3 p-4 hover:border-brand-300">
                <div class="min-w-0 flex-1">
                  <p class="text-xs text-muted">{{ j.clientName }} · {{ t(`cb.source.${j.source}`) }}</p>
                  <p class="truncate font-semibold">{{ j.title }}</p>
                  <p class="mt-1 text-xs text-muted">{{ t('cb.common.selfReported') }}<template v-if="j.dueDate"> · {{ t('cb.common.due', { date: formatDate(j.dueDate, locale, { day: 'numeric', month: 'short' }) }) }}</template></p>
                </div>
                <div class="text-right">
                  <p v-if="j.netDueSatang !== null" class="font-display font-bold tabular-nums">{{ formatTHB(j.netDueSatang, locale) }}</p>
                  <CbBadge small :tone="j.status === 'PAID' ? 'success' : j.status === 'DELIVERED' ? 'sun' : j.status === 'CANCELLED' ? 'muted' : 'brand'" :label="t(`cb.jobStatus.${j.status}`)" />
                </div>
              </NuxtLink>
            </li>
          </ul>
        </template>

        <UiEmptyState v-else-if="!cCount(cTab)" :icon="Store" :title="t('cb.campaigns.empty')" :message="t('cb.campaigns.emptyCreator')">
          <NuxtLink to="/app/campboard" class="btn-primary">{{ t('cb.campaigns.browse') }}</NuxtLink>
        </UiEmptyState>

        <ul v-else class="grid gap-3 xl:grid-cols-2">
          <li v-for="(a, i) in appsIn(cTab)" :key="a.id" v-anim="i">
            <NuxtLink :to="`/app/campboard/${a.campaignId}`" class="card pressable flex items-center gap-3 p-4 hover:border-brand-300">
              <div class="min-w-0 flex-1">
                <CbBrandMark :name="a.brandName" :color="a.brandColor" :logo="a.brandLogoUrl" class="text-xs text-muted" :size="18" />
                <p class="mt-1 truncate font-semibold">{{ a.campaignTitle }}</p>
                <p class="mt-1 text-xs text-muted">{{ formatDateTime(a.submittedAt, locale) }}</p>
              </div>
              <div class="flex flex-col items-end gap-1">
                <CbBadge :tone="APPLICATION_TONE[a.status]" :label="t(`cb.appStatus.${a.status}`)" />
                <span v-if="a.state === 'selected' || a.state === 'result_unconfirmed'" class="text-[0.6875rem]" :class="a.state === 'selected' ? 'text-success' : 'text-muted'">{{ t(`cbg.state.${a.state}`) }}</span>
                <span v-if="a.offer?.status === 'PENDING'" class="font-display font-bold tabular-nums">{{ formatTHB(a.offer.netSatang, locale) }}</span>
              </div>
              <ArrowRight class="size-4 text-muted" />
            </NuxtLink>
          </li>
          <li v-for="(a, i) in asgIn(cTab)" :key="a.id" v-anim="i">
            <NuxtLink :to="`/app/assignments/${a.id}`" class="card pressable flex items-center gap-3 p-4 hover:border-brand-300" :class="a.overdue && 'ring-2 ring-danger/30'">
              <div class="min-w-0 flex-1">
                <CbBrandMark :name="a.brandName" :color="a.brandColor" :logo="a.brandLogoUrl" class="text-xs text-muted" :size="18" />
                <p class="mt-1 truncate font-semibold">{{ a.campaignTitle }}</p>
                <div class="mt-1.5 flex flex-wrap gap-1.5">
                  <CbBadge small :tone="WORK_TONE[a.workState]" :label="t(`cb.workState.${a.workState}`)" />
                  <CbBadge v-if="a.paymentState !== 'NOT_DUE'" small :tone="PAYMENT_TONE[a.paymentState]" :label="t(`cb.paymentState.${a.paymentState}`)" />
                  <span v-if="a.nextDueDate" class="chip bg-surface-2 py-0.5 text-[0.625rem]" :class="a.overdue ? 'text-danger' : 'text-muted'">{{ a.overdue ? t('cb.common.overdue') : t('cb.common.due', { date: formatDate(a.nextDueDate, locale, { day: 'numeric', month: 'short' }) }) }}</span>
                </div>
              </div>
              <div class="text-right">
                <p class="font-display font-bold tabular-nums">{{ a.netDueSatang ? formatTHB(a.netDueSatang, locale) : t('cb.common.noCash') }}</p>
                <p class="text-xs text-muted">{{ t('cb.campaign.deliveryLine', { done: a.deliverablesDone, total: a.deliverablesTotal }) }}</p>
              </div>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </template>
  </div>
</template>
