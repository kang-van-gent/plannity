<script setup lang="ts">
import { Ban, RotateCcw } from '@lucide/vue'
import type { UserDetail } from '~/types/admin'

// Safe account summary + suspend / restore (reason, step-up, idempotent; the server signs them out).
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
const route = useRoute()
const admin = useAdmin()
const notify = useNotify()
const id = computed(() => String(route.params.id))
const q = useQuery(() => admin.call<UserDetail>(`users/${id.value}`), { watch: [id] })
const d = computed(() => q.data.value)
useSeoMeta({ title: () => d.value?.user.name || d.value?.user.username || t('adm.users.title') })
const panel = ref(false)
const reasonCode = ref('')
const reason = ref('')
const busy = ref(false)
const suspending = computed(() => !d.value?.user.blocked)
const REASONS = computed(() => (suspending.value ? ['ABUSE', 'FRAUD', 'SPAM', 'POLICY', 'OTHER'] : ['APPEAL', 'ERROR', 'OTHER']))
const reasonOptions = computed(() => [{ value: '', label: t('adm.case.reasonPick') }, ...REASONS.value.map((r) => ({ value: r, label: t(`adm.users.reasons.${r}`) }))])
function openPanel() { reasonCode.value = ''; reason.value = ''; panel.value = true }
async function submit() {
  busy.value = true
  try {
    await admin.call(`users/${id.value}/${suspending.value ? 'suspend' : 'restore'}`, { method: 'POST', command: true, body: { reasonCode: reasonCode.value, reason: reason.value.trim() } })
    notify.success(t('adm.users.done'))
    panel.value = false
    await q.refresh({ silent: true })
  } catch (e) { admin.explain(e) } finally { busy.value = false }
}
const when = (iso: string) => new Date(iso).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
</script>

<template>
  <div class="w-full">
    <NuxtLink v-anim="{ from: 'left' }" to="/admin/users" class="btn-ghost btn-sm mb-3">← {{ t('adm.users.back') }}</NuxtLink>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!d" :rows="4" />
    <div v-else class="grid w-full gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div class="grid min-w-0 gap-4">
        <section v-anim class="card flex w-full flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <UiAvatar :name="d.user.name || d.user.username" :url="d.user.avatarUrl" :size="64" />
          <div class="min-w-0 flex-1">
            <h1 class="font-display text-2xl font-bold">{{ d.user.name || d.user.username }} <span class="text-sm font-normal text-muted">#{{ d.user.id }}</span></h1>
            <p class="text-sm text-muted">{{ d.user.emailMasked }} · {{ t('adm.users.joined', { date: when(d.user.createdAt ?? '') }) }}</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <span class="chip" :class="d.user.blocked ? 'bg-danger/12 text-danger' : 'bg-success/12 text-success'">{{ d.user.blocked ? t('adm.users.suspended') : t('adm.users.active') }}</span>
              <span v-if="!d.user.confirmed" class="chip bg-sun/15 text-amber-700 dark:text-sun">{{ t('adm.users.unconfirmed') }}</span>
              <span v-if="d.staff" class="chip bg-brand-500/12 text-brand-600 dark:text-brand-300">{{ t('adm.users.staff') }} · {{ t(`adm.role.${d.staff.roleKey}`) }}</span>
            </div>
          </div>
        </section>
        <section class="grid w-full grid-cols-3 gap-3">
          <div v-for="(n, k) in d.counts" :key="k" v-anim class="card p-4 text-center"><p class="font-display text-2xl font-bold tabular-nums">{{ n }}</p><p class="text-xs text-muted">{{ t(`adm.users.counts.${k}`) }}</p></div>
        </section>
        <section v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.users.memberships') }}</h2>
          <p v-if="!d.memberships.length" class="mt-2 text-sm text-muted">{{ t('adm.users.noMemberships') }}</p>
          <ul v-else class="mt-3 grid gap-2">
            <li v-for="m in d.memberships" :key="m.brandId" v-anim="{ from: 'left' }" class="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
              <span class="font-semibold">{{ m.brandName }}<span v-if="m.archived" class="font-normal text-muted"> · {{ t('adm.brands.archived') }}</span></span>
              <span class="text-muted">{{ t(`roles.${m.role}`) }} · {{ t(`adm.verification.${m.verification}`) }}</span>
            </li>
          </ul>
        </section>
        <section v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.users.creator') }}</h2>
          <p v-if="!d.creatorProfile" class="mt-2 text-sm text-muted">{{ t('adm.users.noCreator') }}</p>
          <p v-else class="mt-2 text-sm"><span class="font-semibold">{{ d.creatorProfile.displayName }}</span> · {{ d.creatorProfile.status }} · {{ t(`adm.verification.${d.creatorProfile.identityStatus}`) }}</p>
        </section>
      </div>
      <aside class="grid content-start gap-4">
        <section v-anim v-if="admin.can('platform.users.suspend')" class="card w-full p-5">
          <button v-if="!d.user.blocked" type="button" class="btn-danger w-full" :disabled="!!d.staff || d.user.id === admin.me.value?.userId" @click="openPanel"><Ban class="size-4" />{{ t('adm.users.suspend') }}</button>
          <button v-else type="button" class="btn-primary w-full" @click="openPanel"><RotateCcw class="size-4" />{{ t('adm.users.restore') }}</button>
          <p v-if="d.staff && !d.user.blocked" class="mt-2 text-xs text-muted">{{ t('adm.errors.STAFF_ACCOUNT') }}</p>
        </section>
        <section v-anim class="card w-full p-5">
          <h2 class="font-display text-lg font-bold">{{ t('adm.users.history') }}</h2>
          <p v-if="!d.history.length" class="mt-2 text-sm text-muted">{{ t('adm.users.noHistory') }}</p>
          <ol v-else class="mt-3 grid gap-3">
            <li v-for="(h, i) in d.history" :key="i" v-anim="{ from: 'left' }" class="border-l-2 border-brand-300 pl-3 text-sm">
              <p class="font-semibold">{{ h.action }}<template v-if="h.reasonCode"> · {{ h.reasonCode }}</template></p>
              <p v-if="h.reason" class="text-muted">{{ h.reason }}</p>
              <p class="text-xs text-muted">{{ t('adm.shell.userId', { id: h.actorUserId }) }} · {{ when(h.occurredAt) }}</p>
            </li>
          </ol>
        </section>
      </aside>
    </div>

    <SidePanel :open="panel" size="sm" :title="suspending ? t('adm.users.suspend') : t('adm.users.restore')" :subtitle="suspending ? t('adm.users.suspendBody') : t('adm.users.restoreBody')" @close="panel = false">
      <div>
        <label class="label" for="u-reason">{{ t('adm.case.reason') }}</label>
        <UiSelect id="u-reason" v-model="reasonCode" :options="reasonOptions" :aria-label="t('adm.case.reason')" />
      </div>
      <div>
        <label class="label" for="u-reason-text">{{ t('adm.users.reasonText') }}</label>
        <textarea id="u-reason-text" v-model="reason" class="input" rows="3" maxlength="500" :placeholder="t('adm.users.reasonTextPh')" />
      </div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
        <button type="button" :class="suspending ? 'btn-danger' : 'btn-primary'" :disabled="busy || !reasonCode || reason.trim().length < 5" @click="submit">{{ suspending ? t('adm.users.suspend') : t('adm.users.restore') }}</button>
      </template>
    </SidePanel>
  </div>
</template>
