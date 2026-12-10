<script setup lang="ts">
import {
  ArrowRight, BadgeCheck, CalendarDays, Check, ChevronRight, ClipboardCheck, ClipboardList, Gift, Megaphone,
  PenLine, Scale, ShieldCheck, Store, ThumbsUp, UserCheck, UserRound, Users,
} from '@lucide/vue'

/**
 * Public homepage — CampBoard first (plannity-landing-redesign-v2.md §4, §10), in the original
 * landing style: parallax petals, a self-drawing underline, a 3D product preview that flattens on
 * scroll, a scrubbed marquee, sticker cards, a pinned horizontal "how it works" track, features
 * that light up against the sample table, and a word-by-word closing line (useScrollScenes).
 * Every optional block (fees, chat, notifications, rewards) is gated on its own live switch.
 */
const { t, tm } = useLocale()
const mk = useMarketing()
const live = mk.live
const root = ref<HTMLElement | null>(null)
useScrollScenes(root)

useSeoMeta({
  title: () => (live.value ? t('mk.home.seoTitle') : t('mk.home.seoTitleEarly')),
  description: () => (live.value ? t('mk.home.seoDescription') : t('mk.home.seoDescriptionEarly')),
  ogTitle: () => (live.value ? t('mk.home.seoTitle') : t('mk.home.seoTitleEarly')),
  ogDescription: () => (live.value ? t('mk.home.seoDescription') : t('mk.home.seoDescriptionEarly')),
})
useHead({ titleTemplate: '%s' }) // the homepage title is the full brand line

// Hero micro-copy: only statements that are true right now.
const micro = computed(() => [t('mk.fee.draftFree'), ...(mk.applyFree.value ? [t('mk.fee.applyFree')] : []), t('mk.fee.noSub'), t('mk.fee.noCommission')])

const marquee = computed(() => live.value
  ? ['CampBoard', ...['applicants', 'review', 'calendar', 'budget'].map((k) => t(`mk.home.manage.tiles.${k}.t`)), 'Creator Workspace', 'Content Planner']
  : [...tm<string[]>('mk.home.contentWs.labels'), 'Content Planner', 'CampBoard Early Access'])

const problems = computed(() => tm<{ t: string; b: string }[]>('mk.home.problem.cards').map((c, i) => ({ ...c, icon: [Users, ClipboardList, Scale][i]!, color: ['#FF6FAE', '#FFB23F', '#62C5F4'][i]! })))
const flowIcons = [Megaphone, ClipboardList, BadgeCheck, CalendarDays]
const STEP_META = [
  { icon: PenLine, color: '#6C4CF5', art: 'plan' }, { icon: Megaphone, color: '#FF6FAE', art: 'goal' },
  { icon: UserCheck, color: '#FFB23F', art: 'team' }, { icon: ClipboardCheck, color: '#62C5F4', art: 'calendar' },
]
const brandSteps = computed(() => tm<{ t: string; b: string }[]>('mk.home.how.brand').map((s, i) => ({ ...s, ...STEP_META[i]! })))
const trust = computed(() => tm<{ t: string; b: string }[]>('mk.home.trust.points').map((p, i) => ({ ...p, icon: [ClipboardList, BadgeCheck, ShieldCheck, ThumbsUp][i]!, color: ['#6C4CF5', '#A7E66B', '#FF6FAE', '#FFB23F'][i]! })))
const team = [{ i: 'P', c: 'from-pink to-sun' }, { i: 'K', c: 'from-brand-500 to-sky' }, { i: 'M', c: 'from-lime to-sky' }]

const faq = computed(() => mk.faq(live.value
  ? ['what', 'postFee', 'applyFee', 'needPlan', 'pay', 'verified', 'chat', 'credits', 'guarantee']
  : ['what', 'early', 'needPlan', 'credits', 'guarantee']))
onMounted(() => mk.track('landing_view', { location: 'home' }))
</script>

