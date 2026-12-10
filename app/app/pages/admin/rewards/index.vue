<script setup lang="ts">
import { Gift, Plus, ShieldQuestion, Sparkles, Ticket, Users } from '@lucide/vue'
import type { AdminEventSummary, ReferralCase, RewardTemplate } from '~/types/rewards'

// Rewards admin (02-rewards-events.md §4) inside the shared staff console: events built from
// predefined templates, and the referral review queue. Shown as "unavailable" until the
// rewards module is installed and switched on.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const admin = useAdmin()
const notify = useNotify()
const l10n = useL10n()
const route = useRoute()
const router = useRouter()
const available = computed(() => Boolean(admin.me.value?.modules.find((m) => m.key === 'rewards')?.available))

const view = computed<'events' | 'review'>(() => (route.query.view === 'review' ? 'review' : 'events'))
const events = useQuery(() => (available.value ? admin.call<AdminEventSummary[]>('rewards/events') : Promise.resolve([])), { watch: [available] })
const templates = useQuery(() => (available.value ? admin.call<RewardTemplate[]>('rewards/templates') : Promise.resolve([])), { watch: [available] })
const review = useQuery(() => (available.value ? admin.call<ReferralCase[]>('rewards/referrals/review') : Promise.resolve([])), { watch: [available] })

