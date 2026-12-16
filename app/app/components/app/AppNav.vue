<script setup lang="ts">
import { Bell, Briefcase, Newspaper, CalendarDays, ClipboardList, Coins, Gem, Gift, Images, LayoutDashboard, Library, Lock, Megaphone, MessagesSquare, Settings, Store, Tickets, UserRound, UserRoundSearch, Wallet, Wand } from '@lucide/vue'

defineProps<{ collapsed?: boolean }>()
const emit = defineEmits<{ navigate: [] }>()
const { t } = useLocale()
const route = useRoute()
const notify = useNotify()
const features = useFeatures()
const myTasks = useMyTasks()
const cb = useCampboard()
const ntf = useNotifications()
const chat = useChat()
const rewardsBadge = useRewardsBadge()
const news = useAnnouncements()
onMounted(() => { myTasks.load(); cb.load() })
const items = computed(() => ([
  { to: '/app', label: t('nav.dashboard'), icon: LayoutDashboard, exact: true, section: 'workspace' },
  { to: '/app/brands', label: t('nav.brands'), icon: Store, section: 'workspace' },
  ...(myTasks.visible.value ? [{ to: '/app/tasks', label: t('nav.myTasks'), icon: ClipboardList, section: 'workspace', badge: myTasks.count.value ?? 0 }] : []),
  // Inbox and workroom messages: unread counts come from the server (durable), not from socket hints.
  ...(features.notifications ? [{ to: '/app/notifications', label: t('nt.title'), icon: Bell, section: 'workspace', badge: ntf.unread.value, capped: ntf.capped.value }] : []),
  ...(features.chat ? [{ to: '/app/messages', label: t('ch.title'), icon: MessagesSquare, section: 'workspace', badge: chat.unread.value, capped: chat.capped.value }] : []),
  // ข่าวสาร / What's New: notices from the Plannity team (App settings → announcementsEnabled).
  ...(features.announcements ? [{ to: '/app/news', label: t('news.nav'), icon: Newspaper, section: 'workspace', badge: news.unread.value }] : []),
  { to: '/app/generate', label: t('nav.generate'), icon: Wand, also: '/app/jobs', section: 'content' },
  { to: '/app/content', label: t('nav.library'), icon: Library, section: 'content' },
  { to: '/app/media', label: t('nav.media'), icon: Images, section: 'content' },
  { to: '/app/calendar', label: t('nav.calendar'), icon: CalendarDays, section: 'content' },
  { to: '/app/promote', label: t('nav.promote'), icon: Megaphone, section: 'content' },
  // CampBoard: hidden entirely while its flag is off (not shown as "soon").
  ...(features.campboard ? [
    { to: '/app/campboard', label: t('cb.nav.board'), icon: Tickets, section: 'campboard' },
    { to: '/app/campaigns', label: t('cb.nav.campaigns'), icon: Briefcase, also: '/app/assignments', section: 'campboard' },
    // Discover Creators (discovery spec §8): hiring side only, its own switch, server only.
    ...(features.creatorDiscovery && !useIsMock() && cb.view.value !== 'creator' ? [{ to: '/app/creators', label: t('cbd.nav.discover'), icon: UserRoundSearch, section: 'campboard' }] : []),
    ...(cb.isCreator.value ? [
      { to: '/app/creator/earnings', label: t('cb.nav.earnings'), icon: Wallet, also: '/app/creator/external-jobs', section: 'campboard' },
      { to: '/app/creator/profile', label: t('cb.nav.profile'), icon: UserRound, section: 'campboard' },
    ] : []),
  ] : []),
  // Rewards Center: hidden entirely while its flag is off (App settings → rewardsEnabled).
  // Badge: rewards to get or unused coupons/trials; otherwise "New" while a running event is unopened.
  ...(features.rewards ? [{ to: '/app/rewards', label: t('rw.title'), icon: Gift, section: 'account', badge: rewardsBadge.count.value, fresh: rewardsBadge.fresh.value, badgeLabel: t('nav.rewardsWaitingN', { n: rewardsBadge.count.value }) }] : []),
  { to: '/app/plan', label: t('nav.plan'), icon: Gem, section: 'account' },
  { to: '/app/credits', label: t('nav.credits'), icon: Coins, section: 'account' },
  { to: '/app/settings', label: t('nav.settings'), icon: Settings, section: 'account' },
] as { to: string; label: string; icon: unknown; exact?: boolean; also?: string; section: string; badge?: number; capped?: boolean; fresh?: boolean; badgeLabel?: string }[]).map((i) => ({ ...i, locked: isLockedPath(i.to, features) })))
/** Items grouped under section labels, in menu order. */
const sections = computed(() => {
  const out: { key: string; items: typeof items.value }[] = []
  for (const i of items.value) {
    const last = out[out.length - 1]
    if (last?.key === i.section) last.items.push(i)
    else out.push({ key: i.section, items: [i] })
  }
  return out
})
function lockedTap() { notify.info(t('nav.lockedTitle'), t('nav.lockedBody')) }
function isActive(i: { to: string; exact?: boolean; also?: string }) {
  if (i.exact) return route.path === i.to
  return route.path.startsWith(i.to) || (!!i.also && route.path.startsWith(i.also))
}
</script>

