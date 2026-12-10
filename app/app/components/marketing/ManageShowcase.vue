<script setup lang="ts">
// Campaign management (spec §4.6) in the original "features" style: a sticky heading + sample table on
// the left, and feature tiles on the right that light up one by one while flashing the matching table
// column ([data-deliver], useScrollScenes). Chat / notification tiles follow their live switches.
const { t } = useLocale()
</script>

<template>
  <section id="features" data-deliver class="mx-auto grid max-w-7xl scroll-mt-24 items-start gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[1.25fr_1fr]">
    <div class="lg:sticky lg:top-28">
      <MarketingSectionHead :eyebrow="t('mk.home.manage.eyebrow')" :title="t('mk.home.manage.title')" :sub="t('mk.home.manage.sub')" />
      <div v-anim="3" class="mt-8"><MarketingWorkflowTable /></div>
      <p v-anim="4" class="mt-3 text-xs text-muted">{{ t('mk.home.manage.metricNote') }}</p>
    </div>
    <MarketingFeatureTiles list />
  </section>
</template>
