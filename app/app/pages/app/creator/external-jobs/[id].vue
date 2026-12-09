<script setup lang="ts">
import { Archive, ArchiveRestore, Lock, Plus, Receipt, Save, Wallet } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import { EXPENSE_CATEGORIES, type ExpenseCategory, type ExternalJob, type ExternalJobInput } from '~/types/campboard'

// One private external job: edit, record money in and expenses (self-reported).
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const id = computed(() => String(route.params.id))
const api = useApi()
const notify = useNotify()
const q = useQuery(() => api.campboard.externalJob(id.value), { watch: [id] })
const j = computed(() => q.data.value)
useSeoMeta({ title: () => j.value?.title ?? t('cb.jobs.edit') })

const form = ref<ExternalJobInput | null>(null)
function fill(x: ExternalJob) {
  const { clientName, title, platform, source, grossSatang, withholdingSatang, giftValueSatang, startDate, dueDate, deliverables, postUrl, status, notes } = x
  form.value = { clientName, title, platform, source, grossSatang, withholdingSatang, giftValueSatang, startDate, dueDate, deliverables, postUrl, status, notes }
}
watch(j, (x) => { if (x) fill(x) }, { immediate: true })
const errors = ref<Record<string, string>>({})
const busy = ref(false)
async function call(fn: () => Promise<ExternalJob>, done: string, after?: () => void) {
  busy.value = true
  errors.value = {}
  try { const x = await fn(); q.data.value = x; fill(x); notify.success(done); after?.() } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e) } finally { busy.value = false }
}
const save = () => form.value && j.value && call(() => api.campboard.updateExternalJob(id.value, { ...form.value!, version: j.value!.version }), t('cb.jobs.saved'))
const archive = () => j.value && call(() => api.campboard.archiveExternalJob(id.value, !j.value!.archivedAt), j.value.archivedAt ? t('cb.jobs.saved') : t('cb.jobs.archived'))

const payAmount = ref<number | null>(null)
const payDate = ref<string | null>(todayISO())
const payNote = ref('')
const addPayment = () => call(() => api.campboard.addExternalPayment(id.value, { amountSatang: payAmount.value ?? 0, receivedAt: payDate.value ?? '', note: payNote.value }), t('cb.jobs.paymentAdded'), () => { payAmount.value = null; payNote.value = '' })
const expAmount = ref<number | null>(null)
const expDate = ref<string | null>(todayISO())
const expCat = ref<ExpenseCategory>('TRAVEL')
const expNote = ref('')
const catOpts = computed(() => EXPENSE_CATEGORIES.map((c) => ({ value: c, label: t(`cb.expenseCategory.${c}`) })))
const addExpense = () => call(() => api.campboard.addExpense(id.value, { amountSatang: expAmount.value ?? 0, incurredAt: expDate.value ?? '', category: expCat.value, note: expNote.value }), t('cb.jobs.expenseAdded'), () => { expAmount.value = null; expNote.value = '' })
const money = (v: number) => formatTHB(v, locale.value)
</script>

