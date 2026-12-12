<script setup lang="ts">
import { BadgeCheck, Copy, Plus, Send, ShieldCheck, Trash2 } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { CreatorProfile, SocialPlatformKey } from '~/types/campboard'

// A creator's social accounts: add (handle + self-reported followers), remove, and — only while
// CAMPBOARD_CONFIG.socialOwnershipCheck is on — prove ownership with a temporary bio code
// (addSocial → startChallenge → copy → submitChallenge → refresh). With it off, staff confirming the
// creator's account is enough and added channels can be used to apply.
// Adding a handle, confirming email, verifying identity and proving ownership are different things.
const props = defineProps<{ profile: CreatorProfile }>()
const emit = defineEmits<{ update: [CreatorProfile]; refresh: [] }>()
const { t, locale } = useLocale()
const api = useApi()
const notify = useNotify()

const ownershipCheck = CAMPBOARD_CONFIG.socialOwnershipCheck
/** With the bio check off only a decided state is worth a badge; "not verified" on every row would just alarm. */
const showOwnership = (o: string) => ownershipCheck || o === 'VERIFIED' || o === 'REJECTED' || o === 'REVOKED'
const errors = ref<Record<string, string>>({})
const busy = ref<string | null>(null)
async function run(key: string, fn: () => Promise<CreatorProfile>, done: string) {
  busy.value = key
  errors.value = {}
  try { emit('update', await fn()); notify.success(done); return true } catch (e) { if (isApiError(e)) errors.value = e.fieldErrors; notify.fromError(e); return false } finally { busy.value = null }
}
const addOpen = ref(false)
const newPlatform = ref<SocialPlatformKey>('tiktok')
const newHandle = ref('')
const newFollowers = ref('')
const PLATFORMS = ['tiktok', 'instagram', 'youtube', 'facebook'] as const
async function addSocial() {
  const ok = await run('add', () => api.campboard.creator.addSocial({ platform: newPlatform.value, handle: newHandle.value.replace(/^@/, '').trim(), followers: newFollowers.value.trim() ? Number(newFollowers.value.replace(/\D/g, '')) : null }), t('cb.profile.added'))
  if (ok) { addOpen.value = false; newHandle.value = ''; newFollowers.value = '' }
}
async function removeSocial(id: string, handle: string) {
  if (!(await notify.confirm({ title: t('cb.profile.removeConfirm', { handle }), tone: 'danger', confirmLabel: t('cb.profile.remove') }))) return
  await run(`rm-${id}`, () => api.campboard.creator.removeSocial(id), t('cb.profile.removed'))
}
const startChallenge = (id: string) => run(`ch-${id}`, () => api.campboard.creator.startChallenge(id), t('cb.profile.challengeTitle'))
const submitChallenge = (id: string) => run(`sub-${id}`, () => api.campboard.creator.submitChallenge(id), t('cb.profile.challengeSent'))
async function copy(code: string) { try { await navigator.clipboard.writeText(code); notify.success(t('cb.profile.copied')) } catch { /* ignore */ } }
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm leading-relaxed text-muted">{{ t(ownershipCheck ? 'cb.profile.socialsBody' : 'cb.profile.socialsBodyNoCheck') }}</p>
    <ul v-if="props.profile.socials.length" class="space-y-2">
      <li v-for="s in props.profile.socials" :key="s.id" class="rounded-2xl border border-line p-3">
        <div class="flex items-center gap-2">
          <CbPlatform :platform="s.platform" />
          <a :href="s.profileUrl" target="_blank" rel="noopener noreferrer nofollow" class="min-w-0 truncate font-semibold hover:underline">@{{ s.handle }}</a>
          <BadgeCheck v-if="s.ownership === 'VERIFIED'" class="size-4 shrink-0 text-sky" :aria-label="t('cb.ownership.VERIFIED')" />
          <button v-tip="t('cb.profile.remove')" type="button" class="btn-ghost btn-icon ml-auto size-11 text-muted" :aria-label="`${t('cb.profile.remove')} @${s.handle}`" :disabled="!!busy" @click="removeSocial(s.id, s.handle)"><Trash2 class="size-4" /></button>
        </div>
        <div class="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
          <CbBadge v-if="showOwnership(s.ownership)" small :tone="s.ownership === 'VERIFIED' ? 'success' : s.ownership === 'UNVERIFIED' ? 'muted' : 'sun'" :label="t(`cb.ownership.${s.ownership}`)" />
          <span v-if="s.followers !== null" class="text-muted">{{ t('cb.common.followersReported', { n: compactNumber(s.followers, locale) }) }}</span>
        </div>
        <p v-if="s.ownership === 'VERIFIED'" class="mt-1 text-xs text-muted">{{ t('cb.profile.ownershipNotMetrics') }}</p>
        <div v-if="ownershipCheck && s.ownership === 'CHALLENGE_PENDING' && s.challengeCode" class="mt-2 space-y-2 rounded-xl bg-brand-500/5 p-3">
          <p class="text-sm font-bold">{{ t('cb.profile.challengeTitle') }}</p>
          <div class="flex items-center gap-2"><code class="kbd flex-1 py-2 text-center text-base tracking-widest">{{ s.challengeCode }}</code><button type="button" class="btn-secondary min-h-11" @click="copy(s.challengeCode)"><Copy class="size-4" />{{ t('cb.profile.copyCode') }}</button></div>
          <p class="text-xs leading-relaxed text-muted">{{ t('cb.profile.challengeBody', { handle: s.handle, time: s.challengeExpiresAt ? relativeTime(s.challengeExpiresAt, locale) : '' }) }}</p>
          <button type="button" class="btn-primary min-h-11 w-full" :disabled="!!busy" @click="submitChallenge(s.id)"><Send class="size-4" />{{ t('cb.profile.challengeSubmit') }}</button>
        </div>
        <button v-if="ownershipCheck && (s.ownership === 'UNVERIFIED' || s.ownership === 'REJECTED')" type="button" class="btn-secondary mt-2 min-h-11 w-full" :disabled="!!busy" @click="startChallenge(s.id)"><ShieldCheck class="size-4" />{{ t('cb.profile.verifyOwnership') }}</button>
        <CbDemoPanel v-if="ownershipCheck && s.ownership === 'PENDING_REVIEW'" compact class="mt-2 w-full" :target="{ kind: 'social', id: s.id }" @done="emit('refresh')" />
      </li>
    </ul>
    <p v-else class="rounded-2xl bg-surface-2 p-3 text-sm text-muted">{{ t('cb.profile.noSocials') }}</p>

    <form v-if="addOpen" class="grid gap-3 rounded-2xl bg-surface-2 p-3" novalidate @submit.prevent="addSocial">
      <div class="grid grid-cols-2 gap-2" role="group" :aria-label="t('cb.wizard.platform')">
        <button v-for="pl in PLATFORMS" :key="pl" type="button" class="flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition" :class="newPlatform === pl ? 'border-brand-500 bg-brand-500/10' : 'border-line bg-surface'" :aria-pressed="newPlatform === pl" @click="newPlatform = pl">
          <CbPlatform :platform="pl" />{{ CB_PLATFORM_META[pl].label }}
        </button>
      </div>
      <CbField :label="t('cb.profile.handleFor', { platform: CB_PLATFORM_META[newPlatform].label })" for="cs-handle" :error="errors.handle">
        <input id="cs-handle" v-model="newHandle" class="input" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@" :class="errors.handle && 'input-error'">
      </CbField>
      <CbField :label="t('cb.profile.followers')" for="cs-fol" :hint="t('cb.profile.followersHint')" optional><input id="cs-fol" v-model="newFollowers" inputmode="numeric" class="input"></CbField>
      <div class="flex justify-end gap-2"><button type="button" class="btn-ghost min-h-11" @click="addOpen = false">{{ t('common.cancel') }}</button><button class="btn-primary min-h-11" :disabled="!!busy || !newHandle.trim()">{{ busy === 'add' ? t('common.saving') : t('common.add') }}</button></div>
    </form>
    <button v-else type="button" class="btn-secondary min-h-11 w-full" @click="addOpen = true"><Plus class="size-4" />{{ t('cb.profile.addSocial') }}</button>
  </div>
</template>
