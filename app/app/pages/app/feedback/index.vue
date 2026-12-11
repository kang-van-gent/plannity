<script setup lang="ts">
import { MessageSquareHeart, Plus } from '@lucide/vue'
import type { FeedbackTicket } from '~/types/support'

// My requests (01-super-admin-panel.md §5): the user's own tickets and the team's public replies.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('feedback.myRequests') })
const api = useApi()
const items = ref<FeedbackTicket[]>([])
const cursor = ref<string | null>(null)
const more = ref(false)
const list = useQuery(async () => {
  const page = await api.feedback.mine()
  items.value = page.items
  cursor.value = page.nextCursor
  return page
})
async function loadMore() {
  if (!cursor.value) return
  more.value = true
  try {
    const page = await api.feedback.mine(cursor.value)
    items.value.push(...page.items)
    cursor.value = page.nextCursor
  } finally { more.value = false }
}
const open = ref(false)
const date = (iso: string) => new Date(iso).toLocaleDateString(locale.value === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const lastReplyFromTeam = (f: FeedbackTicket) => f.replies.at(-1)?.from === 'STAFF'
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('feedback.myRequests')" :subtitle="t('feedback.myRequestsSub')">
      <!-- An empty list has one call to action: the empty state's own button. -->
      <button v-if="!list.loaded.value || items.length || list.error.value" type="button" class="btn-primary" @click="open = true"><Plus class="size-4" />{{ t('feedback.newRequest') }}</button>
    </UiPageHeader>

    <UiSkeletonList v-if="list.pending.value && !list.loaded.value" :rows="4" />
    <UiErrorState v-else-if="list.error.value" :error="list.error.value" @retry="list.refresh()" />
    <UiEmptyState v-else-if="!items.length" :icon="MessageSquareHeart" :title="t('feedback.empty')" :message="t('feedback.emptyBody')">
      <button type="button" class="btn-primary" @click="open = true"><Plus class="size-4" />{{ t('feedback.newRequest') }}</button>
    </UiEmptyState>
    <ul v-else class="grid w-full gap-3">
      <li v-for="f in items" :key="f.id">
        <NuxtLink :to="`/app/feedback/${f.id}`" class="card flex w-full flex-col gap-2 p-4 transition hover:border-brand-300 sm:flex-row sm:items-center sm:gap-4">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`feedback.types.${f.type}`) }}</p>
            <p class="truncate font-semibold">{{ f.subject || f.description || t('feedback.noTitle') }}</p>
            <p class="text-xs text-muted">{{ t('feedback.updatedAt', { date: date(f.lastActivityAt) }) }}</p>
          </div>
          <div class="flex items-center gap-2">
            <span v-if="lastReplyFromTeam(f)" class="size-2 rounded-full bg-brand-500" :aria-label="t('feedback.team')" />
            <span class="chip" :class="TICKET_STATUS_META[f.status].chip"><span class="size-1.5 rounded-full" :class="TICKET_STATUS_META[f.status].dot" />{{ t(`feedback.status.${f.status}`) }}</span>
          </div>
        </NuxtLink>
      </li>
    </ul>
    <div v-if="cursor" class="mt-4 flex justify-center">
      <button type="button" class="btn-secondary" :disabled="more" @click="loadMore">{{ t('adm.shell.loadMore') }}</button>
    </div>
    <AppFeedbackPanel :open="open" @close="open = false; list.refresh({ silent: true })" />
  </div>
</template>
