<script setup lang="ts">
import { Check, Copy, KeyRound, Smartphone } from '@lucide/vue'

// First visit: set up the authenticator app (TOTP), then keep the one-time recovery codes.
definePageMeta({ layout: 'admin', middleware: ['auth', 'admin'] })
const { t } = useLocale()
useSeoMeta({ title: () => t('adm.mfa.enrollTitle') })
const admin = useAdmin()
const secret = ref<{ secret: string; otpauthUri: string } | null>(null)
const code = ref('')
const busy = ref(false)
const error = ref('')
const recovery = ref<string[] | null>(null)
const copied = ref(false)

async function start() {
  busy.value = true
  try { secret.value = await admin.raw('mfa/enroll', { method: 'POST' }) } catch (e) { admin.explain(e) } finally { busy.value = false }
}
async function confirm() {
  busy.value = true
  error.value = ''
  try {
    const r = await admin.raw<{ recoveryCodes: string[] }>('mfa/confirm', { method: 'POST', body: { code: code.value } })
    recovery.value = r.recoveryCodes
  } catch {
    error.value = t('adm.mfa.invalid')
  } finally { busy.value = false }
}
async function copy() {
  await navigator.clipboard.writeText(recovery.value?.join('\n') ?? '')
  copied.value = true
}
async function done() {
  await admin.loadMe(true)
  await navigateTo('/admin')
}
const grouped = computed(() => secret.value?.secret.match(/.{1,4}/g)?.join(' ') ?? '')
</script>

<template>
  <div class="mx-auto w-full max-w-lg">
    <div v-if="recovery" v-anim="{ from: 'scale' }" class="card w-full p-6">
      <KeyRound v-anim="{ from: 'pop' }" class="size-10 text-brand-500" />
      <h1 class="mt-3 font-display text-2xl font-bold">{{ t('adm.mfa.recoveryTitle') }}</h1>
      <p class="mt-1 text-sm text-muted">{{ t('adm.mfa.recoveryBody') }}</p>
      <ul class="mt-4 grid grid-cols-2 gap-2 rounded-2xl bg-surface-2 p-4 font-mono text-sm">
        <li v-for="c in recovery" :key="c" v-anim="{ from: 'fade' }">{{ c }}</li>
      </ul>
      <div class="mt-4 grid gap-2 sm:grid-cols-2">
        <button type="button" class="btn-secondary" @click="copy"><component :is="copied ? Check : Copy" class="size-4" />{{ copied ? t('adm.mfa.copied') : t('adm.mfa.copy') }}</button>
        <button type="button" class="btn-primary" @click="done">{{ t('adm.mfa.done') }}</button>
      </div>
    </div>
    <div v-else v-anim="{ from: 'scale' }" class="card w-full p-6">
      <Smartphone v-anim="{ from: 'pop' }" class="size-10 text-brand-500" />
      <h1 class="mt-3 font-display text-2xl font-bold">{{ t('adm.mfa.enrollTitle') }}</h1>
      <p class="mt-1 text-sm text-muted">{{ t('adm.mfa.enrollBody') }}</p>
      <ol class="mt-5 grid gap-4 text-sm">
        <li v-anim="{ from: 'left' }"><span class="font-semibold">1.</span> {{ t('adm.mfa.step1') }}</li>
        <li v-anim="{ from: 'left' }">
          <span class="font-semibold">2.</span> {{ t('adm.mfa.step2') }}
          <button v-if="!secret" type="button" class="btn-primary mt-3 w-full" :disabled="busy" @click="start">{{ t('adm.mfa.start') }}</button>
          <div v-else class="mt-3 grid gap-2 rounded-2xl bg-surface-2 p-4">
            <span class="text-xs font-semibold text-muted">{{ t('adm.mfa.key') }}</span>
            <code class="select-all break-all font-mono text-base font-bold tracking-wider">{{ grouped }}</code>
            <a :href="secret.otpauthUri" class="text-sm font-semibold text-brand-500 hover:underline sm:hidden">{{ t('adm.mfa.openApp') }}</a>
          </div>
        </li>
        <li v-if="secret" v-anim="{ from: 'left' }">
          <span class="font-semibold">3.</span> {{ t('adm.mfa.step3') }}
          <form class="mt-3 grid gap-2" @submit.prevent="confirm">
            <AdminCodeInput v-model="code" autofocus :aria-label="t('adm.mfa.code')" />
            <p v-if="error" class="field-error">{{ error }}</p>
            <button type="submit" class="btn-primary" :disabled="busy || code.length !== 6">{{ t('adm.mfa.confirm') }}</button>
          </form>
        </li>
      </ol>
    </div>
  </div>
</template>
