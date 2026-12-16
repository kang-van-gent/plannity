<script setup lang="ts">
import { BadgeCheck, CalendarClock, Clock, Info, Share2, SearchX, Users, Zap } from '@lucide/vue'
import type { PublicCampaignPage } from '~/types/growth'

// Public campaign link (growth spec Module A): stable /campaign/:slug, server-rendered for link
// previews, not indexed. Only published, shared campaigns; no applicant data, no contact details.
// A campaign posted for someone else names the hiring party and says who pays.
definePageMeta({ layout: 'default' })
const { t, locale } = useLocale()
const route = useRoute()
const g = useGrowth()
const notify = useNotify()
const telemetry = useTelemetry()
const slug = computed(() => String(route.params.slug))

const { data: c, error, refresh } = await useAsyncData(`cbg-public-${slug.value}`, () => g.publicCampaign(slug.value), { watch: [slug] })
const missing = computed(() => {
  const s = (error.value as { status?: number; statusCode?: number } | null)
  return !!s && [404, 409, 410, 501].includes(s.status ?? s.statusCode ?? 0)
})
if (import.meta.server && missing.value) { const ev = useRequestEvent(); if (ev) setResponseStatus(ev, 404) }
const open = computed(() => (c.value?.state === 'OPEN' ? (c.value as Extract<PublicCampaignPage, { state: 'OPEN' }>) : null))
const title = computed(() => c.value?.title ?? t('cbg.public.title'))
const brandLine = computed(() => (c.value ? (c.value.hiringParty ?? c.value.publisher) : ''))
useSeoMeta({
  title: () => title.value,
  ogTitle: () => title.value,
  description: () => (open.value ? `${brandLine.value} · ${open.value.description.slice(0, 150)}` : t('cbg.public.title')),
  ogDescription: () => (open.value ? `${brandLine.value} · ${open.value.description.slice(0, 150)}` : t('cbg.public.title')),
  ogType: 'website',
  robots: 'noindex, nofollow',
})

