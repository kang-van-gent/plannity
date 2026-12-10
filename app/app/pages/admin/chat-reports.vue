<script setup lang="ts">
import { EyeOff, Flag, Lock, MessageSquareWarning, ShieldAlert } from '@lucide/vue'
import type { CaseAction, ReviewCaseRow, ReviewDetail } from '~/types/admin'

// Chat moderation (04-realtime-chat.md §6). Staff see REPORTED messages only: no conversation
// search. Reading the message needs a written reason (audited, text never copied into the log).
// Decisions run through the review queue's canonical decision (versioned, idempotent, audited).
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const admin = useAdmin()
const notify = useNotify()
const available = computed(() => Boolean(admin.me.value?.modules.find((m) => m.key === 'chat-reports')?.available))

interface ChatHealth { enabled: boolean; conversations: number; messages24h: number; openReports: number; hidden: number; restrictions: number }
interface ContextMessage { id: string; seq: number; side: string; reported: boolean; hidden: boolean; bodyText: string | null; createdAt: string }

const status = ref<'open' | 'closed'>('open')
const queue = useQuery(() => (available.value ? admin.call<{ items: ReviewCaseRow[]; nextCursor: string | null; health: ChatHealth }>(`chat-reports?status=${status.value}`) : Promise.resolve(null)), { watch: [available, status] })
const when = (iso: string) => formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// ---- one case
const openId = ref<string | null>(null)
const detail = ref<ReviewDetail | null>(null)
const context = ref<ContextMessage[] | null>(null)
const why = ref('')
const loadingCtx = ref(false)
async function open(c: ReviewCaseRow) {
  openId.value = c.id
  detail.value = null
  context.value = null
  why.value = ''
  try { detail.value = await admin.call<ReviewDetail>(`reviews/${c.id}`) } catch (e) { admin.explain(e); openId.value = null }
}
async function showContext() {
  if (!openId.value || why.value.trim().length < 5) return
  loadingCtx.value = true
  try {
    const r = await admin.call<{ messages: ContextMessage[] }>(`chat-reports/${openId.value}/context?reason=${encodeURIComponent(why.value.trim())}`)
    context.value = r.messages
  } catch (e) { admin.explain(e) } finally { loadingCtx.value = false }
}

const ACTIONS: CaseAction[] = ['HIDE_MESSAGE', 'RESTRICT_SENDER', 'DISMISS', 'ESCALATE']
const reasonCode = ref('POLICY_VIOLATION')
const reasonOpts = computed(() => ['POLICY_VIOLATION', 'NO_ISSUE', 'DUPLICATE', 'OTHER'].map((r) => ({ value: r, label: t(`adm.case.reasons.${r}`) })))
const deciding = ref<CaseAction | null>(null)
async function decide(action: CaseAction) {
  const c = detail.value?.case
  if (!c || deciding.value) return
  if (action === 'RESTRICT_SENDER' && !(await notify.confirm({ title: t('adm.chat.restrictTitle'), message: t('adm.chat.restrictBody'), confirmLabel: t('adm.case.action.RESTRICT_SENDER') }))) return
  deciding.value = action
  try {
    await admin.call(`chat-reports/${c.id}/decision`, { method: 'POST', body: { action, reasonCode: reasonCode.value, expectedVersion: c.version }, command: true })
    notify.success(t('adm.chat.decided'))
    openId.value = null
    queue.refresh({ silent: true })
  } catch (e) { admin.explain(e) } finally { deciding.value = null }
}
const subject = computed(() => detail.value?.subject as (Record<string, unknown> & { reasons?: Record<string, number>; reports?: { reasonCode: string; description: string | null; createdAt: string }[] }) | undefined)
</script>

