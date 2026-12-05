<script setup lang="ts">
import { AlertTriangle, CheckCircle2, ChevronDown, CircleAlert, Copy, FileSpreadsheet, FileUp, Loader2, Upload } from '@lucide/vue'
import type { Brand, ContentImportResult } from '~/types'
import { IMPORT_COLUMNS, IMPORT_MAX_ROWS, mapSheet, templateCsv, templateXlsx, type MappedSheet } from '~/utils/content-import'
import { readSheetFile, SheetError } from '~/utils/sheet'

/**
 * Content plan import: template download and column guide → pick or drop a
 * CSV/Excel file → the server checks every row (preview table: what's ready,
 * what's wrong) → import the ready rows as draft posts. Nothing is posted.
 */
const props = defineProps<{ open: boolean; brands: Brand[]; brandId?: string | null }>()
const emit = defineEmits<{ close: []; imported: [n: number] }>()
const { t } = useLocale()
const api = useApi()
const notify = useNotify()

const step = ref<'pick' | 'preview'>('pick')
const brand = ref<string>('')
const fileName = ref('')
const sheet = ref<MappedSheet | null>(null)
const result = ref<ContentImportResult | null>(null)
const busy = ref<'' | 'read' | 'check' | 'import'>('')
const problem = ref('')
const onlyProblems = ref(false)
const guideOpen = ref(false)
const dragging = ref(0)
const input = ref<HTMLInputElement | null>(null)

watch(() => props.open, (o) => {
  if (!o) return
  step.value = 'pick'; sheet.value = null; result.value = null; problem.value = ''; fileName.value = ''; onlyProblems.value = false
  brand.value = props.brandId && props.brands.some((b) => b.id === props.brandId) ? props.brandId : props.brands[0]?.id ?? ''
}, { immediate: true })
const brandName = computed(() => props.brands.find((b) => b.id === brand.value)?.name ?? '')
const brandOptions = computed(() => props.brands.map((b) => ({ value: b.id, label: b.name })))

// ---- template + guide
const guideRows = computed(() => IMPORT_COLUMNS.map((c) => ({ ...c, text: t(`content.import.col.${c.key}`) })))
async function downloadXlsx() {
  const blob = await templateXlsx({
    title: t('content.import.guideSheet'),
    headers: [t('content.import.colName'), t('content.import.colRequired'), t('content.import.colAccepts')],
    rows: guideRows.value.map((c) => [c.header, c.required ? t('content.import.required') : t('content.import.optional'), c.text]),
  })
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: 'plannity-content-plan-template.xlsx' })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
const downloadCsv = () => downloadText('plannity-content-plan-template.csv', templateCsv())

// ---- read + check
async function pick(file: File | null | undefined) {
  if (input.value) input.value.value = ''
  if (!file || busy.value) return
  problem.value = ''
  fileName.value = file.name
  busy.value = 'read'
  try {
    const mapped = mapSheet(await readSheetFile(file))
    if (mapped.missing.length) { problem.value = t('content.import.missing', { cols: mapped.missing.join(', ') }); return }
    if (!mapped.rows.length) { problem.value = t('content.import.errors.empty'); return }
    sheet.value = mapped
    await check()
  } catch (e) {
    problem.value = e instanceof SheetError ? t(`content.import.errors.${e.code}`) : t('content.import.errors.unreadable')
  } finally {
    busy.value = ''
  }
}
async function check() {
  if (!sheet.value || !brand.value) return
  busy.value = 'check'
  try {
    result.value = await api.contents.importRows(brand.value, sheet.value.rows as Record<string, string>[], { dryRun: true })
    onlyProblems.value = false
    step.value = 'preview'
  } catch (e) {
    notify.fromError(e)
  } finally {
    busy.value = ''
  }
}
// The duplicate check depends on the brand: re-check when it changes on the preview.
watch(brand, () => { if (step.value === 'preview') void check() })

function onDrop(e: DragEvent) {
  dragging.value = 0
  void pick(e.dataTransfer?.files?.[0])
}

// ---- preview
const rows = computed(() => (result.value?.rows ?? []).map((r) => ({ ...r, sheetRow: sheet.value?.sheetRows[r.row - 1] ?? r.row + 1 })))
const visible = computed(() => (onlyProblems.value ? rows.value.filter((r) => !r.ok || r.warnings.length) : rows.value))
const dupCount = computed(() => rows.value.filter((r) => r.warnings.includes('duplicate')).length)
const HEADER: Record<string, string> = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, c.header]))
const problemText = (errors: Record<string, string>) => Object.entries(errors).map(([f, code]) => `${HEADER[f] ?? f}: ${t(`content.import.err.${code}`)}`)

