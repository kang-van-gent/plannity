<script setup lang="ts">
import { Download, Share, SquarePlus } from '@lucide/vue'

// "Install app" (PWA). Chrome/Android/desktop: the browser's own install prompt when it offers one.
// iOS Safari has no prompt, so it gets the two Add to Home Screen steps instead. Hidden once the
// app already runs from the home screen.
const { t } = useLocale()
const { $pwa } = useNuxtApp()
const ios = ref(false)
const standalone = ref(true)
onMounted(() => {
  const nav = navigator as Navigator & { standalone?: boolean }
  standalone.value = matchMedia('(display-mode: standalone)').matches || nav.standalone === true
  ios.value = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
})
const canPrompt = computed(() => !!$pwa?.showInstallPrompt && !$pwa?.isPWAInstalled)
const showIosHelp = ref(false)
</script>

<template>
  <div v-if="!standalone && (canPrompt || ios)" class="rounded-2xl bg-brand-500/8 p-3">
    <button v-if="canPrompt" type="button" class="btn-primary min-h-11 w-full" @click="$pwa?.install()"><Download class="size-4" />{{ t('pwa.install') }}</button>
    <template v-else>
      <button type="button" class="btn-secondary min-h-11 w-full" :aria-expanded="showIosHelp" @click="showIosHelp = !showIosHelp"><Download class="size-4" />{{ t('pwa.install') }}</button>
      <ol v-if="showIosHelp" class="mt-3 space-y-2 text-sm leading-relaxed">
        <li class="flex items-start gap-2"><Share class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('pwa.ios1') }}</li>
        <li class="flex items-start gap-2"><SquarePlus class="mt-0.5 size-4 shrink-0 text-brand-500" />{{ t('pwa.ios2') }}</li>
      </ol>
    </template>
    <p class="mt-2 text-xs text-muted">{{ t('pwa.hint') }}</p>
  </div>
</template>
