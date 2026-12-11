<script setup lang="ts">
import { BadgeCheck, Languages, Link2, MapPin } from '@lucide/vue'
import type { CreatorProfile } from '~/types/campboard'

// "What brands see": only public profile fields (display name, categories, bio, region, languages,
// rate, availability, portfolio, socials with ownership state). Never legal name, contact details,
// identity documents or address. Rendered from the saved profile, inside the creator's account.
const props = defineProps<{ profile: CreatorProfile; avatarUrl?: string | null }>()
const { t, locale } = useLocale()
const p = computed(() => props.profile)
</script>

<template>
  <article class="overflow-hidden rounded-3xl border border-line bg-surface">
    <div class="bg-gradient-to-br from-brand-100 to-brand-50 p-5 dark:from-brand-900/60 dark:to-brand-800/30">
      <UiAvatar :name="p.displayName" :url="avatarUrl ?? p.avatarUrl" :size="64" />
      <h3 class="mt-3 font-display text-2xl font-bold leading-snug">{{ p.displayName }}</h3>
      <div class="mt-2 flex flex-wrap gap-1.5"><span v-for="c in p.categories" :key="c" class="chip bg-surface text-fg">{{ t(`cb.category.${c}`) }}</span></div>
    </div>
    <div class="space-y-4 p-5 text-sm">
      <p v-if="p.bio" class="whitespace-pre-line leading-relaxed">{{ p.bio }}</p>
      <ul class="space-y-1.5 text-muted">
        <li v-if="p.region" class="flex items-center gap-2"><MapPin class="size-4 shrink-0" />{{ t(`cb.region.${p.region}`) }}</li>
        <li v-if="p.languages.length" class="flex items-center gap-2"><Languages class="size-4 shrink-0" /><span class="uppercase">{{ p.languages.join(' · ') }}</span></li>
      </ul>
      <div class="flex flex-wrap items-center gap-2">
        <CbBadge :tone="p.availability === 'AVAILABLE' ? 'success' : p.availability === 'LIMITED' ? 'sun' : 'muted'" :label="t(`cb.profile.avail.${p.availability}`)" />
        <span v-if="p.rateFromSatang !== null" class="font-semibold tabular-nums">{{ t('cb.profile.ob.rateFrom', { amount: formatTHB(p.rateFromSatang, locale) }) }}</span>
      </div>
      <div v-if="p.socials.length">
        <p class="section-label mb-2">{{ t('cb.profile.socials') }}</p>
        <ul class="space-y-2">
          <li v-for="s in p.socials" :key="s.id" class="flex items-center gap-2">
            <CbPlatform :platform="s.platform" /><span class="min-w-0 truncate font-semibold">@{{ s.handle }}</span>
            <BadgeCheck v-if="s.ownership === 'VERIFIED'" class="size-4 shrink-0 text-sky" :aria-label="t('cb.ownership.VERIFIED')" />
            <span v-if="s.followers !== null" class="ml-auto shrink-0 text-xs text-muted">{{ t('cb.common.followersReported', { n: compactNumber(s.followers, locale) }) }}</span>
          </li>
        </ul>
      </div>
      <div v-if="p.portfolioLinks.length">
        <p class="section-label mb-2">{{ t('cb.profile.ob.portfolio') }}</p>
        <ul class="space-y-1.5"><li v-for="l in p.portfolioLinks" :key="l"><a :href="l" target="_blank" rel="noopener noreferrer nofollow" class="flex items-center gap-2 truncate text-brand-600 underline-offset-4 hover:underline dark:text-brand-300"><Link2 class="size-4 shrink-0" /><span class="truncate">{{ l.replace(/^https:\/\//, '') }}</span></a></li></ul>
      </div>
    </div>
  </article>
</template>
