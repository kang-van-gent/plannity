<script setup lang="ts">
import { Archive, MessagesSquare } from '@lucide/vue'
import type { ChatConversationSummary } from '~/types/chat'

// Workroom messages (04-realtime-chat.md §3): conversations with your brand teams or assigned
// creators. Desktop: list + thread side by side. Phone: the list, then the thread on its own.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
useSeoMeta({ title: () => t('ch.title') })
const route = useRoute()
const router = useRouter()
const chat = useChat()
const activeId = computed(() => (typeof route.params.id === 'string' && route.params.id ? route.params.id : null))

// Filters persist for the session: the list and a room are separate page instances, so
// Back from a room would otherwise reset them.
const filters = useState('ch-inbox-filters', () => ({ unreadOnly: false, archived: false, mode: '' as '' | 'creator' | 'hiring' }))
const unreadOnly = computed({ get: () => filters.value.unreadOnly, set: (v) => { filters.value.unreadOnly = v } })
const archived = computed({ get: () => filters.value.archived, set: (v) => { filters.value.archived = v } })
const mode = computed({ get: () => filters.value.mode, set: (v) => { filters.value.mode = v } })
// Phones: an open room is a full-screen layer sized to the visual viewport (composer stays
// above the keyboard); the tab bar steps aside.
useHideTabBar(() => !!activeId.value)
useVisualViewport()
const items = ref<ChatConversationSummary[]>([])
const nextCursor = ref<string | null>(null)
const loading = ref(false)
const loaded = ref(false)
const failed = ref<unknown>(null)

async function load(more = false) {
  if (!chat.enabled.value) return
  loading.value = true
  failed.value = null
  try {
    const page = await chat.list({ cursor: more ? nextCursor.value : null, unread: unreadOnly.value, archived: archived.value, mode: mode.value })
    items.value = more ? [...items.value, ...page.items.filter((x) => !items.value.some((y) => y.id === x.id))] : page.items
    nextCursor.value = page.nextCursor
    loaded.value = true
  } catch (e) { failed.value = e } finally { loading.value = false }
}
onMounted(() => load())
watch([unreadOnly, archived, mode], () => load())
// Live: any change hint (new message, read elsewhere) refreshes the first page quietly.
let timer: ReturnType<typeof setTimeout> | undefined
watch(chat.version, () => { clearTimeout(timer); timer = setTimeout(() => load(), 400) })
// Opening a thread updates its unread count in the list.
watch(chat.unread, () => { if (loaded.value) { clearTimeout(timer); timer = setTimeout(() => load(), 400) } })

const modeOptions = computed(() => [
  { value: '', label: t('ch.modes.all') },
  { value: 'hiring', label: t('ch.modes.hiring') },
  { value: 'creator', label: t('ch.modes.creator') },
])
</script>

<template>
  <div class="w-full">
    <UiPageHeader :title="t('ch.title')" :subtitle="t('ch.subtitle')" :class="activeId ? 'max-lg:hidden' : ''" />
    <div v-anim class="card grid h-[calc(100dvh-13rem)] min-h-[28rem] overflow-hidden lg:h-[calc(100dvh-14rem)] lg:grid-cols-[22rem_minmax(0,1fr)]"
      :class="activeId ? 'max-lg:fixed max-lg:inset-x-0 max-lg:top-[var(--vvt,0px)] max-lg:z-[60] max-lg:h-[var(--vvh,100dvh)] max-lg:min-h-0 max-lg:rounded-none max-lg:border-0 max-lg:pt-[env(safe-area-inset-top)]' : ''">
      <!-- list -->
      <aside class="flex min-h-0 flex-col border-line lg:border-r" :class="activeId ? 'max-lg:hidden' : ''">
        <div class="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <UiSelect v-model="mode" :options="modeOptions" :aria-label="t('ch.modes.label')" class="min-w-0 flex-1" />
          <button type="button" class="btn-sm rounded-full px-3" :class="unreadOnly ? 'btn-primary' : 'btn-secondary'" :aria-pressed="unreadOnly" @click="unreadOnly = !unreadOnly">{{ t('ch.unreadOnly') }}</button>
          <button type="button" class="btn-icon" :class="archived ? 'bg-surface-2 text-fg' : ''" :aria-pressed="archived" :aria-label="t('ch.archived')" v-tip="t('ch.archived')" @click="archived = !archived"><Archive class="size-4" /></button>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <p v-if="archived" class="border-b border-line bg-surface-2 px-4 py-2 text-xs text-muted">{{ t('ch.archivedHint') }}</p>
          <UiErrorState v-if="failed" compact class="m-4" :error="(failed as never)" @retry="load()" />
          <div v-else-if="!loaded" class="p-4"><UiSkeletonList :rows="5" /></div>
          <UiEmptyState v-else-if="!items.length" class="m-4" :icon="MessagesSquare" :title="t(unreadOnly ? 'ch.emptyUnread' : 'ch.empty')" :message="t('ch.emptyBody')" />
          <template v-else>
            <ChatConversationList :items="items" :active-id="activeId" />
            <button v-if="nextCursor" type="button" class="btn-ghost btn-sm mx-auto my-3 flex" :disabled="loading" @click="load(true)">{{ t('ch.more') }}</button>
          </template>
        </div>
      </aside>
      <!-- thread -->
      <div class="min-h-0 min-w-0" :class="activeId ? '' : 'max-lg:hidden'">
        <ChatThread v-if="activeId" :conversation-id="activeId" show-back @back="router.push('/app/messages')" />
        <div v-else class="grid h-full place-items-center p-6">
          <UiEmptyState :icon="MessagesSquare" :title="t('ch.pick')" :message="t('ch.pickBody')" />
        </div>
      </div>
    </div>
  </div>
</template>
