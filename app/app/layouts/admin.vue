<script setup lang="ts">
import { ArrowLeft, ArrowLeftRight, BadgeCheck, Banknote, Bell, ChartColumn, Megaphone, ClipboardList, CreditCard, FileLock2, FlaskConical, Gift, Inbox, LayoutDashboard, LayoutTemplate, Lock, Menu, MessagesSquare, Music2, Palette, ScrollText, ShieldCheck, Store, Tags, Users } from '@lucide/vue'
import type { Component } from 'vue'

// Staff console shell (01-super-admin-panel.md §3). Navigation comes from the server's module registry:
// only sections this role may open, and "unavailable" slots for modules that are not on yet.
const { t, locale } = useLocale()
const admin = useAdmin()
const route = useRoute()
const navOpen = ref(false)
watch(() => route.fullPath, () => { navOpen.value = false })
useSeoMeta({ robots: 'noindex, nofollow' })
useHead({ titleTemplate: (s) => (s ? `${s} · ${t('adm.shell.title')}` : t('adm.shell.title')) })

const ICONS: Record<string, Component> = {
  overview: LayoutDashboard, analytics: ChartColumn, announcements: Megaphone, reviews: ClipboardList, users: Users, brands: Store, campboard: BadgeCheck, 'campboard-setup': LayoutTemplate, 'campboard-transfers': ArrowLeftRight, feedback: Inbox,
  billing: CreditCard, income: Banknote, pricing: Tags, rewards: Gift, notifications: Bell, 'chat-reports': MessagesSquare, files: FileLock2, tiktok: Music2, audit: ScrollText, staff: ShieldCheck, design: Palette,
}
const nav = computed(() => admin.me.value?.modules ?? [])
const active = (path: string) => (path === '/admin' ? route.path === '/admin' : route.path.startsWith(path))
const locksAt = computed(() => (admin.me.value?.sessionExpiresAt ? new Date(admin.me.value.sessionExpiresAt).toLocaleTimeString(locale.value === 'th' ? 'th-TH' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) : null))
const showNav = computed(() => Boolean(admin.me.value?.unlocked))

// Menu badges: how much work waits in each section (counts only), refreshed every minute while visible.
const badges = ref<Record<string, number>>({})
let badgeTimer: ReturnType<typeof setInterval> | undefined
async function loadBadges() {
  if (!showNav.value || admin.isMock.value || document.visibilityState !== 'visible') return
  try { badges.value = await admin.call<Record<string, number>>('badges', { background: true }) } catch { /* keep the last counts */ }
}
watch(showNav, (on) => { if (on) loadBadges() })
watch(() => route.fullPath, () => loadBadges())
// The staff member's own notifications (the same inbox as in the app).
const notifications = useNotifications()
const realtime = useRealtime()
onMounted(() => {
  loadBadges()
  badgeTimer = setInterval(loadBadges, 60_000)
  watch(notifications.enabled, (on) => (on ? notifications.start() : notifications.stop()), { immediate: true })
  watch(() => realtime.available.value && notifications.enabled.value, (on) => (on ? realtime.start() : realtime.stop()), { immediate: true })
})
onBeforeUnmount(() => { clearInterval(badgeTimer); notifications.stop(); realtime.stop() })
</script>

<template>
  <!-- Two columns only when the sidebar is there; locked screens (MFA, unlock) use the full width. -->
  <div class="min-h-dvh" :class="showNav && 'lg:grid lg:grid-cols-[248px_minmax(0,1fr)]'">
    <aside v-if="showNav" class="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface px-3 py-5 lg:flex">
      <NuxtLink to="/admin" class="mb-5 flex items-center gap-2 px-2">
        <AppLogo variant="mark" eager class="h-9" />
        <span class="font-display text-sm font-bold leading-tight">{{ t('adm.shell.title') }}</span>
      </NuxtLink>
      <nav class="min-h-0 flex-1 overflow-y-auto" :aria-label="t('adm.shell.menu')">
        <AdminNavList :items="nav" :icons="ICONS" :active="active" :badges="badges" />
      </nav>
      <NuxtLink to="/app" class="btn-ghost justify-start"><ArrowLeft class="size-4" />{{ t('adm.shell.backToApp') }}</NuxtLink>
    </aside>

    <div class="min-w-0">
      <header class="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-xl">
        <div class="flex h-14 items-center gap-2 px-3 sm:px-6 lg:px-10">
          <button v-if="showNav" type="button" class="btn-icon relative lg:hidden" :aria-label="t('adm.shell.menu')" @click="navOpen = true"><Menu class="size-5" /><span v-if="Object.values(badges).some((n) => n > 0)" class="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-pink ring-2 ring-bg" aria-hidden="true" /></button>
          <span class="font-display text-sm font-bold lg:hidden">{{ t('adm.shell.title') }}</span>
          <div class="ml-auto flex items-center gap-2">
            <span v-if="admin.me.value" class="hidden min-w-0 items-center gap-2 whitespace-nowrap rounded-full bg-surface-2 py-1 pl-1 pr-3 text-xs font-semibold sm:flex">
              <UiAvatar :name="admin.me.value.name" :url="admin.me.value.avatarUrl" :size="24" />
              {{ admin.me.value.name }} · {{ t(`adm.role.${admin.me.value.roleKey}`) }}
            </span>
            <span v-if="admin.me.value?.devBypass" class="rounded-full bg-warning/15 px-2.5 py-1 text-xs font-bold text-warning" title="PLATFORM_ADMIN_DEV_BYPASS">DEV · no MFA</span>
            <span v-else-if="locksAt" class="hidden text-xs text-muted md:inline">{{ t('adm.shell.locksAt', { time: locksAt }) }}</span>
            <AppNotificationBell />
            <LocaleSwitch />
            <ThemeToggle />
            <button v-if="admin.me.value?.unlocked && !admin.me.value.devBypass" type="button" class="btn-secondary btn-sm" @click="admin.lock()"><Lock class="size-4" />{{ t('adm.shell.lock') }}</button>
          </div>
        </div>
      </header>
      <main id="main" class="w-full px-4 pb-16 pt-5 sm:px-6 sm:pt-8 lg:px-10">
        <p v-if="admin.isMock.value" v-anim class="mb-5 flex items-center gap-2 rounded-2xl bg-sun/15 px-4 py-3 text-sm font-semibold text-amber-700 dark:text-sun">
          <FlaskConical class="size-4 shrink-0" />{{ t('adm.shell.mockNotice') }}
        </p>
        <slot v-else />
      </main>
    </div>

    <SidePanel :open="navOpen" size="sm" :title="t('adm.shell.title')" @close="navOpen = false">
      <AdminNavList :items="nav" :icons="ICONS" :active="active" :badges="badges" />
      <NuxtLink to="/app" class="btn-secondary w-full"><ArrowLeft class="size-4" />{{ t('adm.shell.backToApp') }}</NuxtLink>
    </SidePanel>
    <AdminStepUp />
  </div>
</template>
