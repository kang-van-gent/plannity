<script setup lang="ts">
import { ShieldCheck } from '@lucide/vue'

// Fresh authenticator code for high-impact actions; resolves the pending request in useAdmin.
const { t } = useLocale()
const admin = useAdmin()
const code = ref('')
const busy = ref(false)
const error = ref('')
const open = computed(() => Boolean(admin.stepUpReq.value))
watch(open, (v) => { if (v) { code.value = ''; error.value = '' } })

function finish(ok: boolean) {
  admin.stepUpReq.value?.resolve(ok)
  admin.stepUpReq.value = null
}
async function confirm() {
  busy.value = true
  error.value = ''
  try {
    await admin.raw('session/unlock', { method: 'POST', body: { code: code.value.trim() } })
    await admin.loadMe(true)
    finish(true)
  } catch {
    error.value = t('adm.mfa.invalid')
  } finally { busy.value = false }
}
</script>

<template>
  <SidePanel :open="open" size="sm" :title="t('adm.mfa.stepUpTitle')" :subtitle="t('adm.mfa.stepUpBody')" @close="finish(false)">
    <form class="grid gap-3" @submit.prevent="confirm">
      <ShieldCheck class="size-10 text-brand-500" />
      <label class="label" for="stepup-code">{{ t('adm.mfa.code') }}</label>
      <AdminCodeInput id="stepup-code" v-model="code" autofocus />
      <p v-if="error" class="field-error">{{ error }}</p>
      <button type="submit" class="btn-primary" :disabled="busy || code.length !== 6">{{ t('adm.mfa.stepUp') }}</button>
    </form>
  </SidePanel>
</template>