<template>
  <AdminModuleSlot module-key="chat-reports">
    <p v-anim class="-mt-2 mb-5 text-sm text-muted">{{ t('adm.chat.subtitle') }}</p>
    <div v-if="queue.data.value?.health" class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <UiStatCard v-anim :label="t('adm.chat.openReports')" :value="queue.data.value.health.openReports" :icon="Flag" />
      <UiStatCard v-anim :label="t('adm.chat.messages24h')" :value="queue.data.value.health.messages24h" :icon="MessageSquareWarning" />
      <UiStatCard v-anim :label="t('adm.chat.hidden')" :value="queue.data.value.health.hidden" :icon="EyeOff" />
      <UiStatCard v-anim :label="t('adm.chat.restrictions')" :value="queue.data.value.health.restrictions" :icon="ShieldAlert" />
    </div>

    <section v-anim class="card overflow-hidden">
      <div class="flex items-center gap-2 border-b border-line px-5 py-3">
        <h2 class="flex-1 font-display font-bold">{{ t('adm.chat.queue') }}</h2>
        <button v-for="s in (['open', 'closed'] as const)" :key="s" type="button" class="btn-sm rounded-full px-3" :class="status === s ? 'btn-primary' : 'btn-secondary'" @click="status = s">{{ t(`adm.chat.status.${s}`) }}</button>
      </div>
      <UiErrorState v-if="queue.error.value" compact class="m-4" :error="queue.error.value" @retry="queue.refresh()" />
      <div v-else-if="!queue.data.value" class="p-4"><UiSkeletonList :rows="3" /></div>
      <p v-else-if="!queue.data.value.items.length" class="px-5 py-8 text-center text-sm text-muted">{{ t('adm.chat.empty') }}</p>
      <ul v-else>
        <li v-for="c in queue.data.value.items" :key="c.id" v-anim="'fade'">
          <button type="button" class="flex w-full items-center gap-3 border-b border-line px-5 py-3 text-left text-sm transition last:border-0 hover:bg-surface-2" @click="open(c)">
            <Flag class="size-4 shrink-0 text-danger" />
            <span class="min-w-0 flex-1 truncate font-semibold">{{ c.title || t('adm.caseType.CHAT_REPORT') }}</span>
            <span class="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-xs">{{ t('adm.chat.reportsN', { n: c.reportCount }) }}</span>
            <span class="shrink-0 text-xs text-muted">{{ when(c.openedAt) }}</span>
          </button>
        </li>
      </ul>
    </section>

    <SidePanel :open="Boolean(openId)" size="md" :title="t('adm.caseType.CHAT_REPORT')" :guard="false" @close="openId = null">
      <UiSkeletonList v-if="!detail" :rows="3" />
      <template v-else>
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt class="text-muted">{{ t('adm.chat.campaign') }}</dt><dd>{{ subject?.campaign ?? '—' }}</dd>
          <dt class="text-muted">{{ t('adm.chat.brand') }}</dt><dd>{{ subject?.brand ?? '—' }}</dd>
          <dt class="text-muted">{{ t('adm.chat.creator') }}</dt><dd>{{ subject?.creator ?? '—' }}</dd>
          <dt class="text-muted">{{ t('adm.chat.sender') }}</dt><dd>{{ subject?.senderSide ? t(`ch.side.${subject.senderSide}`) : '—' }}</dd>
          <dt class="text-muted">{{ t('adm.chat.state') }}</dt><dd>{{ subject?.hidden ? t('adm.chat.isHidden') : t('adm.chat.isVisible') }}<template v-if="subject?.senderRestricted"> · {{ t('adm.chat.isRestricted') }}</template></dd>
        </dl>
        <div>
          <h3 class="mb-2 text-xs font-bold uppercase tracking-wide text-muted">{{ t('adm.chat.reports') }}</h3>
          <ul class="space-y-2">
            <li v-for="(r, i) in subject?.reports ?? []" :key="i" class="rounded-xl bg-surface-2 px-3 py-2 text-sm">
              <p class="font-semibold">{{ t(`ch.reasons.${r.reasonCode}`) }} <span class="font-normal text-muted">· {{ when(r.createdAt) }}</span></p>
              <p v-if="r.description" class="mt-0.5 text-muted">{{ r.description }}</p>
            </li>
          </ul>
        </div>

        <!-- reported message: reason-gated, audited -->
        <div class="rounded-2xl border border-line p-4">
          <h3 class="mb-2 flex items-center gap-2 font-semibold"><Lock class="size-4" />{{ t('adm.chat.message') }}</h3>
          <form v-if="!context" class="space-y-2" @submit.prevent="showContext">
            <label class="label" for="ctx-why">{{ t('adm.chat.why') }}</label>
            <input id="ctx-why" v-model="why" class="input" maxlength="300" :placeholder="t('adm.chat.whyPlaceholder')">
            <p class="text-xs text-muted">{{ t('adm.chat.auditNote') }}</p>
            <button type="submit" class="btn-secondary btn-sm" :disabled="why.trim().length < 5 || loadingCtx">{{ t('adm.chat.show') }}</button>
          </form>
          <ol v-else class="space-y-1.5">
            <li v-for="m in context" :key="m.id" class="rounded-xl px-3 py-2 text-sm" :class="m.reported ? 'bg-danger/10 ring-1 ring-danger/40' : 'bg-surface-2 text-muted'">
              <p class="mb-0.5 text-[0.6875rem] font-semibold uppercase tracking-wide">{{ t(`ch.side.${m.side}`) }} · {{ when(m.createdAt) }}<template v-if="m.hidden"> · {{ t('adm.chat.isHidden') }}</template></p>
              <ChatMessageText :text="m.bodyText ?? ''" />
            </li>
          </ol>
        </div>

        <div v-if="detail.case.status !== 'RESOLVED' && detail.case.status !== 'CLOSED' && detail.case.status !== 'REJECTED'" class="space-y-3">
          <div><label class="label" for="chat-reason">{{ t('adm.case.reason') }}</label><UiSelect id="chat-reason" v-model="reasonCode" :options="reasonOpts" :aria-label="t('adm.case.reason')" /></div>
          <div class="grid grid-cols-2 gap-2">
            <button v-for="a in ACTIONS" :key="a" type="button" :class="a === 'HIDE_MESSAGE' || a === 'RESTRICT_SENDER' ? 'btn-danger' : 'btn-secondary'" :disabled="deciding !== null" @click="decide(a)">{{ t(`adm.case.action.${a}`) }}</button>
          </div>
          <p class="text-xs text-muted">{{ t('adm.chat.decisionNote') }}</p>
        </div>
      </template>
    </SidePanel>
  </AdminModuleSlot>
</template>