<template>
  <nav class="grid gap-1" :aria-label="t('nav.main')">
    <template v-for="(sec, si) in sections" :key="sec.key">
    <!-- Section label; collapsed sidebar shows a thin divider instead -->
    <p v-if="!collapsed" :id="`nav-sec-${sec.key}`" class="px-3.5 pb-1 text-[0.6875rem] font-bold uppercase tracking-wider text-muted/70" :class="si === 0 ? 'pt-0' : 'pt-4'">{{ t(`nav.sections.${sec.key}`) }}</p>
    <span v-else-if="si > 0" class="mx-auto my-2 block h-px w-8 bg-line" role="separator" :aria-label="t(`nav.sections.${sec.key}`)" />
    <template v-for="i in sec.items" :key="i.to">
      <button v-if="i.locked" type="button" aria-disabled="true" v-tip="{ text: `${i.label} · ${t('nav.lockedTitle')}`, side: collapsed ? 'right' : 'top' }"
        class="group relative flex w-full cursor-not-allowed items-center gap-3 whitespace-nowrap rounded-2xl py-2.5 text-sm font-semibold text-muted/60 transition hover:bg-surface-2/60"
        :class="collapsed ? 'justify-center px-0' : 'px-3.5'" :aria-label="collapsed ? `${i.label} (${t('nav.comingSoon')})` : undefined" @click="lockedTap">
        <span class="relative shrink-0">
          <component :is="i.icon" class="size-[18px]" />
          <Lock v-if="collapsed" class="absolute -bottom-1 -right-1.5 size-3 rounded-full bg-surface text-muted" />
        </span>
        <template v-if="!collapsed">
          {{ i.label }}
          <span class="ml-auto inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[0.625rem] font-bold uppercase tracking-wide text-muted"><Lock class="size-3" />{{ t('nav.comingSoon') }}</span>
        </template>
      </button>
      <NuxtLink v-else :to="i.to" :aria-current="isActive(i) ? 'page' : undefined"
        class="group relative flex items-center gap-3 whitespace-nowrap rounded-2xl py-2.5 text-sm font-semibold transition"
        :class="[isActive(i) ? 'bg-brand-500 text-white shadow-pop' : 'text-muted hover:bg-surface-2 hover:text-fg', collapsed ? 'justify-center px-0' : 'px-3.5']"
        v-tip="collapsed ? { text: i.badge ? `${i.label} · ${badgeText(i.badge, i.capped)}` : i.fresh ? `${i.label} · ${t('nav.newBadge')}` : i.label, side: 'right' } : null" :aria-label="collapsed ? (i.badge ? `${i.label} (${i.badgeLabel ?? t('nav.unreadN', { n: i.badge })})` : i.fresh ? `${i.label} (${t('nav.newEvent')})` : i.label) : undefined"
        @click="emit('navigate')">
        <span class="relative shrink-0">
          <component :is="i.icon" class="size-[18px] transition-transform group-hover:scale-110 group-hover:-rotate-6" />
          <!-- Collapsed rail: a dot instead of the number -->
          <span v-if="collapsed && (i.badge || i.fresh)" class="absolute -right-1 -top-1 size-2.5 rounded-full bg-pink ring-2" :class="isActive(i) ? 'ring-brand-500' : 'ring-surface'" aria-hidden="true" />
        </span>
        <template v-if="!collapsed">
          {{ i.label }}
          <span v-if="i.badge" class="ml-auto rounded-full px-1.5 text-[0.6875rem] font-bold" :class="isActive(i) ? 'bg-white/25' : 'bg-pink/15 text-pink'" :aria-label="i.badgeLabel ?? t('nav.unreadN', { n: i.badge })">{{ badgeText(i.badge, i.capped) }}</span>
          <span v-else-if="i.fresh" class="ml-auto rounded-full px-2 text-[0.625rem] font-bold uppercase tracking-wide" :class="isActive(i) ? 'bg-white/25' : 'bg-pink/15 text-pink'" :aria-label="t('nav.newEvent')">{{ t('nav.newBadge') }}</span>
          <span v-else-if="isActive(i)" class="ml-auto size-2 rounded-full bg-brand-500" aria-hidden="true" />
        </template>
      </NuxtLink>
    </template>
    </template>
  </nav>
</template>
