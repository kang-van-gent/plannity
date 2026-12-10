<script setup lang="ts">
// Hero for the audience pages (/campboard, /brands, /agencies, /creators, /content-planner), in the
// landing style: parallax petals, a self-drawing underline and a visual that tilts flat on scroll
// (useScrollScenes). While CampBoard is in early access, CampBoard pages show the early-access badge.
withDefaults(defineProps<{ eyebrow: string; title: string; sub: string; early?: boolean }>(), { early: false })
const { t } = useLocale()
</script>

<template>
  <section class="relative px-5 pb-12 pt-8 sm:px-8 sm:pt-14 lg:pb-20" data-parallax-root>
    <MarketingPetals name="hero" big />
    <div class="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2 lg:gap-14">
      <div>
        <span v-if="early" v-anim="{ from: 'pop' }" class="eyebrow mb-5">{{ t('mk.home.early.eyebrow') }}</span>
        <h1 v-anim="1" class="text-balance font-display text-[2.2rem] font-bold leading-[1.12] sm:text-5xl lg:text-[3.4rem]"><MarketingPhrases :text="title" /></h1>
        <Doodle data-underline variant="underline" class="mt-3 h-4 w-40 text-sun sm:w-56" />
        <p v-anim="2" class="mt-4 max-w-xl text-base text-muted sm:text-lg">{{ sub }}</p>
        <p v-if="early" v-anim="3" class="mt-3 max-w-xl rounded-2xl bg-sun/15 px-4 py-3 text-sm text-fg">{{ t('mk.home.early.sub') }}</p>
        <div v-anim="4" class="mt-8 flex flex-col gap-3 sm:flex-row"><slot name="cta" /></div>
        <p v-if="early" v-anim="5" class="mt-4 max-w-xl text-xs text-muted">{{ t('mk.home.early.note') }}</p>
      </div>
      <div data-preview-wrap data-load-stage class="relative [perspective:1400px]">
        <span class="pointer-events-none absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-brand-500/20 via-pink/10 to-sky/20 blur-2xl" aria-hidden="true" />
        <!-- Page-load build (data-load) and scroll tilt (data-preview) on separate elements: both drive transforms. -->
        <div data-preview class="[transform-style:preserve-3d]"><div data-load="frame" class="[transform-style:preserve-3d]"><slot name="visual" /></div></div>
      </div>
    </div>
  </section>
</template>
