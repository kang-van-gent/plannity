<script setup lang="ts">
import { AlertTriangle, Check, CircleHelp, ExternalLink, X } from '@lucide/vue'
import type { ReviewAction, ReviewApplicant, ReviewScope } from '~/types/growth'

// One applicant in the Agency review portal (growth spec §6). Self-reported numbers are labelled;
// criteria are hints, never decisions; "no result yet" is never shown as a rejection.
const props = defineProps<{ a: ReviewApplicant; scopes: ReviewScope[]; busy?: boolean; selectable?: boolean; checked?: boolean }>()
const emit = defineEmits<{ act: [action: ReviewAction]; overlap: [value: boolean]; note: [value: string]; toggle: [] }>()
const { t, locale } = useLocale()
const can = (s: ReviewScope) => props.scopes.includes(s)
const note = ref(props.a.note ?? '')
watch(() => props.a.note, (v) => { note.value = v ?? '' })
const noteDirty = computed(() => note.value.trim() !== (props.a.note ?? '').trim())
const STATE_TONE: Record<string, string> = {
  submitted: 'bg-surface-2 text-muted', shortlisted: 'bg-sky/10 text-sky', selected: 'bg-success/10 text-success', rejected: 'bg-danger/10 text-danger',
  withdrawn: 'bg-surface-2 text-muted', result_unconfirmed: 'bg-warning/10 text-warning', offered: 'bg-brand-500/10 text-brand-600', hired: 'bg-success/10 text-success',
}
const CRIT = { pass: Check, fail: X, unknown: CircleHelp } as const
const critLabel = (c: { key: string; required?: number }) => {
  if (c.key.startsWith('platform:')) return t('cbg.review.criteria.platform', { platform: platformLabel(c.key.slice(9)) })
  if (c.key === 'minFollowers') return t('cbg.review.criteria.minFollowers', { n: (c.required ?? 0).toLocaleString() })
  if (c.key === 'region') return t('cbg.review.criteria.region')
  return c.key
}
const platformLabel = (p: string | null) => (p ? (CB_PLATFORM_META as Record<string, { label: string }>)[p]?.label ?? p : '—')
const decidable = computed(() => can('decide') && !['withdrawn', 'offered', 'hired'].includes(props.a.state))
</script>

<template>
  <article class="card card-pad space-y-3" :class="checked && 'ring-2 ring-brand-400'">
    <header class="flex items-start gap-3">
      <input v-if="selectable" type="checkbox" class="mt-1.5 size-4 accent-brand-500" :checked="checked" :aria-label="a.displayName" @change="emit('toggle')">
      <UiAvatar :name="a.displayName" :url="a.avatarUrl" :size="40" />
      <div class="min-w-0 flex-1">
        <p class="truncate font-semibold">{{ a.displayName }}</p>
        <p class="text-xs text-muted">{{ a.region ?? '—' }} · {{ formatDate(a.submittedAt, locale, { day: 'numeric', month: 'short' }) }}</p>
      </div>
      <span class="chip shrink-0 text-xs" :class="STATE_TONE[a.state]">{{ t(`cbg.state.${a.state}`) }}</span>
    </header>

    <p v-if="a.flags.includes('DUPLICATE_SOCIAL')" class="flex items-center gap-1.5 rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning"><AlertTriangle class="size-4 shrink-0" />{{ t('cbg.screen.duplicate') }}</p>

    <ul class="flex flex-wrap gap-2 text-sm">
      <li v-for="(s, i) in a.socials" :key="i" class="flex items-center gap-1.5 rounded-xl bg-surface-2 px-2.5 py-1.5">
        <CbPlatform v-if="s.platform" :platform="(s.platform as never)" />
        <a v-if="s.profileUrl" :href="s.profileUrl" target="_blank" rel="noopener noreferrer nofollow" class="inline-flex items-center gap-1 font-medium hover:underline">@{{ s.handle }}<ExternalLink class="size-3" /></a>
        <span v-else class="font-medium">@{{ s.handle }}</span>
        <span v-if="s.followers != null" class="text-xs text-muted">{{ s.followers.toLocaleString() }}<template v-if="!s.verified"> ({{ t('cbg.screen.selfReported') }})</template></span>
        <span class="chip text-[10px]" :class="s.verified ? 'bg-success/10 text-success' : 'bg-surface text-muted'">{{ s.verified ? t('cbg.apply.verified') : t('cbg.apply.unverified') }}</span>
      </li>
    </ul>

    <ul v-if="a.criteria.length" class="flex flex-wrap gap-1.5 text-xs">
      <li v-for="c in a.criteria" :key="c.key" class="chip gap-1" :class="c.state === 'pass' ? 'bg-success/10 text-success' : c.state === 'fail' ? 'bg-danger/10 text-danger' : 'bg-surface-2 text-muted'">
        <component :is="CRIT[c.state]" class="size-3.5" />{{ critLabel(c) }} · {{ t(`cbg.review.crit.${c.state}`) }}
      </li>
    </ul>

    <p v-if="a.pitch" class="whitespace-pre-line text-sm">{{ a.pitch }}</p>
    <dl v-if="a.answers.length" class="space-y-2 rounded-2xl bg-surface-2 p-3 text-sm">
      <div v-for="x in a.answers" :key="x.id"><dt class="text-xs font-semibold text-muted">{{ x.label }}</dt><dd class="whitespace-pre-line">{{ x.answer || t('cbg.screen.noAnswer') }}</dd></div>
    </dl>

    <label v-if="can('overlap')" class="flex items-start gap-2 text-sm">
      <input type="checkbox" class="mt-0.5 size-4 accent-brand-500" :checked="a.externalOverlap" :disabled="busy" @change="emit('overlap', !a.externalOverlap)">
      <span>{{ t('cbg.screen.overlap') }}<span class="block text-xs text-muted">{{ t('cbg.screen.overlapHint') }}</span></span>
    </label>
    <p v-else-if="a.externalOverlap" class="text-xs text-muted">{{ t('cbg.screen.overlap') }}</p>

    <div v-if="can('note')" class="space-y-1.5">
      <label class="label" :for="`note-${a.id}`">{{ t('cbg.screen.note') }}</label>
      <textarea :id="`note-${a.id}`" v-model="note" class="input min-h-16 text-sm" maxlength="2000" />
      <button v-if="noteDirty" type="button" class="btn-secondary btn-sm" :disabled="busy" @click="emit('note', note.trim())">{{ t('cbg.screen.saveNote') }}</button>
    </div>

    <div v-if="decidable" class="flex flex-wrap gap-2 border-t border-line pt-3">
      <button v-if="a.state === 'submitted'" type="button" class="btn-secondary btn-sm" :disabled="busy" @click="emit('act', 'shortlist')">{{ t('cbg.review.actions.shortlist') }}</button>
      <button v-if="a.state !== 'selected'" type="button" class="btn-primary btn-sm" :disabled="busy" @click="emit('act', 'select')">{{ t('cbg.review.actions.select') }}</button>
      <button v-if="a.state !== 'rejected'" type="button" class="btn-ghost btn-sm text-danger" :disabled="busy" @click="emit('act', 'reject')">{{ t('cbg.review.actions.reject') }}</button>
    </div>
  </article>
</template>
