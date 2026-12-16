<script setup lang="ts">
import { AlertTriangle, Zap } from '@lucide/vue'
import type { Application, CampaignBrief } from '~/types/campboard'
import type { ReviewAction } from '~/types/growth'

// Growth spec §5–6 on the brand's applicant card: quick-apply badge, duplicate-account flag, screening
// answers, the hiring party's selection, overlap and an internal note. Server only.
const props = defineProps<{ a: Application; brief: CampaignBrief; canReview: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useLocale()
const g = useGrowth()
const notify = useNotify()
const busy = ref(false)
const note = ref(props.a.reviewNote ?? '')
watch(() => props.a.reviewNote, (v) => { note.value = v ?? '' })
const noteDirty = computed(() => note.value.trim() !== (props.a.reviewNote ?? '').trim())
const answers = computed(() => (props.brief.questions ?? []).map((q) => ({ id: q.id, label: q.label, answer: props.a.answers?.[q.id] ?? '' })).filter((x) => x.answer))
const show = computed(() => props.a.quickApply || answers.value.length || props.a.outcome || props.a.externalOverlap || props.a.flags?.length || props.canReview)
const open = computed(() => ['APPLIED', 'SHORTLISTED'].includes(props.a.status))

async function save(input: { action?: ReviewAction; overlap?: boolean; note?: string }, done: string) {
  busy.value = true
  try { await g.brandReview(props.a.id, { ...input, expectedVersion: props.a.version }); notify.success(done); emit('changed') } catch (e) { notify.fromError(e); emit('changed') } finally { busy.value = false }
}
async function reopen() {
  if (await notify.confirm({ title: t('cbg.screen.reopenConfirm'), message: t('cbg.screen.reopenBody'), tone: 'warning', confirmLabel: t('cbg.screen.reopen') })) save({ action: 'reopen' }, t('cbg.review.saved'))
}
</script>

<template>
  <div v-if="show" class="space-y-2 rounded-2xl border border-dashed border-line px-3 py-2.5 text-sm">
    <div class="flex flex-wrap items-center gap-1.5">
      <span v-if="a.quickApply" class="chip bg-sun/15 py-0.5 text-[0.6875rem] text-amber-700 dark:text-sun" :title="t('cbg.screen.quickApplyHint')"><Zap class="size-3" />{{ t('cbg.screen.quickApply') }}</span>
      <span v-if="a.outcome === 'SELECTED'" class="chip bg-success/12 py-0.5 text-[0.6875rem] text-success">{{ t('cbg.screen.selected') }}</span>
      <span v-else-if="a.outcome === 'NOT_SELECTED'" class="chip bg-surface-2 py-0.5 text-[0.6875rem] text-muted">{{ t('cbg.screen.notSelected') }}</span>
    </div>
    <p v-if="a.quickApply && ['APPLIED', 'SHORTLISTED'].includes(a.status)" class="text-xs text-muted">{{ t('cbg.screen.quickApplyHint') }}</p>
    <p v-if="a.flags?.includes('DUPLICATE_SOCIAL')" class="flex items-center gap-1.5 text-xs text-warning"><AlertTriangle class="size-3.5 shrink-0" />{{ t('cbg.screen.duplicate') }}</p>
    <dl v-if="answers.length" class="space-y-1.5">
      <div v-for="x in answers" :key="x.id"><dt class="text-xs font-semibold text-muted">{{ x.label }}</dt><dd class="whitespace-pre-line">{{ x.answer }}</dd></div>
    </dl>
    <template v-if="canReview">
      <label class="flex items-start gap-2 text-xs">
        <input type="checkbox" class="mt-0.5 size-4 accent-brand-500" :checked="!!a.externalOverlap" :disabled="busy" @change="save({ overlap: !a.externalOverlap }, t('cbg.review.saved'))">
        <span>{{ t('cbg.screen.overlap') }}</span>
      </label>
      <div>
        <label class="sr-only" :for="`sn-${a.id}`">{{ t('cbg.screen.note') }}</label>
        <textarea :id="`sn-${a.id}`" v-model="note" class="input min-h-12 text-sm" maxlength="2000" :placeholder="t('cbg.screen.note')" />
        <button v-if="noteDirty" type="button" class="btn-secondary btn-sm mt-1" :disabled="busy" @click="save({ note: note.trim() }, t('cbg.screen.noteSaved'))">{{ t('cbg.screen.saveNote') }}</button>
      </div>
      <div class="flex flex-wrap gap-2">
        <button v-if="open && a.outcome !== 'SELECTED'" type="button" class="btn-secondary btn-sm" :disabled="busy" :title="t('cbg.screen.selectHint')" @click="save({ action: 'select' }, t('cbg.review.saved'))">{{ t('cbg.screen.select') }}</button>
        <button v-if="a.status === 'REJECTED' || a.outcome" type="button" class="btn-ghost btn-sm" :disabled="busy" @click="reopen">{{ t('cbg.screen.reopen') }}</button>
      </div>
    </template>
    <p v-else-if="a.externalOverlap" class="text-xs text-muted">{{ t('cbg.screen.overlap') }}</p>
  </div>
</template>
