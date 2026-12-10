<script setup lang="ts">
import { Mail } from '@lucide/vue'
const { t } = useLocale()
const config = useRuntimeConfig()
const mk = useMarketing()
</script>

<template>
  <footer class="relative mt-24 overflow-hidden bg-surface">
    <div class="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
      <div>
        <AppLogo variant="full" class="h-24" />
        <p class="mt-4 max-w-sm text-sm text-muted">{{ t('footer.about') }}</p>
      </div>
      <div>
        <p class="font-display font-semibold">{{ t('footer.product') }}</p>
        <ul class="mt-3 space-y-2 text-sm text-muted">
          <li><NuxtLink to="/campboard" class="hover:text-fg">{{ t('mk.nav.campboard') }}</NuxtLink></li>
          <li><NuxtLink to="/content-planner" class="hover:text-fg">{{ t('mk.nav.planner') }}</NuxtLink></li>
          <li><NuxtLink to="/pricing" class="hover:text-fg">{{ t('mk.nav.pricing') }}</NuxtLink></li>
          <li><NuxtLink to="/blog" class="hover:text-fg">{{ t('nav.blog') }}</NuxtLink></li>
        </ul>
      </div>
      <div>
        <p class="font-display font-semibold">{{ t('mk.nav.forWho') }}</p>
        <ul class="mt-3 space-y-2 text-sm text-muted">
          <li><NuxtLink to="/brands" class="hover:text-fg">{{ t('mk.nav.brands') }}</NuxtLink></li>
          <li><NuxtLink to="/agencies" class="hover:text-fg">{{ t('mk.nav.agencies') }}</NuxtLink></li>
          <li><NuxtLink to="/creators" class="hover:text-fg">{{ t('mk.nav.creators') }}</NuxtLink></li>
          <li><NuxtLink :to="mk.cta.value.signup" class="hover:text-fg">{{ t('mk.nav.start') }}</NuxtLink></li>
        </ul>
      </div>
      <div>
        <p class="font-display font-semibold">{{ t('footer.company') }}</p>
        <ul class="mt-3 space-y-2 text-sm text-muted">
          <li><a :href="`mailto:${config.public.contactEmail}`" class="inline-flex items-center gap-1.5 hover:text-fg"><Mail class="size-4" />{{ config.public.contactEmail }}</a></li>
          <li><NuxtLink to="/privacy" class="hover:text-fg">{{ t('footer.privacy') }}</NuxtLink></li>
          <li><NuxtLink to="/terms" class="hover:text-fg">{{ t('footer.terms') }}</NuxtLink></li>
        </ul>
      </div>
    </div>
    <div>
      <p class="mx-auto max-w-7xl px-5 py-5 text-xs text-muted sm:px-8">© {{ new Date().getFullYear() }} Plannity. {{ t('brand.tagline') }}</p>
    </div>
  </footer>
</template>
