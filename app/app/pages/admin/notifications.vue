<script setup lang="ts">
import { AlarmClock, BellRing, Inbox, RadioTower, RotateCcw, TriangleAlert, Timer } from '@lucide/vue'
import type { NotificationFailures, NotificationHealth } from '~/types/notifications'

// Notifications health (03-notifications.md §5) in the staff console. It shows counts only,
// never notification text or recipients. Retry re-runs the inbox consumer for one failed event.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const admin = useAdmin()
const notify = useNotify()
const available = computed(() => Boolean(admin.me.value?.modules.find((m) => m.key === 'notifications')?.available))

const health = useQuery(() => (available.value ? admin.call<NotificationHealth>('notifications/health') : Promise.resolve(null)), { watch: [available] })
const failures = useQuery(() => (available.value ? admin.call<NotificationFailures>('notifications/failures') : Promise.resolve(null)), { watch: [available] })

const REM_KEYS = ['PENDING', 'SENT', 'SKIPPED', 'CANCELLED', 'pendingLate'] as const
const when = (iso: string) => formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const skipped = computed(() => Object.entries(failures.data.value?.remindersSkipped7d ?? {}).filter(([, n]) => n > 0))
const byCategory = computed(() => Object.entries(health.data.value?.inbox.byCategory ?? {}).sort((a, b) => b[1] - a[1]))

const retrying = ref<string | null>(null)
async function retry(id: string) {
  retrying.value = id
  try {
    await admin.call(`notifications/deliveries/${id}/retry`, { method: 'POST', body: {}, command: true })
    notify.success(t('nt.admin.retried'))
    failures.refresh({ silent: true })
    health.refresh({ silent: true })
  } catch (e) { admin.explain(e) } finally { retrying.value = null }
}
</script>

<template>
  <AdminModuleSlot module-key="notifications">
    <p v-anim class="-mt-2 mb-5 text-sm text-muted">{{ t('nt.admin.subtitle') }}</p>
    <UiErrorState v-if="health.error.value" :error="health.error.value" @retry="health.refresh()" />
    <UiSkeletonList v-else-if="!health.data.value" :rows="4" />
    <template v-else>
      <p v-if="!health.data.value.enabled" v-anim class="mb-5 rounded-xl border border-sun/40 bg-sun/10 px-4 py-3 text-sm">{{ t('nt.admin.off') }}</p>

      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <UiStatCard v-anim :label="t('nt.admin.created24h')" :value="health.data.value.inbox.created24h" :icon="Inbox" />
        <UiStatCard v-anim :label="t('nt.admin.unread')" :value="health.data.value.inbox.unreadTotal" :icon="BellRing" />
        <UiStatCard v-anim :label="t('nt.admin.lag')" :value="health.data.value.queueLagSeconds" :icon="Timer" :hint="t('nt.admin.seconds', { n: health.data.value.queueLagSeconds })" />
        <UiStatCard v-anim :label="t('nt.admin.failed')" :value="health.data.value.consumer.FAILED ?? 0" :icon="TriangleAlert" />
      </div>

      <div class="mt-5 grid gap-5 lg:grid-cols-3">
        <section v-anim class="card card-pad">
          <h2 class="mb-3 font-display font-bold">{{ t('nt.admin.byCategory') }}</h2>
          <p v-if="!byCategory.length" class="text-sm text-muted">—</p>
          <ul v-else class="space-y-2 text-sm">
            <li v-for="[c, n] in byCategory" :key="c" class="flex items-center gap-2">
              <AppNotificationIcon :category="c as never" />
              <span class="flex-1">{{ t(`nt.category.${c}`) }}</span>
              <span class="font-semibold tabular-nums">{{ n }}</span>
            </li>
          </ul>
        </section>

        <section v-anim class="card card-pad">
          <h2 class="mb-3 flex items-center gap-2 font-display font-bold"><AlarmClock class="size-4 text-brand-500" />{{ t('nt.admin.reminders') }}</h2>
          <dl class="space-y-2 text-sm">
            <div v-for="k in REM_KEYS" :key="k" class="flex justify-between">
              <dt class="text-muted">{{ t(`nt.admin.remState.${k}`) }}</dt>
              <dd class="font-semibold tabular-nums" :class="k === 'pendingLate' && health.data.value.reminders[k] > 0 ? 'text-danger' : ''">{{ health.data.value.reminders[k] ?? 0 }}</dd>
            </div>
          </dl>
        </section>

        <section v-anim class="card card-pad">
          <h2 class="mb-3 flex items-center gap-2 font-display font-bold"><RadioTower class="size-4 text-brand-500" />{{ t('nt.admin.realtime') }}</h2>
          <dl class="space-y-2 text-sm">
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.enabled') }}</dt><dd class="font-semibold" :class="health.data.value.realtime.enabled ? 'text-success' : 'text-muted'">{{ t(health.data.value.realtime.enabled ? 'nt.admin.rt.on' : 'nt.admin.rt.offShort') }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.connections') }}</dt><dd class="font-semibold tabular-nums">{{ health.data.value.realtime.connections }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.users') }}</dt><dd class="font-semibold tabular-nums">{{ health.data.value.realtime.users }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.rooms') }}</dt><dd class="font-semibold tabular-nums">{{ health.data.value.realtime.roomSubscriptions }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.rejected') }}</dt><dd class="font-semibold tabular-nums">{{ health.data.value.realtime.rejected }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.dropped') }}</dt><dd class="font-semibold tabular-nums">{{ health.data.value.realtime.dropped }}</dd></div>
            <div class="flex justify-between"><dt class="text-muted">{{ t('nt.admin.rt.memory') }}</dt><dd class="font-semibold tabular-nums">{{ health.data.value.realtime.memoryMb }} MB</dd></div>
          </dl>
        </section>
      </div>

      <section v-anim class="card mt-5 overflow-hidden">
        <h2 class="border-b border-line px-5 py-3 font-display font-bold">{{ t('nt.admin.failures') }}</h2>
        <UiErrorState v-if="failures.error.value" compact :error="failures.error.value" class="m-4" @retry="failures.refresh()" />
        <p v-else-if="!failures.data.value?.deliveries.length" class="px-5 py-6 text-sm text-muted">{{ t('nt.admin.noFailures') }}</p>
        <ul v-else>
          <li v-for="d in failures.data.value.deliveries" :key="d.id" v-anim="'fade'" class="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3 text-sm last:border-0">
            <code class="rounded bg-surface-2 px-1.5 py-0.5 text-xs">{{ d.eventType ?? '—' }}</code>
            <span class="text-danger">{{ d.errorCode }}</span>
            <span class="text-muted">{{ d.attempts }} {{ t('nt.admin.attempts') }} · {{ when(d.at) }}</span>
            <button type="button" class="btn-ghost btn-sm ml-auto" :disabled="retrying !== null" @click="retry(d.id)">
              <RotateCcw class="size-4" :class="retrying === d.id ? 'animate-spin' : ''" />{{ t('nt.admin.retry') }}
            </button>
          </li>
        </ul>
        <div v-if="skipped.length" class="border-t border-line px-5 py-3">
          <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{{ t('nt.admin.skipped') }}</p>
          <div class="flex flex-wrap gap-2">
            <span v-for="[r, n] in skipped" :key="r" class="rounded-full bg-surface-2 px-2.5 py-1 text-xs">{{ t(`nt.admin.reasons.${r}`) }} · <b class="tabular-nums">{{ n }}</b></span>
          </div>
        </div>
      </section>
    </template>
  </AdminModuleSlot>
</template>
