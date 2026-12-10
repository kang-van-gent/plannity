<script setup lang="ts">
import { Bell, ClipboardCheck, Clock, MessagesSquare, UserCheck, Wallet } from '@lucide/vue'

// Campaign workflow tiles (spec §4.6). Chat and notifications appear only when their switches are on.
const props = withDefaults(defineProps<{ list?: boolean }>(), { list: false })
const { t } = useLocale()
const { features } = useMarketing()
const tiles = computed(() => [
  { key: 'applicants', icon: UserCheck, color: 'var(--color-brand-500)' },
  { key: 'review', icon: ClipboardCheck, color: 'var(--color-pink)' },
  { key: 'calendar', icon: Clock, color: 'var(--color-sky)' },
  { key: 'budget', icon: Wallet, color: 'var(--color-sun)' },
  ...(features.chat ? [{ key: 'chat', icon: MessagesSquare, color: 'var(--color-lime)' }] : []),
  ...(features.notifications ? [{ key: 'notifications', icon: Bell, color: 'var(--color-brand-500)' }] : []),
])
</script>

<template>
  <!-- list: one column whose items light up in turn inside a [data-deliver] block (useScrollScenes). -->
  <ul class="grid gap-3" :class="!props.list && 'sm:grid-cols-2'">
    <li v-for="(x, i) in tiles" :key="x.key" v-anim="props.list ? false : i" :data-deliver-item="props.list ? x.key : undefined" class="card flex items-start gap-3 p-4 sm:p-5">
      <span class="grid size-10 shrink-0 place-items-center rounded-2xl" :style="{ background: `color-mix(in srgb, ${x.color} 13%, transparent)`, color: x.color }"><component :is="x.icon" class="size-5" /></span>
      <span>
        <span class="block font-display font-bold">{{ t(`mk.home.manage.tiles.${x.key}.t`) }}</span>
        <span class="mt-0.5 block text-sm text-muted">{{ t(`mk.home.manage.tiles.${x.key}.b`) }}</span>
      </span>
    </li>
  </ul>
</template>
