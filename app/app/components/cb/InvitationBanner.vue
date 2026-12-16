<script setup lang="ts">
import { Hourglass, MailOpen, X } from '@lucide/vue'
import type { Invitation } from '~/types/discovery'

// A brand invited this creator to apply (spec §9). Applying is the normal application; declining
// can also stop further invitations from this brand. The brief, pay and rules are the listing's own.
const props = defineProps<{ invitation: Invitation; canApply: boolean }>()
const emit = defineEmits<{ apply: []; changed: [Invitation] }>()
const { t, locale } = useLocale()
const d = useDiscovery()
const notify = useNotify()
const declining = ref(false)
const block = ref(false)
const busy = ref(false)
async function decline(close: () => void) {
  busy.value = true
  try {
    const r = await d.decline(props.invitation.id, block.value)
    notify.info(t('cbd.invitations.declined'), block.value ? t('cbd.invitations.blocked', { brand: props.invitation.campaign?.brandName ?? '' }) : undefined)
    emit('changed', r)
    close()
  } catch (e) { notify.fromError(e) } finally { busy.value = false }
}
</script>

<template>
  <section v-anim class="mb-5 rounded-3xl border border-brand-300/70 bg-brand-500/5 p-4 sm:p-5" aria-live="polite">
    <div class="flex items-start gap-3">
      <MailOpen class="mt-0.5 size-5 shrink-0 text-brand-500" />
      <div class="min-w-0 flex-1 space-y-2">
        <p class="font-semibold">{{ t('cbd.invitations.bannerTitle', { brand: invitation.campaign?.brandName ?? '' }) }}</p>
        <p v-if="invitation.message" class="whitespace-pre-line rounded-2xl bg-surface px-3 py-2 text-sm">“{{ invitation.message }}”</p>
        <p class="text-sm text-muted">{{ t('cbd.invitations.bannerBody') }}</p>
        <p v-if="invitation.expiresAt" class="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-sun"><Hourglass class="size-3.5" />{{ t('cbd.invitations.expires', { date: formatDate(invitation.expiresAt.slice(0, 10), locale) }) }}</p>
        <div class="flex flex-col gap-2 pt-1 sm:flex-row">
          <button v-if="canApply" type="button" class="btn-primary min-h-11" @click="emit('apply')">{{ t('cbd.invitations.applyCta') }}</button>
          <NuxtLink v-else to="/app/creator/profile" class="btn-secondary min-h-11">{{ t('cb.eligibility.fix') }}</NuxtLink>
          <button type="button" class="btn-ghost min-h-11" @click="block = false; declining = true"><X class="size-4" />{{ t('cbd.invitations.decline') }}</button>
        </div>
      </div>
    </div>
    <SidePanel :open="declining" size="sm" :title="t('cbd.invitations.declineTitle')" :guard="false" @close="declining = false">
      <p class="text-sm text-muted">{{ t('cbd.invitations.declineBody') }}</p>
      <label class="mt-4 flex items-start gap-3 rounded-2xl border border-line p-3 text-sm"><input v-model="block" type="checkbox" class="mt-0.5 size-4 accent-brand-500"><span>{{ t('cbd.invitations.blockBrand', { brand: invitation.campaign?.brandName ?? '' }) }}</span></label>
      <template #footer="{ close }">
        <button type="button" class="btn-secondary min-h-11" @click="close">{{ t('common.cancel') }}</button>
        <button type="button" class="btn-primary min-h-11" :disabled="busy" @click="decline(close)">{{ t('cbd.invitations.decline') }}</button>
      </template>
    </SidePanel>
  </section>
</template>
