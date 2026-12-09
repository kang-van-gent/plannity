// GET /api/features — product switches that are managed in Strapi (App settings),
// so turning a feature on or off needs no redeploy. Cached for 30 seconds.
//   campboard: App settings → campboardEnabled (Strapi GET /api/campboard/status).
//   rewards / referrals: App settings → rewardsEnabled / rewardReferralsEnabled (GET /api/rewards/status).
//   notifications / realtime: App settings → notificationsEnabled / realtimeEnabled (GET /api/notifications/status).
// In the demo backend (mock) CampBoard is always available; the others need the real server.
interface Features { campboard: boolean; rewards: boolean; referrals: boolean; notifications: boolean; realtime: boolean }
export default defineCachedEventHandler(async (event): Promise<Features> => {
  if (!isStrapi(event)) return { campboard: true, rewards: false, referrals: false, notifications: false, realtime: false }
  const headers = { accept: 'application/json', ...traceHeaders(event) }
  const get = (path: string) => $fetch<{ data?: { enabled?: boolean; referrals?: boolean; realtime?: boolean } }>(`${strapiBase(event)}/api/${path}`, { headers }).catch(() => null)
  // Strapi down or older API: keep the feature hidden.
  const [cb, rw, nt] = await Promise.all([get('campboard/status'), get('rewards/status'), get('notifications/status')])
  return {
    campboard: cb?.data?.enabled === true, rewards: rw?.data?.enabled === true, referrals: rw?.data?.referrals === true,
    notifications: nt?.data?.enabled === true, realtime: nt?.data?.enabled === true && nt?.data?.realtime === true,
  }
}, { maxAge: 30, swr: true, name: 'features', getKey: () => 'v3' })
