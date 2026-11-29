<script setup lang="ts">
import { History, Images, Settings2, Share2, Users } from '@lucide/vue'

// Profile | Team switcher on a brand's pages.
const props = defineProps<{ brandId: string; active: 'profile' | 'media' | 'team' | 'channels' | 'activity' }>()
const { t } = useLocale()
const tabs = computed(() => [
  { key: 'profile', to: `/app/brands/${props.brandId}`, label: t('team.profileTab'), icon: Settings2 },
  { key: 'media', to: `/app/brands/${props.brandId}/media`, label: t('media.tab'), icon: Images },
  { key: 'team', to: `/app/brands/${props.brandId}/team`, label: t('team.tab'), icon: Users },
  { key: 'channels', to: `/app/brands/${props.brandId}/channels`, label: t('channels.tab'), icon: Share2 },
  { key: 'activity', to: `/app/brands/${props.brandId}/activity`, label: t('activity.tab'), icon: History },
])
</script>

<template>
  <nav v-anim="3" class="segmented mb-6 w-full max-w-full overflow-x-auto sm:w-auto" :aria-label="t('nav.brands')">
    <NuxtLink v-for="tab in tabs" :key="tab.key" :to="tab.to" :aria-current="active === tab.key ? 'page' : undefined"
      class="flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 sm:px-4 text-sm font-semibold transition active:scale-[0.97]"
      :class="active === tab.key ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:text-fg'">
      <component :is="tab.icon" class="size-4" />{{ tab.label }}
    </NuxtLink>
  </nav>
</template>
