<script setup lang="ts">
import { ShieldCheck, UserPlus } from '@lucide/vue'
import type { StaffRole, StaffRow } from '~/types/admin'

// Staff membership (super admins). Any change signs the person out of the console at once;
// the server keeps at least one active super admin and refuses changes to your own role.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.staff.title') })
const admin = useAdmin()
const notify = useNotify()
const q = useQuery(() => admin.call<StaffRow[]>('staff'))
const ROLES: StaffRole[] = ['SUPER_ADMIN', 'MODERATOR', 'SUPPORT', 'FINANCE_REVIEWER', 'GROWTH_MANAGER']
const roleOptions = computed(() => ROLES.map((r) => ({ value: r, label: t(`adm.role.${r}`) })))

type Op = { kind: 'grant' | 'role' | 'revoke' | 'resetMfa'; row?: StaffRow }
const op = ref<Op | null>(null)
const userId = ref('')
const roleKey = ref<StaffRole>('SUPPORT')
const reason = ref('')
const busy = ref(false)
function start(kind: Op['kind'], row?: StaffRow) {
  op.value = { kind, row }
  userId.value = row ? String(row.userId) : ''
  roleKey.value = row?.roleKey ?? 'SUPPORT'
  reason.value = ''
}
const title = computed(() => (op.value ? { grant: t('adm.staff.add'), role: t('adm.staff.changeRole'), revoke: t('adm.staff.revoke'), resetMfa: t('adm.staff.resetMfa') }[op.value.kind] : ''))
async function submit() {
  if (!op.value) return
  busy.value = true
  const body = op.value.kind === 'revoke' ? { revoke: true } : op.value.kind === 'resetMfa' ? { resetMfa: true } : { roleKey: roleKey.value }
  try {
    await admin.call(`staff/${userId.value.trim()}/roles`, { method: 'POST', command: true, body: { ...body, expectedVersion: op.value.row?.version, reasonCode: op.value.kind.toUpperCase(), reason: reason.value.trim() } })
    notify.success(t('adm.shell.saved'))
    op.value = null
    await q.refresh({ silent: true })
  } catch (e) { admin.explain(e) } finally { busy.value = false }
}
const isMe = (r: StaffRow) => r.userId === admin.me.value?.userId
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.staff.title')" :subtitle="t('adm.staff.subtitle')">
      <button type="button" class="btn-primary" @click="start('grant')"><UserPlus class="size-4" />{{ t('adm.staff.add') }}</button>
    </UiPageHeader>
    <p v-anim class="mb-4 rounded-2xl bg-surface-2 px-4 py-3 font-mono text-xs text-muted">{{ t('adm.staff.cliHint') }}</p>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!q.data.value" :rows="4" />
    <ul v-else class="grid w-full gap-2">
      <li v-for="s in q.data.value" :key="s.id" v-anim class="card flex w-full flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <UiAvatar :name="s.name" :url="s.avatarUrl" :size="40" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-semibold">{{ s.name }} <span class="text-xs font-normal text-muted">#{{ s.userId }}<template v-if="isMe(s)"> · {{ t('adm.staff.you') }}</template></span></p>
          <p class="truncate text-xs text-muted">{{ s.emailMasked }} · {{ s.provisionedBy }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="chip bg-brand-500/12 text-brand-600 dark:text-brand-300"><ShieldCheck class="size-3" />{{ t(`adm.role.${s.roleKey}`) }}</span>
          <span class="chip" :class="s.mfa ? 'bg-success/12 text-success' : 'bg-sun/15 text-amber-700 dark:text-sun'">{{ t('adm.staff.mfa') }} {{ s.mfa ? t('adm.staff.on') : t('adm.staff.off') }}</span>
          <span v-if="s.status === 'REVOKED'" class="chip bg-slate-500/10 text-muted">{{ t('adm.staff.revoked') }}</span>
        </div>
        <div v-if="!isMe(s)" class="flex flex-wrap gap-2">
          <button type="button" class="btn-secondary btn-sm" @click="start('role', s)">{{ s.status === 'REVOKED' ? t('adm.staff.add') : t('adm.staff.changeRole') }}</button>
          <template v-if="s.status === 'ACTIVE'">
            <button v-if="s.mfa" type="button" class="btn-ghost btn-sm" @click="start('resetMfa', s)">{{ t('adm.staff.resetMfa') }}</button>
            <button type="button" class="btn-ghost btn-sm text-danger" @click="start('revoke', s)">{{ t('adm.staff.revoke') }}</button>
          </template>
        </div>
      </li>
    </ul>

    <SidePanel :open="!!op" size="sm" :title="title" :subtitle="op?.kind === 'revoke' ? t('adm.staff.revokeBody') : op?.kind === 'resetMfa' ? t('adm.staff.resetBody') : undefined" @close="op = null">
      <div v-if="op?.kind === 'grant'"><label class="label" for="s-user">{{ t('adm.staff.userId') }}</label><input id="s-user" v-model="userId" class="input" inputmode="numeric"></div>
      <div v-if="op?.kind === 'grant' || op?.kind === 'role'"><label class="label" for="s-role">{{ t('adm.staff.role') }}</label><UiSelect id="s-role" v-model="roleKey" :options="roleOptions" :aria-label="t('adm.staff.role')" /></div>
      <div><label class="label" for="s-reason">{{ t('adm.users.reasonText') }}</label><textarea id="s-reason" v-model="reason" class="input" rows="2" maxlength="500" :placeholder="t('adm.users.reasonTextPh')" /></div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
        <button type="button" :class="op?.kind === 'revoke' ? 'btn-danger' : 'btn-primary'" :disabled="busy || reason.trim().length < 5 || !/^\d+$/.test(userId.trim())" @click="submit">{{ title }}</button>
      </template>
    </SidePanel>
  </div>
</template>
