<script setup lang="ts">
import { Megaphone, X } from '@lucide/vue'

// Dashboard banners for notices staff placed as "banner" (spec §6.1). Up to three, dismissible;
// a notice that needs acknowledgement stays until acknowledged on the news board.
const { t } = useLocale()
const ann = useAnnouncements()
const telemetry = useTelemetry()
const seen = new Set<string>()
onMounted(() => ann.loadBanners())
watch(ann.banners, (list) => {
  for (const b of list) if (!seen.has(b.id)) { seen.add(b.id); telemetry.track('announcement_viewed', { placement: 'banner' }, { entityId: b.id }) }
}, { immediate: true })
const TONE: Record<string, string> = { normal: 'bg-brand-500/10', important: 'bg-warning/12', critical: 'bg-danger/10' }
</script>

<template>
  <div v-if="ann.enabled.value && ann.banners.value.length" class="mb-5 space-y-2">
    <div v-for="b in ann.banners.value" :key="b.id" class="flex items-start gap-3 rounded-2xl px-4 py-3" :class="TONE[b.priority]" role="status">
      <Megaphone class="mt-0.5 size-4 shrink-0" />
      <NuxtLink :to="`/app/news?id=${encodeURIComponent(b.id)}`" class="min-w-0 flex-1 text-sm" @click="telemetry.track('announcement_cta_clicked', { placement: 'banner' }, { entityId: b.id })">
        <span class="font-semibold">{{ b.title }}</span>
        <span v-if="b.summary" class="block text-muted">{{ b.summary }}</span>
      </NuxtLink>
      <button v-if="!b.requiresAck" type="button" class="btn-ghost btn-icon -my-1 -mr-2 size-8" :aria-label="t('news.dismiss')" @click="ann.dismiss(b.id).catch(() => {})"><X class="size-4" /></button>
    </div>
  </div>
</template>