<template>
  <div ref="root">
    <!-- ============================== HERO ============================== -->
    <section class="relative px-5 pb-10 pt-10 sm:px-8 sm:pt-16" data-parallax-root>
      <MarketingPetals name="hero" :count="4" big />

      <div class="mx-auto max-w-5xl text-center">
        <template v-if="live">
          <h1 class="font-display text-[2.6rem] font-bold leading-[1.08] sm:text-6xl lg:text-7xl">
            <span v-anim="1" class="block"><MarketingPhrases :text="t('mk.home.hero.title1')" /></span>
            <span v-anim="2" class="relative inline-block text-gradient">
              {{ t('mk.home.hero.title2') }}
              <Doodle data-underline variant="underline" class="absolute -bottom-3 left-0 h-4 w-full text-sun sm:-bottom-4" />
            </span>
            <span v-anim="3" class="mt-2 block sm:mt-3"><MarketingPhrases :text="t('mk.home.hero.title3')" /></span>
          </h1>
          <p v-anim="4" class="mx-auto mt-8 max-w-2xl text-lg text-muted sm:text-xl">{{ t('mk.home.hero.sub') }}</p>
          <div v-anim="5" class="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <NuxtLink :to="mk.cta.value.brand" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'brand', location: 'hero' })">
              {{ t('mk.cta.startCampaign') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
            </NuxtLink>
            <NuxtLink :to="mk.cta.value.creator" class="btn-secondary btn-lg" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'hero' })">
              <UserRound class="size-5" />{{ t('mk.cta.imCreator') }}
            </NuxtLink>
          </div>
          <p v-anim="6" class="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-muted">
            <span v-for="m in micro" :key="m" class="inline-flex items-center gap-1.5"><Check class="size-4 text-success" />{{ m }}</span>
          </p>
          <p v-if="mk.publishFee.value && !mk.publishFee.value.free" v-anim="7" class="mt-2 text-xs text-muted">
            {{ t('mk.fee.publish', { credits: mk.publishFee.value.credits }) }}<template v-if="mk.publishFee.value.baht">, {{ t('mk.fee.approx', { baht: mk.publishFee.value.baht }) }}</template>
          </p>
        </template>

        <template v-else>
          <span v-anim="{ from: 'pop' }" class="eyebrow">{{ t('mk.home.early.eyebrow') }}</span>
          <h1 v-anim="1" class="relative mt-6 text-balance font-display text-[2.4rem] font-bold leading-[1.1] sm:text-6xl">
            <MarketingPhrases :text="t('mk.home.early.title')" />
          </h1>
          <Doodle data-underline variant="underline" class="mx-auto mt-2 h-4 w-48 text-sun sm:w-72" />
          <p v-anim="2" class="mx-auto mt-6 max-w-2xl text-lg text-muted sm:text-xl">{{ t('mk.home.early.sub') }}</p>
          <div v-anim="3" class="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <NuxtLink :to="mk.cta.value.brand" class="btn-primary btn-lg group" @click="mk.track('audience_cta_clicked', { audience: 'brand', location: 'hero' })">
              {{ t('mk.cta.earlyBrand') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
            </NuxtLink>
            <NuxtLink :to="mk.cta.value.creator" class="btn-secondary btn-lg" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'hero' })">{{ t('mk.cta.earlyCreator') }}</NuxtLink>
          </div>
          <NuxtLink v-anim="4" to="/content-planner" class="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:underline dark:text-brand-300">{{ t('mk.cta.tryPlanner') }}<ChevronRight class="size-4" /></NuxtLink>
          <p v-anim="5" class="mx-auto mt-3 max-w-xl text-xs text-muted">{{ t('mk.home.early.note') }}</p>
        </template>
      </div>

      <!-- Product preview (sample) — tilts flat as you scroll -->
      <!-- data-load-stage: builds up on page load (frame → cards → rows → bars → floating cards), see useScrollScenes. -->
      <div data-preview-wrap data-load-stage class="relative mx-auto mt-14 max-w-6xl [perspective:1400px]">
        <div data-load="frame" class="[transform-style:preserve-3d]">
        <div data-preview class="relative rounded-[2rem] border border-line bg-surface p-3 shadow-[0_40px_120px_-40px_rgba(108,76,245,0.55)] sm:p-5 [transform-style:preserve-3d]">
          <div class="flex items-center gap-2 px-2 pb-4">
            <span class="size-3 rounded-full bg-pink" /><span class="size-3 rounded-full bg-sun" /><span class="size-3 rounded-full bg-lime" />
            <span class="ml-3 rounded-full bg-sun/20 px-3 py-1 text-[0.6875rem] font-bold text-amber-700 dark:text-sun">{{ t('mk.demo') }}</span>
          </div>
          <div class="mx-auto max-w-4xl">
            <MarketingCampaignMock v-if="live" framed />
            <MarketingPlannerMock v-else />
          </div>
        </div>
        </div>
        <template v-if="live">
          <div v-parallax="-70" class="absolute -left-4 top-1/3 hidden rotate-[-6deg] md:block">
            <div data-load="float" class="rounded-2xl border border-line bg-surface px-4 py-3 shadow-pop">
              <p class="text-xs text-muted">{{ t('mk.home.mock.floatStatus') }}</p>
              <p class="font-display text-xl font-bold text-brand-500">{{ t('mk.home.mock.floatStatusValue') }}</p>
            </div>
          </div>
          <div v-parallax="-130" class="absolute -right-3 bottom-10 hidden rotate-[5deg] md:block">
            <div data-load="float" class="rounded-2xl bg-ink px-4 py-3 text-white shadow-pop">
              <p class="text-xs text-white/70">{{ t('mk.home.mock.floatTeam') }}</p>
              <div class="mt-1 flex items-center">
                <span v-for="(m, i) in team" :key="m.i" data-load="pop" class="grid size-8 place-items-center rounded-full bg-gradient-to-br font-display text-xs font-bold text-white ring-2 ring-ink" :class="[m.c, i ? '-ml-2' : '']">{{ m.i }}</span>
              </div>
            </div>
          </div>
        </template>
      </div>
    </section>

    <!-- ============================== MARQUEE ============================== -->
    <MarketingMarquee :words="marquee" />

    <template v-if="live">
      <!-- ============================== PROBLEM → VALUE (sticker cards) ============================== -->
      <section class="mx-auto max-w-7xl px-5 py-16 sm:px-8">
        <MarketingSectionHead :eyebrow="t('mk.home.problem.eyebrow')" :title="t('mk.home.problem.title')" :sub="t('mk.home.problem.sub')" />
        <div class="mt-10"><MarketingStickers :items="problems" /></div>
        <!-- Manual flow: you post, creators apply on CampBoard. Plain labels, no partner logos. -->
        <ol v-anim class="mt-8 grid gap-2 rounded-3xl border border-dashed border-line p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-4">
          <li v-for="(f, i) in tm<string[]>('mk.home.problem.flow')" :key="f" class="flex items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm font-semibold">
            <component :is="flowIcons[i]" class="size-4 shrink-0 text-brand-500" /><span class="min-w-0 flex-1"><MarketingPhrases :text="f" /></span>
            <ChevronRight v-if="i < 3" class="size-4 shrink-0 text-muted max-sm:rotate-90" aria-hidden="true" />
          </li>
        </ol>
        <p v-anim class="mt-3 text-xs text-muted">{{ t('mk.home.problem.flowNote') }}</p>
      </section>

      <!-- ============================== TWO PATHS ============================== -->
      <section class="relative mx-auto max-w-7xl px-5 py-16 sm:px-8" data-parallax-root>
        <MarketingSectionHead :eyebrow="t('mk.home.paths.eyebrow')" :title="t('mk.home.paths.title')" center />
        <div class="mt-10 grid gap-5 lg:grid-cols-2">
          <article v-anim="{ from: 'left' }" class="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-500 to-brand-700 p-7 text-white sm:p-10">
            <Doodle v-parallax="{ y: -60, rotate: 40 }" variant="petal" class="pointer-events-none absolute -right-12 -top-12 size-48 text-white/10" />
            <span class="chip bg-white/15 text-white"><Store class="size-3.5" />{{ t('mk.home.paths.brand.tag') }}</span>
            <h3 class="mt-4 font-display text-2xl font-bold sm:text-3xl"><MarketingPhrases :text="t('mk.home.paths.brand.title')" /></h3>
            <ul class="mt-5 space-y-2.5">
              <li v-for="p in tm<string[]>('mk.home.paths.brand.points')" :key="p" class="flex items-start gap-2.5"><Check class="mt-1 size-4 shrink-0 text-sun" />{{ p }}</li>
            </ul>
            <div class="mt-8 flex flex-wrap gap-3">
              <NuxtLink :to="mk.cta.value.brand" class="btn btn-lg bg-white font-bold text-brand-600 hover:-translate-y-0.5 hover:bg-white/90" @click="mk.track('audience_cta_clicked', { audience: 'brand', location: 'paths' })">{{ t('mk.cta.startCampaign') }}<ArrowRight class="size-5" /></NuxtLink>
              <NuxtLink to="/brands" class="btn btn-lg text-white hover:bg-white/10">{{ t('mk.cta.learnMore') }}</NuxtLink>
            </div>
          </article>
          <article v-anim="{ from: 'right' }" class="card relative overflow-hidden rounded-[2rem] p-7 sm:p-10">
            <Doodle v-parallax="{ y: -60, rotate: -40 }" variant="petal" class="pointer-events-none absolute -right-12 -top-12 size-48 text-pink/15" />
            <span class="chip bg-pink/15 text-pink"><UserRound class="size-3.5" />{{ t('mk.home.paths.creator.tag') }}</span>
            <h3 class="mt-4 font-display text-2xl font-bold sm:text-3xl"><MarketingPhrases :text="t('mk.home.paths.creator.title')" /></h3>
            <ul class="mt-5 space-y-2.5">
              <li v-for="p in tm<string[]>('mk.home.paths.creator.points')" :key="p" class="flex items-start gap-2.5"><Check class="mt-1 size-4 shrink-0 text-success" />{{ p }}</li>
            </ul>
            <p class="mt-4 text-sm text-muted">{{ t('mk.home.paths.creator.note') }}</p>
            <div class="mt-8 flex flex-wrap gap-3">
              <NuxtLink :to="mk.cta.value.creator" class="btn-primary btn-lg" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'paths' })">{{ t('mk.cta.becomeCreator') }}<ArrowRight class="size-5" /></NuxtLink>
              <NuxtLink to="/creators" class="btn-ghost btn-lg">{{ t('mk.cta.learnMore') }}</NuxtLink>
            </div>
          </article>
        </div>
      </section>

      <!-- ============================== HOW IT WORKS (pinned horizontal track) ============================== -->
      <MarketingHowTrack id="how" :eyebrow="t('mk.home.how.eyebrow')" :title="t('mk.home.how.title')" :steps="brandSteps">
        <template #end>
          <div class="grid h-40 place-items-center rounded-2xl bg-white/90 p-4 lg:h-48">
            <img src="/illustrations/how-done.svg" alt="" aria-hidden="true" loading="lazy" decoding="async" class="h-full w-auto max-w-full object-contain">
          </div>
          <p class="mt-6 flex items-start gap-3 font-display text-2xl font-bold lg:text-3xl">{{ t('mk.home.how.done') }}</p>
          <div class="mt-6 flex flex-wrap gap-2">
            <NuxtLink :to="mk.cta.value.brand" class="inline-flex w-fit items-center gap-2 rounded-2xl bg-white px-5 py-3 font-bold text-brand-600">{{ t('mk.cta.startCampaign') }}<ArrowRight class="size-4" /></NuxtLink>
            <NuxtLink to="/creators" class="inline-flex w-fit items-center gap-1 rounded-2xl px-3 py-3 text-sm font-bold text-white hover:bg-white/10">{{ t('mk.home.how.creatorLink') }}<ChevronRight class="size-4" /></NuxtLink>
          </div>
        </template>
      </MarketingHowTrack>
      <p v-anim class="mx-auto -mt-4 flex max-w-7xl items-start gap-2 px-5 text-sm text-muted sm:px-8"><Scale class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('mk.pay') }}</p>

      <!-- ============================== DISCOVERY (members only) ============================== -->
      <MarketingDiscover />

      <MarketingStatement :text="t('mk.statement.home')" />

      <!-- ============================== MANAGEMENT: features light up against the sample table ============================== -->
      <MarketingManageShowcase />

      <!-- ============================== CREATOR WORKSPACE ============================== -->
      <section class="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2" data-parallax-root>
        <MarketingPetals name="creator-ws" :count="2" />
        <MarketingSectionHead :eyebrow="t('mk.home.creatorWs.eyebrow')" :title="t('mk.home.creatorWs.title')" :sub="t('mk.home.creatorWs.body')">
          <NuxtLink v-anim="3" :to="mk.cta.value.creator" class="btn-primary btn-lg mt-7" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'creator_workspace' })">{{ t('mk.cta.creatorWorkspace') }}<ArrowRight class="size-5" /></NuxtLink>
        </MarketingSectionHead>
        <div data-preview-wrap class="[perspective:1400px]">
          <div data-preview class="[transform-style:preserve-3d]"><MarketingEarningsMock /></div>
        </div>
      </section>
    </template>

    <!-- ============================== CONTENT WORKSPACE (live product in both modes) ============================== -->
    <section class="relative mx-auto grid max-w-7xl items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2" data-parallax-root>
      <MarketingPetals name="content-ws" :count="2" />
      <div data-preview-wrap class="order-last [perspective:1400px] lg:order-first">
        <div data-preview class="[transform-style:preserve-3d]"><MarketingPlannerMock /></div>
      </div>
      <MarketingSectionHead :eyebrow="t('mk.home.contentWs.eyebrow')" :title="t('mk.home.contentWs.title')" :sub="t('mk.home.contentWs.body')">
        <ul v-anim="3" class="mt-5 flex flex-wrap gap-2">
          <li v-for="l in tm<string[]>('mk.home.contentWs.labels')" :key="l" class="chip border border-line bg-surface px-3 py-1.5 text-fg">{{ l }}</li>
        </ul>
        <p v-anim="4" class="mt-3 text-xs text-muted">{{ t('mk.home.contentWs.teamNote') }}</p>
        <div v-anim="5" class="mt-7 flex flex-wrap gap-3">
          <NuxtLink :to="mk.cta.value.planner" class="btn-primary btn-lg" @click="mk.track('audience_cta_clicked', { audience: 'planner', location: 'content_workspace' })">{{ t('mk.cta.planFree') }}<ArrowRight class="size-5" /></NuxtLink>
          <NuxtLink to="/content-planner" class="btn-ghost btn-lg">{{ t('mk.cta.learnMore') }}</NuxtLink>
        </div>
      </MarketingSectionHead>
    </section>

    <!-- ============================== REWARDS (only when the Rewards Center is on) ============================== -->
    <section v-if="mk.features.rewards" class="mx-auto max-w-7xl px-5 py-16 sm:px-8" data-parallax-root>
      <div v-anim class="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-sun/25 via-pink/15 to-brand-500/15 p-7 sm:p-12">
        <Doodle v-parallax="{ y: -90, rotate: -35 }" variant="petal" class="pointer-events-none absolute -bottom-16 -left-10 size-44 text-pink/25" />
        <div class="relative grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
          <MarketingSectionHead :eyebrow="t('mk.home.rewards.eyebrow')" :title="t('mk.home.rewards.title')" :sub="t('mk.home.rewards.body')">
            <p v-if="mk.features.referrals" v-anim="3" class="mt-4 flex items-start gap-2 text-sm font-semibold"><Users class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('mk.home.rewards.referral') }}</p>
            <NuxtLink v-anim="4" :to="mk.cta.value.rewards" class="btn-primary btn-lg mt-7">{{ t('mk.cta.rewards') }}<Gift class="size-5" /></NuxtLink>
          </MarketingSectionHead>
          <p class="rounded-3xl bg-surface/80 p-5 text-sm text-muted backdrop-blur">{{ t('mk.home.rewards.terms') }}</p>
        </div>
      </div>
    </section>

    <!-- ============================== PRICING PREVIEW (campaign fee first, plans second) ============================== -->
    <section id="pricing" class="mx-auto max-w-7xl scroll-mt-24 px-5 py-16 sm:px-8">
      <template v-if="live">
        <div class="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
          <MarketingSectionHead :eyebrow="t('mk.home.pricing.eyebrow')" :title="t('mk.home.pricing.title')" :sub="t('mk.home.pricing.body')">
            <NuxtLink v-anim="3" to="/pricing" class="btn-secondary btn-lg mt-7" @click="mk.track('pricing_viewed', { location: 'home' })">{{ t('mk.cta.seePricing') }}<ArrowRight class="size-5" /></NuxtLink>
          </MarketingSectionHead>
          <div v-anim="{ from: 'right' }"><MarketingFeeCard /></div>
        </div>
        <div class="mx-auto mt-20 max-w-2xl text-center">
          <h3 v-anim class="section-title text-3xl sm:text-4xl"><MarketingPhrases :text="t('mk.home.pricing.plansTitle')" /></h3>
          <p v-anim="1" class="mt-3 text-muted">{{ t('mk.home.pricing.plansBody') }}</p>
        </div>
      </template>
      <MarketingSectionHead v-else :eyebrow="t('mk.home.pricing.eyebrow')" :title="t('mk.pricing.plans.title')" :sub="t('mk.home.pricing.plansBody')" center />
      <div class="mt-12"><BillingPlanCards /></div>
    </section>

    <!-- ============================== TRUST (sticker cards) ============================== -->
    <section v-if="live" class="mx-auto max-w-7xl px-5 py-16 sm:px-8">
      <MarketingSectionHead :eyebrow="t('mk.home.trust.eyebrow')" :title="t('mk.home.trust.title')" :sub="t('mk.home.trust.body')" />
      <div class="mt-10"><MarketingStickers :items="trust" :cols="4" /></div>
    </section>

    <MarketingFaq :items="faq" />
    <MarketingFinalCta />
  </div>
</template>
