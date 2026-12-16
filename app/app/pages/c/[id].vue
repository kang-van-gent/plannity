<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { BadgeCheck, Clock, LogIn, SearchX, UserPlus, Users } from '@lucide/vue'
import type { PublicCampaign } from '~/types/discovery'

// Public campaign page (discovery spec §6): only campaigns the brand shared as "anyone with the
// link", while recruiting. No applicant data, no contact details. Applying needs an account; after
// log in / sign up the person lands on the in-app listing (next=…), where eligibility is checked.
definePageMeta({ layout: 'default' })
const { t, locale } = useLocale()
const route = useRoute()
const d = useDiscovery()
const session = useSession()
const features = useFeatures()
const id = computed(() => String(route.params.id))
const c = ref<PublicCampaign | null>(null)
const missing = ref(false)
const error = ref<ApiError | null>(null)
const signedIn = ref(false)
async function load() {
  error.value = null
  try {
    c.value = await d.publicCampaign(id.value)
    // Old share links move to the stable public page once it exists (growth spec Module A).
    if (c.value?.slug && features.campboardPublicApply) await navigateTo({ path: `/campaign/${c.value.slug}`, query: route.query }, { replace: true })
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 404 || status === 501) missing.value = true
    else error.value = asApiError(e)
  }
}
onMounted(async () => {
  signedIn.value = await session.ensure().catch(() => false)
  await load()
})
useSeoMeta({ title: () => c.value?.title ?? t('cbd.public.title'), robots: 'noindex, nofollow' })
const next = computed(() => `/app/campboard/${id.value}`)
const closesIn = computed(() => (c.value ? diffDays(c.value.dates.applicationClosesAt, todayISO()) : 0))
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-5 pb-16 pt-4 sm:px-8">
    <UiEmptyState v-if="missing" :icon="SearchX" :title="t('cbd.public.notOpen')" :message="t('cbd.public.notOpenBody')">
      <NuxtLink to="/campboard" class="btn-secondary">{{ t('cbd.public.about') }}</NuxtLink>
    </UiEmptyState>
    <UiErrorState v-else-if="error" :error="error" @retry="load" />
    <div v-else-if="!c" class="grid gap-4 lg:grid-cols-[1fr_22rem]"><div class="skeleton h-96" /><div class="skeleton h-64" /></div>
    <template v-else>
      <header class="mb-6">
        <CbBrandMark :name="c.brandName" :color="c.brandColor" :logo="c.brandLogoUrl" :verified="c.brandVerified" :size="28" />
        <h1 class="mt-2 font-display text-3xl font-bold leading-tight sm:text-4xl">{{ c.title }}</h1>
        <div class="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ t(`cb.type.${c.type}`) }}</span>
          <span class="chip bg-surface-2 text-muted">{{ t(`cb.objective.${c.objective}`) }}</span>
          <span class="chip bg-surface-2 text-muted">{{ t(`cb.category.${c.category}`) }}</span>
          <CbPlatform v-for="p in c.platforms" :key="p" :platform="(p as never)" with-label class="chip bg-surface-2" />
        </div>
      </header>
      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section class="card card-pad space-y-5">
          <CbBriefDetails :brief="c" />
          <div v-if="c.selectionCriteria.length">
            <h3 class="mb-2 text-sm font-bold">{{ t('cbd.public.criteria') }}</h3>
            <ul class="list-disc space-y-1 pl-5 text-sm"><li v-for="x in c.selectionCriteria" :key="x">{{ x }}</li></ul>
          </div>
        </section>
        <aside class="card card-pad space-y-4 lg:sticky lg:top-24">
          <div>
            <p v-if="hasCash(c)" class="font-display text-3xl font-bold tabular-nums">{{ formatCashRange(c.cashPerCreatorSatang, c.cashMaxPerCreatorSatang, locale) }}</p>
            <p v-else class="font-display text-xl font-bold text-amber-700 dark:text-sun">{{ t('cb.common.noCash') }}</p>
            <p class="text-xs text-muted">{{ t('cb.common.perCreator') }}<template v-if="c.giftValueSatang"> · {{ t('cb.common.giftValue', { amount: formatTHB(c.giftValueSatang, locale) }) }}</template></p>
          </div>
          <div class="grid grid-cols-2 gap-2 text-sm">
            <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2"><Users class="size-4 text-muted" />{{ t('cb.common.slots', { open: c.slotsOpen, total: c.slotLimit }) }}</p>
            <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2" :class="closesIn <= 3 && 'font-semibold text-danger'"><Clock class="size-4" />{{ formatDate(c.dates.applicationClosesAt, locale, { day: 'numeric', month: 'short' }) }}</p>
          </div>
          <p class="flex items-center gap-1.5 text-xs text-muted"><BadgeCheck class="size-4 text-sky" />{{ t('cbd.public.verifiedBrand') }}</p>
          <NuxtLink v-if="signedIn" :to="next" class="btn-primary h-12 w-full">{{ t('cbd.public.openInApp') }}</NuxtLink>
          <template v-else>
            <NuxtLink :to="{ path: '/register', query: { next } }" class="btn-primary h-12 w-full"><UserPlus class="size-4" />{{ t('cbd.public.signUp') }}</NuxtLink>
            <NuxtLink :to="{ path: '/login', query: { next } }" class="btn-secondary h-11 w-full"><LogIn class="size-4" />{{ t('cbd.public.logIn') }}</NuxtLink>
          </template>
          <p class="text-xs text-muted">{{ t('cbd.public.howToApply') }}</p>
        </aside>
      </div>
      <p class="mt-6 text-xs text-muted">{{ t('cb.board.disclaimer') }}</p>
    </template>
  </div>
</template>
