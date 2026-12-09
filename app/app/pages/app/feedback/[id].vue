<script setup lang="ts">
import { Send } from '@lucide/vue'
import type { FeedbackTicket } from '~/types/support'

// One request with the public thread. Internal staff notes are never sent to the app.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t, locale } = useLocale()
const route = useRoute()
const api = useApi()
const notify = useNotify()
const session = useSession()
const id = computed(() => String(route.params.id))
const ticket = useQuery(() => api.feedback.get(id.value), { watch: [id] })
useSeoMeta({ title: () => ticket.data.value?.subject || t('feedback.myRequests') })
const body = ref('')
const sending = ref(false)
const when = (iso: string) => new Date(iso).toLocaleString(locale.value === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

async function send() {
  if (!body.value.trim()) return
  sending.value = true
  try {
    ticket.data.value = await api.feedback.reply(id.value, body.value) as FeedbackTicket
    body.value = ''
    notify.success(t('feedback.replied'))
  } catch (e) {
    notify.fromError(e, { retry: send })
  } finally { sending.value = false }
}
</script>

<template>
  <div class="mx-auto w-full max-w-3xl">
    <UiSkeletonList v-if="ticket.pending.value && !ticket.loaded.value" :rows="3" />
    <UiErrorState v-else-if="ticket.error.value" :error="ticket.error.value" @retry="ticket.refresh()" />
    <template v-else-if="ticket.data.value">
      <div class="card w-full p-5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`feedback.types.${ticket.data.value.type}`) }}</span>
          <span class="chip" :class="TICKET_STATUS_META[ticket.data.value.status].chip"><span class="size-1.5 rounded-full" :class="TICKET_STATUS_META[ticket.data.value.status].dot" />{{ t(`feedback.status.${ticket.data.value.status}`) }}</span>
        </div>
        <h1 class="mt-2 font-display text-xl font-bold">{{ ticket.data.value.subject || t('feedback.noTitle') }}</h1>
        <p class="mt-2 whitespace-pre-line text-sm">{{ ticket.data.value.description }}</p>
        <p class="mt-3 text-xs text-muted">{{ when(ticket.data.value.createdAt) }}<template v-if="ticket.data.value.route"> · {{ ticket.data.value.route }}</template></p>
      </div>

      <ol class="mt-4 grid w-full gap-3" :aria-label="t('adm.fb.thread')">
        <li v-for="r in ticket.data.value.replies" :key="r.id" class="flex gap-3" :class="r.from === 'YOU' ? 'flex-row-reverse' : ''">
          <UiAvatar v-if="r.from === 'YOU'" :name="session.user.value?.name ?? null" :url="session.user.value?.avatarUrl ?? null" :size="32" />
          <span v-else class="grid size-8 shrink-0 place-items-center rounded-full bg-brand-500 text-xs font-bold text-white">P</span>
          <div class="max-w-[85%] rounded-2xl px-4 py-3 text-sm" :class="r.from === 'YOU' ? 'bg-brand-500 text-white' : 'card'">
            <p class="text-xs font-semibold" :class="r.from === 'YOU' ? 'text-white/80' : 'text-muted'">{{ r.from === 'YOU' ? t('feedback.you') : t('feedback.team') }} · {{ when(r.createdAt) }}</p>
            <p class="mt-1 whitespace-pre-line">{{ r.body }}</p>
          </div>
        </li>
      </ol>

      <form v-if="ticket.data.value.canReply" class="card mt-4 w-full p-4" @submit.prevent="send">
        <label class="label" for="fb-reply">{{ t('feedback.reply') }}</label>
        <textarea id="fb-reply" v-model="body" class="input" rows="3" maxlength="4000" :placeholder="t('feedback.replyPh')" />
        <div class="mt-3 flex justify-end">
          <button type="submit" class="btn-primary" :disabled="sending || !body.trim()"><Send class="size-4" />{{ t('feedback.reply') }}</button>
        </div>
      </form>
      <p v-else class="mt-4 rounded-2xl bg-surface-2 p-4 text-sm text-muted">{{ t('feedback.closedNote') }}</p>
    </template>
  </div>
</template>