const day = (iso: string | null) => (iso ? formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const PHASE_STYLE: Record<string, string> = {
  DRAFT: 'bg-slate-500/10 text-muted', SCHEDULED: 'bg-sky/15 text-sky-700 dark:text-sky', ACTIVE: 'bg-success/12 text-success',
  PAUSED: 'bg-sun/15 text-amber-700 dark:text-sun', ENDED: 'bg-slate-500/10 text-muted', ARCHIVED: 'bg-slate-500/10 text-muted',
}
const KIND_ICON = { CREDIT: Gift, SUBSCRIPTION_TRIAL: Sparkles, COUPON: Ticket, REFERRAL: Users } as Record<string, typeof Gift>

// ---- create from a template
const creating = ref(false)
const picked = ref<RewardTemplate | null>(null)
const newKey = ref('')
function pick(tpl: RewardTemplate) {
  picked.value = tpl
  newKey.value = `${tpl.key}-${new Date().toISOString().slice(0, 7)}`
}
const keyOk = computed(() => /^[a-z0-9][a-z0-9-]{2,59}$/.test(newKey.value))
async function create() {
  if (!picked.value || creating.value || !keyOk.value) return
  creating.value = true
  try {
    const ev = await admin.call<{ id: string }>('rewards/events', { method: 'POST', body: { template: picked.value.key, key: newKey.value }, command: true })
    await navigateTo(`/admin/rewards/${ev.id}`)
  } catch (e) { admin.explain(e) } finally { creating.value = false }
}

// ---- referral review
const reasons = reactive<Record<string, string>>({})
const deciding = ref<string | null>(null)
async function decide(c: ReferralCase, decision: 'approve' | 'reject') {
  deciding.value = c.id
  try {
    await admin.call(`rewards/referrals/${c.id}/decision`, { method: 'POST', body: { decision, reason: reasons[c.id] || undefined }, command: true })
    notify.success(t(decision === 'approve' ? 'rw.admin.review.approved' : 'rw.admin.review.rejected'))
    review.refresh({ silent: true })
  } catch (e) { admin.explain(e) } finally { deciding.value = null }
}
</script>

<template>
  <AdminModuleSlot module-key="rewards">
    <p v-anim class="-mt-3 mb-6 text-sm text-muted">{{ t('rw.admin.subtitle') }}</p>
    <div v-anim role="tablist" class="mb-6 inline-flex gap-1 rounded-2xl bg-surface-2 p-1">
      <button type="button" role="tab" :aria-selected="view === 'events'" class="rounded-xl px-4 py-2 text-sm font-semibold transition" :class="view === 'events' ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="router.replace({ query: {} })">{{ t('rw.admin.eventsTab') }}</button>
      <button type="button" role="tab" :aria-selected="view === 'review'" class="rounded-xl px-4 py-2 text-sm font-semibold transition" :class="view === 'review' ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:bg-surface/60 hover:text-fg'" @click="router.replace({ query: { view: 'review' } })">{{ t('rw.admin.reviewTab', { n: review.data.value?.length ?? 0 }) }}</button>
    </div>

    <template v-if="view === 'events'">
      <!-- Templates -->
      <h2 v-anim class="mb-3 font-display text-lg font-bold">{{ t('rw.admin.newFrom') }}</h2>
      <div class="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button v-for="tpl in templates.data.value ?? []" :key="tpl.key" v-anim type="button" class="card card-pad pressable flex items-start gap-3 text-left hover:border-brand-300"
          :class="picked?.key === tpl.key && 'border-brand-500 ring-2 ring-brand-500/20'" :aria-pressed="picked?.key === tpl.key" @click="pick(tpl)">
          <span class="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand-500/12 text-brand-500"><component :is="KIND_ICON[tpl.kind === 'REFERRAL' ? 'REFERRAL' : tpl.config.reward.kind] ?? Gift" class="size-5" /></span>
          <span class="min-w-0">
            <span class="block font-semibold">{{ t(`rw.admin.templates.${tpl.key}`) }}</span>
            <span class="mt-0.5 line-clamp-2 block text-xs text-muted">{{ l10n(tpl.config.description) }}</span>
          </span>
          <Plus class="ml-auto size-4 shrink-0 text-muted" />
        </button>
      </div>
      <form v-if="picked" v-anim="{ from: 'down', scroll: false }" class="card card-pad -mt-5 mb-8 flex flex-col gap-2 sm:flex-row sm:items-end" @submit.prevent="create">
        <div class="flex-1">
          <label class="label" for="rw-key">{{ t('rw.admin.key') }}</label>
          <input id="rw-key" v-model.trim="newKey" class="input font-mono" maxlength="60" autocomplete="off" :class="newKey && !keyOk && 'input-error'">
          <p class="hint">{{ t('rw.admin.keyHint') }}</p>
        </div>
        <button type="submit" class="btn-primary sm:mb-6" :disabled="creating || !keyOk">{{ t('rw.admin.create') }} · {{ t(`rw.admin.templates.${picked.key}`) }}</button>
      </form>

      <UiErrorState v-if="events.error.value" :error="events.error.value" @retry="events.refresh()" />
      <UiSkeletonList v-else-if="!events.loaded.value" :rows="4" />
      <UiEmptyState v-else-if="!events.data.value?.length" :icon="Gift" :title="t('rw.admin.empty')" :message="t('rw.admin.emptyBody')" />
      <ul v-else class="grid gap-2">
        <li v-for="e in events.data.value" :key="e.id" v-anim>
          <NuxtLink :to="`/admin/rewards/${e.id}`" class="card flex w-full flex-col gap-2 p-4 transition hover:border-brand-300 sm:flex-row sm:items-center sm:gap-4">
            <span class="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-2 text-muted max-sm:hidden"><component :is="KIND_ICON[e.rewardKind ?? 'CREDIT'] ?? Gift" class="size-5" /></span>
            <div class="min-w-0 flex-1">
              <p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`rw.admin.kind.${e.kind}`) }} · {{ e.key }}<template v-if="e.currentVersion"> · {{ t('rw.admin.version', { n: e.currentVersion }) }}</template></p>
              <p class="truncate font-semibold">{{ l10n(e.title) || e.key }}</p>
              <p class="text-xs text-muted">{{ day(e.startAt) }} – {{ day(e.endAt) }}</p>
            </div>
            <div class="flex items-center gap-3 text-sm">
              <span v-if="e.budget" class="tabular-nums text-muted">{{ e.budget.quotaTotal ? t('rw.admin.of', { used: e.budget.granted, max: e.budget.quotaTotal }) : t('rw.admin.claims', { n: e.claims }) }}</span>
              <span class="chip" :class="PHASE_STYLE[e.phase]">{{ t(`rw.admin.phase.${e.phase}`) }}</span>
            </div>
          </NuxtLink>
        </li>
      </ul>
    </template>

    <template v-else>
      <UiErrorState v-if="review.error.value" :error="review.error.value" @retry="review.refresh()" />
      <UiSkeletonList v-else-if="!review.loaded.value" :rows="3" />
      <UiEmptyState v-else-if="!review.data.value?.length" :icon="ShieldQuestion" :title="t('rw.admin.review.empty')" />
      <ul v-else class="grid gap-3">
        <li v-for="c in review.data.value" :key="c.id" v-anim class="card card-pad grid gap-3">
          <div class="grid gap-3 sm:grid-cols-3">
            <div><p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t('rw.admin.review.inviter') }}</p><NuxtLink :to="`/admin/users/${c.inviter.id}`" class="font-semibold hover:underline">{{ c.inviter.name }}</NuxtLink></div>
            <div><p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t('rw.admin.review.invitee') }}</p><NuxtLink :to="`/admin/users/${c.invitee.id}`" class="font-semibold hover:underline">{{ c.invitee.name }}</NuxtLink><p class="text-xs text-muted">{{ day(c.invitee.createdAt) }}</p></div>
            <div><p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t('rw.admin.review.path') }}</p><p class="font-semibold">{{ c.path ? t(`rw.admin.review.paths.${c.path}`) : '—' }}</p></div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <span v-for="s in c.signals" :key="s" class="chip bg-sun/15 text-amber-700 dark:text-sun">{{ t(`rw.admin.review.signalNames.${s}`) }}</span>
          </div>
          <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input v-model="reasons[c.id]" class="input flex-1" maxlength="500" :placeholder="t('rw.admin.review.reason')" :aria-label="t('rw.admin.review.reason')">
            <button type="button" class="btn-secondary" :disabled="deciding !== null" @click="decide(c, 'reject')">{{ t('rw.admin.review.reject') }}</button>
            <button type="button" class="btn-primary" :disabled="deciding !== null" @click="decide(c, 'approve')">{{ t('rw.admin.review.approve') }}</button>
          </div>
        </li>
      </ul>
    </template>
  </AdminModuleSlot>
</template>
