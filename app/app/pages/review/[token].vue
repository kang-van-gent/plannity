<script setup lang="ts">
import { Link2Off } from '@lucide/vue'

// Agency review link (growth spec Module C). Swaps the link secret for an email code; the secret then
// lives only in an HttpOnly cookie, and the address bar is replaced so it isn't kept in history.
definePageMeta({ layout: false })
const { t } = useLocale()
const route = useRoute()
const g = useGrowth()
useSeoMeta({ title: () => t('cbg.review.title'), robots: 'noindex, nofollow' })
const failed = ref(false)
onMounted(async () => {
  const token = String(route.params.token ?? '')
  history.replaceState(history.state, '', '/review')
  if (!/^[\w-]{43}$/.test(token)) { failed.value = true; return }
  try {
    const r = await g.reviewer.start(token)
    sessionStorage.setItem('cbg-review-code', JSON.stringify(r))
    await navigateTo('/review', { replace: true })
  } catch { failed.value = true }
})
</script>

<template>
  <main class="grid min-h-dvh place-items-center px-5">
    <UiEmptyState v-if="failed" :icon="Link2Off" :title="t('cbg.review.invalidLink')" :message="t('cbg.review.invalidLinkBody')" />
    <p v-else class="text-sm text-muted">{{ t('cbg.review.loading') }}</p>
  </main>
</template>
