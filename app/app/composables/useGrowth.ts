import { toApiError } from '~/services/api/strapi'
import type {
  PublicCampaignPage, ApplyContext, QuickApplyInput, ApplyReceipt, ShareSettings, SourceInput, CampaignSource, ReviewGrant, ReviewScope,
  ReviewSummary, ReviewQuery, ReviewPage, ReviewApplicant, ReviewAction, OwnerTransfer,
} from '~/types/growth'

/**
 * Campaign-led acquisition & ownership transfer (plannity-campboard-growth-transfer-spec.md). Server-only
 * (not in the mocked API contract): brand / creator calls go through the BFF; the Agency reviewer's
 * calls go through /api/review, which keeps the link and session secrets in HttpOnly cookies.
 */
type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
async function call<T>(path: string, opts: { method?: Method; body?: unknown; query?: Record<string, unknown> } = {}): Promise<T> {
  try {
    const method = opts.method ?? 'GET'
    const r = await $fetch<{ data: T }>(`/api/bff/campboard${path}`, {
      method, query: opts.query, body: method === 'GET' || method === 'DELETE' ? undefined : { data: opts.body ?? {} }, headers: { 'X-Requested-With': 'plannity' },
    })
    return r.data
  } catch (e) { throw toApiError(e) }
}
async function review<T>(path: string, opts: { method?: Method; body?: unknown; query?: Record<string, unknown> } = {}): Promise<T> {
  try {
    const method = opts.method ?? 'GET'
    const r = await $fetch<{ data: T }>(`/api/review/${path}`, {
      method, query: opts.query, body: method === 'GET' ? undefined : { data: opts.body ?? {} }, headers: { 'X-Requested-With': 'plannity' },
    })
    return r.data
  } catch (e) { throw toApiError(e) }
}
const enc = encodeURIComponent

/** Share-safe query: UTM / ref keys only, never contact details. */
export function shareUrl(origin: string, slug: string, utm?: { source?: string; medium?: string; campaign?: string }) {
  const u = new URL(`/campaign/${slug}`, origin)
  if (utm?.source) u.searchParams.set('utm_source', utm.source)
  if (utm?.medium) u.searchParams.set('utm_medium', utm.medium)
  if (utm?.campaign) u.searchParams.set('utm_campaign', utm.campaign)
  return u.toString()
}

export function useGrowth() {
  const features = useFeatures()
  const isMock = useIsMock()
  return {
    publicApplyOn: computed(() => !isMock && features.campboardPublicApply),
    reviewOn: computed(() => !isMock && features.campboardExternalReview),
    transferOn: computed(() => !isMock && features.campboardTransfer),

    // A. public link + B. quick apply
    publicCampaign: (slug: string) => call<PublicCampaignPage>(`/public/c/${enc(slug)}`),
    applyContext: (slug: string) => call<ApplyContext>(`/public/c/${enc(slug)}/apply`),
    quickApply: (slug: string, input: QuickApplyInput) => call<ApplyReceipt>(`/public/c/${enc(slug)}/apply`, { method: 'POST', body: input }),

    // brand: share & sourcing
    share: (campaignId: string) => call<ShareSettings>(`/campaigns/${enc(campaignId)}/share`),
    saveShare: (campaignId: string, input: { publicLink?: boolean; resultDueOn?: string | null }) => call<ShareSettings>(`/campaigns/${enc(campaignId)}/share`, { method: 'PUT', body: input }),
    saveSource: (campaignId: string, input: SourceInput) => call<CampaignSource>(`/campaigns/${enc(campaignId)}/source`, { method: 'PUT', body: input }),

    // brand: review links + screening
    grants: (campaignId: string) => call<ReviewGrant[]>(`/campaigns/${enc(campaignId)}/review-invitations`),
    issueGrant: (campaignId: string, input: { email: string; name?: string; scopes: ReviewScope[]; days: number }) =>
      call<{ grant: ReviewGrant; link: string; emailed: boolean }>(`/campaigns/${enc(campaignId)}/review-invitations`, { method: 'POST', body: input }),
    revokeGrant: (campaignId: string, grantId: string) => call<ReviewGrant>(`/campaigns/${enc(campaignId)}/review-invitations/${enc(grantId)}/revoke`, { method: 'POST' }),
    brandReview: (applicationId: string, input: { action?: ReviewAction; overlap?: boolean; note?: string; expectedVersion: number }) =>
      call<ReviewApplicant>(`/applications/${enc(applicationId)}/review`, { method: 'PATCH', body: input }),

    // Agency reviewer
    reviewer: {
      start: (token?: string, resend = false) => review<{ emailMasked: string; expiresInMinutes: number }>('start', { method: 'POST', body: { token, resend } }),
      verify: (code: string) => review<{ expiresAt: string }>('verify', { method: 'POST', body: { code } }),
      logout: () => review<{ ok: true }>('logout', { method: 'POST' }),
      summary: () => review<ReviewSummary>('summary'),
      applicants: (q: ReviewQuery) => review<ReviewPage>('applicants', { query: Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined)) }),
      update: (id: string, input: { action?: ReviewAction; overlap?: boolean; note?: string; expectedVersion: number }) => review<ReviewApplicant>(`applicant/${enc(id)}`, { method: 'PATCH', body: input }),
      batch: (action: ReviewAction, items: { id: string; expectedVersion: number }[]) =>
        review<{ results: { id: string; ok: boolean; code?: string; applicant?: ReviewApplicant }[] }>('batch', { method: 'POST', body: { action, items } }),
      claim: (brandId: string) => review<{ requestedAt: string }>('claim', { method: 'POST', body: { brandId } }),
    },

    // destination owner
    myTransfers: () => call<OwnerTransfer[]>('/transfers/mine'),
    transfer: (id: string) => call<OwnerTransfer>(`/transfers/${enc(id)}`),
    answerTransfer: (id: string, input: { action: 'accept' | 'decline'; campaignVersion?: number; acceptTerms?: boolean }) =>
      call<OwnerTransfer>(`/transfers/${enc(id)}/answer`, { method: 'POST', body: input }),
  }
}
