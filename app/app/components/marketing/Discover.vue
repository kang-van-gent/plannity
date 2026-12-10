<script setup lang="ts">
import { ArrowRight, Lock, Search } from '@lucide/vue'

/**
 * CampBoard discovery (spec §4.4). There is no public-safe listing API yet, so no campaign data is
 * shown to visitors: members-only note + "log in to see campaigns" (signed-in users go straight in).
 * Never render fake listings here.
 */
const { t, tm } = useLocale()
const mk = useMarketing()
</script>

<template>
  <section v-if="mk.live.value" class="mx-auto max-w-7xl px-5 py-14 sm:px-8 sm:py-20">
    <div class="relative overflow-hidden rounded-[2rem] border border-line bg-surface p-6 sm:p-10 lg:p-14">
      <span class="pointer-events-none absolute -bottom-24 -right-16 size-72 rounded-full bg-gradient-to-br from-sky/25 to-brand-500/20 blur-2xl" aria-hidden="true" />
      <div class="relative grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
        <MarketingSectionHead :eyebrow="t('mk.home.discover.eyebrow')" :title="t('mk.home.discover.title')" :sub="t('mk.home.discover.sub')">
          <p v-anim="3" class="mt-5 flex items-start gap-2 text-sm text-muted"><Lock class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('mk.home.discover.members') }}</p>
          <NuxtLink v-anim="4" :to="mk.cta.value.jobs" class="btn-primary btn-lg group mt-6" @click="mk.track('audience_cta_clicked', { audience: 'creator', location: 'discover' })">
            {{ mk.isLoggedIn.value ? t('mk.cta.browse') : t('mk.cta.loginToBrowse') }}<ArrowRight class="size-5 transition group-hover:translate-x-1" />
          </NuxtLink>
        </MarketingSectionHead>
        <div v-anim="2" class="rounded-3xl bg-surface-2 p-4 sm:p-5" aria-hidden="true">
          <div class="flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-muted"><Search class="size-4" />{{ t('mk.home.discover.search') }}</div>
          <div class="mt-3 flex flex-wrap gap-2">
            <span v-for="(f, i) in tm<string[]>('mk.home.discover.filters')" :key="f" class="chip border border-line bg-surface px-3 py-1.5" :class="i === 0 && '!border-brand-500 !bg-brand-500 text-white'">{{ f }}</span>
          </div>
          <div class="mt-4 grid gap-2">
            <span v-for="n in 3" :key="n" class="flex items-center gap-3 rounded-2xl bg-surface p-3">
              <span class="size-9 rounded-xl bg-line" /><span class="flex-1 space-y-1.5"><span class="block h-2.5 w-3/4 rounded-full bg-line" /><span class="block h-2 w-1/2 rounded-full bg-line/70" /></span>
              <Lock class="size-4 text-muted" />
            </span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
