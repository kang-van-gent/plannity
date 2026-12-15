// Loads the switches managed in Strapi (App settings) before any page or route guard
// reads useFeatures(). Server-rendered once, then reused in the browser.
export default defineNuxtPlugin(async () => {
  const remote = useState<RemoteFeatures | null>('remote-features', () => null)
  if (!remote.value) remote.value = await $fetch<RemoteFeatures>('/api/features').catch(() => ({ campboard: false, campboardFees: null, rewards: false, referrals: false, notifications: false, realtime: false, chat: false, analytics: false, announcements: false }))
})
