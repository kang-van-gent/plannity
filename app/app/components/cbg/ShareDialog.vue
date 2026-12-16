<script setup lang="ts">
import { Copy, ExternalLink, LoaderCircle, Share2 } from '@lucide/vue'
import type { Campaign } from '~/types/campboard'

// Share a published campaign: copy the link, the phone's share sheet, LINE / Facebook / X.
// With public apply on, opening this turns the campaign's public link on (that is what sharing means)
// and shares /campaign/<slug>; otherwise the older public listing /c/<id> is shared.
const props = defineProps<{ open: boolean; campaign: Campaign; justPublished?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useLocale()
const g = useGrowth()
const notify = useNotify()
const telemetry = useTelemetry()

const url = ref('')
const loading = ref(false)
async function prepare() {
  url.value = ''
  const origin = location.origin
  if (!g.publicApplyOn.value) { url.value = `${origin}/c/${props.campaign.id}`; return }
  loading.value = true
  try {
    let s = await g.share(props.campaign.id)
    if ((!s.publicLink || !s.slug) && s.canManage) s = await g.saveShare(props.campaign.id, { publicLink: true })
    url.value = s.publicLink && s.slug ? shareUrl(origin, s.slug, { source: 'share', medium: 'owner' }) : `${origin}/c/${props.campaign.id}`
  } catch (e) {
    notify.fromError(e)
    url.value = `${origin}/c/${props.campaign.id}`
  } finally { loading.value = false }
}
watch(() => props.open, (o) => { if (o) void prepare() }, { immediate: true })

const text = computed(() => t('cbg.shareDialog.text', { title: props.campaign.brief.title }))
const enc = encodeURIComponent
const channels = computed(() => [
  { key: 'line', label: 'LINE', href: `https://social-plugins.line.me/lineit/share?url=${enc(url.value)}&text=${enc(text.value)}`, cls: 'bg-[#06C755] text-white' },
  { key: 'facebook', label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url.value)}`, cls: 'bg-[#1877F2] text-white' },
  { key: 'x', label: 'X', href: `https://twitter.com/intent/tweet?url=${enc(url.value)}&text=${enc(text.value)}`, cls: 'bg-black text-white' },
])
const canNative = computed(() => import.meta.client && typeof navigator !== 'undefined' && 'share' in navigator)
function track(channel: string) { telemetry.track('campaign_shared', { channel }, { entityId: props.campaign.id }) }
async function copy() {
  try { await navigator.clipboard.writeText(url.value); notify.success(t('cbg.share.copied')); track('copy') } catch { /* no clipboard */ }
}
async function native() {
  try { await navigator.share({ title: props.campaign.brief.title, text: text.value, url: url.value }); track('native') } catch { /* cancelled */ }
}
</script>

<template>
  <SidePanel :open="open" size="sm" :title="justPublished ? t('cbg.shareDialog.publishedTitle') : t('cbg.shareDialog.title')" :subtitle="campaign.brief.title" :guard="false" @close="emit('close')">
    <div class="space-y-4">
      <p class="text-sm text-muted">{{ t('cbg.shareDialog.hint') }}</p>
      <div v-if="loading || !url" class="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted"><LoaderCircle class="size-4 animate-spin" />{{ t('cbg.shareDialog.making') }}</div>
      <template v-else>
        <div class="flex items-center gap-2">
          <code class="min-w-0 flex-1 truncate rounded-xl bg-surface-2 px-3 py-2 text-sm">{{ url }}</code>
          <button type="button" class="btn-primary btn-sm" @click="copy"><Copy class="size-4" />{{ t('cbg.share.copy') }}</button>
        </div>
        <button v-if="canNative" type="button" class="btn-secondary w-full" @click="native"><Share2 class="size-4" />{{ t('cbg.shareDialog.native') }}</button>
        <div class="grid grid-cols-3 gap-2">
          <a v-for="ch in channels" :key="ch.key" :href="ch.href" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-9 items-center justify-center rounded-xl px-3 py-1.5 text-sm font-semibold transition hover:brightness-110" :class="ch.cls" @click="track(ch.key)">{{ ch.label }}</a>
        </div>
        <a :href="url" target="_blank" rel="noopener" class="btn-ghost btn-sm w-full justify-center"><ExternalLink class="size-4" />{{ t('cbg.share.open') }}</a>
      </template>
    </div>
  </SidePanel>
</template>
