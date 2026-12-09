<script setup lang="ts">
import { Bell, CheckCheck, Settings } from '@lucide/vue'
import { gsap } from 'gsap'
import type { AppNotification } from '~/types/notifications'

// Header bell (03-notifications.md §2): durable unread count from the server ("99+" display only),
// the latest notices, mark all read. Opening a notice marks it read and follows only the
// server-resolved in-app link; a notice without access shows a safe message instead.
const ntf = useNotifications()
const { title } = useNotificationText()
const { t, locale } = useLocale()
const notify = useNotify()
const open = ref(false)
const loading = ref(false)
const root = ref<HTMLElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const button = ref<HTMLButtonElement | null>(null)

function onDoc(e: MouseEvent) { if (root.value && !root.value.contains(e.target as Node)) open.value = false }
watch(open, async (v) => {
  if (v) {
    document.addEventListener('mousedown', onDoc)
    loading.value = !ntf.latest.value.length
    await ntf.refreshLatest()
    loading.value = false
    await nextTick()
    if (panel.value && !prefersReducedMotion()) gsap.fromTo(panel.value, { y: -8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.22, ease: 'power3.out' })
    panel.value?.querySelector<HTMLElement>('[data-item]')?.focus()
  } else document.removeEventListener('mousedown', onDoc)
})
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))

function close(focusButton = true) {
  open.value = false
  if (focusButton) button.value?.focus()
}
/** Arrow keys move between rows; Home/End jump; Esc closes and returns focus to the bell. */
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); return close() }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const items = [...(panel.value?.querySelectorAll<HTMLElement>('[data-item]') ?? [])]
  if (!items.length) return
  e.preventDefault()
  const i = items.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1)
  items[next]?.focus()
}

async function openItem(n: AppNotification) {
  close(false)
  ntf.markRead(n).catch(() => {})
  const to = safeAppLink(n.link)
  if (to) await navigateTo(to)
  else if (!n.accessible) notify.info(t('nt.noAccess'))
}
async function markAll() {
  try { await ntf.readAll() } catch (e) { notify.fromError(e) }
}
const when = (iso: string) => relativeTime(iso, locale.value)
const label = computed(() => (ntf.unread.value ? t('nt.bellUnread', { n: badgeText(ntf.unread.value, ntf.capped.value) }) : t('nt.bell')))
</script>

<template>
  <div v-if="ntf.enabled.value" ref="root" class="relative" @keydown="onKey">
    <button ref="button" v-tip="open ? null : t('nt.bell')" type="button" class="btn-icon relative" :aria-label="label" :aria-expanded="open" aria-haspopup="true" @click="open = !open">
      <Bell class="size-5" />
      <span v-if="ntf.unread.value" class="absolute -right-0.5 -top-0.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-danger px-1 text-[0.625rem] font-bold leading-none text-white ring-2 ring-bg" aria-hidden="true">
        {{ badgeText(ntf.unread.value, ntf.capped.value) }}
      </span>
    </button>

    <div v-if="open" ref="panel" class="fixed inset-x-3 top-16 z-50 flex max-h-[min(34rem,calc(100dvh-5rem))] flex-col rounded-3xl border border-line bg-surface shadow-panel sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
      role="dialog" :aria-label="t('nt.title')">
      <div class="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <p class="font-display text-base font-bold">{{ t('nt.title') }}</p>
        <div class="flex items-center gap-1">
          <button v-if="ntf.unread.value" type="button" class="btn-ghost btn-sm" @click="markAll"><CheckCheck class="size-4" />{{ t('nt.markAll') }}</button>
          <NuxtLink v-tip="t('nt.settings')" to="/app/settings/notifications" class="btn-icon" :aria-label="t('nt.settings')" @click="close(false)"><Settings class="size-4" /></NuxtLink>
        </div>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 scrollbar-thin">
        <div v-if="loading" class="grid gap-2 p-2"><div v-for="i in 3" :key="i" class="h-14 animate-pulse rounded-2xl bg-surface-2" /></div>
        <div v-else-if="!ntf.latest.value.length" class="px-4 py-8 text-center">
          <Bell class="mx-auto size-8 text-muted" />
          <p class="mt-2 font-semibold">{{ t('nt.empty') }}</p>
          <p class="mt-1 text-sm text-muted">{{ t('nt.emptyBody') }}</p>
        </div>
        <ul v-else class="grid gap-0.5">
          <li v-for="n in ntf.latest.value" :key="n.id">
            <button data-item type="button" class="flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none" @click="openItem(n)">
              <AppNotificationIcon :category="n.category" class="mt-0.5" />
              <span class="min-w-0 flex-1">
                <span class="line-clamp-2 text-sm" :class="n.readAt ? 'text-muted' : 'font-semibold'">{{ title(n) }}</span>
                <span class="mt-0.5 block text-xs text-muted">{{ when(n.createdAt) }}<template v-if="n.brand?.name"> · {{ n.brand.name }}</template></span>
              </span>
              <span v-if="!n.readAt" class="mt-1.5 size-2 shrink-0 rounded-full bg-brand-500"><span class="sr-only">{{ t('nt.unreadDot') }}</span></span>
            </button>
          </li>
        </ul>
      </div>
      <NuxtLink to="/app/notifications" class="m-2 mt-0 rounded-2xl bg-surface-2 py-2.5 text-center text-sm font-semibold hover:bg-brand-500/10" @click="close(false)">{{ t('nt.seeAll') }}</NuxtLink>
    </div>
  </div>
</template>
