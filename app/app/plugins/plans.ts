// Loads the staff-managed plan catalog (GET /api/plans) before pages render, like the feature
// switches. Server-rendered once, then reused in the browser. Falls back to the built-in list.
import type { PlanCatalog } from '~/types'

export default defineNuxtPlugin(async () => {
  const catalog = useState<PlanCatalog | null>('plan-catalog', () => null)
  if (!catalog.value) catalog.value = await $fetch<PlanCatalog | null>('/api/plans').catch(() => null)
})