const fmt = (d: string | null | undefined) => (d ? formatDate(d, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const closesIn = computed(() => (open.value ? diffDays(open.value.dates.applicationClosesAt, todayISO()) : 0))
const applyTo = computed(() => ({ path: `/campaign/${slug.value}/apply`, query: pickUtm(route.query) }))

function pickUtm(q: Record<string, unknown>) {
  const out: Record<string, string> = {}
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign']) if (typeof q[k] === 'string') out[k] = String(q[k]).slice(0, 60)
  return out
}
function channel(): string {
  const src = typeof route.query.utm_source === 'string' ? route.query.utm_source.toLowerCase() : ''
  const ref = (() => { try { return document.referrer ? new URL(document.referrer).hostname : '' } catch { return '' } })()
  const s = `${src} ${ref}`
  if (/facebook|fb\.|messenger/.test(s)) return 'facebook'
  if (/line/.test(s)) return 'line'
  if (/instagram/.test(s)) return 'instagram'
  if (/tiktok/.test(s)) return 'tiktok'
  if (/mail|email/.test(s)) return 'email'
  return !src && !ref ? 'direct' : 'other'
}
onMounted(() => {
  if (!c.value) return
  const q = pickUtm(route.query)
  telemetry.track('campaign_public_viewed', { source_channel: channel(), state: c.value.state === 'OPEN' ? 'open' : 'closed', ...q })
})

async function share() {
  const url = location.href.split('#')[0]!
  try {
    if (navigator.share) await navigator.share({ title: title.value, url })
    else { await navigator.clipboard.writeText(url); notify.success(t('cbg.public.copied')) }
  } catch { /* cancelled */ }
}
</script>

<template>
  <div class="mx-auto w-full max-w-5xl px-5 pb-28 pt-4 sm:px-8 lg:pb-16">
    <UiEmptyState v-if="missing || (!c && !error)" :icon="SearchX" :title="t('cbg.public.notFound')" :message="t('cbg.public.notFoundBody')">
      <NuxtLink to="/campboard" class="btn-secondary">{{ t('cbg.public.about') }}</NuxtLink>
    </UiEmptyState>
    <UiErrorState v-else-if="error" :error="asApiError(error)" @retry="refresh" />

    <!-- Closed: who it was, nothing more. -->
    <UiEmptyState v-else-if="c && c.state === 'CLOSED'" :icon="CalendarClock" :title="t('cbg.public.closed')" :message="`${c.title} · ${brandLine}`">
      <NuxtLink to="/campboard" class="btn-secondary">{{ t('cbg.public.closedBody') }}</NuxtLink>
    </UiEmptyState>

    <template v-else-if="open">
      <header class="mb-6">
        <CbBrandMark :name="open.brandName" :color="open.brandColor" :logo="open.brandLogoUrl" :verified="open.brandVerified" :size="28" />
        <h1 class="mt-2 font-display text-3xl font-bold leading-tight sm:text-4xl">{{ open.title }}</h1>
        <dl v-if="open.sourced" class="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          <div v-if="open.hiringParty"><dt class="inline text-muted">{{ t('cbg.public.hiringParty') }}: </dt><dd class="inline font-semibold">{{ open.hiringParty }}</dd></div>
          <div><dt class="inline text-muted">{{ t('cbg.public.publisher') }}: </dt><dd class="inline font-semibold">{{ open.publisher }}</dd></div>
        </dl>
        <div class="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ t(`cb.type.${open.type}`) }}</span>
          <span class="chip bg-surface-2 text-muted">{{ t(`cb.category.${open.category}`) }}</span>
          <CbPlatform v-for="p in open.platforms" :key="p" :platform="(p as never)" with-label class="chip bg-surface-2" />
        </div>
      </header>

      <p v-if="open.sourced" class="mb-4 flex gap-2 rounded-xl bg-sky/10 px-4 py-3 text-sm">
        <Info class="mt-0.5 size-4 shrink-0 text-sky" />{{ t('cbg.public.sourcedNote', { publisher: open.publisher }) }}
      </p>

      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section class="card card-pad space-y-5">
          <CbBriefDetails :brief="open" />
          <div v-if="open.selectionCriteria.length">
            <h3 class="mb-2 text-sm font-bold">{{ t('cbd.public.criteria') }}</h3>
            <ul class="list-disc space-y-1 pl-5 text-sm"><li v-for="x in open.selectionCriteria" :key="x">{{ x }}</li></ul>
          </div>
          <p class="text-xs text-muted">{{ t('cbg.public.noPromise') }}</p>
        </section>

        <aside class="card card-pad space-y-4 lg:sticky lg:top-24">
          <div>
            <p v-if="hasCash(open)" class="font-display text-3xl font-bold tabular-nums">{{ formatCashRange(open.cashPerCreatorSatang, open.cashMaxPerCreatorSatang, locale) }}</p>
            <p v-else class="font-display text-xl font-bold text-amber-700 dark:text-sun">{{ t('cb.common.noCash') }}</p>
            <p class="text-xs text-muted">{{ t('cb.common.perCreator') }}<template v-if="open.giftValueSatang"> · {{ t('cb.common.giftValue', { amount: formatTHB(open.giftValueSatang, locale) }) }}</template></p>
            <p class="mt-1 text-xs text-muted">{{ open.payerNote ?? t(`cbg.payer.${open.payer}`, { publisher: open.publisher }) }}</p>
          </div>
          <div class="grid grid-cols-2 gap-2 text-sm">
            <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2"><Users class="size-4 text-muted" />{{ t('cb.common.slots', { open: open.slotsOpen, total: open.slotLimit }) }}</p>
            <p class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2" :class="closesIn <= 3 && 'font-semibold text-danger'"><Clock class="size-4" />{{ formatDate(open.dates.applicationClosesAt, locale, { day: 'numeric', month: 'short' }) }}</p>
          </div>
          <ul class="space-y-1 text-xs text-muted">
            <li>{{ t('cbg.public.closes', { date: fmt(open.dates.applicationClosesAt) }) }}</li>
            <li v-if="open.resultDueOn">{{ t('cbg.public.resultDue', { date: fmt(open.resultDueOn) }) }}</li>
            <li v-if="open.questions.length">{{ t('cbg.public.questions', { n: open.questions.length }) }}</li>
          </ul>
          <p v-if="open.brandVerified" class="flex items-center gap-1.5 text-xs text-muted"><BadgeCheck class="size-4 text-sky" />{{ t('cbd.public.verifiedBrand') }}</p>
          <NuxtLink :to="applyTo" class="btn-primary hidden h-12 w-full lg:flex"><Zap class="size-4" />{{ t('cbg.public.apply') }}</NuxtLink>
          <p class="text-xs text-muted">{{ t('cbg.public.quick') }}</p>
          <button type="button" class="btn-ghost w-full" @click="share"><Share2 class="size-4" />{{ t('cbg.public.share') }}</button>
        </aside>
      </div>

      <!-- Sticky apply on phones. -->
      <div class="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:hidden" style="padding-bottom: max(0.75rem, env(safe-area-inset-bottom))">
        <div class="mx-auto flex max-w-5xl items-center gap-2">
          <NuxtLink :to="applyTo" class="btn-primary h-12 flex-1"><Zap class="size-4" />{{ t('cbg.public.apply') }}</NuxtLink>
          <button type="button" class="btn-secondary h-12 w-12 p-0" :aria-label="t('cbg.public.share')" @click="share"><Share2 class="size-4" /></button>
        </div>
      </div>
    </template>
  </div>
</template>
