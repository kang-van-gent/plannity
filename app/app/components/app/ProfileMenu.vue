<script setup lang="ts">
import { LogOut, MessageSquareHeart, Settings, ShieldCheck } from '@lucide/vue'
import { gsap } from 'gsap'

// Staff console link: only when the server says this account is platform staff (404 otherwise).
const adminState = useAdmin()
const staff = computed(() => Boolean(adminState.me.value))
onMounted(() => { adminState.loadMe().catch(() => {}) })

const { user, logout } = useSession()
const { t } = useLocale()
const notify = useNotify()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const menu = ref<HTMLElement | null>(null)
function onDoc(e: MouseEvent) { if (root.value && !root.value.contains(e.target as Node)) open.value = false }
watch(open, async (v) => {
  if (v) {
    document.addEventListener('mousedown', onDoc)
    await nextTick()
    if (menu.value && !prefersReducedMotion()) gsap.fromTo(menu.value, { y: -8, opacity: 0 }, { y: 0, opacity: 1, duration: 0.22, ease: 'power3.out' })
  } else document.removeEventListener('mousedown', onDoc)
})
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))

async function signOut() {
  open.value = false
  const ok = await notify.confirm({ title: t('auth.logoutConfirm'), message: t('auth.logoutConfirmBody'), confirmLabel: t('auth.logout'), tone: 'warning' })
  if (!ok) return
  await logout()
  notify.info(t('auth.loggedOut'))
  await navigateTo('/login')
}
</script>

<template>
  <div ref="root" class="relative" @keydown.esc="open = false">
    <button v-tip="open ? null : t('nav.profile')" type="button" class="grid size-9 place-items-center overflow-hidden rounded-full shadow-pop transition active:scale-95 sm:size-10 sm:rounded-2xl"
      :aria-label="t('nav.profile')" :aria-expanded="open" @click="open = !open">
      <UiAvatar :name="user?.name ?? 'P'" :url="user?.avatarUrl" :size="40" shape="square" class="!size-full" />
    </button>
    <div v-if="open" ref="menu" class="absolute right-0 top-full z-50 mt-2 w-64 rounded-3xl border border-line bg-surface p-2 shadow-panel">
      <div class="flex items-center gap-3 px-3 py-2">
        <UiAvatar :name="user?.name ?? 'P'" :url="user?.avatarUrl" :size="36" />
        <div class="min-w-0">
          <p class="truncate font-semibold">{{ user?.name }}</p>
          <p class="truncate text-xs text-muted">{{ user?.email }}</p>
        </div>
      </div>
      <div class="my-1 border-t border-line" />
      <NuxtLink to="/app/settings" class="flex items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold hover:bg-surface-2" @click="open = false"><Settings class="size-4" />{{ t('nav.settings') }}</NuxtLink>
      <NuxtLink to="/app/feedback" class="flex items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold hover:bg-surface-2" @click="open = false"><MessageSquareHeart class="size-4" />{{ t('feedback.myRequests') }}</NuxtLink>
      <NuxtLink v-if="staff" to="/admin" class="flex items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold text-brand-600 hover:bg-surface-2 dark:text-brand-300" @click="open = false"><ShieldCheck class="size-4" />{{ t('adm.shell.staffLink') }}</NuxtLink>
      <button type="button" class="flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-semibold text-danger hover:bg-danger/10" @click="signOut"><LogOut class="size-4" />{{ t('auth.logout') }}</button>
    </div>
  </div>
</template>
