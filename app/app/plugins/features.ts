// Loads the switches managed in Strapi (App settings) before any page or route guard
// reads useFeatures(). Server-rendered once, then reused in the browser.
export default defineNuxtPlugin(async () => {
  const remote = useState<{ campboard: boolean } | null>('remote-features', () => null)
  if (!remote.value) remote.value = await $fetch<{ campboard: boolean }>('/api/features').catch(() => ({ campboard: false }))
})
