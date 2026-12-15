<script setup lang="ts">
import { AlarmClock, ShieldCheck, BadgeCheck, Newspaper, CreditCard, FilePen, Gift, Megaphone, MessageSquareHeart, Users, MessagesSquare } from '@lucide/vue'
import type { NotificationCategory } from '~/types/notifications'

defineProps<{ category: NotificationCategory }>()
const META: Record<NotificationCategory, { icon: unknown; cls: string }> = {
  ACCOUNT: { icon: BadgeCheck, cls: 'bg-success/12 text-success' },
  TEAM: { icon: Users, cls: 'bg-sky/15 text-sky-700 dark:text-sky' },
  CONTENT: { icon: FilePen, cls: 'bg-pink-500/12 text-pink-600 dark:text-pink-300' },
  CAMPBOARD: { icon: Megaphone, cls: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  MESSAGES: { icon: MessagesSquare, cls: 'bg-pink/12 text-pink' },
  BILLING: { icon: CreditCard, cls: 'bg-sun/15 text-amber-700 dark:text-sun' },
  REWARDS: { icon: Gift, cls: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  FEEDBACK: { icon: MessageSquareHeart, cls: 'bg-sky/15 text-sky-700 dark:text-sky' },
  REMINDERS: { icon: AlarmClock, cls: 'bg-warning/15 text-warning' },
  NEWS: { icon: Newspaper, cls: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  STAFF: { icon: ShieldCheck, cls: 'bg-warning/15 text-warning' },
}
</script>

<template>
  <span class="grid size-9 shrink-0 place-items-center rounded-xl" :class="META[category].cls" aria-hidden="true">
    <component :is="META[category].icon" class="size-4" />
  </span>
</template>
