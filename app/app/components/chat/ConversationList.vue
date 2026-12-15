<script setup lang="ts">
import { BellOff, Lock } from '@lucide/vue'
import type { ChatConversationSummary } from '~/types/chat'

// Inbox rows (04-realtime-chat.md §3): who, which work, a plain-text preview, unread and last activity.
defineProps<{ items: ChatConversationSummary[]; activeId?: string | null }>()
const { t, locale } = useLocale()
const when = (iso: string | null) => (iso ? relativeTime(iso, locale.value) : '')
</script>

<template>
  <ul class="divide-y divide-line">
    <li v-for="c in items" :key="c.id">
      <NuxtLink :to="`/app/messages/${c.id}`" class="flex items-start gap-3 px-4 py-3 transition hover:bg-surface-2"
        :class="activeId === c.id ? 'bg-brand-500/8 dark:bg-brand-500/15' : ''" :aria-current="activeId === c.id ? 'page' : undefined">
        <UiAvatar :name="c.counterparty.name" :url="c.counterparty.avatarUrl" :size="44" :shape="c.counterparty.side === 'hiring' ? 'square' : 'circle'" />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <p class="min-w-0 flex-1 truncate text-sm" :class="c.unread ? 'font-bold' : 'font-semibold'">{{ c.counterparty.name }}</p>
            <time v-if="c.lastActivityAt" class="shrink-0 text-[0.6875rem] text-muted" :datetime="c.lastActivityAt">{{ when(c.lastActivityAt) }}</time>
          </div>
          <p class="truncate text-xs text-muted">{{ c.campaignTitle }}<template v-if="c.workStatus !== 'ACTIVE'"> · {{ t(`ch.work.${c.workStatus}`) }}</template></p>
          <div class="mt-0.5 flex items-center gap-2">
            <p class="min-w-0 flex-1 truncate text-sm" :class="c.unread ? 'text-fg' : 'text-muted'">
              <template v-if="!c.lastMessage">{{ t('ch.noMessagesYet') }}</template>
              <span v-else-if="c.lastMessage.hidden" class="inline-flex items-center gap-1 italic"><Lock class="size-3" />{{ t('ch.hiddenMessage') }}</span>
              <template v-else>{{ c.lastMessage.mine ? `${t('ch.you')}: ` : '' }}<template v-if="c.lastMessage.attachment">📎 </template>{{ c.lastMessage.preview ?? (c.lastMessage.attachment ? t('ch.files.sentFile') : '') }}</template>
            </p>
            <BellOff v-if="c.muted" class="size-3.5 shrink-0 text-muted" :aria-label="t('ch.mutedShort')" />
            <span v-if="c.unread" class="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-pink px-1.5 text-[0.6875rem] font-bold text-white" :aria-label="t('ch.unreadN', { n: c.unread })">{{ badgeText(c.unread) }}</span>
          </div>
        </div>
      </NuxtLink>
    </li>
  </ul>
</template>
