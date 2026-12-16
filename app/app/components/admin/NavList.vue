<script setup lang="ts">
import type { Component } from 'vue'
import type { AdminModule } from '~/types/admin'

// badges: work waiting per section (from GET /admin/badges), e.g. { reviews: 4, feedback: 2 }.
// The server decides which modules this role sees; the console groups them into sections here.
// A module the map doesn't know yet lands in "other", so nothing new ever disappears from the menu.
const props = defineProps<{ items: AdminModule[]; icons: Record<string, Component>; active: (path: string) => boolean; badges?: Record<string, number> }>()
const { t } = useLocale()

const GROUPS: { key: string; modules: string[] }[] = [
  { key: 'overview', modules: ['overview', 'analytics'] },
  { key: 'queue', modules: ['reviews', 'feedback', 'chat-reports', 'files'] },
  { key: 'people', modules: ['users', 'brands'] },
  { key: 'campboard', modules: ['campboard', 'campboard-setup', 'campboard-transfers'] },
  { key: 'money', modules: ['billing', 'income', 'pricing', 'rewards'] },
  { key: 'comms', modules: ['announcements', 'notifications'] },
  { key: 'system', modules: ['tiktok', 'design', 'staff', 'audit'] },
]
const sections = computed(() => {
  const known = new Set(GROUPS.flatMap((g) => g.modules))
  const byKey = new Map(props.items.map((m) => [m.key, m]))
  const out = GROUPS.map((g) => ({ key: g.key, items: g.modules.map((k) => byKey.get(k)).filter((m): m is AdminModule => !!m) }))
  out.push({ key: 'other', items: props.items.filter((m) => !known.has(m.key)) })
  return out.filter((s) => s.items.length)
})
</script>

<template>
  <div class="grid gap-4">
    <section v-for="s in sections" :key="s.key" :aria-labelledby="`adm-nav-${s.key}`">
      <p :id="`adm-nav-${s.key}`" class="px-3 pb-1 text-[0.6875rem] font-bold uppercase tracking-wider text-muted/70">{{ t(`adm.navGroup.${s.key}`) }}</p>
      <ul class="grid gap-1">
        <li v-for="m in s.items" :key="m.key">
          <NuxtLink :to="m.path" class="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition"
            :class="active(m.path) ? 'bg-brand-500 text-white shadow-pop' : 'text-muted hover:bg-surface-2 hover:text-fg'" :aria-current="active(m.path) ? 'page' : undefined">
            <component :is="icons[m.key]" class="size-4 shrink-0" />
            <span class="flex-1 truncate">{{ t(`adm.nav.${m.key}`) }}</span>
            <span v-if="!m.available" class="rounded-full bg-surface-2 px-2 py-0.5 text-[0.625rem] font-semibold text-muted" :class="active(m.path) ? 'bg-white/20 text-white' : ''">{{ t('adm.overview.off') }}</span>
            <span v-else-if="badges?.[m.key]" class="rounded-full px-1.5 text-[0.6875rem] font-bold tabular-nums" :class="active(m.path) ? 'bg-white/25 text-white' : 'bg-pink/15 text-pink'" :aria-label="t('adm.shell.waitingN', { n: badges[m.key] ?? 0 })">{{ badgeText(badges[m.key]!) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
