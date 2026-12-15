<script setup lang="ts">
import { AlertCircle, BellOff, Bell, ChevronLeft, ExternalLink, FileText, Flag, Info, LoaderCircle, Lock, Paperclip, RotateCcw, SendHorizontal, Trash2, Wifi, WifiOff, X } from '@lucide/vue'
import type { ChatLine, ChatReportReason } from '~/types/chat'
import { CHAT_REPORT_REASONS } from '~/types/chat'
import { isApiError } from '~/services/api/contract'

// One conversation (04-realtime-chat.md §3): a work room, or an inquiry before the creator is
// hired. Used on /app/messages and inside the assignment workroom. Text plus files/images
// (kept for the staff policy's days); fee, brief, delivery and payment changes stay on the
// workroom's own buttons — the composer says so.
const props = withDefaults(defineProps<{ conversationId: string | null; showBack?: boolean; showAssignmentLink?: boolean }>(), { showBack: false, showAssignmentLink: true })
const emit = defineEmits<{ back: [] }>()
const { t, locale } = useLocale()
const notify = useNotify()
const chat = useChat()
const realtime = useRealtime()
const features = useFeatures()
const id = toRef(props, 'conversationId')
const th = useChatThread(id)
const c = computed(() => th.conversation.value)

// ---- scrolling: stick to the bottom while the reader is there; mark read only when seen
const scroller = ref<HTMLElement | null>(null)
const bottom = ref<HTMLElement | null>(null)
const atBottom = ref(true)
function onScroll() {
  const el = scroller.value
  if (!el) return
  atBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  if (el.scrollTop < 60 && th.hasOlder.value && !th.loadingOlder.value) loadOlder()
}
async function loadOlder() {
  const el = scroller.value
  const before = el ? el.scrollHeight - el.scrollTop : 0
  await th.loadOlder()
  await nextTick()
  if (el) el.scrollTop = el.scrollHeight - before
}
function toBottom(smooth = false) { nextTick(() => bottom.value?.scrollIntoView({ block: 'end', behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' })) }
let observer: IntersectionObserver | null = null
const bottomVisible = ref(false)
onMounted(() => {
  observer = new IntersectionObserver(([e]) => { bottomVisible.value = Boolean(e?.isIntersecting); if (bottomVisible.value) th.markSeen() }, { threshold: 0.1 })
  if (bottom.value) observer.observe(bottom.value)
})
onBeforeUnmount(() => observer?.disconnect())
watch(() => th.lines.value.length, (n, prev) => {
  if (!prev || atBottom.value || th.lines.value[th.lines.value.length - 1]?.mine) toBottom(Boolean(prev))
  if (bottomVisible.value) th.markSeen()
})
watch(id, () => { atBottom.value = true })

// ---- day separators and grouping
// Messages carry full timestamps: group and label days in Bangkok time (formatDate is for date-only values).
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const dayKey = (iso: string) => dayFmt.format(new Date(iso))
const rows = computed(() => th.lines.value.map((l, i, all) => {
  const prev = all[i - 1]
  return {
    line: l,
    day: !prev || dayKey(prev.createdAt) !== dayKey(l.createdAt) ? formatDateTime(l.createdAt, locale.value, { weekday: 'short', day: 'numeric', month: 'short' }) : null,
    // Name + avatar on the first message of a run from the same person.
    head: !prev || prev.mine !== l.mine || prev.sender.name !== l.sender.name || prev.sender.side !== l.sender.side || dayKey(prev.createdAt) !== dayKey(l.createdAt),
    unreadMark: Boolean(c.value) && l.status === 'sent' && !l.mine && l.seq === firstUnreadSeq.value,
  }
}))
// The "new messages" divider stays where it was when the thread opened.
const firstUnreadSeq = ref<number | null>(null)
watch(() => c.value?.id, () => {
  const cv = c.value
  firstUnreadSeq.value = null
  if (!cv || !cv.unread) return
  watch(() => th.lines.value, (ls) => {
    const first = ls.find((l) => l.status === 'sent' && !l.mine && l.seq > cv.lastReadSeq)
    if (first && firstUnreadSeq.value === null) firstUnreadSeq.value = first.seq
  }, { immediate: true, once: true })
})
const time = (iso: string) => formatDateTime(iso, locale.value, { hour: '2-digit', minute: '2-digit' })
const sideLabel = (side: string) => t(`ch.side.${side}`)

// ---- composer
const draft = ref('')
const sending = ref(false)
const max = computed(() => c.value?.maxLength ?? 2000)
const count = computed(() => [...draft.value].length)
const tooLong = computed(() => count.value > max.value)
const box = ref<HTMLTextAreaElement | null>(null)
function autosize() {
  const el = box.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 200)}px`
}
watch(draft, () => nextTick(autosize))
watch(id, () => { draft.value = '' })
async function submit() {
  const text = draft.value.trim()
  if (tooLong.value || !c.value?.canSend) return
  if (staged.value) {
    const file = staged.value
    staged.value = null
    draft.value = ''
    toBottom(true)
    try { await th.sendFile(file, text || undefined) } catch (e) { explain(e) }
    return
  }
  if (!text) return
  draft.value = ''
  toBottom(true)
  try { await th.send(text) } catch (e) { explain(e) }
}

// ---- files: pick, paste or drop one file; it is sent with the text as its caption
const staged = ref<File | null>(null)
const picker = ref<HTMLInputElement | null>(null)
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/jpeg,image/png,image/webp,image/heic'
const OK_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/
const canAttach = computed(() => Boolean(c.value?.canSend && c.value.attachments?.enabled))
function stage(file: File | null | undefined) {
  if (!file || !c.value) return
  const max = (c.value.attachments?.maxMb ?? 10) * 1_000_000
  const typeOk = OK_TYPES.test(file.type) || /\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name)
  if (!typeOk) return notify.warning(t('ch.errors.FILE_TYPE'))
  if (file.size > max) return notify.warning(t('ch.errors.FILE_TOO_LARGE', { mb: c.value.attachments.maxMb }))
  staged.value = file
  nextTick(() => box.value?.focus())
}
function onPick(e: Event) { const input = e.target as HTMLInputElement; stage(input.files?.[0]); input.value = '' }
function onPaste(e: ClipboardEvent) {
  if (!canAttach.value) return
  const f = [...(e.clipboardData?.files ?? [])][0]
  if (f) { e.preventDefault(); stage(f) }
}
const dragging = ref(false)
function onDrop(e: DragEvent) { dragging.value = false; if (canAttach.value) stage(e.dataTransfer?.files?.[0]) }
watch(id, () => { staged.value = null })
// Touch keyboards have no Shift+Enter: there Enter is a new line and the button sends.
const touch = ref(false)
onMounted(() => { touch.value = window.matchMedia('(pointer: coarse)').matches })
function onKey(e: KeyboardEvent) {
  // Enter sends; Shift+Enter is a new line; never while an IME is composing (Thai input).
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch.value) { e.preventDefault(); submit() }
}
async function retry(l: ChatLine) { try { await th.retry(l) } catch (e) { explain(e) } }
function explain(e: unknown) {
  if (!isApiError(e)) return notify.warning(t('ch.errors.NETWORK'))
  const known = ['CHAT_READ_ONLY', 'CHAT_RESTRICTED', 'MESSAGE_TOO_LONG', 'IDEMPOTENCY_CONFLICT', 'RATE_LIMITED', 'FORBIDDEN', 'ACCOUNT_SUSPENDED', 'FILE_TYPE', 'FILE_TOO_LARGE', 'STORAGE_UNAVAILABLE']
  if (known.includes(e.code)) return notify.warning(t(`ch.errors.${e.code}`, { mb: c.value?.attachments?.maxMb ?? 10 }))
  notify.fromError(e)
}
const failText = (l: ChatLine) => t(`ch.errors.${l.errorCode && ['CHAT_READ_ONLY', 'CHAT_RESTRICTED', 'MESSAGE_TOO_LONG', 'RATE_LIMITED', 'FORBIDDEN', 'ACCOUNT_SUSPENDED', 'FILE_TYPE', 'FILE_TOO_LARGE', 'STORAGE_UNAVAILABLE'].includes(l.errorCode) ? l.errorCode : 'NETWORK'}`, { mb: c.value?.attachments?.maxMb ?? 10 })

// ---- mute
const muting = ref(false)
async function toggleMute() {
  if (!c.value || muting.value) return
  muting.value = true
  try {
    const r = await chat.mute(c.value.id, !c.value.muted)
    th.conversation.value = { ...c.value, muted: r.muted, mutedUntil: r.mutedUntil }
    notify.success(t(r.muted ? 'ch.muted' : 'ch.unmuted'))
  } catch (e) { notify.fromError(e) } finally { muting.value = false }
}

// ---- report
const reporting = ref<ChatLine | null>(null)
const reason = ref<ChatReportReason>('HARASSMENT')
const reportNote = ref('')
const reportBusy = ref(false)
const reported = ref(false)
function openReport(l: ChatLine) { reporting.value = l; reason.value = 'HARASSMENT'; reportNote.value = ''; reported.value = false }
async function sendReport() {
  if (!c.value || !reporting.value || reportBusy.value) return
  reportBusy.value = true
  try {
    await chat.report(c.value.id, reporting.value.id, { reasonCode: reason.value, description: reportNote.value.trim() || undefined })
    reported.value = true
  } catch (e) { notify.fromError(e) } finally { reportBusy.value = false }
}

const workTone: Record<string, string> = { INQUIRY: 'bg-sun/15 text-amber-700 dark:text-sun', ACTIVE: 'bg-success/12 text-success', COMPLETED: 'bg-sky/15 text-sky-700 dark:text-sky', CANCELLED: 'bg-slate-500/10 text-muted' }
const connection = computed(() => (!features.realtime ? 'polling' : realtime.live.value ? 'live' : 'reconnecting'))
</script>

<template>
  <section class="flex h-full min-h-0 flex-col" :aria-label="t('ch.thread')">
    <UiErrorState v-if="th.error.value" class="m-4" :error="(th.error.value as never)" @retry="th.load()" />
    <div v-else-if="!c" class="flex-1 p-4"><UiSkeletonList :rows="4" /></div>
    <template v-else>
      <!-- header -->
      <header class="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
        <button v-if="showBack" type="button" class="btn-icon -ml-2 lg:hidden" :aria-label="t('common.back')" @click="emit('back')"><ChevronLeft class="size-5" /></button>
        <UiAvatar :name="c.counterparty.name" :url="c.counterparty.avatarUrl" :size="40" :shape="c.counterparty.side === 'hiring' ? 'square' : 'circle'" />
        <div class="min-w-0 flex-1">
          <p class="flex items-center gap-2 truncate font-display font-bold">
            <span class="truncate">{{ c.counterparty.name }}</span>
            <span class="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[0.6875rem] font-semibold text-muted">{{ sideLabel(c.counterparty.side) }}</span>
          </p>
          <p class="flex items-center gap-2 truncate text-xs text-muted">
            <span class="truncate">{{ c.campaignTitle }}</span>
            <span class="shrink-0 rounded-full px-2 py-0.5 text-[0.625rem] font-bold" :class="workTone[c.workStatus]">{{ t(`ch.work.${c.workStatus}`) }}</span>
            <span v-if="c.type === 'INQUIRY'" class="shrink-0 text-[0.625rem]">{{ c.applicationStatus ? t(`cb.appStatus.${c.applicationStatus}`) : t('ch.notApplied') }}</span>
          </p>
        </div>
        <span class="hidden items-center gap-1 text-[0.6875rem] font-semibold sm:flex" :class="connection === 'live' ? 'text-success' : 'text-muted'" :title="t(`ch.connection.${connection}`)">
          <Wifi v-if="connection === 'live'" class="size-3.5" /><WifiOff v-else class="size-3.5" />{{ t(`ch.connectionShort.${connection}`) }}
        </span>
        <button type="button" class="btn-icon" :disabled="muting" :aria-label="t(c.muted ? 'ch.unmute' : 'ch.mute')" v-tip="t(c.muted ? 'ch.unmute' : 'ch.mute')" @click="toggleMute">
          <BellOff v-if="c.muted" class="size-4" /><Bell v-else class="size-4" />
        </button>
        <NuxtLink v-if="showAssignmentLink" :to="c.assignmentLink" class="btn-secondary btn-sm"><ExternalLink class="size-4" /><span class="hidden sm:inline">{{ t(c.type === 'INQUIRY' ? 'ch.openCampaign' : 'ch.openWorkroom') }}</span></NuxtLink>
      </header>

      <!-- messages -->
      <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" role="log" aria-live="polite" :aria-label="t('ch.messages')" @scroll.passive="onScroll">
        <p class="mx-auto mb-4 flex max-w-md items-start gap-2 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
          <Info class="mt-0.5 size-3.5 shrink-0" />{{ c.type === 'INQUIRY' ? t(c.myRole === 'hiring' ? 'ch.inquiryHiring' : 'ch.inquiryCreator') : t(c.myRole === 'hiring' ? 'ch.historyHiring' : 'ch.historyCreator') }}
        </p>
        <div v-if="th.loadingOlder.value" class="mb-3 flex justify-center"><LoaderCircle class="size-4 animate-spin text-muted" /></div>
        <button v-else-if="th.hasOlder.value" type="button" class="btn-ghost btn-sm mx-auto mb-3 flex" @click="loadOlder">{{ t('ch.older') }}</button>
        <UiEmptyState v-if="!th.loading.value && !th.lines.value.length" :title="t('ch.emptyThread')" :message="t('ch.emptyThreadBody')" />
        <ol class="space-y-0.5">
          <li v-for="r in rows" :key="r.line.clientMessageId && r.line.status !== 'sent' ? r.line.clientMessageId : r.line.id">
            <p v-if="r.day" class="my-3 text-center text-[0.6875rem] font-semibold uppercase tracking-wide text-muted">{{ r.day }}</p>
            <p v-if="r.unreadMark" class="my-3 flex items-center gap-2 text-[0.6875rem] font-bold uppercase tracking-wide text-pink"><span class="h-px flex-1 bg-pink/40" />{{ t('ch.newMessages') }}<span class="h-px flex-1 bg-pink/40" /></p>
            <div class="group flex items-end gap-2" :class="[r.line.mine ? 'flex-row-reverse' : '', r.head ? 'mt-3' : '']">
              <div class="w-8 shrink-0">
                <UiAvatar v-if="!r.line.mine && r.head" :name="r.line.sender.name" :url="r.line.sender.avatarUrl" :size="32" />
              </div>
              <div class="flex min-w-0 max-w-[80%] flex-col" :class="r.line.mine ? 'items-end' : 'items-start'">
                <p v-if="r.head && !r.line.mine" class="mb-0.5 px-1 text-[0.6875rem] font-semibold text-muted">
                  {{ r.line.sender.name || t('ch.someone') }} · {{ r.line.sender.side === 'hiring' && r.line.sender.brand ? r.line.sender.brand : sideLabel(r.line.sender.side) }}
                </p>
                <div class="rounded-2xl px-3.5 py-2 text-sm" :class="[
                  r.line.hidden ? 'border border-dashed border-line bg-transparent italic text-muted'
                  : r.line.mine ? 'bg-brand-500 text-white' : 'bg-surface-2 text-fg',
                  r.line.status === 'pending' ? 'opacity-70' : '', r.line.status === 'failed' ? 'ring-2 ring-danger/50' : '']">
                  <span v-if="r.line.hidden" class="inline-flex items-center gap-1.5"><Lock class="size-3.5" />{{ t('ch.hiddenMessage') }}</span>
                  <template v-else-if="r.line.attachment">
                    <ChatAttachment :att="r.line.attachment" :mine="r.line.mine" :local-preview="r.line.localPreview" :pending="r.line.status !== 'sent'" />
                    <ChatMessageText v-if="r.line.bodyText" class="mt-1.5 block" :text="r.line.bodyText" />
                  </template>
                  <ChatMessageText v-else :text="r.line.bodyText ?? ''" />
                </div>
                <p class="mt-0.5 flex items-center gap-2 px-1 text-[0.625rem] text-muted">
                  <template v-if="r.line.status === 'pending'"><LoaderCircle class="size-3 animate-spin" />{{ t(r.line.localFile ? 'ch.files.uploading' : 'ch.sending') }}</template>
                  <template v-else-if="r.line.status === 'failed'">
                    <span class="inline-flex items-center gap-1 text-danger"><AlertCircle class="size-3" />{{ failText(r.line) }}</span>
                    <button type="button" class="inline-flex items-center gap-0.5 font-semibold text-fg hover:underline" @click="retry(r.line)"><RotateCcw class="size-3" />{{ t('ch.retry') }}</button>
                    <button type="button" class="inline-flex items-center gap-0.5 hover:underline" :aria-label="t('ch.discard')" @click="th.discard(r.line)"><Trash2 class="size-3" /></button>
                  </template>
                  <template v-else>
                    <time :datetime="r.line.createdAt">{{ time(r.line.createdAt) }}</time>
                    <button v-if="!r.line.mine && !r.line.hidden" type="button" class="inline-flex items-center gap-0.5 opacity-0 transition hover:text-danger focus-visible:opacity-100 group-hover:opacity-100" :aria-label="t('ch.report')" @click="openReport(r.line)">
                      <Flag class="size-3" />{{ t('ch.report') }}
                    </button>
                  </template>
                </p>
              </div>
            </div>
          </li>
        </ol>
        <div ref="bottom" class="h-px" />
      </div>

      <!-- composer -->
      <footer class="shrink-0 border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3">
        <p v-if="!c.canSend" class="flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-sm text-muted">
          <Lock class="mt-0.5 size-4 shrink-0" />
          <span>{{ t(`ch.cannotSend.${c.cannotSendReason ?? 'READ_ONLY'}`) }} <NuxtLink v-if="c.cannotSendReason === 'RESTRICTED' || c.cannotSendReason === 'SUSPENDED'" to="/app/feedback" class="font-semibold text-fg underline">{{ t('ch.contactSupport') }}</NuxtLink></span>
        </p>
        <form v-else class="relative" @submit.prevent="submit" @dragover.prevent="dragging = canAttach" @dragleave="dragging = false" @drop.prevent="onDrop">
          <div v-if="dragging" class="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-brand-400 bg-brand-500/10 text-sm font-semibold text-brand-600 dark:text-brand-300">{{ t('ch.files.drop') }}</div>
          <div v-if="staged" class="mb-2 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
            <FileText class="size-4 shrink-0 text-brand-500" />
            <span class="min-w-0 flex-1 truncate font-semibold">{{ staged.name }}</span>
            <span class="shrink-0 text-xs text-muted">{{ formatBytes(staged.size) }}</span>
            <button type="button" class="btn-icon -my-1 p-1" :aria-label="t('ch.files.remove')" @click="staged = null"><X class="size-4" /></button>
          </div>
          <div class="flex items-end gap-2">
            <template v-if="canAttach">
              <input ref="picker" type="file" class="sr-only" :accept="ACCEPT" tabindex="-1" aria-hidden="true" @change="onPick">
              <button type="button" class="btn-icon size-11 shrink-0 justify-center p-0" :aria-label="t('ch.files.attach')" v-tip="t('ch.files.attachHint', { mb: c.attachments.maxMb })" @click="picker?.click()"><Paperclip class="size-5" /></button>
            </template>
            <label class="sr-only" for="chat-box">{{ t('ch.placeholder') }}</label>
            <textarea id="chat-box" ref="box" v-model="draft" rows="1" class="input max-h-[200px] min-h-[2.75rem] flex-1 resize-none py-2.5 leading-snug" :placeholder="staged ? t('ch.files.caption') : t(touch ? 'ch.placeholderTouch' : 'ch.placeholder')" :aria-invalid="tooLong" :disabled="sending" @keydown="onKey" @paste="onPaste" />
            <button type="submit" class="btn-primary size-11 shrink-0 justify-center p-0" :disabled="(!draft.trim() && !staged) || tooLong" :aria-label="t('ch.send')"><SendHorizontal class="size-5" /></button>
          </div>
        </form>
        <div class="mt-1.5 flex items-start justify-between gap-3 text-[0.6875rem] text-muted">
          <p>{{ t('ch.guidance') }}<template v-if="canAttach"> {{ t('ch.files.policy', { days: c.attachments.days }) }}</template></p>
          <p v-if="c.canSend && count > max * 0.8" class="shrink-0 tabular-nums" :class="tooLong && 'font-bold text-danger'">{{ count }}/{{ max }}</p>
        </div>
      </footer>
    </template>

    <SidePanel :open="Boolean(reporting)" size="sm" :title="t('ch.reportTitle')" :guard="false" @close="reporting = null">
      <div v-if="reported" class="space-y-3">
        <p class="font-semibold">{{ t('ch.reportSent') }}</p>
        <p class="text-sm text-muted">{{ t('ch.reportSentBody') }}</p>
        <NuxtLink to="/app/feedback" class="btn-secondary w-full">{{ t('ch.contactSupport') }}</NuxtLink>
        <button type="button" class="btn-primary w-full" @click="reporting = null">{{ t('common.close') }}</button>
      </div>
      <form v-else class="space-y-4" @submit.prevent="sendReport">
        <blockquote v-if="reporting?.bodyText" class="line-clamp-4 rounded-xl border-l-4 border-line bg-surface-2 px-3 py-2 text-sm text-muted">{{ reporting.bodyText }}</blockquote>
        <fieldset class="space-y-1.5">
          <legend class="label">{{ t('ch.reportReason') }}</legend>
          <label v-for="r in CHAT_REPORT_REASONS" :key="r" class="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm hover:bg-surface-2">
            <input v-model="reason" type="radio" name="chat-report-reason" :value="r" class="size-4 accent-brand-500">{{ t(`ch.reasons.${r}`) }}
          </label>
        </fieldset>
        <div>
          <label class="label" for="chat-report-note">{{ t('ch.reportNote') }}</label>
          <textarea id="chat-report-note" v-model="reportNote" rows="3" maxlength="500" class="input" />
        </div>
        <p class="text-xs text-muted">{{ t('ch.reportPrivacy') }}</p>
        <button type="submit" class="btn-primary w-full" :disabled="reportBusy"><Flag class="size-4" />{{ t('ch.reportSubmit') }}</button>
      </form>
    </SidePanel>
  </section>
</template>
