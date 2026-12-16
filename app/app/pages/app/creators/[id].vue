<script setup lang="ts">
import type { ApiError } from '~/services/api/contract'
import { Bookmark, BookmarkCheck, Send, UserRoundX } from '@lucide/vue'
import { isApiError } from '~/services/api/contract'
import type { DirectoryCreator } from '~/types/discovery'

// One listed creator (spec §8.3). Unlisted / hidden / unknown all look the same: not found.
definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const route = useRoute()
const d = useDiscovery()
const brands = useBrands()
const notify = useNotify()
const telemetry = useTelemetry()
const id = computed(() => String(route.params.id))

const manage = computed(() => brands.active.value.filter((b) => !b.locked && ['owner', 'admin', 'editor'].includes(b.myRole)))
const brandId = computed(() => (manage.value.find((b) => b.id === brands.currentBrandId.value) ?? manage.value[0])?.id ?? null)
const c = ref<DirectoryCreator | null>(null)
const error = ref<ApiError | null>(null)
const notFound = ref(false)
async function load() {
  error.value = null
  try {
    c.value = await d.creator(id.value, brandId.value)
  } catch (e) {
    if (isApiError(e) && e.status === 404) notFound.value = true
    else error.value = asApiError(e)
  }
}
onMounted(async () => {
  await brands.load().catch(() => null)
  await load()
  if (c.value) telemetry.track('creator_profile_viewed', { entry_point: typeof route.query.from === 'string' && /^[a-z_]{1,30}$/.test(route.query.from) ? route.query.from : 'directory' })
})
useSeoMeta({ title: () => c.value?.displayName ?? t('cbd.directory.title') })

const canAct = computed(() => d.invitationsOn.value && !!brandId.value && !!c.value && !c.value.isSelf)
useHideTabBar(() => canAct.value)
const saving = ref(false)
async function toggleSave() {
  if (!c.value || !brandId.value) return
  saving.value = true
  try {
    const r = c.value.shortlisted ? await d.unsave(brandId.value, c.value.id) : await d.save(brandId.value, c.value.id)
    c.value.shortlisted = r.shortlisted
    notify.success(r.shortlisted ? t('cbd.shortlist.saved') : t('cbd.shortlist.removed'))
  } catch (e) { notify.fromError(e) } finally { saving.value = false }
}
const inviting = ref(false)
function sent(campaignId: string) {
  if (c.value) c.value.pendingInvitations = [...(c.value.pendingInvitations ?? []), { campaignId, expiresAt: null }]
}
</script>

<template>
  <div class="mx-auto w-full max-w-3xl">
    <UiBackButton fallback="/app/creators" :label="t('cbd.directory.title')" class="mb-3" />
    <UiEmptyState v-if="notFound" :icon="UserRoundX" :title="t('cbd.creator.notFound')" :message="t('cbd.creator.notFoundBody')">
      <NuxtLink to="/app/creators" class="btn-secondary">{{ t('cbd.directory.title') }}</NuxtLink>
    </UiEmptyState>
    <UiErrorState v-else-if="error" :error="error" @retry="load" />
    <UiSkeletonList v-else-if="!c" :rows="4" />
    <template v-else>
      <section v-anim class="card card-pad"><CbCreatorProfileView :c="c" /></section>
      <p v-if="c.isSelf" class="mt-4 rounded-2xl bg-surface-2 p-3 text-sm text-muted">{{ t('cbd.creator.isSelf') }}</p>
      <CbStickyActions v-if="canAct">
        <button type="button" class="btn-secondary min-h-11 flex-1 sm:flex-none" :disabled="saving" :aria-pressed="c.shortlisted" @click="toggleSave">
          <component :is="c.shortlisted ? BookmarkCheck : Bookmark" class="size-4" />{{ c.shortlisted ? t('cbd.shortlist.savedLabel') : t('cbd.shortlist.save') }}
        </button>
        <button type="button" class="btn-primary min-h-11 flex-1 sm:flex-none" @click="inviting = true"><Send class="size-4" />{{ t('cbd.invite.cta') }}</button>
      </CbStickyActions>
      <p v-if="c.pendingInvitations?.length" class="mt-3 text-sm text-muted">{{ t('cbd.creator.pending', { n: c.pendingInvitations.length }) }}</p>
      <CbInvitePanel :open="inviting" :creator="c" :brand-id="brandId" @close="inviting = false" @sent="sent" />
    </template>
  </div>
</template>
