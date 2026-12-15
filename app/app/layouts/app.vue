<script setup lang="ts">
import { FlaskConical, Menu, MessageSquareHeart, PanelLeftClose, PanelLeftOpen } from '@lucide/vue'

const { t } = useLocale()
const brands = useBrands()
// Keeps the header credit pill current.
const { refresh } = useWallet()
const notify = useNotify()
const isMock = useIsMock()
const navOpen = ref(false)
const feedbackOpen = ref(false)
// Desktop sidebar: full (272px) or an icon rail. Cookie so SSR renders the right width.
const collapsed = useCookie<boolean>('sidebar-collapsed', { default: () => false, maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
const route = useRoute()
watch(() => route.fullPath, () => { navOpen.value = false })
// Creator view on phones: the tab bar has no "More" tab, so the header carries the menu button.
const features = useFeatures()
const cb = useCampboard()
const creatorView = computed(() => features.campboard && cb.view.value === 'creator')
const menuUnread = computed(() => (features.notifications && notifications.unread.value > 0) || (features.chat && chat.unread.value > 0) || rewardsBadge.attention.value || (features.announcements && news.unread.value > 0))

useSeoMeta({ robots: 'noindex, nofollow' })
// The person's text size (Settings → Appearance), only inside the app panel.
const fontSize = useFontSize()
useHead({ htmlAttrs: { 'data-font-size': computed(() => (fontSize.pref.value === 'md' ? undefined : fontSize.pref.value)) } })

const notifications = useNotifications()
const chat = useChat()
const rewardsBadge = useRewardsBadge()
const news = useAnnouncements()
// One socket per tab for the inbox and workroom chat; each falls back to polling without it.
const realtime = useRealtime()
onBeforeUnmount(() => { notifications.stop(); chat.stop(); realtime.stop(); rewardsBadge.stop(); news.stop() })
onMounted(async () => {
  watch(notifications.enabled, (on) => (on ? notifications.start() : notifications.stop()), { immediate: true })
  watch(chat.enabled, (on) => (on ? chat.start() : chat.stop()), { immediate: true })
  watch(rewardsBadge.enabled, (on) => (on ? rewardsBadge.start() : rewardsBadge.stop()), { immediate: true })
  watch(news.enabled, (on) => (on ? news.start() : news.stop()), { immediate: true })
  watch(() => realtime.available.value && (notifications.enabled.value || chat.enabled.value), (on) => (on ? realtime.start() : realtime.stop()), { immediate: true })
  refresh()
  try { await brands.load() } catch (e) { notify.fromError(e, { retry: () => brands.load(true) }) }
  // Keep lock state current: check end dates every 30s, and re-read brands when the tab regains focus.
  coverTimer = setInterval(() => brands.expireLapsed(), 30_000)
  window.addEventListener('focus', onFocus)
})
let coverTimer: ReturnType<typeof setInterval> | undefined
function onFocus() { if (!brands.expireLapsed() && brands.loaded.value) brands.load(true).catch(() => {}) }
onBeforeUnmount(() => { clearInterval(coverTimer); window.removeEventListener('focus', onFocus) })
</script>

<template>
  <div class="min-h-dvh overflow-x-clip transition-[grid-template-columns] duration-300 ease-out lg:grid lg:overflow-x-visible"
    :class="collapsed ? 'lg:grid-cols-[84px_minmax(0,1fr)]' : 'lg:grid-cols-[272px_minmax(0,1fr)]'">
    <!-- Keep the whole sidebar within the viewport while the page scrolls. -->
    <aside class="sticky top-0 z-50 hidden h-dvh self-start border-r border-line bg-surface lg:block">
     <!-- Always exactly the window height: logo + footer are fixed-size, the menu
          between them flexes and scrolls only if the window is too short. -->
     <div class="flex h-full flex-col pb-4 pt-5 [@media(max-height:720px)]:pb-3 [@media(max-height:720px)]:pt-3" :class="collapsed ? 'px-3' : 'px-4'">
      <button type="button" class="absolute -right-3.5 top-7 z-10 grid size-7 place-items-center rounded-full border border-line bg-surface text-muted shadow-soft transition hover:scale-110 hover:border-brand-300 hover:text-brand-600 dark:hover:text-brand-300"
        :aria-label="collapsed ? t('nav.expand') : t('nav.collapse')" v-tip="{ text: collapsed ? t('nav.expand') : t('nav.collapse'), side: 'right' }" :aria-expanded="!collapsed"
        @click="collapsed = !collapsed">
        <PanelLeftOpen v-if="collapsed" class="size-4" /><PanelLeftClose v-else class="size-4" />
      </button>
      <NuxtLink to="/app" class="mb-6 flex h-10 shrink-0 items-center [@media(max-height:720px)]:mb-3" :class="collapsed ? 'justify-center' : 'px-2'" aria-label="Plannity">
        <AppLogo v-if="collapsed" variant="mark" eager class="h-10" /><AppLogo v-else variant="lockup" eager class="h-10" />
      </NuxtLink>
      <div class="relative -mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 scrollbar-thin">
        <AppNav :collapsed="collapsed" />
      </div>
      <div class="shrink-0 space-y-3 pt-2 [@media(max-height:720px)]:space-y-2">
        <button type="button" class="btn-ghost w-full" :class="collapsed ? 'justify-center px-0' : 'justify-start'" v-tip="collapsed ? { text: t('feedback.title'), side: 'right' } : null" :aria-label="collapsed ? t('feedback.title') : undefined" @click="feedbackOpen = true">
          <MessageSquareHeart class="size-4" /><span v-if="!collapsed">{{ t('feedback.title') }}</span>
        </button>
        <p v-if="isMock" class="flex items-center gap-1.5 rounded-xl bg-sun/15 py-2 text-[0.6875rem] font-semibold text-amber-700 dark:text-sun" :class="collapsed ? 'justify-center px-0' : 'px-3'" :title="collapsed ? t('common.mockBadge') : undefined">
          <FlaskConical class="size-3.5" /><span v-if="!collapsed">{{ t('common.mockBadge') }}</span>
        </p>
      </div>
     </div>
    </aside>

    <div class="min-w-0">
      <header class="sticky top-0 z-40 border-b border-line/70 bg-bg/80 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 sm:border-line sm:bg-bg/85">
        <div class="flex h-14 items-center gap-2 px-3 sm:h-auto sm:gap-3 sm:px-6 sm:py-3 lg:px-10">
          <NuxtLink v-if="!creatorView" to="/app" class="hidden shrink-0 sm:flex lg:hidden" aria-label="Plannity"><AppLogo variant="mark" eager class="h-8" /></NuxtLink>
          <!-- Creator view on phones: brand scope and platform credits aren't part of creator work. -->
          <NuxtLink v-if="creatorView" to="/app" class="flex min-h-11 flex-1 items-center lg:hidden" aria-label="Plannity"><AppLogo variant="lockup" eager class="h-8" /></NuxtLink>
          <AppBrandSwitcher class="min-w-0 flex-1 sm:flex-none" :class="creatorView && 'max-lg:hidden'" />
          <div class="ml-auto flex shrink-0 items-center gap-2">
            <AppNotificationBell />
            <AppCreditPill :class="creatorView && 'max-lg:hidden'" />
            <div class="hidden sm:block"><LocaleSwitch /></div>
            <div class="hidden sm:block"><ThemeToggle /></div>
            <AppProfileMenu />
            <button v-if="creatorView" type="button" class="btn-icon lg:hidden relative" :aria-label="menuUnread ? `${t('nav.more')} (${t('nav.hasUnread')})` : t('nav.more')" :aria-expanded="navOpen" @click="navOpen = true">
              <Menu class="size-5" /><span v-if="menuUnread" class="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-pink ring-2 ring-surface" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <main id="main" class="w-full px-4 pb-[calc(var(--tabbar-h,5rem)+1rem)] pt-5 sm:px-6 sm:pt-8 lg:px-10 lg:pb-10">
        <UiBackButton v-if="route.path !== '/app'" class="mb-3 sm:mb-4" />
        <slot />
      </main>
    </div>

    <AppTabBar @more="navOpen = true" />

    <SidePanel :open="navOpen" size="sm" title="Plannity" :subtitle="t('brand.tagline')" @close="navOpen = false">
      <CbViewSwitch v-if="features.campboard" class="w-full [&>button]:flex-1" />
      <AppNav @navigate="navOpen = false" />
      <div class="grid gap-2 rounded-2xl bg-surface-2 p-3">
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm font-semibold">{{ t('common.language') }}</span>
          <LocaleSwitch />
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm font-semibold">{{ t('nav.theme') }}</span>
          <ThemeToggle />
        </div>
      </div>
      <AppInstallApp />
      <button type="button" class="btn-secondary w-full" @click="navOpen = false; feedbackOpen = true"><MessageSquareHeart class="size-4" />{{ t('feedback.title') }}</button>
      <p v-if="isMock" class="rounded-xl bg-sun/15 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-sun">{{ t('common.mockBadge') }}</p>
    </SidePanel>
    <AppFeedbackPanel :open="feedbackOpen" @close="feedbackOpen = false" />
  </div>
</template>
