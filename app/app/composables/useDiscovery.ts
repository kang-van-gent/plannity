import { isApiError, type ApiError } from '~/services/api/contract'
import { toApiError } from '~/services/api/strapi'
import type {
  Taxonomy, TaxonomyTerm, TemplateCard, TemplatePrefill, MyListing, MetricsInput, RateCardInput, DirectoryQuery, DirectoryPage, DirectoryCreator,
  ShortlistEntry, Invitation, AcceptInvitationInput, PublicCampaign, YouTubePage,
} from '~/types/discovery'

/**
 * CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md). Server-only:
 * not part of the mocked API contract, so these calls go straight to the BFF (like announcements).
 * Each area has its own switch in App settings; callers check `features.*` before showing entry points.
 */
async function call<T>(path: string, opts: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown; query?: Record<string, unknown> } = {}): Promise<T> {
  try {
    const method = opts.method ?? 'GET'
    const r = await $fetch<{ data: T }>(`/api/bff/campboard${path}`, {
      method,
      query: opts.query,
      body: method === 'GET' || method === 'DELETE' ? undefined : { data: opts.body ?? {} },
      headers: { 'X-Requested-With': 'plannity' },
    })
    return r.data
  } catch (e) {
    throw toApiError(e)
  }
}

/** URL-safe query: arrays joined with commas, empty values dropped (the server re-validates everything). */
export function directoryParams(q: DirectoryQuery): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '' || v === false) continue
    if (Array.isArray(v)) { if (v.length) out[k] = v.join(','); continue }
    out[k] = String(v)
  }
  return out
}

const enc = encodeURIComponent

/** For error states: anything thrown becomes an ApiError (what UiErrorState renders). */
export function asApiError(e: unknown): ApiError { return isApiError(e) ? e : toApiError(e) }

export function useDiscovery() {
  const features = useFeatures()
  const isMock = useIsMock()
  const { locale } = useLocale()
  /** Taxonomy is small and changes rarely: one copy per page load. */
  const taxonomyState = useState<Taxonomy | null>('cbd-taxonomy', () => null)

  async function taxonomy(force = false) {
    if (taxonomyState.value && !force) return taxonomyState.value
    taxonomyState.value = await call<Taxonomy>('/taxonomy')
    return taxonomyState.value
  }
  /** A term's label in the UI language (falls back to the slug for retired or unknown terms). */
  function label(t: TaxonomyTerm | undefined | null, slug = '') {
    if (!t) return slug
    return locale.value === 'en' ? t.labelEn || t.labelTh : t.labelTh || t.labelEn
  }
  function termLabel(kind: keyof Taxonomy, slug: string) {
    return label(taxonomyState.value?.[kind].find((t) => t.slug === slug), slug)
  }

  return {
    available: computed(() => !isMock),
    templatesOn: computed(() => !isMock && features.campboardTemplates),
    discoveryOn: computed(() => !isMock && features.creatorDiscovery),
    invitationsOn: computed(() => !isMock && features.creatorDiscovery && features.campboardInvitations),
    youtubeOn: computed(() => !isMock && features.creatorDiscovery && features.creatorYoutube),
    taxonomy, taxonomyState, label, termLabel,

    templates: () => call<TemplateCard[]>('/templates', { query: { locale: locale.value } }),
    prefill: (id: string, q: { industry?: string | null; season?: string | null } = {}) =>
      call<TemplatePrefill>(`/templates/${enc(id)}/prefill`, { query: { ...(q.industry ? { industry: q.industry } : {}), ...(q.season ? { season: q.season } : {}) } }),

    listing: () => call<MyListing | null>('/creator/listing'),
    saveListing: (input: { creatorTypes: string[]; primaryType: string | null }) => call<MyListing>('/creator/listing', { method: 'PATCH', body: input }),
    setDirectory: (visible: boolean, consentVersion?: string) => call<MyListing>('/creator/listing/directory', { method: 'POST', body: { visible, consentVersion } }),
    preview: () => call<DirectoryCreator>('/creator/listing/preview'),
    saveMetrics: (socialId: string, input: MetricsInput) => call<MyListing>(`/creator/socials/${enc(socialId)}/metrics`, { method: 'PUT', body: input }),
    createRate: (input: RateCardInput) => call<MyListing>('/creator/rate-cards', { method: 'POST', body: input }),
    updateRate: (id: string, input: RateCardInput) => call<MyListing>(`/creator/rate-cards/${enc(id)}`, { method: 'PUT', body: input }),
    deleteRate: (id: string) => call<MyListing>(`/creator/rate-cards/${enc(id)}`, { method: 'DELETE' }),

    // The directory endpoint returns { data, meta, filters } inside `data`.
    search: (q: DirectoryQuery) => call<DirectoryPage>('/creators', { query: directoryParams(q) }),
    creator: (id: string, brandId?: string | null) => call<DirectoryCreator>(`/creators/${enc(id)}`, { query: brandId ? { brandId } : {} }),
    /** Live YouTube channel lookup (separate from member search; nothing is saved). */
    youtube: (q: string, cursor?: string | null) => call<YouTubePage>('/creators/youtube', { query: { q, ...(cursor ? { cursor } : {}) } }),

    shortlist: (brandId: string) => call<ShortlistEntry[]>(`/brands/${enc(brandId)}/shortlist`),
    save: (brandId: string, profileId: string, note?: string) => call<{ profileId: string; shortlisted: boolean }>(`/brands/${enc(brandId)}/shortlist/${enc(profileId)}`, { method: 'PUT', body: note === undefined ? {} : { note } }),
    unsave: (brandId: string, profileId: string) => call<{ profileId: string; shortlisted: boolean }>(`/brands/${enc(brandId)}/shortlist/${enc(profileId)}`, { method: 'DELETE' }),

    invite: (campaignId: string, profileId: string, message: string) => call<Invitation>(`/campaigns/${enc(campaignId)}/invitations`, { method: 'POST', body: { profileId, message } }),
    campaignInvitations: (campaignId: string) => call<Invitation[]>(`/campaigns/${enc(campaignId)}/invitations`),
    myInvitations: () => call<Invitation[]>('/invitations/mine'),
    accept: (id: string, input: AcceptInvitationInput) => call<Invitation>(`/invitations/${enc(id)}/accept`, { method: 'POST', body: input }),
    decline: (id: string, blockBrand = false) => call<Invitation>(`/invitations/${enc(id)}/decline`, { method: 'POST', body: { blockBrand } }),
    withdraw: (id: string) => call<Invitation>(`/invitations/${enc(id)}/withdraw`, { method: 'POST' }),

    publicCampaign: (id: string) => call<PublicCampaign>(`/public/campaigns/${enc(id)}`),
  }
}

