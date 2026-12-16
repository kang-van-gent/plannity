<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { ArrowRight, Check, ChevronDown, FilePlus2, LayoutTemplate, ListChecks, ShieldAlert } from '@lucide/vue'
import type { TemplateCard, TemplatePrefill, Taxonomy } from '~/types/discovery'

// Campaign templates (plannity-campboard-discovery-spec.md §4): pick a starting point or start
// from scratch. A template only suggests structure; money stays empty and examples are flagged.
const emit = defineEmits<{ pick: [TemplatePrefill]; scratch: [] }>()
const { t } = useLocale()
const d = useDiscovery()
const notify = useNotify()
const telemetry = useTelemetry()

const items = ref<TemplateCard[]>([])
const tax = ref<Taxonomy | null>(null)
const loading = ref(true)
const failed = ref<ApiError | null>(null)
const industry = ref('')
const season = ref('')
const open = ref<string | null>(null)
const busy = ref<string | null>(null)

async function load() {
  loading.value = true
  failed.value = null
  try {
    const [list, taxonomy] = await Promise.all([d.templates(), d.taxonomy()])
    items.value = list
    tax.value = taxonomy
    telemetry.track('campaign_template_viewed', { template_count: list.length })
  } catch (e) { failed.value = asApiError(e) } finally { loading.value = false }
}
onMounted(load)

const industryOpts = computed(() => [{ value: '', label: t('cbd.templates.anyIndustry') }, ...(tax.value?.industries ?? []).filter((x) => !x.parentSlug).map((x) => ({ value: x.slug, label: d.label(x) }))])
const seasonOpts = computed(() => [{ value: '', label: t('cbd.templates.noSeason') }, ...(tax.value?.seasons ?? []).map((x) => ({ value: x.slug, label: d.label(x) }))])
// Templates made for the chosen industry/season first; the rest stay available.
const sorted = computed(() => {
  const score = (x: TemplateCard) => (industry.value && x.industryKey === industry.value ? 2 : 0) + (season.value && x.seasonalTag === season.value ? 1 : 0)
  return [...items.value].sort((a, b) => score(b) - score(a))
})
const claimsIndustry = computed(() => !!tax.value?.industries.find((x) => x.slug === industry.value)?.claimsRequired)

async function use(x: TemplateCard) {
  busy.value = x.id
  try {
    const p = await d.prefill(x.id, { industry: industry.value || null, season: season.value || null })
    telemetry.track('campaign_template_selected', { template_key: x.slug, with_industry: !!industry.value, with_season: !!season.value })
    emit('pick', p)
  } catch (e) { notify.fromError(e) } finally { busy.value = null }
}
const kindLabel = (k: string) => t(`cbd.compensation.${k}`)
</script>

