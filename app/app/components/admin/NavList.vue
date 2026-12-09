<script setup lang="ts">
import type { Component } from 'vue'
import type { AdminModule } from '~/types/admin'

defineProps<{ items: AdminModule[]; icons: Record<string, Component>; active: (path: string) => boolean }>()
const { t } = useLocale()
</script>

<template>
  <ul class="grid gap-1">
    <li v-for="m in items" :key="m.key">
      <NuxtLink :to="m.path" class="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition"
        :class="active(m.path) ? 'bg-brand-500 text-white shadow-pop' : 'text-muted hover:bg-surface-2 hover:text-fg'" :aria-current="active(m.path) ? 'page' : undefined">
        <component :is="icons[m.key]" class="size-4 shrink-0" />
        <span class="flex-1 truncate">{{ t(`adm.nav.${m.key}`) }}</span>
        <span v-if="!m.available" class="rounded-full bg-surface-2 px-2 py-0.5 text-[0.625rem] font-semibold text-muted" :class="active(m.path) ? 'bg-white/20 text-white' : ''">{{ t('adm.overview.off') }}</span>
      </NuxtLink>
    </li>
  </ul>
</template>
