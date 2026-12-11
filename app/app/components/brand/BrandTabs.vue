<script setup lang="ts">
import { History, Images, Settings2, Share2, Users } from '@lucide/vue'

// The five pages of a brand. Phones: all five fit as a row of icon-over-label buttons (no sideways
// scrolling that hides the last tabs); sm+: the usual segmented pills.
const props = defineProps<{ brandId: string; active: 'profile' | 'media' | 'team' | 'channels' | 'activity' }>()
const { t } = useLocale()
const tabs = computed(() => [
  { key: 'profile', to: `/app/brands/${props.brandId}`, label: t('team.profileTab'), icon: Settings2 },
  { key: 'media', to: `/app/brands/${props.brandId}/media`, label: t('media.tab'), icon: Images },
  { key: 'team', to: `/app/brands/${props.brandId}/team`, label: t('team.tab'), icon: Users },
  { key: 'channels', to: `/app/brands/${props.brandId}/channels`, label: t('channels.tab'), short: t('channels.tabShort'), icon: Share2 },
  { key: 'activity', to: `/app/brands/${props.brandId}/activity`, label: t('activity.tab'), icon: History },
])
</script>

<template>
  <nav v-anim="3" class="segmented mb-6 w-full max-w-full max-sm:grid max-sm:grid-cols-5 max-sm:gap-0.5 sm:w-auto sm:overflow-x-auto" :aria-label="t('nav.brands')">
    <NuxtLink v-for="tab in tabs" :key="tab.key" :to="tab.to" :aria-current="active === tab.key ? 'page' : undefined"
      class="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[0.6875rem] font-semibold transition active:scale-[0.97] sm:flex-row sm:gap-2 sm:whitespace-nowrap sm:px-4 sm:text-sm"
      :class="active === tab.key ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:text-fg'">
      <component :is="tab.icon" class="size-5 shrink-0 sm:size-4" />
      <span class="max-w-full truncate sm:hidden">{{ tab.short ?? tab.label }}</span>
      <span class="max-sm:hidden">{{ tab.label }}</span>
    </NuxtLink>
  </nav>
</template>
