<script setup lang="ts">
import { Briefcase, Building2, Store, UserRound } from '@lucide/vue'
import { ACCOUNT_TYPES, type AccountType } from '~/types/campboard'

// Settings → Account types (spec §2.1). Preferences only; never a plan, role or permission.
const { t } = useLocale()
const cb = useCampboard()
const notify = useNotify()
onMounted(() => cb.load())
const ICONS = { brand: Store, agency: Building2, creator: UserRound } as const
const types = computed(() => cb.prefs.value?.accountTypes ?? [])
const busy = ref(false)
async function toggle(x: AccountType) {
  const next = types.value.includes(x) ? types.value.filter((v) => v !== x) : [...types.value, x]
  busy.value = true
  try {
    await cb.setTypes(next, cb.prefs.value?.primaryIntent && next.includes(cb.prefs.value.primaryIntent) ? cb.prefs.value.primaryIntent : next[0] ?? null)
    notify.success(t('cb.onboarding.saved'), x === 'creator' && !next.includes('creator') ? t('cb.accountTypes.creatorOff') : undefined)
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
async function primary(x: AccountType) {
  try { await cb.update({ primaryIntent: x }) } catch (e) { notify.fromError(e) }
}
</script>

<template>
  <section v-if="cb.enabled.value" v-anim class="card card-pad space-y-4">
    <div>
      <h2 class="flex items-center gap-2 font-display text-lg font-bold"><Briefcase class="size-5 text-brand-500" />{{ t('cb.accountTypes.title') }}</h2>
      <p class="text-sm text-muted">{{ t('cb.accountTypes.subtitle') }}</p>
    </div>
    <div v-if="!cb.prefs.value" class="skeleton h-24" />
    <div v-else class="grid gap-2 sm:grid-cols-3">
      <div v-for="x in ACCOUNT_TYPES" :key="x" class="rounded-2xl border p-3 transition" :class="types.includes(x) ? 'border-brand-400 bg-brand-500/5' : 'border-line'">
        <label class="flex cursor-pointer items-start gap-3">
          <input type="checkbox" class="switch mt-0.5" :checked="types.includes(x)" :disabled="busy" @change="toggle(x)">
          <span class="min-w-0">
            <span class="flex items-center gap-1.5 font-semibold"><component :is="ICONS[x]" class="size-4" />{{ t(`cb.onboarding.${x}`) }}</span>
            <span class="mt-0.5 block text-xs text-muted">{{ t(`cb.onboarding.${x}Hint`) }}</span>
          </span>
        </label>
        <button v-if="types.includes(x) && types.length > 1" type="button" class="chip mt-2 py-0.5 text-[0.6875rem]" :class="cb.prefs.value.primaryIntent === x ? 'bg-brand-500 text-white' : 'bg-surface-2 text-muted hover:text-fg'" :aria-pressed="cb.prefs.value.primaryIntent === x" @click="primary(x)">{{ t('cb.accountTypes.primary') }}</button>
      </div>
    </div>
    <div v-if="cb.isCreator.value" class="flex flex-wrap items-center gap-3"><span class="text-sm font-semibold">{{ t('cb.view.label') }}</span><CbViewSwitch /></div>
  </section>
</template>
