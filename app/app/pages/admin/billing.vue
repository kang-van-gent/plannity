<script setup lang="ts">
import { BadgeCheck, CreditCard, Receipt } from '@lucide/vue'
import type { BillingException } from '~/types/admin'

// Orders the slip checker could not settle. Paying one goes through the canonical transfer claim
// (one transfer → one order), never by a click alone; delivery then runs through the usual paid hook.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t, locale } = useLocale()
useSeoMeta({ title: () => t('adm.billing.title') })
const admin = useAdmin()
const notify = useNotify()
const status = ref('awaiting_review')
const list = useAdminList<BillingException>('billing/exceptions', { status })
const options = computed(() => ['awaiting_review', 'verifying', 'paid', 'rejected'].map((s) => ({ value: s, label: t(`adm.billing.st.${s}`) })))
const date = (iso: string) => new Date(iso).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })

const target = ref<BillingException | null>(null)
const form = reactive({ senderBankId: '', transRef: '', transferAt: '', amount: '', reasonCode: 'BANK_STATEMENT', reason: '' })
const busy = ref(false)
function open(o: BillingException) {
  target.value = o
  Object.assign(form, { senderBankId: '', transRef: '', transferAt: '', amount: (o.amountSatang / 100).toFixed(2), reasonCode: 'BANK_STATEMENT', reason: '' })
}
const valid = computed(() => form.reason.trim().length >= 5 && (target.value?.hasBankFacts || (form.senderBankId.trim() && form.transRef.trim() && form.transferAt && Number(form.amount) > 0)))
async function reconcile() {
  if (!target.value) return
  busy.value = true
  try {
    await admin.call(`billing/exceptions/${target.value.id}/reconcile`, {
      method: 'POST', command: true,
      body: target.value.hasBankFacts
        ? { reasonCode: form.reasonCode, reason: form.reason.trim(), expectedStatus: target.value.status }
        : { reasonCode: form.reasonCode, reason: form.reason.trim(), expectedStatus: target.value.status, senderBankId: form.senderBankId.trim(), transRef: form.transRef.trim(), transferAt: new Date(form.transferAt).toISOString(), amountSatang: Math.round(Number(form.amount) * 100) },
    })
    notify.success(t('adm.billing.done'))
    target.value = null
    await list.load()
  } catch (e) { admin.explain(e) } finally { busy.value = false }
}
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('adm.billing.title')" :subtitle="t('adm.billing.subtitle')" />
    <UiFilterBar card :active-count="status !== 'awaiting_review' ? 1 : 0" @clear="status = 'awaiting_review'">
      <template #filters="{ mobile }">
        <UiFilterField :label="t('adm.billing.status')" :mobile="mobile"><UiSelect v-model="status" :size="mobile ? 'md' : 'pill'" :active="status !== 'awaiting_review'" :aria-label="t('adm.billing.status')" :options="options" /></UiFilterField>
      </template>
    </UiFilterBar>
    <UiErrorState v-if="list.error.value" :error="list.error.value" @retry="list.load()" />
    <UiSkeletonList v-else-if="!list.loaded.value" :rows="5" />
    <UiEmptyState v-else-if="!list.items.value.length" :icon="CreditCard" :title="t('adm.billing.empty')" />
    <ul v-else class="grid w-full gap-2">
      <li v-for="o in list.items.value" :key="o.id" v-anim class="card flex w-full flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div class="min-w-0 flex-1">
          <p class="font-mono text-sm font-bold">{{ o.reference }}</p>
          <p class="text-xs text-muted">{{ o.kind }}<template v-if="o.credits"> · {{ o.credits }}</template> · {{ date(o.createdAt) }}<template v-if="o.user"> · {{ o.user.name }}</template></p>
          <p class="mt-1 flex flex-wrap gap-2 text-xs">
            <span v-if="o.hasSlip" class="chip bg-slate-500/10 text-muted"><Receipt class="size-3" />{{ t('adm.billing.slip') }}</span>
            <span v-if="o.hasBankFacts" class="chip bg-sky/15 text-sky-700 dark:text-sky">{{ t('adm.billing.bankFacts') }}</span>
            <span v-if="o.resultCode" class="chip bg-sun/15 text-amber-700 dark:text-sun">{{ o.resultCode }}</span>
          </p>
        </div>
        <p class="font-display text-lg font-bold tabular-nums">{{ formatTHB(o.amountSatang, locale) }}</p>
        <button v-if="o.status === 'awaiting_review'" type="button" class="btn-primary" :disabled="o.user?.id === admin.me.value?.userId" @click="open(o)"><BadgeCheck class="size-4" />{{ t('adm.billing.reconcile') }}</button>
        <span v-else class="chip bg-slate-500/10 text-muted">{{ t(`adm.billing.st.${o.status}`) }}</span>
      </li>
    </ul>
    <div v-if="list.cursor.value" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="list.loading.value" @click="list.load(true)">{{ t('adm.shell.loadMore') }}</button></div>

    <SidePanel :open="!!target" size="sm" :title="t('adm.billing.reconcile')" :subtitle="target ? `${target.reference} · ${formatTHB(target.amountSatang, locale)}` : ''" @close="target = null">
      <p class="rounded-2xl bg-sun/15 p-3 text-sm">{{ t('adm.billing.reconcileBody') }}</p>
      <p v-if="target?.hasBankFacts" class="rounded-2xl bg-sky/15 p-3 text-sm">{{ t('adm.billing.useFacts') }}</p>
      <template v-else>
        <div><label class="label" for="b-bank">{{ t('adm.billing.senderBank') }}</label><input id="b-bank" v-model="form.senderBankId" class="input" inputmode="numeric" maxlength="10"><p class="mt-1 text-xs text-muted">{{ t('adm.billing.senderBankHint') }}</p></div>
        <div><label class="label" for="b-ref">{{ t('adm.billing.transRef') }}</label><input id="b-ref" v-model="form.transRef" class="input font-mono" maxlength="64"></div>
        <div><label class="label" for="b-at">{{ t('adm.billing.transferAt') }}</label><input id="b-at" v-model="form.transferAt" type="datetime-local" class="input"></div>
        <div><label class="label" for="b-amt">{{ t('adm.billing.transferAmount') }}</label><input id="b-amt" v-model="form.amount" class="input tabular-nums" inputmode="decimal"></div>
      </template>
      <div><label class="label" for="b-reason">{{ t('adm.users.reasonText') }}</label><textarea id="b-reason" v-model="form.reason" class="input" rows="2" maxlength="500" :placeholder="t('adm.users.reasonTextPh')" /></div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary" @click="close()">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary" :disabled="busy || !valid" @click="reconcile">{{ t('adm.billing.confirm') }}</button>
      </template>
    </SidePanel>
  </div>
</template>