<template>
  <div class="w-full">
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!j || !form" :rows="3" />
    <template v-else>
      <UiPageHeader :title="j.title" :subtitle="`${j.clientName} · ${t(`cb.source.${j.source}`)}`">
        <button type="button" class="btn-secondary" :disabled="busy" @click="archive"><ArchiveRestore v-if="j.archivedAt" class="size-4" /><Archive v-else class="size-4" />{{ j.archivedAt ? t('cb.jobs.unarchive') : t('cb.jobs.archive') }}</button>
      </UiPageHeader>
      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <form v-anim class="card card-pad space-y-5" novalidate @submit.prevent="save">
          <p class="flex items-center gap-2 rounded-2xl bg-surface-2 px-4 py-2.5 text-sm text-muted"><Lock class="size-4" />{{ t('cb.jobs.selfReportedNote') }}</p>
          <CbExternalJobForm v-model="form" :errors="errors" />
          <div class="flex justify-end"><button class="btn-primary max-sm:w-full" :disabled="busy"><Save class="size-4" />{{ t('cb.jobs.save') }}</button></div>
        </form>
        <div class="space-y-4">
          <section v-anim class="card card-pad space-y-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Wallet class="size-5 text-success" />{{ t('cb.jobs.payments') }}</h2>
            <dl class="grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
              <div><dt class="text-xs text-muted">{{ t('cb.jobs.net') }}</dt><dd class="font-bold tabular-nums">{{ j.netDueSatang === null ? '—' : money(j.netDueSatang) }}</dd></div>
              <div><dt class="text-xs text-muted">{{ t('cb.jobs.received') }}</dt><dd class="font-bold tabular-nums text-success">{{ money(j.receivedSatang) }}</dd></div>
              <div><dt class="text-xs text-muted">{{ t('cb.jobs.outstanding') }}</dt><dd class="font-bold tabular-nums">{{ j.netDueSatang === null ? '—' : money(Math.max(0, j.netDueSatang - j.receivedSatang)) }}</dd></div>
            </dl>
            <ul v-if="j.payments.length" class="divide-y divide-line text-sm">
              <li v-for="p in j.payments" :key="p.id" class="flex justify-between py-2"><span>{{ formatDate(p.receivedAt, locale) }}<span v-if="p.note" class="text-muted"> · {{ p.note }}</span></span><b class="tabular-nums">{{ money(p.amountSatang) }}</b></li>
            </ul>
            <form class="grid gap-2 rounded-2xl border border-line p-3" novalidate @submit.prevent="addPayment">
              <div class="grid grid-cols-2 gap-2">
                <CbField :label="t('cb.common.amount')" for="xp-amt" :error="errors.amount"><CbMoneyInput id="xp-amt" v-model="payAmount" /></CbField>
                <CbField :label="t('cb.jobs.receivedAt')" for="xp-date" :error="errors.receivedAt"><UiDatePicker id="xp-date" v-model="payDate" :max="todayISO()" :clearable="false" /></CbField>
              </div>
              <input v-model="payNote" class="input" maxlength="300" :placeholder="t('cb.common.notes')" :aria-label="t('cb.common.notes')">
              <button class="btn-secondary btn-sm" :disabled="busy || !payAmount"><Plus class="size-4" />{{ t('cb.jobs.addPayment') }}</button>
            </form>
          </section>
          <section v-anim class="card card-pad space-y-3">
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Receipt class="size-5 text-pink" />{{ t('cb.jobs.expenses') }}</h2>
            <ul v-if="j.expenses.length" class="divide-y divide-line text-sm">
              <li v-for="x in j.expenses" :key="x.id" class="flex justify-between py-2"><span>{{ formatDate(x.incurredAt, locale) }} · {{ t(`cb.expenseCategory.${x.category}`) }}<span v-if="x.note" class="text-muted"> · {{ x.note }}</span></span><b class="tabular-nums">{{ money(x.amountSatang) }}</b></li>
            </ul>
            <form class="grid gap-2 rounded-2xl border border-line p-3" novalidate @submit.prevent="addExpense">
              <div class="grid grid-cols-2 gap-2">
                <CbField :label="t('cb.common.amount')" for="xe-amt"><CbMoneyInput id="xe-amt" v-model="expAmount" /></CbField>
                <CbField :label="t('cb.common.date')" for="xe-date"><UiDatePicker id="xe-date" v-model="expDate" :clearable="false" /></CbField>
              </div>
              <UiSelect v-model="expCat" :options="catOpts" :aria-label="t('cb.jobs.category')" />
              <input v-model="expNote" class="input" maxlength="300" :placeholder="t('cb.common.notes')" :aria-label="t('cb.common.notes')">
              <button class="btn-secondary btn-sm" :disabled="busy || !expAmount"><Plus class="size-4" />{{ t('cb.jobs.addExpense') }}</button>
            </form>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>
