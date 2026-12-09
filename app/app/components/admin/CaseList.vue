<script setup lang="ts">
import { ClipboardList, RefreshCw } from '@lucide/vue'
import type { CaseType, ReviewCaseRow } from '~/types/admin'
import type { Page } from '~/types/support'

// Paginated review cases with type/status/owner filters. Server filters by the staff role already.
const props = defineProps<{ endpoint: string; types: CaseType[] }>()
const { t } = useLocale()
const admin = useAdmin()
const route = useRoute()
const type = ref<string>((route.query.type as string) || '')
const status = ref<string>('open')
const assigned = ref<string>('')
const items = ref<ReviewCaseRow[]>([])
const cursor = ref<string | null>(null)
const loading = ref(false)
const loaded = ref(false)
const failed = ref<unknown>(null)

const query = (c?: string | null) => new URLSearchParams(Object.entries({ type: type.value, status: status.value, assigned: assigned.value, cursor: c ?? '' }).filter(([, v]) => v)).toString()
async function load(more = false) {
  loading.value = true
  failed.value = null
  try {
    const page = await admin.call<Page<ReviewCaseRow>>(`${props.endpoint}?${query(more ? cursor.value : null)}`)
    items.value = more ? [...items.value, ...page.items] : page.items
    cursor.value = page.nextCursor
    loaded.value = true
  } catch (e) { failed.value = e } finally { loading.value = false }
}
watch([type, status, assigned], () => load())
onMounted(() => load())

const typeOptions = computed(() => [{ value: '', label: t('adm.shell.all') }, ...props.types.map((x) => ({ value: x, label: t(`adm.caseType.${x}`) }))])
const statusOptions = computed(() => [{ value: 'open', label: t('adm.reviews.open') }, { value: 'closed', label: t('adm.reviews.closed') }])
const assignedOptions = computed(() => [{ value: '', label: t('adm.reviews.anyone') }, { value: 'me', label: t('adm.reviews.mine') }, { value: 'none', label: t('adm.reviews.unassigned') }])
const activeCount = computed(() => [type.value, assigned.value].filter(Boolean).length + (status.value !== 'open' ? 1 : 0))
function clear() { type.value = ''; status.value = 'open'; assigned.value = '' }
const syncing = ref(false)
async function reconcile() {
  syncing.value = true
  try { await admin.call('reviews/reconcile', { method: 'POST' }); useNotify().success(t('adm.reviews.reconciled')); await load() } catch (e) { admin.explain(e) } finally { syncing.value = false }
}
defineExpose({ load })
</script>

<template>
  <div class="w-full">
    <UiFilterBar card :active-count="activeCount" @clear="clear">
      <template #filters="{ mobile }">
        <UiFilterField v-if="types.length > 1" :label="t('adm.reviews.type')" :mobile="mobile"><UiSelect v-model="type" :size="mobile ? 'md' : 'pill'" :active="!!type" :aria-label="t('adm.reviews.type')" :options="typeOptions" /></UiFilterField>
        <UiFilterField :label="t('adm.reviews.status')" :mobile="mobile"><UiSelect v-model="status" :size="mobile ? 'md' : 'pill'" :active="status !== 'open'" :aria-label="t('adm.reviews.status')" :options="statusOptions" /></UiFilterField>
        <UiFilterField :label="t('adm.reviews.assigned')" :mobile="mobile"><UiSelect v-model="assigned" :size="mobile ? 'md' : 'pill'" :active="!!assigned" :aria-label="t('adm.reviews.assigned')" :options="assignedOptions" /></UiFilterField>
      </template>
      <template #extra>
        <button type="button" class="btn-secondary btn-sm" :disabled="syncing" @click="reconcile"><RefreshCw class="size-4" :class="syncing && 'animate-spin'" />{{ t('adm.reviews.reconcile') }}</button>
      </template>
    </UiFilterBar>

    <UiSkeletonList v-if="loading && !loaded" :rows="5" />
    <UiErrorState v-else-if="failed" :error="(failed as never)" @retry="load()" />
    <UiEmptyState v-else-if="!items.length" :icon="ClipboardList" :title="t('adm.reviews.empty')" :message="t('adm.reviews.emptyBody')" />
    <ul v-else class="grid w-full gap-2">
      <li v-for="c in items" :key="c.id" v-anim>
        <NuxtLink :to="`/admin/reviews/${c.id}`" class="card flex w-full flex-col gap-2 p-4 transition hover:border-brand-300 sm:flex-row sm:items-center sm:gap-4">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-semibold uppercase tracking-wide text-muted">{{ t(`adm.caseType.${c.caseType}`) }}<template v-if="c.reviewCycle > 1"> · {{ t('adm.reviews.cycle', { n: c.reviewCycle }) }}</template></p>
            <p class="truncate font-semibold">{{ c.title || c.subjectId }}</p>
            <p class="text-xs text-muted">
              {{ t('adm.reviews.age') }} {{ t('adm.shell.hours', { n: c.ageHours }) }}
              <template v-if="c.reportCount"> · {{ t('adm.reviews.reports', { n: c.reportCount }) }}</template>
              <template v-if="c.assignedStaffId"> · {{ admin.me.value && String(admin.me.value.userId) === c.assignedStaffId ? t('adm.reviews.mine') : t('adm.shell.userId', { id: c.assignedStaffId }) }}</template>
            </p>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold" :class="PRIORITY_META[c.priority]">{{ t(`adm.priority.${c.priority}`) }}</span>
            <span class="chip" :class="CASE_STATUS_META[c.status].chip"><span class="size-1.5 rounded-full" :class="CASE_STATUS_META[c.status].dot" />{{ t(`adm.caseStatus.${c.status}`) }}</span>
          </div>
        </NuxtLink>
      </li>
    </ul>
    <div v-if="cursor" v-anim class="mt-4 flex justify-center"><button type="button" class="btn-secondary" :disabled="loading" @click="load(true)">{{ t('adm.shell.loadMore') }}</button></div>
  </div>
</template>
