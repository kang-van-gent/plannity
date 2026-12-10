<script setup lang="ts">
import { Eye } from '@lucide/vue'
import type { BrandInput, LogoChange } from '~/types'
import { isApiError } from '~/services/api/contract'

definePageMeta({ layout: 'app', middleware: 'auth' })
const { t } = useLocale()
const api = useApi()
const notify = useNotify()
const brands = useBrands()
const route = useRoute()
const id = computed(() => String(route.params.id))
const q = useBrandPage() // loaded by the parent page ([id].vue)
useSeoMeta({ title: () => q.data.value?.name ?? t('nav.brands') })
const saving = ref(false)
const serverErrors = ref<Record<string, string>>()
const formKey = ref(0)
// From this brand's own response (no wait for the brands store).
const canEdit = computed(() => roleCan(q.data.value?.myRole, 'brand.update'))

async function save(input: BrandInput, logo: LogoChange) {
  saving.value = true
  try {
    q.data.value = await api.brands.update(id.value, input)
    if (logo) {
      try {
        const r = 'file' in logo ? await api.brands.uploadLogo(id.value, logo.file) : await api.brands.removeLogo(id.value)
        q.data.value = { ...q.data.value, logoUrl: r.logoUrl }
      } catch (e) {
        if (isApiError(e) && e.fieldErrors.file) notify.warning(t(`brands.logo.errors.${e.fieldErrors.file}`))
        else notify.fromError(e)
      }
    }
    await brands.load(true)
    notify.success(t('common.saved'), q.data.value.name)
  } catch (e) {
    if (isApiError(e)) serverErrors.value = e.fieldErrors
    notify.fromError(e)
  } finally {
    saving.value = false
  }
}

// Archive/restore lives in the header ([id].vue); reset the form when it changes.
watch(() => q.data.value?.archivedAt, () => { formKey.value++ })
</script>

<template>
  <div>
    <UiErrorState v-if="q.error.value" :error="q.error.value" @retry="q.refresh()" />
    <UiSkeletonList v-else-if="!q.data.value || !q.ready.value" :rows="3" />
    <template v-else>
      <!-- Only Owners/Admins edit brand settings; everyone else sees them read-only. -->
      <p v-if="!canEdit" v-anim class="mb-4 flex items-center gap-2 rounded-2xl bg-surface-2 p-3 text-sm text-muted"><Eye class="size-4 shrink-0" />{{ t('team.readOnly') }}</p>
      <fieldset :disabled="!canEdit" class="contents [&:disabled_button[type=submit]]:hidden">
        <BrandForm :key="formKey" :initial="{ name: q.data.value.name, color: q.data.value.color, profile: q.data.value.profile }" :logo-url="q.data.value.logoUrl" :saving="saving" :server-errors="serverErrors" @submit="save" />
      </fieldset>
    </template>
  </div>
</template>
