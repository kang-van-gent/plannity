<script setup lang="ts">
import { Building2, Store, UserRound } from '@lucide/vue'
import { ACCOUNT_TYPES, type AccountType } from '~/types/campboard'

// Asked once, never forced (spec §2.1). Skipping keeps the current dashboard as is.
const { t } = useLocale()
const cb = useCampboard()
const notify = useNotify()
onMounted(() => cb.load())
const ICONS = { brand: Store, agency: Building2, creator: UserRound } as const
const picked = ref<AccountType[]>(['brand'])
const busy = ref(false)
const open = computed(() => cb.needsOnboarding.value)
async function save() {
  busy.value = true
  try { await cb.setTypes(picked.value); notify.success(t('cb.onboarding.saved')); if (picked.value.includes('creator')) await navigateTo('/app/creator/profile') } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
async function skip() { try { await cb.update({ onboardingSeenAt: new Date().toISOString() }) } catch (e) { notify.fromError(e) } }
function toggle(x: AccountType) { picked.value = picked.value.includes(x) ? picked.value.filter((v) => v !== x) : [...picked.value, x] }
</script>

<template>
  <SidePanel :open="open" :title="t('cb.onboarding.title')" :subtitle="t('cb.onboarding.body')" size="sm" :guard="false" @close="skip">
    <div class="grid gap-2">
      <button v-for="x in ACCOUNT_TYPES" :key="x" type="button" class="flex items-start gap-3 rounded-2xl border p-4 text-left transition" :aria-pressed="picked.includes(x)"
        :class="picked.includes(x) ? 'border-brand-500 bg-brand-500/5 ring-4 ring-brand-500/10' : 'border-line hover:border-brand-300'" @click="toggle(x)">
        <span class="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand-500/10 text-brand-500"><component :is="ICONS[x]" class="size-5" /></span>
        <span><span class="block font-semibold">{{ t(`cb.onboarding.${x}`) }}</span><span class="mt-0.5 block text-sm text-muted">{{ t(`cb.onboarding.${x}Hint`) }}</span></span>
      </button>
    </div>
    <template #footer>
      <button type="button" class="btn-ghost" @click="skip">{{ t('cb.onboarding.skip') }}</button>
      <button type="button" class="btn-primary" :disabled="busy || !picked.length" @click="save">{{ t('cb.onboarding.save') }}</button>
    </template>
  </SidePanel>
</template>