async function runImport() {
  if (!sheet.value || !result.value?.valid) return
  busy.value = 'import'
  try {
    const r = await api.contents.importRows(brand.value, sheet.value.rows as Record<string, string>[], { dryRun: false })
    const n = r.created?.length ?? 0
    notify.success(t('content.import.done', { n }), t('content.import.doneBody', { brand: brandName.value }))
    emit('imported', n)
    emit('close')
  } catch (e) {
    notify.fromError(e)
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <SidePanel :open="open" size="lg" :guard="false" :title="t('content.import.title')" :subtitle="t('content.import.subtitle')" @close="emit('close')">
    <div class="space-y-5">
      <label class="block">
        <span class="label">{{ t('content.import.brand') }}</span>
        <UiSelect v-model="brand" :options="brandOptions" :aria-label="t('content.import.brand')" :disabled="!!busy" />
      </label>

      <!-- Step 1: template, guide, file -->
      <template v-if="step === 'pick'">
        <section class="rounded-2xl bg-surface-2 p-4">
          <p class="flex items-center gap-2 text-sm font-semibold"><FileSpreadsheet class="size-4 text-brand-500" />{{ t('content.import.template') }}</p>
          <p class="mt-1 text-xs text-muted">{{ t('content.import.templateHint') }}</p>
          <div class="mt-3 flex flex-wrap gap-2">
            <button type="button" class="btn-secondary btn-sm" data-test="template-xlsx" @click="downloadXlsx">{{ t('content.import.templateXlsx') }}</button>
            <button type="button" class="btn-ghost btn-sm" data-test="template-csv" @click="downloadCsv">{{ t('content.import.templateCsv') }}</button>
            <button type="button" class="btn-ghost btn-sm ml-auto" :aria-expanded="guideOpen" @click="guideOpen = !guideOpen">
              {{ t('content.import.columns') }}<ChevronDown class="size-3.5 transition-transform duration-200" :class="guideOpen && 'rotate-180'" />
            </button>
          </div>
          <div v-show="guideOpen" class="mt-3 overflow-x-auto rounded-xl border border-line bg-surface">
            <table class="w-full text-left text-xs">
              <thead class="bg-surface-2 text-muted"><tr><th class="px-3 py-2 font-semibold">{{ t('content.import.colName') }}</th><th class="px-3 py-2 font-semibold">{{ t('content.import.colRequired') }}</th><th class="px-3 py-2 font-semibold">{{ t('content.import.colAccepts') }}</th></tr></thead>
              <tbody class="divide-y divide-line">
                <tr v-for="c in guideRows" :key="c.key">
                  <td class="whitespace-nowrap px-3 py-2 font-mono font-semibold">{{ c.header }}</td>
                  <td class="px-3 py-2"><span v-if="c.required" class="chip bg-danger/10 text-danger">{{ t('content.import.required') }}</span><span v-else class="text-muted">{{ t('content.import.optional') }}</span></td>
                  <td class="px-3 py-2 text-muted">{{ c.text }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <div class="relative flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed p-8 text-center transition-colors duration-200"
          :class="dragging ? 'border-brand-400 bg-brand-500/5' : 'border-line'" data-test="import-drop"
          @dragenter.prevent="dragging++" @dragover.prevent @dragleave="dragging = Math.max(0, dragging - 1)" @drop.prevent="onDrop">
          <input ref="input" type="file" class="sr-only" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" data-test="import-file" @change="pick(($event.target as HTMLInputElement).files?.[0])">
          <span class="grid size-12 place-items-center rounded-2xl bg-brand-500/10 text-brand-500"><Loader2 v-if="busy" class="size-6 animate-spin" /><FileUp v-else class="size-6" /></span>
          <p class="font-semibold">{{ busy === 'read' ? t('content.import.reading') : busy === 'check' ? t('content.import.checking', { n: sheet?.rows.length ?? 0 }) : t('content.import.drop') }}</p>
          <p v-if="!busy" class="text-sm text-muted">{{ t('content.import.or') }} <button type="button" class="font-semibold text-brand-600 underline-offset-2 hover:underline dark:text-brand-300" @click="input?.click()">{{ t('content.import.choose') }}</button></p>
          <p class="text-xs text-muted">{{ t('content.import.fileHint', { n: IMPORT_MAX_ROWS }) }}</p>
          <p v-if="fileName && !busy" class="text-xs font-semibold">{{ fileName }}</p>
        </div>
        <p v-if="problem" class="flex items-start gap-2 rounded-2xl bg-danger/10 p-3 text-sm" role="alert" data-test="import-problem"><CircleAlert class="mt-0.5 size-4 shrink-0 text-danger" />{{ problem }}</p>
      </template>

      <!-- Step 2: what the server read -->
      <template v-else-if="result">
        <div class="flex flex-wrap items-center gap-2" data-test="import-summary">
          <span class="chip gap-1 bg-success/10 text-success"><CheckCircle2 class="size-3.5" />{{ t('content.import.summaryReady', { n: result.valid }) }}</span>
          <span v-if="result.invalid" class="chip gap-1 bg-danger/10 text-danger"><CircleAlert class="size-3.5" />{{ t('content.import.summaryProblems', { n: result.invalid }) }}</span>
          <span v-if="dupCount" class="chip gap-1 bg-warning/15 text-warning"><Copy class="size-3.5" />{{ t('content.import.summaryDup', { n: dupCount }) }}</span>
          <div v-if="result.invalid || dupCount" class="segmented ml-auto">
            <button type="button" :aria-pressed="!onlyProblems" @click="onlyProblems = false">{{ t('content.import.showAll') }}</button>
            <button type="button" :aria-pressed="onlyProblems" @click="onlyProblems = true">{{ t('content.import.showProblems') }}</button>
          </div>
        </div>
        <p class="text-xs text-muted"><FileSpreadsheet class="mr-1 inline size-3.5" />{{ fileName }}<template v-if="sheet?.ignored.length"> · {{ t('content.import.ignored', { cols: sheet.ignored.join(', ') }) }}</template></p>
        <p v-if="sheet?.truncated" class="flex items-start gap-2 rounded-2xl bg-warning/15 p-3 text-sm"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-warning" />{{ t('content.import.truncated', { n: IMPORT_MAX_ROWS }) }}</p>
        <p v-if="!result.valid" class="flex items-start gap-2 rounded-2xl bg-danger/10 p-3 text-sm"><CircleAlert class="mt-0.5 size-4 shrink-0 text-danger" />{{ t('content.import.noneValid') }}</p>

        <div class="max-h-[55vh] overflow-auto rounded-2xl border border-line" data-test="import-preview">
          <table class="w-full min-w-[40rem] text-left text-sm">
            <thead class="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
              <tr>
                <th class="px-3 py-2 font-semibold">{{ t('content.import.row') }}</th>
                <th class="px-3 py-2 font-semibold">{{ t('content.fields.title') }}</th>
                <th class="px-3 py-2 font-semibold">{{ t('content.fields.platforms') }}</th>
                <th class="px-3 py-2 font-semibold">{{ t('content.fields.format') }}</th>
                <th class="px-3 py-2 font-semibold">{{ t('content.fields.scheduledDate') }}</th>
                <th class="px-3 py-2 font-semibold">{{ t('content.fields.status') }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-line">
              <template v-for="r in visible" :key="r.row">
                <tr :class="!r.ok && 'bg-danger/[0.04]'" :data-ok="r.ok">
                  <td class="whitespace-nowrap px-3 py-2 align-top text-xs text-muted tabular-nums">
                    <CheckCircle2 v-if="r.ok" class="mr-1 inline size-4 text-success" :aria-label="t('content.import.ok')" /><CircleAlert v-else class="mr-1 inline size-4 text-danger" :aria-label="t('content.import.problem')" />{{ r.sheetRow }}
                  </td>
                  <td class="max-w-[16rem] px-3 py-2 align-top"><p class="line-clamp-2 font-semibold">{{ r.data.title || '—' }}</p></td>
                  <td class="px-3 py-2 align-top"><span class="flex flex-wrap gap-1"><UiPlatformBadge v-for="p in r.platforms" :key="p" :platform="p" size="xs" /></span></td>
                  <td class="whitespace-nowrap px-3 py-2 align-top text-xs">{{ r.data.format ? t(`formats.${r.data.format}`) : '—' }}</td>
                  <td class="whitespace-nowrap px-3 py-2 align-top text-xs tabular-nums">{{ r.data.scheduledDate ?? '—' }}<template v-if="r.data.scheduledTime"> {{ r.data.scheduledTime }}</template></td>
                  <td class="whitespace-nowrap px-3 py-2 align-top text-xs">{{ r.data.status ? t(`status.${r.data.status}`) : '—' }}</td>
                </tr>
                <tr v-if="!r.ok || r.warnings.length" :class="!r.ok && 'bg-danger/[0.04]'">
                  <td />
                  <td colspan="5" class="px-3 pb-2.5 pt-0 text-xs">
                    <p v-for="msg in problemText(r.errors)" :key="msg" class="text-danger">{{ msg }}</p>
                    <p v-if="r.warnings.includes('duplicate')" class="text-warning">{{ t('content.import.duplicate') }}</p>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </template>
    </div>

    <template #footer>
      <template v-if="step === 'preview'">
        <button type="button" class="btn-secondary" :disabled="!!busy" @click="step = 'pick'">{{ t('content.import.back') }}</button>
        <button type="button" class="btn-primary" :disabled="!!busy || !result?.valid" data-test="import-run" @click="runImport">
          <Loader2 v-if="busy === 'import'" class="size-4 animate-spin" /><Upload v-else class="size-4" />{{ busy === 'import' ? t('content.import.importing') : t('content.import.importN', { n: result?.valid ?? 0 }) }}
        </button>
      </template>
      <button v-else type="button" class="btn-secondary w-full" @click="emit('close')">{{ t('common.cancel') }}</button>
    </template>
  </SidePanel>
</template>
