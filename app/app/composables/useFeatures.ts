/**
 * Product feature flags. Locked features stay visible (with a lock and "Soon")
 * but can't be opened; the route middleware redirects direct visits.
 * Turn one on with NUXT_PUBLIC_FEATURE_AI_GENERATE=true / NUXT_PUBLIC_FEATURE_PROMOTE=true.
 * CampBoard is switched in Strapi (App settings → campboardEnabled), see campboard below.
 */
/** Switches loaded from Strapi App settings by plugins/features.ts. */
export interface CampboardFees { publish: number; apply: number; maxSlots: number }
export interface RemoteFeatures { campboard: boolean; campboardFees?: CampboardFees | null; rewards: boolean; referrals: boolean; notifications: boolean; realtime: boolean; chat?: boolean; analytics?: boolean; announcements?: boolean; campboardTemplates?: boolean; creatorDiscovery?: boolean; campboardInvitations?: boolean; campboardPublicApply?: boolean; campboardExternalReview?: boolean; campboardTransfer?: boolean; creatorYoutube?: boolean }

export const FEATURE_ROUTES: { prefix: string; flag: 'aiGenerate' | 'promote' | 'campboard' | 'rewards' | 'notifications' | 'chat' | 'announcements' | 'creatorDiscovery' | 'campboardTransfer' }[] = [
  { prefix: '/app/generate', flag: 'aiGenerate' },
  { prefix: '/app/jobs', flag: 'aiGenerate' },
  { prefix: '/app/promote', flag: 'promote' },
  { prefix: '/app/creators', flag: 'creatorDiscovery' },
  { prefix: '/app/transfers', flag: 'campboardTransfer' },
  { prefix: '/app/campboard', flag: 'campboard' },
  { prefix: '/app/campaigns', flag: 'campboard' },
  { prefix: '/app/assignments', flag: 'campboard' },
  { prefix: '/app/creator', flag: 'campboard' },
  { prefix: '/app/rewards', flag: 'rewards' },
  { prefix: '/app/notifications', flag: 'notifications' },
  { prefix: '/app/settings/notifications', flag: 'notifications' },
  { prefix: '/app/messages', flag: 'chat' },
  { prefix: '/app/news', flag: 'announcements' },
]

const truthy = (v: unknown) => v === true || v === 'true' || v === '1'

export function useFeatures() {
  const config = useRuntimeConfig()
  const remote = useState<RemoteFeatures | null>('remote-features').value
  return {
    aiGenerate: truthy(config.public.featureAiGenerate),
    promote: truthy(config.public.featurePromote),
    // CampBoard: switched on in Strapi → App settings → campboardEnabled (loaded by plugins/features.ts).
    // NUXT_PUBLIC_FEATURE_CAMPBOARD=true/false still overrides it, e.g. for local testing.
    campboard: config.public.featureCampboard === '' || config.public.featureCampboard === undefined
      ? remote?.campboard === true
      : truthy(config.public.featureCampboard),
    /** Live CampBoard fees (credits) from the server; null when the server doesn't report them. */
    campboardFees: remote?.campboardFees ?? null,
    // Rewards Center and Invite & Earn: App settings → rewardsEnabled / rewardReferralsEnabled.
    rewards: remote?.rewards === true,
    referrals: remote?.referrals === true,
    // Notification Center and its realtime socket: App settings → notificationsEnabled / realtimeEnabled.
    notifications: remote?.notifications === true,
    realtime: remote?.realtime === true,
    // Workroom chat between a brand team and its assigned creators: App settings → chatEnabled.
    chat: remote?.chat === true,
    // Product analytics (first-party telemetry) and the ข่าวสาร board: App settings → analyticsEnabled / announcementsEnabled.
    analytics: remote?.analytics === true,
    announcements: remote?.announcements === true,
    // CampBoard activation & discovery (plannity-campboard-discovery-spec.md): App settings →
    // campboardTemplatesEnabled / creatorDiscoveryEnabled / campboardInvitationsEnabled. Server-only.
    campboardTemplates: remote?.campboardTemplates === true,
    creatorDiscovery: remote?.creatorDiscovery === true,
    campboardInvitations: remote?.campboardInvitations === true,
    // Growth spec: public link + quick apply / external Agency review / ownership transfer. Server-only.
    campboardPublicApply: remote?.campboardPublicApply === true,
    campboardExternalReview: remote?.campboardExternalReview === true,
    campboardTransfer: remote?.campboardTransfer === true,
    // Creator discovery v2: live YouTube lookup tab (App settings → creatorYoutubeLookupEnabled + youtubeApiKey).
    creatorYoutube: remote?.creatorYoutube === true,
  }
}

/** True when `path` belongs to a feature that is switched off. */
export function isLockedPath(path: string, features = useFeatures()): boolean {
  return FEATURE_ROUTES.some((r) => path.startsWith(r.prefix) && !features[r.flag])
}
