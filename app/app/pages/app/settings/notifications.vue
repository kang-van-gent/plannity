<script setup lang="ts">
import { Bell, Lock, Mail, MoonStar, Smartphone } from '@lucide/vue'
import type { NotificationCategory, NotificationPreferences } from '~/types/notifications'
import { NOTIFICATION_CATEGORIES } from '~/types/notifications'
import { isApiError } from '~/services/api/contract'

// Notification settings (03-notifications.md §2): per-category in-app (and, later, email)
// toggles, email summary frequency and quiet hours. Essential categories can't be switched off.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
useSeoMeta({ title: () => t('nt.prefs.title') })
const notify = useNotify()
const ntf = useNotifications()

const prefs = ref<NotificationPreferences | null>(null)
const failed = ref<unknown>(null)
const saving = ref<string | null>(null)
const fieldErrors = ref<Record<string, string>>({})

async function load() {
  failed.value = null
  try { prefs.value = await ntf.preferences() } catch (e) { failed.value = e }
}
onMounted(load)
// "Staff work" only means something to platform staff.
const admin = useAdmin()
onMounted(() => { admin.loadMe().catch(() => {}) })
const categories = computed(() => NOTIFICATION_CATEGORIES.filter((c) => c !== 'STAFF' || Boolean(admin.me.value)))

/** Each change saves at once (optimistic version check; a conflict reloads). */
async function save(patch: Parameters<typeof ntf.updatePreferences>[0], key: string) {
  if (!prefs.value) return
  saving.value = key
  fieldErrors.value = {}
  try {
    prefs.value = await ntf.updatePreferences({ ...patch, version: prefs.value.version })
    notify.success(t('nt.prefs.saved'))
  } catch (e) {
    if (isApiError(e) && e.code === 'VERSION_CONFLICT') await load()
    if (isApiError(e) && e.fieldErrors) fieldErrors.value = e.fieldErrors as Record<string, string>
    notify.fromError(e)
  } finally {
    saving.value = null
  }
}
const toggle = (c: NotificationCategory, channel: 'in_app' | 'email', value: boolean) => save({ categories: { [c]: { [channel]: value } } }, `${c}.${channel}`)

const quietOn = computed(() => Boolean(prefs.value?.quietStart && prefs.value?.quietEnd))
const quietStart = ref('22:00')
const quietEnd = ref('07:00')
watch(prefs, (p) => { if (p?.quietStart) quietStart.value = p.quietStart; if (p?.quietEnd) quietEnd.value = p.quietEnd }, { immediate: true })
function setQuiet(on: boolean) { save(on ? { quietStart: quietStart.value, quietEnd: quietEnd.value } : { quietStart: null, quietEnd: null }, 'quiet') }
function saveQuiet() { if (quietOn.value) save({ quietStart: quietStart.value, quietEnd: quietEnd.value }, 'quiet') }

