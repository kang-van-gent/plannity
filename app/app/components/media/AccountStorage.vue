<script setup lang="ts">
import { AlertTriangle, ArrowRight, HardDrive, Link2, Loader2, PackagePlus, PauseCircle, Trash2 } from '@lucide/vue'
import type { AccountStorage, PaymentOrder, StoragePack } from '~/types'

/**
 * Settings → Storage (plannity-context-backblaze-b2.md Appendix A §9): the signed-in
 * user's pool as a billing owner — used / left / uploading, per-brand use,
 * trash, plan and storage packs with their end dates, and what to do when
 * it's full. Packs can be bought here only once they're switched on.
 */
const { t, locale } = useLocale()
const planLabel = usePlans().name
const api = useApi()
const notify = useNotify()
const q = useQuery(() => api.media.accountStorage())
const s = computed(() => q.data.value)

const pct = (n: number) => (s.value?.limitBytes ? Math.min(100, (n / s.value.limitBytes) * 100) : 100)
const usedPct = computed(() => pct(s.value?.usedBytes ?? 0))
const reservedPct = computed(() => Math.min(100 - usedPct.value, pct(s.value?.reservedBytes ?? 0)))
const tone = computed(() => ({ ok: 'bg-brand-500', warning: 'bg-warning', critical: 'bg-danger', full: 'bg-danger' })[s.value?.level ?? 'ok'])
const date = (iso: string | null | undefined) => (iso ? formatDateTime(iso, locale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const money = (satang: number) => formatTHB(satang, locale.value)
const expiringSoon = computed(() => {
  const e = s.value?.nextGrantExpiry
  return e && Date.parse(e.expiresAt) - Date.now() < 7 * 86400_000 ? e : null
})
const brandMax = computed(() => Math.max(1, ...(s.value?.brands.map((b) => b.bytes) ?? [1])))

// ---- storage packs (only when the server sells them)
const orderLabel = useOrderLabel()
const buying = ref<string | null>(null)
const order = ref<PaymentOrder | null>(null)
async function buy(p: StoragePack) {
  buying.value = p.key
  try { order.value = await api.credits.createOrder({ kind: 'storage_addon', storagePack: p.key }) } catch (e) { notify.fromError(e) } finally { buying.value = null }
}
function onOrderUpdate(o: PaymentOrder) {
  const delivered = o.status === 'paid' && o.fulfilled && !(order.value?.status === 'paid' && order.value?.fulfilled)
  order.value = o
  if (delivered) { notify.success(t('settings.storage.bought')); void q.refresh({ silent: true }) }
}
const packEnd = computed(() => new Date(Date.now() + 30 * 86400_000).toISOString())

// Opened from "Manage storage" (/app/settings#storage): bring the section into view once it has loaded.
const route = useRoute()
watch(s, (v, old) => {
  if (v && !old && route.hash === '#storage') nextTick(() => document.getElementById('storage')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
})
</script>

<template>
  <section id="storage" v-anim class="card card-pad mt-5 scroll-mt-24 space-y-4" data-test="account-storage">
    <div>
      <h2 class="flex items-center gap-2 font-display text-lg font-bold"><HardDrive class="size-5 text-brand-500" />{{ t('settings.storage.title') }}</h2>
      <p class="text-sm text-muted">{{ t('settings.storage.subtitle') }}</p>
    </div>
    <UiErrorState v-if="q.error.value" :error="q.error.value" compact @retry="q.refresh()" />
    <div v-else-if="!s" class="h-28 animate-pulse rounded-2xl bg-surface-2" />
    <template v-else>
      <!-- Usage -->
      <div :data-level="s.level">
        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p class="font-display text-2xl font-bold tabular-nums">{{ t('settings.storage.usedOf', { used: formatStorage(s.usedBytes + s.reservedBytes), limit: formatStorage(s.limitBytes) }) }}</p>
          <p class="text-sm tabular-nums text-muted">{{ t('settings.storage.left', { n: formatStorage(s.availableBytes) }) }}<template v-if="s.reservedBytes"> · {{ t('settings.storage.inProgress', { n: formatStorage(s.reservedBytes) }) }}</template></p>
        </div>
        <div class="mt-2 flex h-3 overflow-hidden rounded-full bg-surface-2" role="progressbar" :aria-valuenow="Math.round(s.percent)" aria-valuemin="0" aria-valuemax="100" :aria-label="t('settings.storage.title')">
          <span class="h-full transition-all duration-500" :class="tone" :style="{ width: `${Math.max(usedPct, s.usedBytes ? 1 : 0)}%` }" />
          <span v-if="s.reservedBytes" class="h-full opacity-40" :class="tone" :style="{ width: `${reservedPct}%` }" />
        </div>
        <p class="mt-1.5 text-xs text-muted">
          {{ t('settings.storage.limitParts', { plan: planLabel(s.planKey), base: formatStorage(s.baseBytes) }) }}<template v-if="s.grantBytes"> {{ t('settings.storage.limitPack', { n: formatStorage(s.grantBytes) }) }}</template>
        </p>
      </div>

      <!-- What needs attention -->
      <p v-if="s.platform.paused || s.platform.full" class="flex items-start gap-2 rounded-2xl bg-warning/15 p-3 text-sm" data-test="storage-platform"><PauseCircle class="mt-0.5 size-4 shrink-0 text-warning" />{{ s.platform.paused ? t('settings.storage.platformPaused') : t('settings.storage.platformFull') }}</p>
      <p v-if="s.overLimit" class="flex items-start gap-2 rounded-2xl bg-danger/10 p-3 text-sm" data-test="storage-over"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-danger" />{{ t('settings.storage.overLimit', { n: formatStorage(s.overByBytes) }) }}</p>
      <p v-else-if="s.level === 'critical' || s.level === 'full'" class="flex items-start gap-2 rounded-2xl bg-danger/10 p-3 text-sm"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-danger" />{{ t('settings.storage.critical', { n: formatStorage(s.availableBytes) }) }}</p>
      <p v-else-if="s.level === 'warning'" class="flex items-start gap-2 rounded-2xl bg-warning/15 p-3 text-sm"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-warning" />{{ t('settings.storage.warning', { pct: Math.round(s.percent) }) }}</p>
      <p v-if="expiringSoon" class="flex items-start gap-2 rounded-2xl bg-warning/15 p-3 text-sm" data-test="storage-expiry"><AlertTriangle class="mt-0.5 size-4 shrink-0 text-warning" />
        {{ s.usedBytes > expiringSoon.limitAfterBytes
          ? t('settings.storage.afterExpiryOver', { date: date(expiringSoon.expiresAt), n: formatStorage(expiringSoon.limitAfterBytes), over: formatStorage(s.usedBytes - expiringSoon.limitAfterBytes) })
          : t('settings.storage.afterExpiry', { date: date(expiringSoon.expiresAt), n: formatStorage(expiringSoon.limitAfterBytes) }) }}
      </p>

      <!-- Per brand -->
      <div>
        <h3 class="mb-2 text-sm font-semibold">{{ t('settings.storage.brands') }}</h3>
        <p v-if="!s.brands.length" class="text-sm text-muted">{{ t('settings.storage.noBrands') }}</p>
        <ul v-else class="divide-y divide-line">
          <li v-for="b in s.brands" :key="b.id" class="flex items-center gap-3 py-2.5" :data-brand-usage="b.id">
            <UiBrandDot :name="b.name" :logo="b.logoUrl" :color="b.color" :size="30" />
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline gap-2">
                <p class="truncate text-sm font-semibold" :class="b.archived && 'text-muted'">{{ b.name }}</p>
                <span class="ml-auto shrink-0 text-xs tabular-nums text-muted">{{ formatStorage(b.bytes) }} · {{ t('settings.storage.files', { n: b.files }) }}<template v-if="b.links"> · {{ t('settings.storage.links', { n: b.links }) }}</template></span>
              </div>
              <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2"><span class="block h-full rounded-full bg-brand-500/70" :style="{ width: `${(b.bytes / brandMax) * 100}%` }" /></div>
            </div>
            <NuxtLink v-tip="t('settings.storage.openLibrary')" :to="`/app/brands/${b.id}/media`" class="btn-ghost btn-sm shrink-0" :aria-label="`${t('settings.storage.openLibrary')} · ${b.name}`"><ArrowRight class="size-4" /></NuxtLink>
          </li>
        </ul>
        <p v-if="s.externalLinks" class="mt-2 flex items-start gap-2 text-xs text-muted" data-test="storage-links"><Link2 class="mt-0.5 size-3.5 shrink-0" />{{ t('settings.storage.externalLinks', { n: s.externalLinks }) }}</p>
        <p v-if="s.trashBytes" class="mt-2 flex items-start gap-2 text-xs text-muted"><Trash2 class="mt-0.5 size-3.5 shrink-0" />{{ t('settings.storage.trash', { n: formatStorage(s.trashBytes), days: s.trashDays }) }}</p>
      </div>

      <!-- Packs in use -->
      <div v-if="s.grants.length">
        <h3 class="mb-2 text-sm font-semibold">{{ t('settings.storage.packs') }}</h3>
        <ul class="space-y-1 text-sm">
          <li v-for="g in s.grants" :key="g.id" class="flex items-center gap-2"><PackagePlus class="size-4 text-brand-500" />{{ t('settings.storage.packLine', { n: formatStorage(g.bytes), date: date(g.expiresAt) }) }}</li>
        </ul>
      </div>

      <!-- More space -->
      <div class="flex flex-wrap gap-2">
        <NuxtLink to="/app/plan" class="btn-secondary btn-sm">{{ t('settings.storage.changePlan') }}</NuxtLink>
      </div>
      <div v-if="s.addons.enabled && s.addons.packs.length" class="rounded-2xl border border-line p-4" data-test="storage-packs">
        <h3 class="flex items-center gap-2 text-sm font-semibold"><PackagePlus class="size-4 text-brand-500" />{{ t('settings.storage.addStorage') }}</h3>
        <div class="mt-3 grid gap-2 sm:grid-cols-2">
          <div v-for="p in s.addons.packs" :key="p.key" class="flex items-center gap-3 rounded-xl bg-surface-2 p-3">
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ t('settings.storage.packTitle', { size: formatStorage(p.bytes) }) }}</p>
              <p class="text-xs text-muted">{{ t('settings.storage.packAfter', { n: formatStorage(s.limitBytes + p.bytes), date: date(packEnd) }) }}</p>
            </div>
            <button type="button" class="btn-primary btn-sm shrink-0" :disabled="!!buying" :data-pack="p.key" @click="buy(p)">
              <Loader2 v-if="buying === p.key" class="size-4 animate-spin" />{{ t('settings.storage.buy', { price: money(p.priceSatang) }) }}
            </button>
          </div>
        </div>
        <p class="mt-2 text-xs text-muted">{{ t('settings.storage.packNote') }}</p>
      </div>
      <p class="text-xs text-muted">{{ t('settings.storage.units') }}</p>
    </template>

    <SidePanel :open="!!order" :title="t('pay.title')" :subtitle="order ? `${orderLabel(order)} · ${order.reference}` : ''" :guard="false" @close="order = null">
      <CreditsPromptPayCheckout v-if="order" :order="order" @update="onOrderUpdate" @restart="order = null" />
    </SidePanel>
  </section>
</template>
