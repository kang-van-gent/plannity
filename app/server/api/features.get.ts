// GET /api/features — product switches that are managed in Strapi (App settings),
// so turning a feature on or off needs no redeploy. Cached for 30 seconds.
//   campboard: App settings → campboardEnabled (Strapi GET /api/campboard/status), plus its live fee settings.
//   rewards / referrals: App settings → rewardsEnabled / rewardReferralsEnabled (GET /api/rewards/status).
//   notifications / realtime: App settings → notificationsEnabled / realtimeEnabled (GET /api/notifications/status).
//   chat: App settings → chatEnabled (GET /api/chat/status). Realtime serves the inbox and chat.
//   analytics / announcements: App settings → analyticsEnabled / announcementsEnabled (GET /api/analytics/status, /api/announcements/status).
//   campboardTemplates / creatorDiscovery / campboardInvitations: App settings → campboardTemplatesEnabled /
//   creatorDiscoveryEnabled / campboardInvitationsEnabled (GET /api/campboard/discovery/status).
//   creatorYoutube: App settings → creatorYoutubeLookupEnabled + youtubeApiKey (same status call, `youtube`).
//   campboardPublicApply / campboardExternalReview / campboardTransfer: App settings → campboardPublicApplyEnabled /
//   campboardExternalReviewEnabled / campboardTransferEnabled (GET /api/campboard/growth/status).
// In the demo backend (mock) CampBoard is always available; the others need the real server.
interface CampboardFees { publish: number; apply: number; maxSlots: number }
interface Features { campboard: boolean; campboardFees: CampboardFees | null; rewards: boolean; referrals: boolean; notifications: boolean; realtime: boolean; chat: boolean; analytics: boolean; announcements: boolean; campboardTemplates: boolean; creatorDiscovery: boolean; campboardInvitations: boolean; campboardPublicApply: boolean; campboardExternalReview: boolean; campboardTransfer: boolean; creatorYoutube: boolean }
// Demo backend: mirrors app/utils/campboard.ts CAMPBOARD_CONFIG.
const MOCK_FEES: CampboardFees = { publish: 10, apply: 0, maxSlots: 200 }
const int = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : null)
export default defineCachedEventHandler(async (event): Promise<Features> => {
  if (!isStrapi(event)) return { campboard: true, campboardFees: MOCK_FEES, rewards: false, referrals: false, notifications: false, realtime: false, chat: false, analytics: false, announcements: false, campboardTemplates: false, creatorDiscovery: false, campboardInvitations: false, campboardPublicApply: false, campboardExternalReview: false, campboardTransfer: false, creatorYoutube: false }
  const headers = { accept: 'application/json', ...traceHeaders(event) }
  const get = (path: string) => $fetch<{ data?: { enabled?: boolean; referrals?: boolean; realtime?: boolean; templates?: boolean; discovery?: boolean; invitations?: boolean; youtube?: boolean; publicApply?: boolean; externalReview?: boolean; transfer?: boolean; publishCredits?: number; applyCredits?: number; maxSlots?: number } }>(`${strapiBase(event)}/api/${path}`, { headers }).catch(() => null)
  // Strapi down or older API: keep the feature hidden.
  const [cb, rw, nt, ch, an, ann, ds, gr] = await Promise.all([get('campboard/status'), get('rewards/status'), get('notifications/status'), get('chat/status'), get('analytics/status'), get('announcements/status'), get('campboard/discovery/status'), get('campboard/growth/status')])
  const cbOn = cb?.data?.enabled === true
  // Live fee settings for the marketing pages; null (older API) = the pages don't quote a fee.
  const p = int(cb?.data?.publishCredits), a = int(cb?.data?.applyCredits), m = int(cb?.data?.maxSlots)
  return {
    campboard: cbOn, campboardFees: p !== null && a !== null && m !== null ? { publish: p, apply: a, maxSlots: m } : null,
    rewards: rw?.data?.enabled === true, referrals: rw?.data?.referrals === true,
    notifications: nt?.data?.enabled === true, chat: ch?.data?.enabled === true,
    analytics: an?.data?.enabled === true, announcements: ann?.data?.enabled === true,
    campboardTemplates: cbOn && ds?.data?.templates === true, creatorDiscovery: cbOn && ds?.data?.discovery === true, campboardInvitations: cbOn && ds?.data?.invitations === true, creatorYoutube: cbOn && ds?.data?.discovery === true && ds?.data?.youtube === true,
    campboardPublicApply: cbOn && gr?.data?.publicApply === true, campboardExternalReview: cbOn && gr?.data?.externalReview === true, campboardTransfer: cbOn && gr?.data?.transfer === true,
    realtime: (nt?.data?.enabled === true || ch?.data?.enabled === true) && (nt?.data?.realtime === true || ch?.data?.realtime === true),
  }
}, { maxAge: 30, swr: true, name: 'features', getKey: () => 'v9' })
