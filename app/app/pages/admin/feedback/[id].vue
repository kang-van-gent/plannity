<script setup lang="ts">
import { Lock, Send } from '@lucide/vue'
import type { StaffTicket } from '~/types/admin'
import type { FeedbackPriority, FeedbackStatus } from '~/types/support'

// Ticket thread: public replies (the user sees them and is notified) and internal notes (never sent to the user).
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const route = useRoute()
const admin = useAdmin()
const notify = useNotify()
const id = computed(() => String(route.params.id))
const q = useQuery(() => admin.call<StaffTicket>(`feedback/${id.value}`), { watch: [id] })
const f = computed(() => q.data.value)
useSeoMeta({ title: () => f.value?.subject || t('adm.fb.title') })

const mode = ref<'USER_VISIBLE' | 'INTERNAL'>('USER_VISIBLE')
const body = ref('')
const waitForUser = ref(false)
const busy = ref(false)
async function send() {
  if (!body.value.trim()) return
  busy.value = true
  try {
    q.data.value = await admin.call<StaffTicket>(`feedback/${id.value}/replies`, { method: 'POST', body: { body: body.value, visibility: mode.value, waitForUser: mode.value === 'USER_VISIBLE' && waitForUser.value } })
    body.value = ''
    waitForUser.value = false
  } catch (e) { admin.explain(e) } finally { busy.value = false }
}
async function transition(patch: { status?: FeedbackStatus; priority?: FeedbackPriority; assignedStaffId?: string | null }) {
  if (!f.value) return
  busy.value = true
  try {
    q.data.value = await admin.call<StaffTicket>(`feedback/${id.value}/transition`, { method: 'POST', body: { ...patch, expectedVersion: f.value.version } })
    notify.success(t('adm.fb.updated'))
  } catch (e) { admin.explain(e); await q.refresh({ silent: true }) } finally { busy.value = false }
}
const statusOptions = computed(() => ['NEW', 'TRIAGED', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'].map((s) => ({ value: s as FeedbackStatus, label: t(`feedback.status.${s}`) })))
const priorityOptions = computed(() => ['LOW', 'NORMAL', 'HIGH', 'URGENT'].map((s) => ({ value: s as FeedbackPriority, label: t(`adm.priority.${s}`) })))
const statusModel = computed({ get: () => f.value?.status, set: (v) => { if (v && v !== f.value?.status) transition({ status: v }) } })
const priorityModel = computed({ get: () => f.value?.priority, set: (v) => { if (v && v !== f.value?.priority) transition({ priority: v }) } })
const myId = computed(() => String(admin.me.value?.userId ?? ''))
const when = (iso: string) => new Date(iso).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <div class="w-full">
    <NuxtLink v-anim="{ from: 'left' }" to="/admin/feedback" class="btn-ghost btn-sm mb-3">← {{ t('adm.fb.back') }}</NuxtLink>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!f" :rows="4" />
    <div v-else class="grid w-full gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div class="grid min-w-0 content-start gap-4">
        <section v-anim class="card w-full p-5">
          <p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`feedback.types.${f.type}`) }} · {{ when(f.createdAt) }}</p>
          <h1 class="mt-1 font-display text-2xl font-bold">{{ f.subject || t('feedback.noTitle') }}</h1>
          <p v-if="f.rating" class="mt-1 text-sun">{{ '★'.repeat(f.rating) }}<span class="text-line">{{ '★'.repeat(5 - f.rating) }}</span></p>
          <p class="mt-3 whitespace-pre-line text-sm">{{ f.description || f.comment }}</p>
          <dl class="mt-4 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[120px_minmax(0,1fr)]">
            <template v-if="f.route"><dt class="text-muted">{{ t('adm.fb.page') }}</dt><dd class="font-mono">{{ f.route }}</dd></template>
            <template v-if="f.contextRef"><dt class="text-muted">{{ t('adm.fb.context') }}</dt><dd class="font-mono">{{ Object.entries(f.contextRef).map(([k, v]) => `${k}: ${v}`).join(' · ') }}</dd></template>
          </dl>
        </section>

        <section v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.fb.thread') }}</h2>
          <p v-if="!f.replies?.length" class="mt-2 text-sm text-muted">{{ t('adm.fb.noReplies') }}</p>
          <ol v-else class="mt-3 grid gap-3">
            <li v-for="r in f.replies" :key="r.id" v-anim class="rounded-2xl p-3 text-sm" :class="r.visibility === 'INTERNAL' ? 'border border-dashed border-warning/60 bg-sun/10' : r.from === 'STAFF' ? 'bg-brand-500/10' : 'bg-surface-2'">
              <p class="flex items-center gap-2 text-xs font-semibold text-muted">
                <UiAvatar :name="r.author?.name ?? null" :url="r.author?.avatarUrl ?? null" :size="20" />
                {{ r.from === 'STAFF' ? (r.author?.id && String(r.author.id) === myId ? t('adm.fb.you') : r.author?.name ?? t('adm.fb.staff')) : (r.author?.name ?? t('adm.fb.user')) }} · {{ when(r.createdAt) }}
                <span v-if="r.visibility === 'INTERNAL'" class="chip bg-sun/20 text-amber-700 dark:text-sun"><Lock class="size-3" />{{ t('adm.fb.internal') }}</span>
              </p>
              <p class="mt-1 whitespace-pre-line">{{ r.body }}</p>
            </li>
          </ol>
          <form class="mt-4 grid gap-2" @submit.prevent="send">
            <div class="flex gap-2" role="tablist">
              <button type="button" role="tab" class="chip-toggle" :aria-pressed="mode === 'USER_VISIBLE'" @click="mode = 'USER_VISIBLE'">{{ t('adm.fb.toUser') }}</button>
              <button type="button" role="tab" class="chip-toggle" :aria-pressed="mode === 'INTERNAL'" @click="mode = 'INTERNAL'"><Lock class="size-3.5" />{{ t('adm.fb.note') }}</button>
            </div>
            <textarea v-model="body" class="input" rows="4" maxlength="4000" :placeholder="mode === 'INTERNAL' ? t('adm.fb.notePh') : t('adm.fb.replyPh')" :aria-label="mode === 'INTERNAL' ? t('adm.fb.note') : t('adm.fb.toUser')"
              :class="mode === 'INTERNAL' ? 'border-warning/60 bg-sun/5' : ''" />
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label v-if="mode === 'USER_VISIBLE'" class="flex items-center gap-2 text-sm"><input v-model="waitForUser" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.fb.waitForUser') }}</label>
              <span v-else />
              <button type="submit" class="btn-primary" :disabled="busy || !body.trim()"><Send class="size-4" />{{ t('adm.fb.send') }}</button>
            </div>
          </form>
        </section>
      </div>

      <aside class="grid content-start gap-4">
        <section v-anim class="card grid w-full gap-3 p-5">
          <div v-if="f.user" class="flex items-center gap-3">
            <UiAvatar :name="f.user.name || f.user.username" :url="f.user.avatarUrl" :size="40" />
            <div class="min-w-0">
              <p class="text-xs text-muted">{{ t('adm.fb.from') }}</p>
              <NuxtLink v-if="admin.can('platform.users.read')" :to="`/admin/users/${f.user.id}`" class="font-semibold hover:underline">{{ f.user.name || f.user.username }}</NuxtLink>
              <p v-else class="font-semibold">{{ f.user.name || f.user.username }}</p>
            </div>
          </div>
          <div><label class="label" for="fb-status">{{ t('adm.fb.status') }}</label><UiSelect id="fb-status" v-model="statusModel" :options="statusOptions" :disabled="busy" :aria-label="t('adm.fb.status')" /></div>
          <div><label class="label" for="fb-priority">{{ t('adm.fb.priority') }}</label><UiSelect id="fb-priority" v-model="priorityModel" :options="priorityOptions" :disabled="busy" :aria-label="t('adm.fb.priority')" /></div>
          <button v-if="f.assignedStaffId !== myId" type="button" class="btn-secondary" :disabled="busy" @click="transition({ assignedStaffId: myId })">{{ t('adm.fb.assignMe') }}</button>
          <button v-else type="button" class="btn-ghost btn-sm" :disabled="busy" @click="transition({ assignedStaffId: null })">{{ t('adm.fb.unassign') }}</button>
          <p v-if="f.assignedStaffId && f.assignedStaffId !== myId" class="text-xs text-muted">{{ t('adm.case.assignedOther', { id: f.assignedStaffId }) }}</p>
        </section>
      </aside>
    </div>
  </div>
</template>
