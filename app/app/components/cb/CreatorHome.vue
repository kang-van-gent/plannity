<script setup lang="ts">
import { ArrowRight, CalendarClock, ChevronRight, Compass, Gift, TriangleAlert, UserRound } from '@lucide/vue'
import type { AssignmentSummary, CreatorProfile } from '~/types/campboard'

// Home in creator view (mobile spec §4.2 /app): what to do next and when it's due, then the way to
// new work. A creator with nothing going on is sent to find jobs, never to create a brand.
const props = defineProps<{ greeting: string }>()
const { t, locale } = useLocale()
const api = useApi()
const profileQ = useQuery<CreatorProfile | null>(() => api.campboard.creator.me())
const workQ = useQuery<AssignmentSummary[]>(() => api.campboard.assignments('creator'))
const sumQ = useQuery(() => api.campboard.summary())
const profile = computed(() => profileQ.data.value ?? null)
const ready = computed(() => {
  const p = profile.value
  return !!p && p.ageConfirmed && !!p.termsAcceptedAt && p.identity.status === 'VERIFIED' && p.socials.some(usableSocial)
})
const DONE = new Set(['COMPLETED', 'CANCELLED'])
/** Open work, most urgent first: overdue, then by due date, undated last. */
const work = computed(() => (workQ.data.value ?? []).filter((a) => !DONE.has(a.workState))
  .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.nextDueDate ?? '9999').localeCompare(b.nextDueDate ?? '9999')))
const stats = computed(() => sumQ.data.value?.creator ?? null)
const loading = computed(() => !profileQ.loaded.value || !workQ.loaded.value)
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="font-display text-[1.75rem] font-bold leading-snug sm:text-3xl">{{ props.greeting }}</h1>
      <p class="mt-1 text-muted">{{ work.length ? t('cb.home.subtitleWork', { n: work.length }) : t('cb.home.subtitle') }}</p>
    </div>

    <AppNewsBanners class="!mb-0" />
    <TeamInvitationsBanner />

    <UiSkeletonList v-if="loading" :rows="3" />
    <template v-else>
      <!-- profile first when it isn't set up or can't apply yet -->
      <NuxtLink v-if="!profile || !ready" to="/app/creator/profile" class="flex items-center gap-4 rounded-3xl bg-gradient-to-br from-brand-500 to-brand-600 p-5 text-white shadow-pop">
        <span class="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/20"><UserRound class="size-6" /></span>
        <span class="min-w-0 flex-1">
          <span class="block font-display text-lg font-bold leading-snug">{{ profile ? t('cb.home.finishTitle') : t('cb.home.setupTitle') }}</span>
          <span class="block text-sm text-white/85">{{ profile ? t('cb.home.finishBody') : t('cb.home.setupBody') }}</span>
        </span>
        <ChevronRight class="size-5 shrink-0" />
      </NuxtLink>

      <CbInvitationsInbox />

      <!-- next work -->
      <section v-if="work.length" class="card overflow-hidden">
        <div class="flex items-center justify-between gap-2 px-5 pt-5">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><CalendarClock class="size-5 text-brand-500" />{{ t('cb.home.next') }}</h2>
          <NuxtLink to="/app/campaigns" class="min-h-11 content-center text-sm font-semibold text-brand-600 dark:text-brand-300">{{ t('cb.home.all') }}</NuxtLink>
        </div>
        <ul class="mt-2 divide-y divide-line">
          <li v-for="a in work.slice(0, 5)" :key="a.id">
            <NuxtLink :to="`/app/assignments/${a.id}`" class="flex min-h-[4.5rem] items-center gap-3 px-5 py-3 transition hover:bg-surface-2/60">
              <UiBrandDot :name="a.brandName" :color="a.brandColor" :logo="a.brandLogoUrl" :size="40" />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-semibold">{{ a.campaignTitle }}</span>
                <span class="block truncate text-sm text-muted">{{ a.brandName }} · {{ t(`cb.workState.${a.workState}`) }} · {{ a.deliverablesDone }}/{{ a.deliverablesTotal }}</span>
              </span>
              <span class="shrink-0 text-right text-sm">
                <span v-if="a.overdue" class="inline-flex items-center gap-1 font-semibold text-danger"><TriangleAlert class="size-4" />{{ t('cb.home.overdue') }}</span>
                <span v-else-if="a.nextDueDate" class="font-semibold tabular-nums">{{ formatDate(a.nextDueDate, locale, { day: 'numeric', month: 'short' }) }}</span>
                <span v-else class="text-muted">{{ t('cb.home.noDue') }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <!-- counts -->
      <dl v-if="stats" class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <NuxtLink v-for="k in (['applied', 'offers', 'active'] as const)" :key="k" to="/app/campaigns" class="card px-4 py-3">
          <dt class="text-sm text-muted">{{ t(`cb.dash.${k}`) }}</dt><dd class="font-display text-2xl font-bold tabular-nums">{{ stats[k] }}</dd>
        </NuxtLink>
        <NuxtLink to="/app/creator/earnings" class="card px-4 py-3">
          <dt class="text-sm text-muted">{{ t('cb.dash.awaitingMoney') }}</dt><dd class="font-display text-xl font-bold tabular-nums">{{ formatTHB(stats.awaitingSatang, locale) }}</dd>
        </NuxtLink>
      </dl>

      <!-- find work -->
      <section class="card card-pad">
        <h2 class="font-display text-lg font-bold">{{ work.length ? t('cb.home.moreTitle') : t('cb.home.emptyTitle') }}</h2>
        <p class="mt-1 text-sm leading-relaxed text-muted">{{ work.length ? t('cb.home.moreBody') : t('cb.home.emptyBody') }}</p>
        <div class="mt-4 grid gap-2 sm:flex">
          <NuxtLink to="/app/campboard" class="btn-primary h-[3.25rem] text-base"><Compass class="size-5" />{{ t('cb.nav.tabFindJobs') }}<ArrowRight class="size-4" /></NuxtLink>
          <NuxtLink to="/app/creator/external-jobs/new" class="btn-secondary min-h-11"><Gift class="size-4" />{{ t('cb.home.logExternal') }}</NuxtLink>
        </div>
      </section>
    </template>
  </div>
</template>