const digestOptions = computed(() => (['OFF', 'DAILY', 'WEEKLY'] as const).map((v) => ({ value: v, label: t(`nt.prefs.digestModes.${v}`) })))
const TIMEZONES = ['Asia/Bangkok', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'UTC']
const tzOptions = computed(() => {
  const zones = prefs.value?.timezone && !TIMEZONES.includes(prefs.value.timezone) ? [prefs.value.timezone, ...TIMEZONES] : TIMEZONES
  return zones.map((z) => ({ value: z, label: z }))
})
const fe = (k: string) => (fieldErrors.value[k] ? t(`nt.prefs.errors.${fieldErrors.value[k]}`) : '')
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('nt.prefs.title')" :subtitle="t('nt.prefs.subtitle')" />
    <UiErrorState v-if="failed" :error="(failed as never)" @retry="load" />
    <UiSkeletonList v-else-if="!prefs" :rows="6" />
    <template v-else>
      <section v-anim class="card overflow-hidden">
        <div class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 border-b border-line px-5 py-3 text-xs font-semibold uppercase tracking-wide text-muted">
          <span>{{ t('nt.prefs.categories') }}</span>
          <span class="flex w-14 items-center justify-center gap-1"><Smartphone class="size-3.5" />{{ t('nt.prefs.inApp') }}</span>
          <span class="flex w-14 items-center justify-center gap-1" :title="t('nt.prefs.emailSoon')"><Mail class="size-3.5" />{{ t('nt.prefs.email') }}</span>
        </div>
        <ul>
          <li v-for="c in categories" :key="c" v-anim class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 border-b border-line px-5 py-3.5 last:border-0">
            <div class="flex min-w-0 items-start gap-3">
              <AppNotificationIcon :category="c" />
              <div class="min-w-0">
                <p class="font-semibold">{{ t(`nt.category.${c}`) }}</p>
                <p class="text-sm text-muted">{{ t(`nt.categoryHint.${c}`) }}</p>
                <p v-if="fe(`categories.${c}.in_app`)" class="field-error">{{ fe(`categories.${c}.in_app`) }}</p>
              </div>
            </div>
            <span class="flex w-14 justify-center">
              <span v-if="prefs.categories[c].locked" v-tip="t('nt.prefs.locked')" class="grid size-6 place-items-center text-muted" :aria-label="t('nt.prefs.locked')"><Lock class="size-4" /></span>
              <input v-else type="checkbox" role="switch" class="switch" :checked="prefs.categories[c].in_app" :disabled="saving !== null" :aria-label="`${t(`nt.category.${c}`)} · ${t('nt.prefs.inApp')}`" @change="toggle(c, 'in_app', ($event.target as HTMLInputElement).checked)">
            </span>
            <span class="flex w-14 justify-center">
              <input type="checkbox" role="switch" class="switch" :checked="prefs.categories[c].email" :disabled="saving !== null" :aria-label="`${t(`nt.category.${c}`)} · ${t('nt.prefs.email')}`" @change="toggle(c, 'email', ($event.target as HTMLInputElement).checked)">
            </span>
          </li>
        </ul>
        <p class="flex items-center gap-2 bg-surface-2 px-5 py-3 text-xs text-muted"><Mail class="size-3.5 shrink-0" />{{ t('nt.prefs.emailSoon') }}</p>
      </section>

      <section v-anim class="card card-pad mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="nt-digest">{{ t('nt.prefs.digest') }}</label>
          <UiSelect id="nt-digest" :model-value="prefs.digestMode" :options="digestOptions" :disabled="saving !== null" :aria-label="t('nt.prefs.digest')" @update:model-value="save({ digestMode: $event as NotificationPreferences['digestMode'] }, 'digest')" />
        </div>
        <div>
          <label class="label" for="nt-tz">{{ t('nt.prefs.timezone') }}</label>
          <UiSelect id="nt-tz" :model-value="prefs.timezone" :options="tzOptions" :disabled="saving !== null" :aria-label="t('nt.prefs.timezone')" @update:model-value="save({ timezone: String($event) }, 'tz')" />
        </div>
      </section>

      <section v-anim class="card card-pad mt-5 space-y-3">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="flex items-center gap-2 font-display text-lg font-bold"><MoonStar class="size-5 text-brand-500" />{{ t('nt.prefs.quiet') }}</h2>
            <p class="mt-1 text-sm text-muted">{{ t('nt.prefs.quietHint') }}</p>
          </div>
          <input type="checkbox" role="switch" class="switch mt-1" :checked="quietOn" :disabled="saving !== null" :aria-label="t('nt.prefs.quiet')" @change="setQuiet(($event.target as HTMLInputElement).checked)">
        </div>
        <div v-if="quietOn" class="grid grid-cols-2 gap-3 sm:max-w-sm">
          <div><label class="label" for="nt-q1">{{ t('nt.prefs.quietFrom') }}</label><input id="nt-q1" v-model="quietStart" type="time" class="input" @change="saveQuiet"></div>
          <div><label class="label" for="nt-q2">{{ t('nt.prefs.quietTo') }}</label><input id="nt-q2" v-model="quietEnd" type="time" class="input" @change="saveQuiet"></div>
        </div>
        <p v-if="fe('quietEnd') || fe('quietStart')" class="field-error">{{ fe('quietEnd') || fe('quietStart') }}</p>
      </section>

      <NuxtLink v-anim to="/app/notifications" class="btn-ghost mt-5"><Bell class="size-4" />{{ t('nt.title') }}</NuxtLink>
    </template>
  </div>
</template>
