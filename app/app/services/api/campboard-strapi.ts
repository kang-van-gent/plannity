import type { CampboardApi } from '~/types/campboard'

type Req = <T>(path: string, opts?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; headers?: Record<string, string> }) => Promise<T>

/**
 * CampBoard on Strapi (server/src/api/campboard). The server returns the exact shapes in
 * ~/types/campboard, so this is only the URL mapping. Every route checks membership/ownership.
 */
export function createStrapiCampboard(data: Req, BFF: string): CampboardApi {
  const B = `${BFF}/campboard`
  const post = <T>(path: string, body: unknown = {}, headers?: Record<string, string>) => data<T>(`${B}${path}`, { method: 'POST', body: { data: body }, headers })
  const put = <T>(path: string, body: unknown) => data<T>(`${B}${path}`, { method: 'PUT', body: { data: body } })
  const get = <T>(path: string, q: Record<string, unknown> = {}) => {
    const parts = Object.entries(q).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    return data<T>(`${B}${path}${parts.length ? `?${parts.join('&')}` : ''}`)
  }
  const id = encodeURIComponent

  return {
    prefs: () => get('/prefs'),
    updatePrefs: (patch) => data(`${B}/prefs`, { method: 'PATCH', body: { data: patch } }),

    creator: {
      me: () => get('/creator'),
      save: (input) => put('/creator', input),
      acceptTerms: () => post('/creator/terms'),
      addSocial: (input) => post('/creator/socials', input),
      removeSocial: (sid) => data(`${B}/creator/socials/${id(sid)}`, { method: 'DELETE' }),
      startChallenge: (sid) => post(`/creator/socials/${id(sid)}/challenge`),
      submitChallenge: (sid) => post(`/creator/socials/${id(sid)}/challenge/submit`),
      requestIdentity: () => post('/creator/identity'),
    },

    brandVerification: (brandId) => get(`/brands/${id(brandId)}/verification`),
    requestBrandVerification: (brandId) => post(`/brands/${id(brandId)}/verification`),

    board: (q) => get('/board', { ...q }),
    listing: (cid) => get(`/board/${id(cid)}`),
    eligibility: (cid) => get(`/board/${id(cid)}/eligibility`),

    campaigns: (brandId) => get('/campaigns', { brandId }),
    campaign: (cid) => get(`/campaigns/${id(cid)}`),
    createDraft: (input) => post('/campaigns', input),
    updateDraft: (cid, input) => put(`/campaigns/${id(cid)}`, input),
    publishQuote: (cid) => get(`/campaigns/${id(cid)}/publish-quote`),
    publish: (cid, input) => post(`/campaigns/${id(cid)}/publish`, input, { 'Idempotency-Key': input.idempotencyKey }),
    recruitment: (cid, action) => post(`/campaigns/${id(cid)}/recruitment`, { action }),
    cancel: (cid, reason) => post(`/campaigns/${id(cid)}/cancel`, { reason }),
    duplicate: (cid) => post(`/campaigns/${id(cid)}/duplicate`),

    applications: (cid) => get(`/campaigns/${id(cid)}/applications`),
    myApplications: () => get('/applications/mine'),
    apply: (cid, input) => post(`/campaigns/${id(cid)}/applications`, input),
    applicationAction: (aid, action, version) => post(`/applications/${id(aid)}/action`, { action, version }),
    sendOffer: (aid, input) => post(`/applications/${id(aid)}/offer`, input),
    offerAction: (aid, action) => post(`/applications/${id(aid)}/offer/${action}`),

    assignments: (scope, brandId) => get('/assignments', { scope, brandId }),
    assignment: (asg) => get(`/assignments/${id(asg)}`),
    shipping: (asg, action, input = {}) => post(`/assignments/${id(asg)}/shipping`, { action, ...input }),
    submitRevision: (did, input) => post(`/deliverables/${id(did)}/revisions`, input),
    review: (did, action, notes) => post(`/deliverables/${id(did)}/review`, { action, notes }),
    submitEvidence: (did, input) => post(`/deliverables/${id(did)}/evidence`, input),
    acceptDelivery: (did) => post(`/deliverables/${id(did)}/accept`),
    reportPayment: (asg, input) => post(`/assignments/${id(asg)}/payments`, input, { 'Idempotency-Key': input.idempotencyKey }),
    paymentAction: (pid, action, note) => post(`/payments/${id(pid)}/${action}`, { note }),
    proposeAmendment: (asg, input) => post(`/assignments/${id(asg)}/amendments`, input),
    amendmentAction: (mid, action) => post(`/amendments/${id(mid)}/${action}`),
    openDispute: (asg, input) => post(`/assignments/${id(asg)}/disputes`, input),
    comment: (asg, text) => post(`/assignments/${id(asg)}/comments`, { text }),

    externalJobs: (opts = {}) => get('/external-jobs', { includeArchived: opts.includeArchived ? 'true' : undefined }),
    externalJob: (jid) => get(`/external-jobs/${id(jid)}`),
    createExternalJob: (input) => post('/external-jobs', input),
    updateExternalJob: (jid, input) => put(`/external-jobs/${id(jid)}`, input),
    archiveExternalJob: (jid, archived) => post(`/external-jobs/${id(jid)}/archive`, { archived }),
    addExternalPayment: (jid, input) => post(`/external-jobs/${id(jid)}/payments`, input),
    addExpense: (jid, input) => post(`/external-jobs/${id(jid)}/expenses`, input),

    earnings: (q) => get('/earnings', { ...q }),
    overview: (brandId) => get('/overview', { brandId }),
    summary: () => get('/summary'),
    // No `simulate` on a real server: the other party and staff act for themselves.
  }
}
