import type { CampaignDocs, CreatorDoc, CreatorDocKind, MyDocs } from '~/types/campboard'
import { toApiError } from '~/services/api/strapi'

/**
 * Private creator documents (ID card, bank book…). Not part of the mocked API contract: the
 * bytes only ever live on the server, so these calls go straight to the BFF like chat does.
 * A brand team never browses a creator's files: it asks, the creator approves chosen files,
 * and access ends after the admin-set number of days (or when the creator stops sharing).
 */
async function call<T>(path: string, opts: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; form?: FormData } = {}): Promise<T> {
  try {
    const r = await $fetch<{ data: T }>(`/api/bff/campboard/${path}`, {
      method: opts.method ?? 'GET',
      body: opts.form ?? (opts.body === undefined ? undefined : { data: opts.body }),
      headers: { 'X-Requested-With': 'plannity' },
    })
    return r.data
  } catch (e) {
    throw toApiError(e)
  }
}

export const ownDocUrl = (id: string) => `/api/bff/campboard/creator-docs/${encodeURIComponent(id)}/file`
export const sharedDocUrl = (requestId: string, docId: string) =>
  `/api/bff/campboard/doc-requests/${encodeURIComponent(requestId)}/files/${encodeURIComponent(docId)}`
export const DOC_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif'

export function useCreatorDocs() {
  return {
    // creator side
    mine: () => call<MyDocs>('creator-docs'),
    upload(file: File, kind: CreatorDocKind, label: string) {
      const form = new FormData()
      form.append('kind', kind)
      if (label.trim()) form.append('label', label.trim())
      form.append('file', file, file.name)
      return call<CreatorDoc>('creator-docs', { method: 'POST', form })
    },
    remove: (id: string) => call<unknown>(`creator-docs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    approve: (requestId: string, documentIds: string[]) => call<unknown>(`creator-docs/requests/${encodeURIComponent(requestId)}/approve`, { method: 'POST', body: { documentIds } }),
    decline: (requestId: string) => call<unknown>(`creator-docs/requests/${encodeURIComponent(requestId)}/decline`, { method: 'POST', body: {} }),
    revoke: (requestId: string) => call<unknown>(`creator-docs/requests/${encodeURIComponent(requestId)}/revoke`, { method: 'POST', body: {} }),
    // brand side
    forCampaign: (campaignId: string) => call<CampaignDocs>(`campaigns/${encodeURIComponent(campaignId)}/doc-requests`),
    request: (campaignId: string, input: { all?: boolean; applicationIds?: string[]; kinds: CreatorDocKind[]; note: string }) =>
      call<{ created: number; skipped: { notRequestable: number; alreadyAsked: number } }>(`campaigns/${encodeURIComponent(campaignId)}/doc-requests`, { method: 'POST', body: input }),
    cancel: (requestId: string) => call<unknown>(`doc-requests/${encodeURIComponent(requestId)}/cancel`, { method: 'POST', body: {} }),
  }
}