<template>
  <section class="space-y-4">
    <div v-anim class="card card-pad">
      <div class="flex flex-col gap-4 lg:flex-row lg:items-end">
        <div class="flex-1">
          <h2 class="flex items-center gap-2 font-display text-lg font-bold"><LayoutTemplate class="size-5 text-brand-500" />{{ t('cbd.templates.title') }}</h2>
          <p class="mt-1 text-sm text-muted">{{ t('cbd.templates.subtitle') }}</p>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 lg:w-[28rem]">
          <CbField :label="t('cbd.templates.industry')" for="tp-ind"><UiSelect id="tp-ind" v-model="industry" :options="industryOpts" /></CbField>
          <CbField :label="t('cbd.templates.season')" for="tp-season"><UiSelect id="tp-season" v-model="season" :options="seasonOpts" /></CbField>
        </div>
      </div>
      <p v-if="claimsIndustry" class="mt-3 flex items-start gap-2 rounded-2xl bg-sun/10 px-4 py-2.5 text-sm"><ShieldAlert class="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-sun" />{{ t('cbd.templates.claimsIndustry') }}</p>
    </div>

    <UiErrorState v-if="failed" :error="failed" @retry="load" />
    <div v-else-if="loading" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"><div v-for="i in 6" :key="i" class="skeleton h-40" /></div>
    <ul v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <li v-anim>
        <button type="button" class="card card-pad flex h-full w-full flex-col items-start gap-2 border-dashed text-left transition hover:border-brand-300" @click="emit('scratch')">
          <FilePlus2 class="size-6 text-brand-500" />
          <p class="font-semibold">{{ t('cbd.templates.scratch') }}</p>
          <p class="text-sm text-muted">{{ t('cbd.templates.scratchHint') }}</p>
        </button>
      </li>
      <li v-for="(x, i) in sorted" :key="x.id" v-anim="(i + 1) % 12">
        <article class="card card-pad flex h-full flex-col gap-2">
          <div class="flex flex-wrap items-center gap-1.5 text-xs">
            <span class="chip bg-surface-2">{{ t(`cb.type.${x.campaignType}`) }}</span>
            <span class="chip bg-surface-2">{{ kindLabel(x.preview.compensationKind) }}</span>
            <span v-if="x.industryKey && x.industryKey === industry" class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ t('cbd.templates.matchesIndustry') }}</span>
            <span v-if="x.seasonalTag" class="chip bg-sun/15">{{ d.termLabel('seasons', x.seasonalTag) }}</span>
          </div>
          <h3 class="font-display font-bold">{{ x.title }}</h3>
          <p class="text-sm text-muted">{{ x.description }}</p>
          <p class="text-xs text-muted">{{ t('cbd.templates.steps', { n: x.setupSteps }) }}</p>
          <button type="button" class="btn-ghost btn-sm -ml-2 self-start" :aria-expanded="open === x.id" @click="open = open === x.id ? null : x.id">
            <ChevronDown class="size-4 transition" :class="open === x.id && 'rotate-180'" />{{ t('cbd.templates.preview') }}
          </button>
          <div v-if="open === x.id" class="space-y-2 rounded-2xl bg-surface-2 p-3 text-sm">
            <p class="whitespace-pre-line">{{ x.preview.outline }}</p>
            <p class="font-semibold">{{ t('cbd.templates.deliverables') }}</p>
            <ul class="list-disc pl-5">
              <li v-for="dl in x.preview.deliverables" :key="dl.key">{{ dl.quantity }} × {{ t(`cb.format.${dl.format}`) }} · {{ dl.platform === 'ugc' ? t('cb.platformUgc') : CB_PLATFORM_META[dl.platform].label }}</li>
            </ul>
            <template v-if="x.preview.checklist.length">
              <p class="flex items-center gap-1.5 font-semibold"><ListChecks class="size-4" />{{ t('cbd.templates.checklist') }}</p>
              <ul class="space-y-1"><li v-for="c in x.preview.checklist" :key="c" class="flex gap-2"><Check class="mt-0.5 size-3.5 shrink-0 text-brand-500" />{{ c }}</li></ul>
            </template>
            <p class="text-xs text-muted">{{ t('cbd.templates.timeline', { close: x.preview.timeline.closeInDays, publish: x.preview.timeline.publishInDays }) }}</p>
            <p v-if="x.preview.claimsRequired" class="text-xs text-amber-700 dark:text-sun">{{ t('cbd.templates.claimsNote') }}</p>
          </div>
          <div class="mt-auto pt-2">
            <button type="button" class="btn-primary btn-sm w-full" :disabled="!!busy" @click="use(x)">{{ t('cbd.templates.use') }}<ArrowRight class="size-4" /></button>
          </div>
        </article>
      </li>
    </ul>
    <p v-if="!loading && !failed && !items.length" class="text-sm text-muted">{{ t('cbd.templates.none') }}</p>
    <p class="text-xs text-muted">{{ t('cbd.templates.disclaimer') }}</p>
  </section>
</template>
