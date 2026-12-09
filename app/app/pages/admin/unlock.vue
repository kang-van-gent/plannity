<script setup lang="ts">
import { LockKeyhole } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'

// Opens a 30-minute staff session with an authenticator (or one-time recovery) code.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.mfa.unlockTitle') })
const admin = useAdmin()
const route = useRoute()
const code = ref('')
const recovery = ref('')
const useRecovery = ref(false)
const busy = ref(false)
const error = ref('')

async function unlock() {
  busy.value = true
  error.value = ''
  try {
    await admin.raw('session/unlock', { method: 'POST', body: useRecovery.value ? { recoveryCode: recovery.value.trim() } : { code: code.value } })
    await admin.loadMe(true)
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/admin') ? route.query.next : '/admin'
    await navigateTo(next)
  } catch (e) {
    error.value = isApiError(e) && e.code === 'RATE_LIMITED' ? e.message : t('adm.mfa.invalid')
    code.value = ''
  } finally { busy.value = false }
}
</script>

<template>
  <div class="mx-auto w-full max-w-md">
    <form v-anim="{ from: 'scale' }" class="card w-full p-6" @submit.prevent="unlock">
      <LockKeyhole v-anim="{ from: 'pop' }" class="size-10 text-brand-500" />
      <h1 class="mt-3 font-display text-2xl font-bold">{{ t('adm.mfa.unlockTitle') }}</h1>
      <p class="mt-1 text-sm text-muted">{{ t('adm.mfa.unlockBody') }}</p>
      <div class="mt-5 grid gap-2">
        <template v-if="!useRecovery">
          <label class="label" for="unlock-code">{{ t('adm.mfa.code') }}</label>
          <AdminCodeInput id="unlock-code" v-model="code" autofocus />
        </template>
        <template v-else>
          <label class="label" for="unlock-recovery">{{ t('adm.mfa.recoveryCode') }}</label>
          <input id="unlock-recovery" v-model="recovery" class="input font-mono uppercase" autocomplete="off" placeholder="XXXXX-XXXXX">
        </template>
        <p v-if="error" class="field-error">{{ error }}</p>
        <button type="submit" class="btn-primary mt-2" :disabled="busy || (useRecovery ? recovery.trim().length < 10 : code.length !== 6)">{{ t('adm.mfa.unlock') }}</button>
        <button type="button" class="btn-ghost btn-sm" @click="useRecovery = !useRecovery; error = ''">{{ useRecovery ? t('adm.mfa.useCode') : t('adm.mfa.useRecovery') }}</button>
      </div>
    </form>
  </div>
</template>
