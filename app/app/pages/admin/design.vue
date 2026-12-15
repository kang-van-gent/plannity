<script setup lang="ts">
import { Bell, CalendarDays, Check, Copy, Heart, Palette as PaletteIcon, Plus, RotateCcw, Search, Settings, Trash2, TriangleAlert, Upload, Users } from '@lucide/vue'
import type { AdminDesignTheme } from '~/types/admin'
import { ApiError, isApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'
import { CONTENT_STATUSES, PLATFORMS, type JobStatus } from '~/types'
import { brandScale, contrast, DEFAULT_PALETTE, fullPalette, isHex, PALETTE_KEYS, paletteVars, SCALE_STEPS, type Palette, type PaletteKey } from '~/utils/palette'

// Design system (super admin): every shared component in one place to check the look, and the brand
// palette editor. The draft palette previews on this page only; Publish applies it to the whole site
// and app (reason required, audited). Toasts, dialogs and side panels open outside the preview area,
// so they show the published palette.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.design.title') })
const admin = useAdmin()
const notify = useNotify()
const published = useState<Palette | null>('brand-palette')

// ---- palette -------------------------------------------------------------------
const data = ref<AdminDesignTheme | null>(null)
const error = ref<ApiError | null>(null)
const draft = reactive<Palette>({ ...DEFAULT_PALETTE })
const hexInput = reactive<Record<PaletteKey, string>>({ ...DEFAULT_PALETTE })
async function load() {
  error.value = null
  try {
    data.value = await admin.call<AdminDesignTheme>('design/theme')
    setDraft(fullPalette(data.value.colors))
  } catch (e) { error.value = isApiError(e) ? e : toApiError(e) }
}
onMounted(load)
function setDraft(p: Palette) { Object.assign(draft, p); Object.assign(hexInput, p) }

const savedPalette = computed(() => fullPalette(data.value?.colors))
const dirty = computed(() => PALETTE_KEYS.some((k) => draft[k] !== savedPalette.value[k]))
const isCustom = computed(() => PALETTE_KEYS.some((k) => draft[k] !== DEFAULT_PALETTE[k]))
// --shadow-pop mixes the brand colour where it's declared (:root), so the preview area sets its own.
const previewVars = computed(() => ({ ...paletteVars(draft), '--shadow-pop': `0 18px 40px -16px color-mix(in srgb, ${draft.brand} 45%, transparent)` }))
const scale = computed(() => brandScale(draft.brand))

function pick(k: PaletteKey, v: string) { const h = v.toUpperCase(); draft[k] = h; hexInput[k] = h }
function typed(k: PaletteKey) {
  let v = hexInput[k].trim()
  if (!v.startsWith('#')) v = `#${v}`
  if (/^#[0-9a-fA-F]{3}$/.test(v)) v = `#${[...v.slice(1)].map((c) => c + c).join('')}`
  if (isHex(v)) pick(k, v)
}
const hexInvalid = (k: PaletteKey) => { const v = hexInput[k].trim(); return !!v && !isHex(v.startsWith('#') ? v : `#${v}`) && !/^#?[0-9a-fA-F]{3}$/.test(v) }

/** Readability checks for the colours text sits on. */
const checks = computed(() => [
  { key: 'onBrand', ratio: contrast('#FFFFFF', draft.brand), min: 4.5 },
  { key: 'brandOnLight', ratio: contrast(scale.value[600]!, '#FFFFFF'), min: 4.5 },
  { key: 'brandOnSoft', ratio: contrast(scale.value[700]!, scale.value[50]!), min: 4.5 },
  { key: 'onDanger', ratio: contrast('#FFFFFF', draft.danger), min: 3 },
  { key: 'inkOnLight', ratio: contrast(draft.ink, '#FFFFFF'), min: 7 },
])

const REASONS = ['REBRAND', 'CAMPAIGN', 'ACCESSIBILITY', 'CORRECTION', 'OTHER'] as const
const reasonOptions = computed(() => [{ value: '', label: t('adm.case.reasonPick') }, ...REASONS.map((r) => ({ value: r, label: t(`adm.design.reasons.${r}`) }))])
const reasonCode = ref('')
const reason = ref('')
const busy = ref(false)
const canSave = computed(() => !!data.value && !!reasonCode.value && reason.value.trim().length >= 5 && !busy.value)

async function save(reset = false) {
  if (!data.value) return
  if (reset && !(await notify.confirm({ title: t('adm.design.resetConfirm'), message: t('adm.design.resetHint'), tone: 'warning', confirmLabel: t('adm.design.resetAll') }))) return
  busy.value = true
  try {
    const colors = Object.fromEntries(PALETTE_KEYS.map((k) => [k, draft[k] === DEFAULT_PALETTE[k] ? null : draft[k]]))
    data.value = await admin.call<AdminDesignTheme>('design/theme', { method: 'POST', command: true, body: { colors, reset, reasonCode: reasonCode.value, reason: reason.value.trim(), expectedVersion: data.value.version } })
    setDraft(fullPalette(data.value.colors))
    published.value = PALETTE_KEYS.some((k) => data.value!.colors[k]) ? fullPalette(data.value.colors) : null
    reasonCode.value = ''
    reason.value = ''
    notify.success(t(reset ? 'adm.design.resetDone' : 'adm.design.published'), t('adm.design.publishedHint'))
  } catch (e) {
    if (isApiError(e) && e.code === 'STALE') await load()
    admin.explain(e)
  } finally { busy.value = false }
}

// ---- gallery state ----------------------------------------------------------------
const SECTIONS = ['palette', 'type', 'buttons', 'forms', 'badges', 'cards', 'feedback', 'decor'] as const
const text = ref('')
const textBad = ref('no')
const selectVal = ref<string>('week')
const selectOpts = computed(() => (['day', 'week', 'month'] as const).map((v) => ({ value: v, label: t(`adm.design.g.opt.${v}`) })))
const date = ref<string | null>(null)
const time = ref<string | null>(null)
const combo = ref('')
const toggled = ref(true)
const checked = ref(true)
const radio = ref('a')
const seg = ref<'a' | 'b' | 'c'>('a')
const chips = reactive({ one: true, two: false, three: false })
const JOBS: JobStatus[] = ['queued', 'running', 'completed', 'partial', 'failed', 'cancelled']
const NOTICES = ['success', 'warning', 'error', 'cancel', 'info'] as const
const sampleError = new ApiError(503, 'NETWORK', t('adm.design.g.sampleError'))
const panel = ref<'sm' | 'md' | 'lg' | null>(null)
const loading = ref(false)
function fakeLoad() { loading.value = true; setTimeout(() => { loading.value = false }, 1500) }
const iconReplay = ref(0)
function toast(type: (typeof NOTICES)[number]) { notify.push(type, t(`adm.design.g.toast.${type}`), t('adm.design.g.toastBody')) }
async function ask(tone: 'primary' | 'danger' | 'warning') {
  const ok = await notify.confirm({ title: t('adm.design.g.confirmTitle'), message: t('adm.design.g.confirmBody'), tone, details: [{ label: t('adm.design.g.detail'), value: '฿349', emphasis: true }] })
  if (ok) notify.success(t('adm.design.g.confirmed'))
}
const copy = async (v: string) => { await navigator.clipboard?.writeText(v).catch(() => {}); notify.info(t('adm.design.copied'), v, { timeout: 1800 }) }
</script>

<template>
  <div class="w-full space-y-6">
    <UiPageHeader :title="t('adm.design.title')" :subtitle="t('adm.design.subtitle')" />

    <nav class="sticky top-0 z-10 -mx-1 flex gap-1 overflow-x-auto bg-bg/90 px-1 py-2 backdrop-blur" :aria-label="t('adm.design.title')">
      <a v-for="s in SECTIONS" :key="s" :href="`#ds-${s}`" class="chip-toggle shrink-0">{{ t(`adm.design.sec.${s}`) }}</a>
    </nav>

    <!-- Everything below previews the draft palette. -->
    <div class="space-y-6" :style="previewVars">
      <!-- Palette editor -->
      <section id="ds-palette" class="card card-pad scroll-mt-16">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="section-title flex items-center gap-2"><PaletteIcon class="size-5 text-brand-500" />{{ t('adm.design.sec.palette') }}</h2>
            <p class="hint mt-1 max-w-2xl">{{ t('adm.design.paletteHint') }}</p>
          </div>
          <span v-if="dirty" class="chip bg-sun/15 text-amber-700 dark:text-sun">{{ t('adm.design.unsaved') }}</span>
          <span v-else-if="data" class="chip bg-surface-2 text-muted">{{ isCustom ? t('adm.design.customLive', { v: data.version }) : t('adm.design.builtIn') }}</span>
        </div>

        <UiErrorState v-if="error" class="mt-4" :error="error" compact @retry="load" />
        <UiSkeletonList v-else-if="!data" class="mt-4" :rows="3" />
        <template v-else>
          <div class="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <div v-for="k in PALETTE_KEYS" :key="k" class="flex items-center gap-3 rounded-2xl border border-line p-3">
              <label class="relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-xl ring-1 ring-line" :style="{ background: draft[k] }">
                <input type="color" class="absolute inset-0 size-full cursor-pointer opacity-0" :value="draft[k]" :aria-label="t(`adm.design.c.${k}`)" @input="pick(k, ($event.target as HTMLInputElement).value)">
              </label>
              <div class="min-w-0 flex-1">
                <p class="text-sm font-semibold">{{ t(`adm.design.c.${k}`) }}</p>
                <input v-model="hexInput[k]" class="input mt-1 h-8 px-2 py-1 font-mono text-xs uppercase" :class="hexInvalid(k) && 'input-error'" maxlength="7" spellcheck="false" :aria-label="`${t(`adm.design.c.${k}`)} hex`" @input="typed(k)" @blur="hexInput[k] = draft[k]">
              </div>
              <button v-if="draft[k] !== DEFAULT_PALETTE[k]" v-tip="t('adm.design.useBuiltIn')" type="button" class="btn-icon" :aria-label="t('adm.design.useBuiltIn')" @click="pick(k, DEFAULT_PALETTE[k])"><RotateCcw class="size-4" /></button>
            </div>
          </div>

          <h3 class="mt-6 text-sm font-semibold">{{ t('adm.design.scale') }}</h3>
          <div class="mt-2 grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            <button v-for="s in SCALE_STEPS" :key="s" type="button" class="group rounded-xl p-2 text-left text-[11px] font-semibold transition hover:-translate-y-0.5" :class="s >= 500 ? 'text-white' : 'text-ink'" :style="{ background: scale[s] }" @click="copy(scale[s]!)">
              <span class="block">{{ s }}</span><span class="block font-mono opacity-80">{{ scale[s] }}</span>
            </button>
          </div>

          <h3 class="mt-6 text-sm font-semibold">{{ t('adm.design.contrast') }}</h3>
          <ul class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <li v-for="c in checks" :key="c.key" class="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
              <span>{{ t(`adm.design.check.${c.key}`) }}</span>
              <span class="chip shrink-0" :class="c.ratio >= c.min ? 'bg-success/12 text-success' : 'bg-danger/10 text-danger'">
                <Check v-if="c.ratio >= c.min" class="size-3.5" /><TriangleAlert v-else class="size-3.5" />{{ c.ratio.toFixed(2) }}:1
              </span>
            </li>
          </ul>

          <div class="mt-6 grid gap-3 border-t border-line pt-5 sm:grid-cols-[200px_1fr]">
            <div><label class="label" for="ds-rc">{{ t('adm.pricing.form.reasonCode') }}</label><UiSelect id="ds-rc" v-model="reasonCode" :options="reasonOptions" /></div>
            <div><label class="label" for="ds-r">{{ t('adm.pricing.form.reason') }}</label><input id="ds-r" v-model="reason" class="input" maxlength="500" :placeholder="t('adm.pricing.form.reasonPh')"></div>
          </div>
          <div class="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" class="btn-primary" :disabled="!canSave || !dirty" @click="save(false)"><Upload class="size-4" />{{ t('adm.design.publish') }}</button>
            <button type="button" class="btn-secondary" :disabled="!dirty || busy" @click="setDraft(savedPalette)">{{ t('adm.design.discard') }}</button>
            <button type="button" class="btn-ghost ml-auto text-danger" :disabled="!canSave || !PALETTE_KEYS.some((k) => data!.colors[k])" @click="save(true)"><RotateCcw class="size-4" />{{ t('adm.design.resetAll') }}</button>
          </div>
        </template>
      </section>

      <!-- Typography -->
      <section id="ds-type" class="card card-pad scroll-mt-16 space-y-3">
        <h2 class="section-title">{{ t('adm.design.sec.type') }}</h2>
        <p class="font-display text-4xl font-bold">{{ t('adm.design.g.h1') }}</p>
        <p class="font-display text-2xl font-bold">{{ t('adm.design.g.h2') }}</p>
        <p class="font-display text-lg font-semibold">{{ t('adm.design.g.h3') }}</p>
        <p class="font-display text-4xl font-bold"><span class="text-gradient">{{ t('adm.design.g.gradient') }}</span></p>
        <p class="max-w-prose">{{ t('adm.design.g.body') }}</p>
        <p class="text-sm text-muted">{{ t('adm.design.g.muted') }}</p>
        <p class="flex flex-wrap items-center gap-3 text-sm">
          <span class="section-label">{{ t('adm.design.g.sectionLabel') }}</span>
          <a href="#ds-type" class="font-semibold text-brand-600 underline-offset-4 hover:underline dark:text-brand-300">{{ t('adm.design.g.link') }}</a>
          <span><kbd class="kbd">Ctrl</kbd> + <kbd class="kbd">K</kbd></span>
        </p>
      </section>

      <!-- Buttons -->
      <section id="ds-buttons" class="card card-pad scroll-mt-16 space-y-4">
        <h2 class="section-title">{{ t('adm.design.sec.buttons') }}</h2>
        <div v-for="size in ['btn-sm', '', 'btn-lg']" :key="size" class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn-primary" :class="size"><Plus class="size-4" />{{ t('adm.design.g.primary') }}</button>
          <button type="button" class="btn-secondary" :class="size">{{ t('adm.design.g.secondary') }}</button>
          <button type="button" class="btn-ghost" :class="size">{{ t('adm.design.g.ghost') }}</button>
          <button type="button" class="btn-danger" :class="size"><Trash2 class="size-4" />{{ t('adm.design.g.danger') }}</button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" class="btn-primary" disabled>{{ t('adm.design.g.disabled') }}</button>
          <button type="button" class="btn-secondary" disabled>{{ t('adm.design.g.disabled') }}</button>
          <button type="button" class="btn-primary" :disabled="loading" @click="fakeLoad">
            <span v-if="loading" class="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />{{ loading ? t('adm.design.g.loading') : t('adm.design.g.clickLoad') }}
          </button>
          <button v-tip="t('adm.design.g.tooltip')" type="button" class="btn-icon" :aria-label="t('adm.design.g.tooltip')"><Settings class="size-4" /></button>
          <button v-tip="t('adm.design.g.tooltip')" type="button" class="btn-icon" :aria-label="t('adm.design.g.tooltip')"><Bell class="size-4" /></button>
          <button v-tip="t('adm.design.g.tooltip')" type="button" class="btn-icon" :aria-label="t('adm.design.g.tooltip')"><Copy class="size-4" /></button>
        </div>
      </section>

      <!-- Forms -->
      <section id="ds-forms" class="card card-pad scroll-mt-16">
        <h2 class="section-title">{{ t('adm.design.sec.forms') }}</h2>
        <div class="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label class="label" for="g-in">{{ t('adm.design.g.input') }}</label>
            <input id="g-in" v-model="text" class="input" :placeholder="t('adm.design.g.placeholder')">
            <p class="hint mt-1">{{ t('adm.design.g.hint') }}</p>
          </div>
          <div>
            <label class="label" for="g-bad">{{ t('adm.design.g.invalid') }}</label>
            <input id="g-bad" v-model="textBad" class="input input-error" aria-invalid="true">
            <p class="field-error">{{ t('adm.design.g.fieldError') }}</p>
          </div>
          <div class="relative">
            <label class="label" for="g-search">{{ t('adm.design.g.search') }}</label>
            <Search class="pointer-events-none absolute bottom-3 left-3 size-4 text-muted" />
            <input id="g-search" class="input pl-9" :placeholder="t('adm.design.g.search')">
          </div>
          <div><label class="label" for="g-dis">{{ t('adm.design.g.disabled') }}</label><input id="g-dis" class="input" disabled :value="t('adm.design.g.readOnly')"></div>
          <div><label class="label" for="g-sel">{{ t('adm.design.g.select') }}</label><UiSelect id="g-sel" v-model="selectVal" :options="selectOpts" /></div>
          <div><label class="label" for="g-combo">{{ t('adm.design.g.combobox') }}</label><UiCombobox id="g-combo" v-model="combo" :suggestions="['Plannity', 'Planner', 'Planning board']" :placeholder="t('adm.design.g.placeholder')" /></div>
          <div><label class="label" for="g-date">{{ t('adm.design.g.date') }}</label><UiDatePicker id="g-date" v-model="date" /></div>
          <div><label class="label" for="g-time">{{ t('adm.design.g.time') }}</label><UiTimePicker id="g-time" v-model="time" /></div>
          <div class="md:col-span-2"><label class="label" for="g-ta">{{ t('adm.design.g.textarea') }}</label><textarea id="g-ta" class="input min-h-24" :placeholder="t('adm.design.g.placeholder')" /></div>
        </div>
        <div class="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <label class="flex items-center gap-2"><input v-model="toggled" type="checkbox" class="switch">{{ t('adm.design.g.switch') }}</label>
          <label class="flex items-center gap-2"><input v-model="checked" type="checkbox" class="size-4 accent-brand-500">{{ t('adm.design.g.checkbox') }}</label>
          <label class="flex items-center gap-2"><input v-model="radio" type="radio" value="a" class="size-4 accent-brand-500">A</label>
          <label class="flex items-center gap-2"><input v-model="radio" type="radio" value="b" class="size-4 accent-brand-500">B</label>
          <div class="segmented" role="group" :aria-label="t('adm.design.g.segmented')">
            <button v-for="v in (['a', 'b', 'c'] as const)" :key="v" type="button" :aria-pressed="seg === v" @click="seg = v">{{ t(`adm.design.g.seg.${v}`) }}</button>
          </div>
        </div>
        <div class="mt-4 flex flex-wrap gap-2">
          <button v-for="(on, k) in chips" :key="k" type="button" class="chip-toggle" :aria-pressed="on" @click="chips[k] = !on">{{ t(`adm.design.g.chip.${k}`) }}</button>
        </div>
      </section>

      <!-- Badges -->
      <section id="ds-badges" class="card card-pad scroll-mt-16 space-y-4">
        <h2 class="section-title">{{ t('adm.design.sec.badges') }}</h2>
        <div class="flex flex-wrap gap-2"><UiStatusBadge v-for="s in CONTENT_STATUSES" :key="s" :status="s" /></div>
        <div class="flex flex-wrap gap-2"><UiStatusBadge v-for="s in CONTENT_STATUSES" :key="s" :status="s" small /></div>
        <div class="flex flex-wrap gap-2"><UiJobStatus v-for="s in JOBS" :key="s" :status="s" /></div>
        <div class="flex flex-wrap items-center gap-3"><UiPlatformBadge v-for="p in PLATFORMS" :key="p" :platform="p" with-label /></div>
        <div class="flex flex-wrap gap-2">
          <span class="chip bg-brand-500/10 text-brand-600 dark:text-brand-300">{{ t('adm.design.c.brand') }}</span>
          <span class="chip bg-success/12 text-success">{{ t('adm.design.c.success') }}</span>
          <span class="chip bg-warning/12 text-warning">{{ t('adm.design.c.warning') }}</span>
          <span class="chip bg-danger/10 text-danger">{{ t('adm.design.c.danger') }}</span>
          <span class="chip bg-pink/15 text-pink">{{ t('adm.design.c.pink') }}</span>
          <span class="chip bg-sky/15 text-sky">{{ t('adm.design.c.sky') }}</span>
          <span class="chip bg-surface-2 text-muted">{{ t('adm.design.g.neutral') }}</span>
        </div>
      </section>

      <!-- Cards & data -->
      <section id="ds-cards" class="scroll-mt-16 space-y-4">
        <h2 class="section-title px-1">{{ t('adm.design.sec.cards') }}</h2>
        <div class="grid gap-3 sm:grid-cols-3">
          <UiStatCard :label="t('adm.design.g.stat1')" :value="1284" :icon="CalendarDays" />
          <UiStatCard :label="t('adm.design.g.stat2')" :value="42" :icon="Users" tint="var(--color-pink)" />
          <UiStatCard :label="t('adm.design.g.stat3')" :value="7" :icon="Heart" tint="var(--color-sun)" :hint="t('adm.design.g.hint')" />
        </div>
        <div class="grid gap-3 md:grid-cols-2">
          <div class="card card-pad">
            <div class="flex items-center gap-3">
              <UiAvatar name="Somchai Plannity" :size="44" />
              <UiAvatar name="Ann" :size="44" shape="square" />
              <UiBrandDot name="Plannity" :color="draft.brand" :size="36" />
              <UiBrandDot name="Sun Cafe" :color="draft.sun" :size="36" />
              <UiImageCount :count="4" />
            </div>
            <p class="mt-4 font-semibold">{{ t('adm.design.g.cardTitle') }}</p>
            <p class="mt-1 text-sm text-muted">{{ t('adm.design.g.cardBody') }}</p>
          </div>
          <UiEmptyState :icon="CalendarDays" :title="t('adm.design.g.emptyTitle')" :message="t('adm.design.g.emptyBody')">
            <button type="button" class="btn-primary btn-sm"><Plus class="size-4" />{{ t('adm.design.g.primary') }}</button>
          </UiEmptyState>
          <div class="card card-pad"><UiErrorState :error="sampleError" compact /></div>
          <div class="card card-pad"><UiSkeletonList :rows="3" /></div>
        </div>
      </section>

      <!-- Feedback -->
      <section id="ds-feedback" class="card card-pad scroll-mt-16 space-y-5">
        <div>
          <h2 class="section-title">{{ t('adm.design.sec.feedback') }}</h2>
          <p class="hint mt-1">{{ t('adm.design.feedbackHint') }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button v-for="n in NOTICES" :key="n" type="button" class="btn-secondary btn-sm" @click="toast(n)">{{ t(`adm.design.g.toast.${n}`) }}</button>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn-secondary btn-sm" @click="ask('primary')">{{ t('adm.design.g.confirm') }}</button>
          <button type="button" class="btn-secondary btn-sm" @click="ask('warning')">{{ t('adm.design.g.confirmWarn') }}</button>
          <button type="button" class="btn-secondary btn-sm" @click="ask('danger')">{{ t('adm.design.g.confirmDanger') }}</button>
        </div>
        <div class="flex flex-wrap gap-2">
          <button v-for="s in (['sm', 'md', 'lg'] as const)" :key="s" type="button" class="btn-secondary btn-sm" @click="panel = s">{{ t('adm.design.g.panel', { size: s.toUpperCase() }) }}</button>
        </div>
        <div class="flex flex-wrap items-center gap-6">
          <div v-for="n in NOTICES" :key="`${n}-${iconReplay}`" class="flex flex-col items-center gap-1 text-xs text-muted"><ResultIcon :type="n" :size="48" />{{ n }}</div>
          <button type="button" class="btn-ghost btn-sm" @click="iconReplay++"><RotateCcw class="size-4" />{{ t('adm.design.g.replay') }}</button>
        </div>
      </section>

      <!-- Decorations -->
      <section id="ds-decor" class="card card-pad scroll-mt-16">
        <h2 class="section-title">{{ t('adm.design.sec.decor') }}</h2>
        <div class="mt-4 flex flex-wrap items-end gap-8">
          <div v-for="(v, i) in (['petal', 'burst', 'squiggle', 'underline', 'spark'] as const)" :key="v" class="flex flex-col items-center gap-2 text-xs text-muted">
            <Doodle :variant="v" class="h-12 w-16" :class="['text-brand-500', 'text-pink', 'text-sun', 'text-sky', 'text-lime'][i]" />{{ v }}
          </div>
        </div>
        <div class="mt-6 grid gap-2 sm:grid-cols-2">
          <div class="rounded-2xl bg-brand-500 p-5 text-white shadow-pop">{{ t('adm.design.g.popShadow') }}</div>
          <div class="bg-dots rounded-2xl border border-line p-5 text-sm text-muted">bg-dots</div>
        </div>
      </section>
    </div>

    <SidePanel :open="!!panel" :size="panel ?? 'md'" :title="t('adm.design.g.panelTitle')" :subtitle="panel?.toUpperCase()" @close="panel = null">
      <p class="text-sm text-muted">{{ t('adm.design.g.panelBody') }}</p>
      <div class="mt-4"><label class="label" for="p-in">{{ t('adm.design.g.input') }}</label><input id="p-in" class="input" :placeholder="t('adm.design.g.placeholder')"></div>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary" @click="close">{{ t('common.save') }}</button>
      </template>
    </SidePanel>
  </div>
</template>
