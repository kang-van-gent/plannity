// DEMO BACKEND for CampBoard & Creator Workspace (plannity-campboard-spec.md).
// Runs in the browser like the rest of the mock and persists to its own
// localStorage key, so the existing demo data is never touched. It enforces the
// rules the Strapi service will have to enforce: eligibility gates, exactly-once
// publish charge, slot/budget capacity, offer expiry, frozen terms, payment caps.
// Nothing here moves money: creator pay is recorded, never processed.

import type { BrandRole, ISODate, LedgerEntry, LedgerType, Paginated } from '~/types'
import type {
  AccountPrefs, Application, Assignment, AssignmentDeliverable, AssignmentEvent, AssignmentPayment, AssignmentRole,
  AssignmentSummary, BoardQuery, Campaign, CampaignBrief, CampaignDraftInput, CampaignLifecycle, CampboardApi, CreatorCard,
  CreatorProfile, Earnings, EarningsLine, ExternalJob, HiringOverview, MarketCampaign, Offer, RecruitmentState,
  VerificationStatus, AssignmentShipping, AssignmentAmendment, AssignmentDispute, CampboardSummary, ExternalJobInput, CbPlatform, DemoTarget,
} from '~/types/campboard'
import { ApiError } from '../contract'
import { roleCan, type Permission } from '~/utils/permissions'
import { addDays, nowISO, todayISO } from '~/utils/date'
import { checkExternalUrl } from '~/utils/external-media'
import {
  CAMPBOARD_CONFIG, deriveWorkState, derivePaymentState, eligibilityChecks, isDeliverableOverdue, monthKey, paymentHeadroom,
  paymentTotals, postingPlatforms, platformsOfBrief, sum, validateCampaignDraft,
} from '~/utils/campboard'

const KEY = 'plannity-mock-campboard-v1'

export interface CampboardCtx {
  net(): Promise<void>
  me(): { id: string; name: string; email: string; verifiedAt: string | null; avatarUrl?: string | null }
  /** Real (workspace) brands. Marketplace-only demo brands live in this store. */
  brand(id: string): { id: string; name: string; color: string; logoUrl: string | null; ownerId: string; archivedAt: string | null } | null
  /** Effective role of the signed-in user in a workspace brand (null = not a member). */
  roleIn(brandId: string): BrandRole | null
  myBrandIds(): string[]
  content(id: string): { id: string; brandId: string; title: string } | null
  post(userId: string, type: LedgerType, dA: number, dR: number, refType: LedgerEntry['refType'], refId: string | null, operationKey: string): boolean
  wallet(userId: string): { available: number; reserved: number }
  persistMain(): void
}

// ---------------------------------------------------------------- store
type StoredProfile = Omit<CreatorProfile, never> & { userId: string }
interface StoredOffer extends Offer { applicationId: string }
interface StoredApplication {
  id: string; campaignId: string; profileId: string; briefRevision: number; status: Application['status']; pitch: string
  selectedSocialIds: string[]; submittedAt: string; version: number; offers: StoredOffer[]; assignmentId: string | null
}
interface StoredDeliverable extends Omit<AssignmentDeliverable, 'overdue'> {}
interface StoredAssignment {
  id: string; campaignId: string; applicationId: string; offerId: string; profileId: string; brandId: string
  terms: CampaignBrief; grossSatang: number; withholdingSatang: number; netDueSatang: number; giftValueSatang: number
  shipping: AssignmentShipping; deliverables: StoredDeliverable[]; payments: (AssignmentPayment & { key: string })[]
  amendments: AssignmentAmendment[]; disputes: AssignmentDispute[]; events: AssignmentEvent[]
  paymentDueDate: ISODate | null; deliveryAcceptedAt: string | null; completedAt: string | null; cancelledAt: string | null
  version: number; createdAt: string
}
interface StoredCampaign {
  id: string; brandId: string; sourceContentId: string | null; sourceContentTitle: string | null; createdBy: string
  lifecycle: CampaignLifecycle; recruitmentState: RecruitmentState; slotLimit: number; budgetSatang: number
  briefs: CampaignBrief[]; publishedAt: string | null; feeCredits: number | null; publishKey: string | null
  version: number; createdAt: string; updatedAt: string
}
interface MarketBrand { id: string; name: string; color: string; logoUrl: string | null }
interface Store {
  seq: number
  prefs: Record<string, AccountPrefs>
  profiles: StoredProfile[]
  marketBrands: MarketBrand[]
  brandVerif: Record<string, { status: VerificationStatus; requestedAt: string | null }>
  campaigns: StoredCampaign[]
  applications: StoredApplication[]
  assignments: StoredAssignment[]
  jobs: (ExternalJob & { userId: string })[]
}

let store: Store | null = null
const ls = () => (typeof window !== 'undefined' ? window.localStorage : null)
function load(): Store {
  if (store) return store
  const raw = ls()?.getItem(KEY)
  if (raw) try { store = JSON.parse(raw) as Store } catch { store = null }
  if (!store) { store = buildSeed(); save() }
  return store
}
function save() { if (store) ls()?.setItem(KEY, JSON.stringify(store)) }
/** Used by Settings → Reset demo data. */
export function resetCampboardDemo() { store = buildSeed(); save() }

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const err = (status: number, code: ConstructorParameters<typeof ApiError>[1], message: string, fields: Record<string, string> = {}): never => {
  throw new ApiError(status, code, message, fields)
}
const at = (date: ISODate, hour = 10) => `${date}T${String(hour - 7).padStart(2, '0')}:00:00.000Z`
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()

// ---------------------------------------------------------------- the API
export function createCampboardMock(ctx: CampboardCtx): CampboardApi {
  const nextId = (p: string) => `${p}_${++load().seq}`
  const today = () => todayISO()
  const me = () => ctx.me()

  // ---- brands: workspace brands (real) or marketplace demo brands ----
  function brandInfo(id: string) {
    const b = ctx.brand(id)
    if (b) return { id: b.id, name: b.name, color: b.color, logoUrl: b.logoUrl }
    const m = load().marketBrands.find((x) => x.id === id)
    return m ? { ...m } : { id, name: '—', color: '#6C4CF5', logoUrl: null }
  }
  const verifOf = (brandId: string) => load().brandVerif[brandId] ?? { status: 'NOT_STARTED' as VerificationStatus, requestedAt: null }
  const can = (brandId: string, perm: Permission) => roleCan(ctx.roleIn(brandId), perm)
  function campaignAccess(id: string, perm: Permission): StoredCampaign {
    const c = load().campaigns.find((x) => x.id === id)
    // Same not-found for "missing" and "not your brand": no cross-tenant probing.
    if (!c || !ctx.roleIn(c.brandId)) err(404, 'NOT_FOUND', 'Campaign not found')
    if (!can(c!.brandId, perm)) err(403, 'FORBIDDEN', 'Your role in this brand does not allow this')
    return c!
  }
  const brief = (c: StoredCampaign) => c.briefs[c.briefs.length - 1]!

  // ---- creator ----
  const myProfile = () => load().profiles.find((p) => p.userId === me().id) ?? null
  function requireProfile(): StoredProfile {
    const p = myProfile()
    if (!p) err(409, 'VERIFICATION_REQUIRED', 'Create your creator profile first')
    return p!
  }
  const profileById = (id: string) => load().profiles.find((p) => p.id === id) ?? null
  function profileView(p: StoredProfile): CreatorProfile {
    const { userId: _u, ...rest } = clone(p)
    return rest
  }
  function card(p: StoredProfile | null): CreatorCard {
    if (!p) return { profileId: '', displayName: '—', avatarUrl: null, bio: '', categories: [], region: null, identityVerified: false, portfolioLinks: [], socials: [] }
    return {
      profileId: p.id, displayName: p.displayName, avatarUrl: p.avatarUrl, bio: p.bio, categories: [...p.categories], region: p.region,
      identityVerified: p.identity.status === 'VERIFIED', portfolioLinks: [...p.portfolioLinks],
      socials: p.socials.map(({ id, platform, handle, profileUrl, ownership, followers, metricOrigin, metricAsOf }) => ({ id, platform, handle, profileUrl, ownership, followers, metricOrigin, metricAsOf })),
    }
  }

  // ---- capacity: derived under the (single-threaded) store, never a counter ----
  function capacity(campaignId: string) {
    const d = load()
    const apps = d.applications.filter((a) => a.campaignId === campaignId)
    const pending = apps.flatMap((a) => a.offers.filter((o) => o.status === 'PENDING'))
    const live = d.assignments.filter((a) => a.campaignId === campaignId && !(a.cancelledAt && settled(a)))
    return {
      reserved: pending.length,
      committed: live.length,
      reservedSatang: sum(pending.map((o) => o.grossSatang)),
      committedSatang: sum(live.map((a) => (a.cancelledAt ? a.netDueSatang + a.withholdingSatang : a.grossSatang))),
    }
  }

  /** Expires offers and closes recruitment past its date. Runs before every call (no worker needed). */
  function sweep() {
    const d = load()
    const now = nowISO()
    let changed = false
    for (const a of d.applications) {
      for (const o of a.offers) {
        if (o.status === 'PENDING' && o.expiresAt <= now) {
          o.status = 'EXPIRED'; o.respondedAt = o.expiresAt
          if (a.status === 'OFFERED') { a.status = 'OFFER_EXPIRED'; a.version++ }
          changed = true
        }
      }
    }
    for (const c of d.campaigns) {
      if (c.recruitmentState !== 'CLOSED' && (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE') && brief(c).dates.applicationClosesAt < today()) {
        c.recruitmentState = 'CLOSED'; c.version++; changed = true
      }
      if (maybeCompleteCampaign(c)) changed = true
    }
    if (changed) save()
  }

  function maybeCompleteCampaign(c: StoredCampaign): boolean {
    if (c.lifecycle !== 'ACTIVE' || c.recruitmentState !== 'CLOSED') return false
    const d = load()
    const asg = d.assignments.filter((a) => a.campaignId === c.id)
    const pending = d.applications.some((a) => a.campaignId === c.id && a.offers.some((o) => o.status === 'PENDING'))
    if (!asg.length || pending || !asg.every((a) => a.completedAt || (a.cancelledAt && settled(a)))) return false
    c.lifecycle = 'COMPLETED'; c.version++; c.updatedAt = nowISO()
    return true
  }

  // ---- assignment helpers ----
  const openDispute = (a: StoredAssignment) => a.disputes.some((x) => x.status === 'OPEN' || x.status === 'UNDER_REVIEW')
  const paymentState = (a: StoredAssignment) => derivePaymentState({ netDueSatang: a.netDueSatang, payments: a.payments, deliveryAccepted: !!a.deliveryAcceptedAt || !!a.cancelledAt, openPaymentDispute: a.disputes.some((x) => x.reason === 'NONPAYMENT' && (x.status === 'OPEN' || x.status === 'UNDER_REVIEW')) })
  function settled(a: StoredAssignment) {
    const ps = paymentState(a)
    return ps === 'CONFIRMED' || ps === 'NOT_REQUIRED'
  }
  /** True while the demo helper acts for the other side (those steps have no real person behind them). */
  let simulating = false
  function event(a: StoredAssignment, actor: AssignmentEvent['actor'], type: string, params?: AssignmentEvent['params'], comment?: string) {
    const actorName = actor === 'system' ? 'Plannity' : actor === 'creator' ? profileById(a.profileId)?.displayName ?? '—' : brandInfo(a.brandId).name
    const actorUserId = actor === 'system' || simulating ? null : me().id
    a.events.push({ id: nextId('ev'), at: nowISO(), actor, actorName, type, ...(params ? { params } : {}), ...(comment ? { comment } : {}), ...(actorUserId ? { actorUserId } : {}) } as AssignmentEvent)
  }
  /** Timeline entry for display: the person's current photo (creators fall back to their profile photo). */
  function eventView(a: StoredAssignment, e: AssignmentEvent & { actorUserId?: string }): AssignmentEvent {
    const { actorUserId, ...rest } = e
    const mine = !!actorUserId && actorUserId === me().id
    const creatorPhoto = e.actor === 'creator' ? profileById(a.profileId)?.avatarUrl ?? null : null
    const ownPhoto = mine ? me().avatarUrl ?? null : null
    return { ...rest, actorPersonName: e.actor === 'hiring' && mine ? me().name : null, actorAvatarUrl: ownPhoto || creatorPhoto }
  }
  function maybeComplete(a: StoredAssignment, actor: AssignmentEvent['actor'] = 'system') {
    if (a.completedAt || a.cancelledAt || openDispute(a)) return
    if (a.deliveryAcceptedAt && settled(a)) {
      a.completedAt = nowISO()
      event(a, actor === 'system' ? 'system' : actor, 'completed')
      const c = load().campaigns.find((x) => x.id === a.campaignId)
      if (c) maybeCompleteCampaign(c)
    }
  }
  function roleOn(a: StoredAssignment): AssignmentRole | null {
    if (profileById(a.profileId)?.userId === me().id) return 'creator'
    if (can(a.brandId, 'campaign.read')) return 'hiring'
    return null
  }
  function assignmentAccess(id: string, need?: AssignmentRole, perm?: Permission): { a: StoredAssignment; role: AssignmentRole } {
    const a = load().assignments.find((x) => x.id === id)
    const role = a ? roleOn(a) : null
    if (!a || !role) err(404, 'NOT_FOUND', 'Assignment not found')
    if (need && role !== need) err(403, 'FORBIDDEN', need === 'creator' ? 'Only the assigned creator can do this' : 'Only the hiring team can do this')
    if (perm && role === 'hiring' && !can(a!.brandId, perm)) err(403, 'FORBIDDEN', 'Your role in this brand does not allow this')
    return { a: a!, role: role! }
  }
  function deliverableAccess(id: string, need: AssignmentRole, perm?: Permission) {
    const a = load().assignments.find((x) => x.deliverables.some((d) => d.id === id))
    if (!a) err(404, 'NOT_FOUND', 'Deliverable not found')
    const r = assignmentAccess(a!.id, need, perm)
    if (r.a.cancelledAt || r.a.completedAt) err(409, 'INVALID_TRANSITION', 'This assignment is closed')
    return { ...r, d: r.a.deliverables.find((x) => x.id === id)! }
  }
  function summaryOf(a: StoredAssignment, role: AssignmentRole): AssignmentSummary {
    const b = brandInfo(a.brandId)
    const p = profileById(a.profileId)
    const t = today()
    const open = a.deliverables.filter((d) => d.state !== 'ACCEPTED').map((d) => d.dueDate).sort()
    return {
      id: a.id, campaignId: a.campaignId, campaignTitle: a.terms.title, brandName: b.name, brandColor: b.color, brandLogoUrl: b.logoUrl,
      creatorName: p?.displayName ?? '—', creatorAvatarUrl: p?.avatarUrl ?? null, role,
      workState: deriveWorkState(a), paymentState: paymentState(a), grossSatang: a.grossSatang, netDueSatang: a.netDueSatang,
      paidNetSatang: paymentTotals(a.payments).confirmed, giftValueSatang: a.giftValueSatang,
      nextDueDate: a.completedAt || a.cancelledAt ? null : (open[0] ?? a.paymentDueDate),
      overdue: !a.completedAt && !a.cancelledAt && a.deliverables.some((d) => isDeliverableOverdue(d, t)),
      openDispute: openDispute(a),
      deliverablesDone: a.deliverables.filter((d) => d.state === 'ACCEPTED').length, deliverablesTotal: a.deliverables.length,
    }
  }
  function assignmentView(a: StoredAssignment, role: AssignmentRole): Assignment {
    const t = today()
    const x = clone(a)
    // Delivery address: only the creator, and the hiring side while the parcel is on its way.
    if (role === 'hiring' && !['ADDRESS_SHARED', 'SHIPPED'].includes(x.shipping.state)) x.shipping.address = null
    return {
      ...summaryOf(a, role), brandId: a.brandId, terms: x.terms, withholdingSatang: a.withholdingSatang, shipping: x.shipping,
      deliverables: x.deliverables.map((d) => ({ ...d, overdue: !a.completedAt && !a.cancelledAt && isDeliverableOverdue(d, t) })),
      payments: x.payments.map(({ key: _k, ...p }) => p), paymentDueDate: a.paymentDueDate, deliveryAcceptedAt: a.deliveryAcceptedAt,
      completedAt: a.completedAt, cancelledAt: a.cancelledAt, amendments: x.amendments, disputes: x.disputes,
      events: [...x.events].reverse().map((e) => eventView(a, e)), creator: card(profileById(a.profileId)),
      caps: { review: role === 'hiring' && can(a.brandId, 'campaign.review'), payment: role === 'hiring' && can(a.brandId, 'campaign.payment_report') },
      version: a.version,
    }
  }
  function touch(a: StoredAssignment) { a.version++; save() }

  // ---- campaign views ----
  function campaignView(c: StoredCampaign): Campaign {
    const b = brandInfo(c.brandId)
    const apps = load().applications.filter((a) => a.campaignId === c.id)
    const cap = capacity(c.id)
    const asg = load().assignments.filter((a) => a.campaignId === c.id)
    const finance = can(c.brandId, 'campaign.finance.read')
    const paid = sum(asg.map((a) => paymentTotals(a.payments).confirmed))
    const wh = sum(asg.map((a) => a.withholdingSatang))
    const count = (s: Application['status']) => apps.filter((a) => a.status === s).length
    const brandRow = ctx.brand(c.brandId)
    return {
      id: c.id, brandId: c.brandId, brandName: b.name, brandColor: b.color, brandLogoUrl: b.logoUrl, brandVerification: verifOf(c.brandId).status,
      sourceContentId: c.sourceContentId, sourceContentTitle: c.sourceContentTitle, lifecycle: c.lifecycle, recruitmentState: c.recruitmentState,
      slotLimit: c.slotLimit, brief: clone(brief(c)), publishedAt: c.publishedAt, feeCredits: c.feeCredits,
      counts: { applied: count('APPLIED'), shortlisted: count('SHORTLISTED'), offered: count('OFFERED'), accepted: count('ACCEPTED'), rejected: count('REJECTED'), withdrawn: count('WITHDRAWN'), total: apps.length },
      slots: { reserved: cap.reserved, committed: cap.committed },
      money: finance
        ? { budgetSatang: c.budgetSatang, reservedSatang: cap.reservedSatang, committedSatang: cap.committedSatang, paidNetSatang: paid, withholdingSatang: wh, remainingSatang: c.budgetSatang - cap.reservedSatang - cap.committedSatang }
        : { budgetSatang: 0, reservedSatang: 0, committedSatang: 0, paidNetSatang: 0, withholdingSatang: 0, remainingSatang: 0 },
      caps: {
        manage: can(c.brandId, 'campaign.manage'), review: can(c.brandId, 'campaign.review'), finance,
        payment: can(c.brandId, 'campaign.payment_report'), publish: ctx.roleIn(c.brandId) === 'owner' && brandRow?.ownerId === me().id,
      },
      version: c.version, createdAt: c.createdAt, updatedAt: c.updatedAt,
    }
  }
  const isListed = (c: StoredCampaign) => (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE') && c.recruitmentState === 'OPEN' && brief(c).dates.applicationClosesAt >= today() && verifOf(c.brandId).status === 'VERIFIED'
  function marketView(c: StoredCampaign): MarketCampaign {
    const b = brandInfo(c.brandId)
    const br = brief(c)
    const cap = capacity(c.id)
    const p = myProfile()
    const app = p ? load().applications.find((a) => a.campaignId === c.id && a.profileId === p.id) : null
    return {
      id: c.id, brandName: b.name, brandColor: b.color, brandLogoUrl: b.logoUrl, brandVerified: verifOf(c.brandId).status === 'VERIFIED',
      title: br.title, type: br.type, objective: br.objective, category: br.category, description: br.description,
      platforms: platformsOfBrief(br), deliverables: clone(br.deliverables), eligibility: clone(br.eligibility),
      cashPerCreatorSatang: br.cashPerCreatorSatang, cashMaxPerCreatorSatang: br.cashMaxPerCreatorSatang ?? null, giftValueSatang: br.giftValueSatang, giftDescription: br.giftDescription,
      shippingRequired: br.shippingRequired, paymentTermDays: br.paymentTermDays, rights: clone(br.rights), disclosure: br.disclosure, permittedClaims: br.permittedClaims, withholdingNote: br.withholdingNote,
      dates: clone(br.dates), slotLimit: c.slotLimit, slotsOpen: Math.max(0, c.slotLimit - cap.reserved - cap.committed),
      briefRevision: br.revisionNumber, publishedAt: c.publishedAt ?? c.createdAt, isOwnBrand: !!ctx.roleIn(c.brandId),
      myApplication: app ? { id: app.id, status: app.status } : null,
    }
  }
  function applicationView(a: StoredApplication): Application {
    const c = load().campaigns.find((x) => x.id === a.campaignId)!
    const b = brandInfo(c.brandId)
    const p = profileById(a.profileId)
    const offer = a.offers[a.offers.length - 1] ?? null
    let offerView: Offer | null = null
    if (offer) { const { applicationId: _a, ...rest } = clone(offer); offerView = rest }
    return {
      id: a.id, campaignId: a.campaignId, campaignTitle: brief(c).title, brandName: b.name, brandColor: b.color, brandLogoUrl: b.logoUrl,
      creator: card(p), briefRevision: a.briefRevision, status: a.status, pitch: a.pitch, selectedSocialIds: [...a.selectedSocialIds],
      submittedAt: a.submittedAt, offer: offerView, assignmentId: a.assignmentId, mine: p?.userId === me().id, version: a.version,
    }
  }
  function applicationAccess(id: string): { a: StoredApplication; c: StoredCampaign; mine: boolean } {
    const a = load().applications.find((x) => x.id === id)
    const c = a ? load().campaigns.find((x) => x.id === a.campaignId) : null
    const mine = !!a && profileById(a.profileId)?.userId === me().id
    if (!a || !c || (!mine && !can(c.brandId, 'campaign.read'))) err(404, 'NOT_FOUND', 'Application not found')
    return { a: a!, c: c!, mine }
  }

  function eligibilityFor(c: StoredCampaign) {
    const p = myProfile()
    const applied = !!p && load().applications.some((a) => a.campaignId === c.id && a.profileId === p.id)
    const { checks, usableSocialIds } = eligibilityChecks({
      emailVerified: !!me().verifiedAt, profile: p, brief: brief(c), open: isListed(c), ownBrand: !!ctx.roleIn(c.brandId), alreadyApplied: applied, today: today(),
    })
    return { eligible: checks.every((x) => x.ok), checks, usableSocialIds, feeCredits: CAMPBOARD_CONFIG.applyCredits }
  }

  function newAssignment(app: StoredApplication, c: StoredCampaign, offer: StoredOffer): StoredAssignment {
    const terms = offer.terms
    let ordinal = 0
    const deliverables: StoredDeliverable[] = terms.deliverables.flatMap((s) => Array.from({ length: s.quantity }, () => ({
      id: nextId('dl'), specKey: s.key, platform: s.platform, format: s.format, ordinal: ++ordinal, requiresPost: s.platform !== 'ugc',
      requiresDraft: s.requiresDraft, revisionLimit: s.revisionLimit, revisionsRequested: 0,
      dueDate: s.requiresDraft && terms.dates.draftDueDate && s.platform === 'ugc' ? terms.dates.draftDueDate : terms.dates.publishDueDate,
      state: 'NOT_STARTED' as const, revisions: [], evidence: null, acceptedAt: null,
    })))
    const a: StoredAssignment = {
      id: nextId('asg'), campaignId: c.id, applicationId: app.id, offerId: offer.id, profileId: app.profileId, brandId: c.brandId,
      terms: clone(terms), grossSatang: offer.grossSatang, withholdingSatang: offer.withholdingSatang, netDueSatang: offer.netSatang, giftValueSatang: offer.giftValueSatang,
      shipping: { state: terms.shippingRequired ? 'AWAITING_ADDRESS' : 'NOT_REQUIRED', carrier: '', tracking: '', address: null, shippedAt: null, receivedAt: null },
      deliverables, payments: [], amendments: [], disputes: [], events: [], paymentDueDate: null, deliveryAcceptedAt: null, completedAt: null, cancelledAt: null,
      version: 1, createdAt: nowISO(),
    }
    event(a, 'creator', 'offer_accepted')
    return a
  }

  // ---- earnings (spec §10.2): integer sums, source-labelled ----
  function earnings(q: { from: ISODate; to: ISODate; source: 'all' | 'marketplace' | 'external' }): Earnings {
    const d = load()
    const t = today()
    const p = myProfile()
    const inRange = (x: string) => x >= q.from && x <= q.to
    const useM = q.source !== 'external'
    const useE = q.source !== 'marketplace'
    const asg = p && useM ? d.assignments.filter((a) => a.profileId === p.id) : []
    const jobs = useE ? d.jobs.filter((j) => j.userId === me().id && !j.archivedAt) : []
    const history: EarningsLine[] = []
    for (const a of asg) for (const x of a.payments) if (x.status === 'CONFIRMED' && inRange(x.transferDate)) history.push({ date: x.transferDate, amountSatang: x.amountSatang, origin: 'MARKETPLACE_CONFIRMED', title: a.terms.title, counterparty: brandInfo(a.brandId).name, link: `/app/assignments/${a.id}` })
    for (const j of jobs) for (const x of j.payments) if (inRange(x.receivedAt)) history.push({ date: x.receivedAt, amountSatang: x.amountSatang, origin: 'EXTERNAL_SELF_REPORTED', title: j.title, counterparty: j.clientName, link: `/app/creator/external-jobs/${j.id}` })
    history.sort((a, b) => b.date.localeCompare(a.date))
    const mReceived = sum(history.filter((h) => h.origin === 'MARKETPLACE_CONFIRMED').map((h) => h.amountSatang))
    const eReceived = sum(history.filter((h) => h.origin === 'EXTERNAL_SELF_REPORTED').map((h) => h.amountSatang))

    let awaitingM = 0; let overdue = 0; let disputed = 0; let wip = 0
    for (const a of asg) {
      const tot = paymentTotals(a.payments)
      const remaining = Math.max(0, a.netDueSatang - tot.confirmed)
      if (a.deliveryAcceptedAt || a.cancelledAt) {
        if (openDispute(a) || tot.disputed) { disputed += remaining; continue }
        awaitingM += remaining
        if (a.paymentDueDate && a.paymentDueDate < t) overdue += remaining
      } else if (!a.completedAt) wip += remaining
    }
    let awaitingE = 0
    for (const j of jobs) {
      if (j.netDueSatang === null || j.status === 'CANCELLED' || j.status === 'PAID') continue
      const remaining = Math.max(0, j.netDueSatang - j.receivedSatang)
      if (j.status === 'DELIVERED') { awaitingE += remaining; if (j.dueDate && j.dueDate < t) overdue += remaining } else wip += remaining
    }
    const agreedA = asg.filter((a) => inRange(a.createdAt.slice(0, 10)))
    const agreedJ = jobs.filter((j) => inRange((j.startDate ?? j.createdAt).slice(0, 10)))
    const expenses = sum(jobs.flatMap((j) => j.expenses.filter((e) => inRange(e.incurredAt)).map((e) => e.amountSatang)))
    const apps = p ? d.applications.filter((a) => a.profileId === p.id) : []
    const pendingOffers = apps.flatMap((a) => a.offers.filter((o) => o.status === 'PENDING'))
    const months: string[] = []
    for (let m = monthKey(q.from); m <= monthKey(q.to); m = monthKey(addDays(`${m}-28`, 7))) months.push(m)
    const upcoming: Earnings['upcoming'] = []
    for (const a of asg) {
      if (a.completedAt || a.cancelledAt) continue
      for (const dl of a.deliverables) if (dl.state !== 'ACCEPTED') upcoming.push({ date: dl.dueDate, title: `${a.terms.title} · #${dl.ordinal}`, kind: 'deliverable', link: `/app/assignments/${a.id}`, overdue: dl.dueDate < t })
      if (a.deliveryAcceptedAt && a.paymentDueDate && !settled(a)) upcoming.push({ date: a.paymentDueDate, title: a.terms.title, kind: 'payment', link: `/app/assignments/${a.id}`, overdue: a.paymentDueDate < t })
    }
    for (const j of jobs) if (j.dueDate && (j.status === 'PLANNED' || j.status === 'IN_PROGRESS')) upcoming.push({ date: j.dueDate, title: j.title, kind: 'external', link: `/app/creator/external-jobs/${j.id}`, overdue: j.dueDate < t })
    upcoming.sort((a, b) => a.date.localeCompare(b.date))
    const received = mReceived + eReceived
    return {
      range: { from: q.from, to: q.to },
      received: { totalSatang: received, marketplaceSatang: mReceived, externalSatang: eReceived },
      awaiting: { totalSatang: awaitingM + awaitingE, overdueSatang: overdue, disputedSatang: disputed, marketplaceSatang: awaitingM, externalSatang: awaitingE },
      wipSatang: wip,
      grossAgreedSatang: sum(agreedA.map((a) => a.grossSatang)) + sum(agreedJ.map((j) => j.grossSatang ?? 0)),
      withholdingSatang: sum(agreedA.map((a) => a.withholdingSatang)) + sum(agreedJ.map((j) => j.withholdingSatang ?? 0)),
      expensesSatang: expenses,
      cashNetSatang: received - expenses,
      pipeline: { applications: apps.filter((a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED').length, offers: pendingOffers.length, offerValueSatang: sum(pendingOffers.map((o) => o.netSatang)) },
      byMonth: months.map((m) => ({ month: m, marketplaceSatang: sum(history.filter((h) => h.origin === 'MARKETPLACE_CONFIRMED' && monthKey(h.date) === m).map((h) => h.amountSatang)), externalSatang: sum(history.filter((h) => h.origin === 'EXTERNAL_SELF_REPORTED' && monthKey(h.date) === m).map((h) => h.amountSatang)) })),
      stages: [
        { key: 'applied', count: apps.filter((a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED').length },
        { key: 'offers', count: pendingOffers.length },
        { key: 'active', count: asg.filter((a) => !a.completedAt && !a.cancelledAt && !a.deliveryAcceptedAt).length },
        { key: 'awaitingPayment', count: asg.filter((a) => !a.completedAt && (a.deliveryAcceptedAt || a.cancelledAt) && !settled(a)).length },
        { key: 'completed', count: asg.filter((a) => a.completedAt).length },
        { key: 'external', count: jobs.length },
      ],
      upcoming: upcoming.slice(0, 8),
      history,
    }
  }

  function jobView(j: ExternalJob & { userId: string }): ExternalJob {
    const { userId: _u, ...rest } = clone(j)
    return rest
  }
  function jobAccess(id: string) {
    const j = load().jobs.find((x) => x.id === id && x.userId === me().id)
    if (!j) err(404, 'NOT_FOUND', 'Job not found')
    return j!
  }
  function validateJob(i: ExternalJobInput) {
    const e: Record<string, string> = {}
    if (!i.clientName.trim()) e.clientName = 'required'
    if (!i.title.trim()) e.title = 'required'
    if (i.title.length > 120 || i.clientName.length > 80) e.title = 'too_long'
    for (const k of ['grossSatang', 'withholdingSatang', 'giftValueSatang'] as const) {
      const v = i[k]
      if (v !== null && (!Number.isInteger(v) || v < 0)) e[k] = 'invalid_money'
    }
    if ((i.withholdingSatang ?? 0) > (i.grossSatang ?? 0)) e.withholdingSatang = 'withholding_over'
    if (i.postUrl && !/^https:\/\//i.test(i.postUrl)) e.postUrl = 'https_only'
    if (i.notes.length > 2000) e.notes = 'too_long'
    if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Please check the highlighted fields', e)
  }
  const jobNet = (i: ExternalJobInput) => (i.grossSatang === null ? null : i.grossSatang - (i.withholdingSatang ?? 0))

  function checkLink(url: string, field = 'url') {
    const r = checkExternalUrl(url)
    if (!r.ok) err(400, r.code === 'SOURCE_NOT_SUPPORTED' ? 'SOURCE_NOT_SUPPORTED' : 'INVALID_EXTERNAL_URL', 'Use an https link from Google Drive, Dropbox, TikTok, Instagram, Facebook or YouTube', { [field]: r.reason })
    return (r as { url: string }).url
  }

  const api: CampboardApi = {
    // ---------------------------------------------------------- account
    async prefs() {
      await ctx.net()
      const id = me().id
      return clone(load().prefs[id] ?? { accountTypes: [], primaryIntent: null, activeView: 'hiring', onboardingSeenAt: null, marketplaceTermsVersion: null })
    },
    async updatePrefs(patch) {
      await ctx.net()
      const d = load()
      const id = me().id
      const cur = d.prefs[id] ?? { accountTypes: [], primaryIntent: null, activeView: 'hiring', onboardingSeenAt: null, marketplaceTermsVersion: null }
      const next = { ...cur, ...patch }
      next.accountTypes = [...new Set(next.accountTypes)].filter((x) => ['brand', 'agency', 'creator'].includes(x))
      if (next.primaryIntent && !next.accountTypes.includes(next.primaryIntent)) next.primaryIntent = next.accountTypes[0] ?? null
      // Creator view needs creator mode on; turning it off is only a view preference (records stay).
      if (next.activeView === 'creator' && !next.accountTypes.includes('creator')) next.activeView = 'hiring'
      d.prefs[id] = next
      save()
      return clone(next)
    },

    // ---------------------------------------------------------- creator profile & verification
    creator: {
      async me() {
        await ctx.net()
        const p = myProfile()
        return p ? profileView(p) : null
      },
      async save(input) {
        await ctx.net()
        const e: Record<string, string> = {}
        if (!input.displayName.trim()) e.displayName = 'required'
        if (input.displayName.length > 60) e.displayName = 'too_long'
        if (input.bio.length > 600) e.bio = 'too_long'
        if (!input.categories.length) e.categories = 'pick_one'
        if (input.categories.length > 5) e.categories = 'too_many'
        if (input.portfolioLinks.length > 6) e.portfolioLinks = 'too_many'
        for (const l of input.portfolioLinks) if (!/^https:\/\/[^\s]+$/i.test(l)) e.portfolioLinks = 'https_only'
        if (input.rateFromSatang !== null && (!Number.isInteger(input.rateFromSatang) || input.rateFromSatang < 0)) e.rateFrom = 'invalid_money'
        if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Please check the highlighted fields', e)
        const d = load()
        let p = myProfile()
        const now = nowISO()
        if (!p) {
          p = {
            id: nextId('cp'), userId: me().id, avatarUrl: me().avatarUrl ?? null, status: 'DRAFT', termsAcceptedAt: null,
            identity: { status: 'NOT_STARTED', method: null, verifiedAt: null, expiresAt: null, reasonCode: null }, socials: [], updatedAt: now, ...clone(input),
          }
          d.profiles.push(p)
        } else Object.assign(p, clone(input), { updatedAt: now })
        if (p.status === 'DRAFT' && p.termsAcceptedAt && p.ageConfirmed) p.status = 'ACTIVE'
        save()
        return profileView(p)
      },
      async acceptTerms() {
        await ctx.net()
        const p = requireProfile()
        p.termsAcceptedAt = nowISO()
        if (p.status === 'DRAFT' && p.ageConfirmed) p.status = 'ACTIVE'
        const prefs = load().prefs[me().id]
        if (prefs) prefs.marketplaceTermsVersion = CAMPBOARD_CONFIG.termsVersion
        save()
        return profileView(p)
      },
      async addSocial(input) {
        await ctx.net()
        const p = requireProfile()
        const handle = input.handle.trim().replace(/^@/, '').toLowerCase()
        if (!/^[a-z0-9._]{2,30}$/.test(handle)) err(400, 'INVALID_INPUT', 'Check the handle', { handle: 'handle' })
        if (input.followers !== null && (!Number.isInteger(input.followers) || input.followers < 0)) err(400, 'INVALID_INPUT', 'Check the follower count', { followers: 'invalid' })
        if (p.socials.some((s) => s.platform === input.platform && s.handle === handle)) err(409, 'CONFLICT', 'This account is already on your profile')
        // One verified owner per account: a second claim goes to review instead of silently winning.
        const claimed = load().profiles.some((o) => o.id !== p.id && o.socials.some((s) => s.platform === input.platform && s.handle === handle && s.ownership === 'VERIFIED'))
        if (claimed) err(409, 'CONFLICT', 'Another creator has verified this account. Contact support if it is yours.')
        const base: Record<string, string> = { tiktok: 'https://www.tiktok.com/@', instagram: 'https://www.instagram.com/', facebook: 'https://www.facebook.com/', youtube: 'https://www.youtube.com/@' }
        p.socials.push({ id: nextId('so'), platform: input.platform, handle, profileUrl: `${base[input.platform]}${handle}`, ownership: 'UNVERIFIED', challengeCode: null, challengeExpiresAt: null, verifiedAt: null, method: null, followers: input.followers, metricOrigin: 'USER_REPORTED', metricAsOf: input.followers === null ? null : nowISO() })
        p.updatedAt = nowISO()
        save()
        return profileView(p)
      },
      async removeSocial(id) {
        await ctx.net()
        const p = requireProfile()
        p.socials = p.socials.filter((s) => s.id !== id)
        save()
        return profileView(p)
      },
      async startChallenge(id) {
        await ctx.net()
        const p = requireProfile()
        const s = p.socials.find((x) => x.id === id) ?? err(404, 'NOT_FOUND', 'Account not found')
        if (s.ownership === 'VERIFIED') err(409, 'INVALID_TRANSITION', 'Already verified')
        s.challengeCode = `PLN-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
        s.challengeExpiresAt = hoursFromNow(24)
        s.ownership = 'CHALLENGE_PENDING'
        save()
        return profileView(p)
      },
      async submitChallenge(id) {
        await ctx.net()
        const p = requireProfile()
        const s = p.socials.find((x) => x.id === id) ?? err(404, 'NOT_FOUND', 'Account not found')
        if (s.ownership !== 'CHALLENGE_PENDING' || !s.challengeExpiresAt) err(409, 'INVALID_TRANSITION', 'Start the check first')
        if (s.challengeExpiresAt! < nowISO()) { s.ownership = 'UNVERIFIED'; s.challengeCode = null; save(); err(409, 'INVALID_TRANSITION', 'The code expired. Start again.') }
        s.ownership = 'PENDING_REVIEW'
        save()
        return profileView(p)
      },
      async requestIdentity() {
        await ctx.net()
        const p = requireProfile()
        if (p.identity.status === 'VERIFIED' || p.identity.status === 'PENDING') err(409, 'INVALID_TRANSITION', 'Already in progress')
        p.identity = { status: 'PENDING', method: 'MANUAL_REVIEW', verifiedAt: null, expiresAt: null, reasonCode: null }
        save()
        return profileView(p)
      },
    },

    async brandVerification(brandId) {
      await ctx.net()
      if (!ctx.roleIn(brandId)) err(404, 'NOT_FOUND', 'Brand not found')
      return clone(verifOf(brandId))
    },
    async requestBrandVerification(brandId) {
      await ctx.net()
      if (!can(brandId, 'campaign.payment_report')) err(403, 'FORBIDDEN', 'Owners and admins request verification')
      const v = verifOf(brandId)
      if (v.status === 'VERIFIED' || v.status === 'PENDING') return clone(v)
      load().brandVerif[brandId] = { status: 'PENDING', requestedAt: nowISO() }
      save()
      return clone(load().brandVerif[brandId]!)
    },

    // ---------------------------------------------------------- marketplace
    async board(q) {
      await ctx.net()
      sweep()
      const search = (q.search ?? '').trim().toLowerCase()
      let rows = load().campaigns.filter(isListed).map(marketView)
      rows = rows.filter((c) => (!search || `${c.title} ${c.brandName} ${c.description}`.toLowerCase().includes(search))
        && (!q.platform || q.platform === 'all' || c.platforms.includes(q.platform))
        && (!q.type || q.type === 'all' || c.type === q.type)
        && (!q.objective || q.objective === 'all' || c.objective === q.objective)
        && (!q.category || q.category === 'all' || c.category === q.category)
        && (!q.region || q.region === 'all' || !c.eligibility.region || c.eligibility.region === q.region || c.eligibility.region === 'nationwide')
        && (!q.minCashSatang || c.cashPerCreatorSatang >= q.minCashSatang))
      const sort = q.sort ?? 'newest'
      rows.sort((a, b) => sort === 'closing' ? a.dates.applicationClosesAt.localeCompare(b.dates.applicationClosesAt) || a.id.localeCompare(b.id)
        : sort === 'cash' ? b.cashPerCreatorSatang - a.cashPerCreatorSatang || a.id.localeCompare(b.id)
          : b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id))
      const pageSize = q.pageSize ?? 12
      const page = Math.max(1, q.page ?? 1)
      return { data: rows.slice((page - 1) * pageSize, page * pageSize), meta: { page, pageSize, total: rows.length, pageCount: Math.max(1, Math.ceil(rows.length / pageSize)) } } satisfies Paginated<MarketCampaign>
    },
    async listing(id) {
      await ctx.net()
      sweep()
      const c = load().campaigns.find((x) => x.id === id)
      const p = myProfile()
      const involved = !!c && !!p && load().applications.some((a) => a.campaignId === c.id && a.profileId === p.id)
      if (!c || (!isListed(c) && !involved && !ctx.roleIn(c.brandId)) || c.lifecycle === 'DRAFT') err(404, 'NOT_FOUND', 'This campaign is not open')
      return marketView(c!)
    },
    async eligibility(id) {
      await ctx.net()
      sweep()
      const c = load().campaigns.find((x) => x.id === id)
      if (!c || c.lifecycle === 'DRAFT') err(404, 'NOT_FOUND', 'This campaign is not open')
      return eligibilityFor(c!)
    },

    // ---------------------------------------------------------- hiring: campaigns
    async campaigns(brandId) {
      await ctx.net()
      sweep()
      const mine = new Set(ctx.myBrandIds())
      return load().campaigns.filter((c) => mine.has(c.brandId) && (!brandId || c.brandId === brandId) && can(c.brandId, 'campaign.read'))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(campaignView)
    },
    async campaign(id) {
      await ctx.net()
      sweep()
      return campaignView(campaignAccess(id, 'campaign.read'))
    },
    async createDraft(input) {
      await ctx.net()
      if (!ctx.roleIn(input.brandId)) err(404, 'NOT_FOUND', 'Brand not found')
      if (!can(input.brandId, 'campaign.manage')) err(403, 'FORBIDDEN', 'Your role in this brand does not allow this')
      const e = validateCampaignDraft(input, today())
      if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Please check the highlighted fields', e)
      let srcTitle: string | null = null
      if (input.sourceContentId) {
        const src = ctx.content(input.sourceContentId)
        if (!src || src.brandId !== input.brandId) err(400, 'INVALID_INPUT', 'The post must belong to the same brand', { sourceContentId: 'same_brand' })
        srcTitle = src!.title
      }
      const now = nowISO()
      const c: StoredCampaign = {
        id: nextId('cmp'), brandId: input.brandId, sourceContentId: input.sourceContentId ?? null, sourceContentTitle: srcTitle, createdBy: me().id,
        lifecycle: 'DRAFT', recruitmentState: 'CLOSED', slotLimit: input.slotLimit, budgetSatang: input.budgetSatang,
        briefs: [{ ...clone(input.brief), revisionNumber: 1, createdAt: now }], publishedAt: null, feeCredits: null, publishKey: null,
        version: 1, createdAt: now, updatedAt: now,
      }
      load().campaigns.push(c)
      save()
      return campaignView(c)
    },
    async updateDraft(id, input) {
      await ctx.net()
      sweep()
      const c = campaignAccess(id, 'campaign.manage')
      if (input.version !== c.version) err(409, 'VERSION_CONFLICT', 'Someone else changed this campaign')
      if (c.lifecycle === 'COMPLETED' || c.lifecycle === 'CANCELLED') err(409, 'INVALID_TRANSITION', 'This campaign is closed')
      const e = validateCampaignDraft({ ...input, brief: { ...input.brief, dates: c.lifecycle === 'DRAFT' ? input.brief.dates : { ...input.brief.dates, applicationClosesAt: input.brief.dates.applicationClosesAt < today() ? today() : input.brief.dates.applicationClosesAt } } }, today())
      if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Please check the highlighted fields', e)
      const cap = capacity(c.id)
      if (input.slotLimit < cap.reserved + cap.committed) err(409, 'CAPACITY_REACHED', 'Slots can’t go below offers and accepted creators', { slotLimit: 'below_used' })
      if (input.budgetSatang < cap.reservedSatang + cap.committedSatang) err(409, 'BUDGET_EXCEEDED', 'Budget can’t go below offers and accepted pay', { budget: 'below_used' })
      const now = nowISO()
      c.slotLimit = input.slotLimit
      c.budgetSatang = input.budgetSatang
      if (c.lifecycle === 'DRAFT') c.briefs = [{ ...clone(input.brief), revisionNumber: 1, createdAt: now }]
      // Published: a new brief revision. Open applications keep theirs; accepted terms never change.
      else c.briefs.push({ ...clone(input.brief), revisionNumber: brief(c).revisionNumber + 1, createdAt: now })
      c.version++; c.updatedAt = now
      save()
      return campaignView(c)
    },
    async publishQuote(id) {
      await ctx.net()
      const c = campaignAccess(id, 'campaign.read')
      const owner = ctx.brand(c.brandId)?.ownerId ?? ''
      return { feeCredits: CAMPBOARD_CONFIG.publishCredits, available: owner === me().id ? ctx.wallet(owner).available : 0, payerIsMe: owner === me().id }
    },
    async publish(id, input) {
      await ctx.net()
      sweep()
      const c = campaignAccess(id, 'campaign.read')
      // Replays of the same request return the original result (idempotency key).
      if (c.publishKey && c.publishKey === input.idempotencyKey) return campaignView(c)
      if (c.lifecycle !== 'DRAFT') err(409, 'INVALID_TRANSITION', 'Already published')
      const brandRow = ctx.brand(c.brandId)
      if (!brandRow || brandRow.ownerId !== me().id || ctx.roleIn(c.brandId) !== 'owner') err(403, 'FORBIDDEN', 'Only the brand’s billing owner can publish (it uses their credits)')
      if (verifOf(c.brandId).status !== 'VERIFIED') err(409, 'VERIFICATION_REQUIRED', 'Verify the brand before publishing')
      if (input.expectedVersion !== c.version) err(409, 'VERSION_CONFLICT', 'The campaign changed. Review it again.')
      if (input.acknowledgedFeeCredits !== CAMPBOARD_CONFIG.publishCredits) err(409, 'CONFLICT', `The publish fee is now ${CAMPBOARD_CONFIG.publishCredits} credits`, { fee: String(CAMPBOARD_CONFIG.publishCredits) })
      const e = validateCampaignDraft({ brandId: c.brandId, slotLimit: c.slotLimit, budgetSatang: c.budgetSatang, brief: brief(c) }, today())
      if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Please check the highlighted fields', e)
      // Charge once per campaign (unique operation key); listing only after it succeeds.
      ctx.post(brandRow!.ownerId, 'consume', -CAMPBOARD_CONFIG.publishCredits, 0, 'campaign', c.id, `campaign_publish:${c.id}`)
      ctx.persistMain()
      const now = nowISO()
      Object.assign(c, { lifecycle: 'RECRUITING', recruitmentState: 'OPEN', publishedAt: now, feeCredits: CAMPBOARD_CONFIG.publishCredits, publishKey: input.idempotencyKey, updatedAt: now })
      c.version++
      save()
      return campaignView(c)
    },
    async recruitment(id, action) {
      await ctx.net()
      sweep()
      const c = campaignAccess(id, 'campaign.manage')
      if (c.lifecycle === 'DRAFT' || c.lifecycle === 'COMPLETED' || c.lifecycle === 'CANCELLED') err(409, 'INVALID_TRANSITION', 'Recruitment can’t change now')
      if (action === 'pause') { if (c.recruitmentState !== 'OPEN') err(409, 'INVALID_TRANSITION', 'Recruitment is not open'); c.recruitmentState = 'PAUSED' }
      if (action === 'resume') {
        if (c.recruitmentState === 'OPEN') err(409, 'INVALID_TRANSITION', 'Already open')
        if (brief(c).dates.applicationClosesAt < today()) err(409, 'CAMPAIGN_CLOSED', 'Move the closing date first (edit the campaign)')
        const cap = capacity(c.id)
        if (cap.reserved + cap.committed >= c.slotLimit) err(409, 'CAPACITY_REACHED', 'Every slot is taken')
        c.recruitmentState = 'OPEN' // Reopening in the original scope is free.
      }
      if (action === 'close') {
        c.recruitmentState = 'CLOSED'
        // Open applications are resolved explicitly; pending offers stay valid until they expire.
        for (const a of load().applications.filter((x) => x.campaignId === c.id && (x.status === 'APPLIED' || x.status === 'SHORTLISTED'))) { a.status = 'REJECTED'; a.version++ }
        maybeCompleteCampaign(c)
      }
      c.version++; c.updatedAt = nowISO()
      save()
      return campaignView(c)
    },
    async cancel(id, reason) {
      await ctx.net()
      sweep()
      const c = campaignAccess(id, 'campaign.manage')
      if (c.lifecycle === 'COMPLETED' || c.lifecycle === 'CANCELLED') err(409, 'INVALID_TRANSITION', 'Already closed')
      if (!reason.trim()) err(400, 'INVALID_INPUT', 'Add a reason', { reason: 'required' })
      // Accepted work is never silently abandoned: those need an agreed cancellation.
      if (load().assignments.some((a) => a.campaignId === c.id && !a.completedAt && !a.cancelledAt)) err(409, 'INVALID_TRANSITION', 'Creators are already working. Agree a cancellation in each assignment first.')
      for (const a of load().applications.filter((x) => x.campaignId === c.id)) {
        for (const o of a.offers) if (o.status === 'PENDING') { o.status = 'REVOKED'; o.respondedAt = nowISO() }
        if (['APPLIED', 'SHORTLISTED', 'OFFERED'].includes(a.status)) { a.status = 'REJECTED'; a.version++ }
      }
      c.lifecycle = 'CANCELLED'; c.recruitmentState = 'CLOSED'; c.version++; c.updatedAt = nowISO()
      save()
      return campaignView(c)
    },
    async duplicate(id) {
      await ctx.net()
      const src = campaignAccess(id, 'campaign.manage')
      const b = clone(brief(src))
      const close = addDays(today(), 7)
      b.title = `${b.title} (2)`
      b.dates = { applicationClosesAt: close, draftDueDate: b.dates.draftDueDate ? addDays(close, 5) : null, publishDueDate: addDays(close, 12) }
      const now = nowISO()
      const c: StoredCampaign = { ...clone(src), id: nextId('cmp'), lifecycle: 'DRAFT', recruitmentState: 'CLOSED', briefs: [{ ...b, revisionNumber: 1, createdAt: now }], publishedAt: null, feeCredits: null, publishKey: null, createdBy: me().id, version: 1, createdAt: now, updatedAt: now }
      load().campaigns.push(c)
      save()
      return campaignView(c)
    },

    // ---------------------------------------------------------- applications & offers
    async applications(campaignId) {
      await ctx.net()
      sweep()
      const c = campaignAccess(campaignId, 'campaign.read')
      return load().applications.filter((a) => a.campaignId === c.id).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map(applicationView)
    },
    async myApplications() {
      await ctx.net()
      sweep()
      const p = myProfile()
      if (!p) return []
      return load().applications.filter((a) => a.profileId === p.id).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).map(applicationView)
    },
    async apply(campaignId, input) {
      await ctx.net()
      sweep()
      const c = load().campaigns.find((x) => x.id === campaignId)
      if (!c || c.lifecycle === 'DRAFT') err(404, 'NOT_FOUND', 'This campaign is not open')
      const el = eligibilityFor(c!)
      const failed = el.checks.filter((x) => !x.ok).map((x) => x.key)
      if (failed.includes('applied')) err(409, 'ALREADY_APPLIED', 'You already applied to this campaign')
      if (failed.includes('ownBrand')) err(403, 'FORBIDDEN', 'You can’t apply to a campaign of a brand you work in')
      if (failed.includes('open')) err(409, 'CAMPAIGN_CLOSED', 'Applications are closed')
      if (failed.length) err(409, 'VERIFICATION_REQUIRED', 'Finish the steps on your creator profile first', Object.fromEntries(failed.map((k) => [k, 'required'])))
      if (input.briefRevision !== brief(c!).revisionNumber) err(409, 'VERSION_CONFLICT', 'The brief changed. Read it again before applying.')
      if (input.acknowledgedFeeCredits !== el.feeCredits) err(409, 'CONFLICT', 'The application fee changed')
      const needed = postingPlatforms(brief(c!))
      const picked = input.selectedSocialIds.filter((id) => el.usableSocialIds.includes(id))
      const profile = myProfile()!
      if (needed.some((pl) => !profile.socials.some((s) => picked.includes(s.id) && s.platform === pl))) err(400, 'INVALID_INPUT', 'Pick a verified account for each platform', { socials: 'pick_each' })
      if (input.pitch.length > 1500) err(400, 'INVALID_INPUT', 'Pitch is too long', { pitch: 'too_long' })
      const todays = load().applications.filter((a) => a.profileId === profile.id && a.submittedAt.slice(0, 10) === today()).length
      if (todays >= CAMPBOARD_CONFIG.applicationsPerDay) err(429, 'RATE_LIMITED', 'Daily application limit reached. Try again tomorrow.')
      const a: StoredApplication = { id: nextId('app'), campaignId: c!.id, profileId: profile.id, briefRevision: input.briefRevision, status: 'APPLIED', pitch: input.pitch.trim(), selectedSocialIds: picked, submittedAt: nowISO(), version: 1, offers: [], assignmentId: null }
      load().applications.push(a)
      save()
      return applicationView(a)
    },
    async applicationAction(id, action, version) {
      await ctx.net()
      sweep()
      const { a, c, mine } = applicationAccess(id)
      if (version !== a.version) err(409, 'VERSION_CONFLICT', 'This application changed')
      if (action === 'withdraw') {
        if (!mine) err(403, 'FORBIDDEN', 'Only the creator can withdraw')
        if (!['APPLIED', 'SHORTLISTED', 'OFFERED', 'OFFER_EXPIRED'].includes(a.status)) err(409, 'INVALID_TRANSITION', 'Too late to withdraw. Use the assignment instead.')
        for (const o of a.offers) if (o.status === 'PENDING') { o.status = 'DECLINED'; o.respondedAt = nowISO() }
        a.status = 'WITHDRAWN'
      } else {
        if (!can(c.brandId, 'campaign.review')) err(403, 'FORBIDDEN', 'Your role in this brand does not allow this')
        if (action === 'shortlist') { if (a.status !== 'APPLIED') err(409, 'INVALID_TRANSITION', 'Only new applications can be shortlisted'); a.status = 'SHORTLISTED' }
        if (action === 'reject') { if (!['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(a.status)) err(409, 'INVALID_TRANSITION', 'Revoke the offer first'); a.status = 'REJECTED' }
      }
      a.version++
      save()
      return applicationView(a)
    },
    async sendOffer(applicationId, input) {
      await ctx.net()
      sweep()
      const { a, c } = applicationAccess(applicationId)
      if (!can(c.brandId, 'campaign.review')) err(403, 'FORBIDDEN', 'Your role in this brand does not allow this')
      if (input.version !== a.version) err(409, 'VERSION_CONFLICT', 'This application changed')
      if (!['APPLIED', 'SHORTLISTED', 'OFFER_EXPIRED'].includes(a.status)) err(409, 'INVALID_TRANSITION', 'An offer can’t be sent now')
      if (c.lifecycle === 'CANCELLED' || c.lifecycle === 'COMPLETED' || c.lifecycle === 'DRAFT') err(409, 'CAMPAIGN_CLOSED', 'This campaign is closed')
      const e: Record<string, string> = {}
      if (!Number.isInteger(input.grossSatang) || input.grossSatang < 0) e.gross = 'invalid_money'
      if (!Number.isInteger(input.withholdingSatang) || input.withholdingSatang < 0 || input.withholdingSatang > input.grossSatang) e.withholding = 'withholding_over'
      if (input.grossSatang === 0 && brief(c).giftValueSatang === 0) e.gross = 'no_compensation'
      if (!Number.isInteger(input.expiresInHours) || input.expiresInHours < 1 || input.expiresInHours > 168) e.expires = 'expiry_range'
      if (input.message.length > 1000) e.message = 'too_long'
      if (Object.keys(e).length) err(400, 'INVALID_INPUT', 'Please check the highlighted fields', e)
      // Re-check the creator is still eligible before selecting them.
      const p = profileById(a.profileId)
      if (!p || p.identity.status !== 'VERIFIED' || p.status !== 'ACTIVE') err(409, 'VERIFICATION_REQUIRED', 'This creator can’t be selected right now (verification changed)')
      const cap = capacity(c.id)
      if (cap.reserved + cap.committed >= c.slotLimit) err(409, 'CAPACITY_REACHED', 'Every slot is reserved or filled')
      if (cap.reservedSatang + cap.committedSatang + input.grossSatang > c.budgetSatang) err(409, 'BUDGET_EXCEEDED', 'This offer would go over the campaign budget')
      const offer: StoredOffer = {
        id: nextId('off'), applicationId: a.id, status: 'PENDING', grossSatang: input.grossSatang, withholdingSatang: input.withholdingSatang,
        netSatang: input.grossSatang - input.withholdingSatang, giftValueSatang: brief(c).giftValueSatang, message: input.message.trim(),
        expiresAt: hoursFromNow(input.expiresInHours), createdAt: nowISO(), respondedAt: null, terms: clone(brief(c)),
      }
      a.offers.push(offer)
      a.status = 'OFFERED'; a.version++
      save()
      return applicationView(a)
    },
    async offerAction(applicationId, action) {
      await ctx.net()
      sweep()
      const { a, c, mine } = applicationAccess(applicationId)
      const o = a.offers[a.offers.length - 1]
      if (!o) err(404, 'NOT_FOUND', 'No offer')
      if (action === 'revoke') {
        if (!can(c.brandId, 'campaign.review')) err(403, 'FORBIDDEN', 'Your role in this brand does not allow this')
        if (o!.status !== 'PENDING') err(409, 'INVALID_TRANSITION', 'This offer is no longer pending')
        o!.status = 'REVOKED'; o!.respondedAt = nowISO(); a.status = 'SHORTLISTED'
      } else {
        if (!mine) err(403, 'FORBIDDEN', 'Only the applicant can answer an offer')
        // Evaluated now, not by a worker: an expired offer can never be accepted.
        if (o!.status === 'EXPIRED' || (o!.status === 'PENDING' && o!.expiresAt <= nowISO())) err(409, 'OFFER_EXPIRED', 'This offer has expired')
        if (o!.status !== 'PENDING') err(409, 'INVALID_TRANSITION', 'This offer is no longer pending')
        if (action === 'decline') { o!.status = 'DECLINED'; o!.respondedAt = nowISO(); a.status = 'WITHDRAWN' }
        if (action === 'accept') {
          if (c.lifecycle === 'CANCELLED') err(409, 'CAMPAIGN_CLOSED', 'This campaign was cancelled')
          const el = eligibilityChecks({ emailVerified: !!me().verifiedAt, profile: profileById(a.profileId), brief: o!.terms, open: true, ownBrand: !!ctx.roleIn(c.brandId), alreadyApplied: false, today: today() })
          if (el.checks.some((x) => !x.ok && x.key !== 'open' && x.key !== 'socials')) err(409, 'VERIFICATION_REQUIRED', 'Your verification changed. Check your creator profile.')
          // Slot was reserved by this offer; acceptance converts it to committed in one step.
          o!.status = 'ACCEPTED'; o!.respondedAt = nowISO(); a.status = 'ACCEPTED'
          const asg = newAssignment(a, c, o!)
          load().assignments.push(asg)
          a.assignmentId = asg.id
          if (c.lifecycle === 'RECRUITING') c.lifecycle = 'ACTIVE'
          const cap = capacity(c.id)
          if (cap.committed >= c.slotLimit && c.recruitmentState === 'OPEN') c.recruitmentState = 'CLOSED'
          c.version++; c.updatedAt = nowISO()
        }
      }
      a.version++
      save()
      return applicationView(a)
    },

    // ---------------------------------------------------------- assignments
    async assignments(scope, brandId) {
      await ctx.net()
      sweep()
      const d = load()
      if (scope === 'creator') {
        const p = myProfile()
        return p ? d.assignments.filter((a) => a.profileId === p.id).map((a) => summaryOf(a, 'creator')).reverse() : []
      }
      const mine = new Set(ctx.myBrandIds())
      return d.assignments.filter((a) => mine.has(a.brandId) && (!brandId || a.brandId === brandId) && can(a.brandId, 'campaign.read')).map((a) => summaryOf(a, 'hiring')).reverse()
    },
    async assignment(id) {
      await ctx.net()
      sweep()
      const { a, role } = assignmentAccess(id)
      return assignmentView(a, role)
    },
    async shipping(id, action, input = {}) {
      await ctx.net()
      const { a, role } = assignmentAccess(id, action === 'ship' ? 'hiring' : 'creator', 'campaign.review')
      if (a.cancelledAt || a.completedAt) err(409, 'INVALID_TRANSITION', 'This assignment is closed')
      const s = a.shipping
      if (action === 'share_address') {
        if (s.state !== 'AWAITING_ADDRESS' && s.state !== 'ADDRESS_SHARED') err(409, 'INVALID_TRANSITION', 'The product is already on its way')
        const address = (input.address ?? '').trim()
        if (address.length < 10 || address.length > 500) err(400, 'INVALID_INPUT', 'Add the full delivery address', { address: 'address' })
        s.address = address; s.state = 'ADDRESS_SHARED'
        event(a, role, 'address_shared')
      }
      if (action === 'ship') {
        if (s.state !== 'ADDRESS_SHARED') err(409, 'INVALID_TRANSITION', 'Waiting for the creator’s address')
        s.carrier = (input.carrier ?? '').trim().slice(0, 60); s.tracking = (input.tracking ?? '').trim().slice(0, 80); s.state = 'SHIPPED'; s.shippedAt = nowISO()
        event(a, role, 'shipped', { carrier: s.carrier || '—' })
      }
      if (action === 'receive') {
        if (s.state !== 'SHIPPED') err(409, 'INVALID_TRANSITION', 'Nothing has been shipped yet')
        s.state = 'RECEIVED'; s.receivedAt = nowISO()
        event(a, role, 'received')
      }
      touch(a)
      return assignmentView(a, role)
    },
    async submitRevision(deliverableId, input) {
      await ctx.net()
      const { a, role, d } = deliverableAccess(deliverableId, 'creator')
      if (a.shipping.state !== 'NOT_REQUIRED' && a.shipping.state !== 'RECEIVED') err(409, 'INVALID_TRANSITION', 'Confirm you received the product first')
      if (d.state !== 'NOT_STARTED' && d.state !== 'REVISION_REQUESTED') err(409, 'INVALID_TRANSITION', 'This deliverable is waiting for review or already approved')
      const url = checkLink(input.url)
      if (input.notes.length > 1000) err(400, 'INVALID_INPUT', 'Notes are too long', { notes: 'too_long' })
      d.revisions.push({ revisionNumber: d.revisions.length + 1, url, notes: input.notes.trim(), submittedAt: nowISO(), review: null })
      d.state = 'DRAFT_SUBMITTED'
      event(a, role, 'draft_submitted', { n: d.ordinal, rev: d.revisions.length })
      touch(a)
      return assignmentView(a, role)
    },
    async review(deliverableId, action, notes) {
      await ctx.net()
      const { a, role, d } = deliverableAccess(deliverableId, 'hiring', 'campaign.review')
      if (d.state !== 'DRAFT_SUBMITTED') err(409, 'INVALID_TRANSITION', 'Nothing to review')
      const rev = d.revisions[d.revisions.length - 1]!
      if (action === 'request_revision') {
        if (notes.trim().length < 5) err(400, 'INVALID_INPUT', 'Say what to change', { notes: 'required' })
        if (d.revisionsRequested >= d.revisionLimit) err(409, 'INVALID_TRANSITION', `The agreed ${d.revisionLimit} revision(s) are used. Approve, or agree more in an amendment.`)
        d.revisionsRequested++
        d.state = 'REVISION_REQUESTED'
      } else d.state = 'APPROVED'
      rev.review = { action: action === 'approve' ? 'APPROVE' : 'REQUEST_REVISION', notes: notes.trim(), reviewerName: me().name, at: nowISO() }
      event(a, role, action === 'approve' ? 'draft_approved' : 'revision_requested', { n: d.ordinal })
      touch(a)
      return assignmentView(a, role)
    },
    async submitEvidence(deliverableId, input) {
      await ctx.net()
      const { a, role, d } = deliverableAccess(deliverableId, 'creator')
      if (!d.requiresPost) err(409, 'INVALID_TRANSITION', 'This deliverable is not posted publicly')
      const ready = d.state === 'APPROVED' || (!d.requiresDraft && d.state === 'NOT_STARTED')
      if (!ready) err(409, 'INVALID_TRANSITION', 'Post after the draft is approved')
      if (!input.disclosureAcknowledged) err(400, 'INVALID_INPUT', 'Confirm the sponsorship disclosure', { disclosure: 'required' })
      if (!input.publishedAt || input.publishedAt > today()) err(400, 'INVALID_INPUT', 'Check the posting date', { publishedAt: 'invalid_date' })
      const url = checkLink(input.url)
      d.evidence = { url, publishedAt: input.publishedAt, disclosureAcknowledged: true, verificationState: 'USER_REPORTED', submittedAt: nowISO() }
      d.state = 'POSTED'
      event(a, role, 'posted', { n: d.ordinal })
      touch(a)
      return assignmentView(a, role)
    },
    async acceptDelivery(deliverableId) {
      await ctx.net()
      const { a, role, d } = deliverableAccess(deliverableId, 'hiring', 'campaign.review')
      const ok = d.requiresPost ? d.state === 'POSTED' : d.state === 'APPROVED'
      if (!ok) err(409, 'INVALID_TRANSITION', d.requiresPost ? 'Waiting for the post link' : 'Approve the delivery first')
      d.state = 'ACCEPTED'; d.acceptedAt = nowISO()
      event(a, role, 'delivery_accepted', { n: d.ordinal })
      if (a.deliverables.every((x) => x.state === 'ACCEPTED')) {
        a.deliveryAcceptedAt = nowISO()
        a.paymentDueDate = addDays(today(), a.terms.paymentTermDays)
        event(a, 'system', a.netDueSatang > 0 ? 'all_delivered' : 'all_delivered_no_cash')
        maybeComplete(a)
      }
      touch(a)
      return assignmentView(a, role)
    },
    async reportPayment(assignmentId, input) {
      await ctx.net()
      const { a, role } = assignmentAccess(assignmentId, 'hiring', 'campaign.payment_report')
      const replay = a.payments.find((p) => p.key === input.idempotencyKey)
      if (replay) return assignmentView(a, role)
      if (a.completedAt) err(409, 'INVALID_TRANSITION', 'This assignment is complete')
      if (a.netDueSatang <= 0) err(409, 'INVALID_TRANSITION', 'No cash is due for this assignment')
      if (!Number.isInteger(input.amountSatang) || input.amountSatang <= 0) err(400, 'INVALID_INPUT', 'Enter the amount transferred', { amount: 'invalid_money' })
      if (input.amountSatang > paymentHeadroom(a.netDueSatang, a.payments)) err(409, 'PAYMENT_AMOUNT_EXCEEDED', 'That is more than the remaining agreed amount', { amount: 'over' })
      if (!input.transferDate || input.transferDate > today()) err(400, 'INVALID_INPUT', 'Check the transfer date', { transferDate: 'invalid_date' })
      const ref = input.maskedReference.trim()
      if (ref && !/^[A-Za-z0-9*\-x ]{2,24}$/.test(ref)) err(400, 'INVALID_INPUT', 'Use only the last digits of the reference', { reference: 'masked' })
      a.payments.push({ id: nextId('pay'), key: input.idempotencyKey, amountSatang: input.amountSatang, transferDate: input.transferDate, maskedReference: ref, note: input.note.trim().slice(0, 300), status: 'SUBMITTED', submittedByName: me().name, createdAt: nowISO(), respondedAt: null, responseNote: '' })
      event(a, role, 'payment_reported', { amount: input.amountSatang })
      touch(a)
      return assignmentView(a, role)
    },
    async paymentAction(paymentId, action, note) {
      await ctx.net()
      const a0 = load().assignments.find((x) => x.payments.some((p) => p.id === paymentId))
      if (!a0) err(404, 'NOT_FOUND', 'Payment not found')
      const { a, role } = assignmentAccess(a0!.id, 'creator')
      const p = a.payments.find((x) => x.id === paymentId)!
      if (p.status !== 'SUBMITTED') err(409, 'INVALID_TRANSITION', 'Already answered')
      if (action === 'dispute' && note.trim().length < 5) err(400, 'INVALID_INPUT', 'Say what is wrong', { note: 'required' })
      p.status = action === 'confirm' ? 'CONFIRMED' : 'DISPUTED'; p.respondedAt = nowISO(); p.responseNote = note.trim().slice(0, 300)
      event(a, role, action === 'confirm' ? 'payment_confirmed' : 'payment_disputed', { amount: p.amountSatang })
      maybeComplete(a, role)
      touch(a)
      return assignmentView(a, role)
    },
    async proposeAmendment(assignmentId, input) {
      await ctx.net()
      const { a, role } = assignmentAccess(assignmentId, undefined, 'campaign.review')
      if (a.completedAt || a.cancelledAt) err(409, 'INVALID_TRANSITION', 'This assignment is closed')
      if (a.amendments.some((x) => x.status === 'PROPOSED')) err(409, 'INVALID_TRANSITION', 'Answer the open change request first')
      if (input.reason.trim().length < 5) err(400, 'INVALID_INPUT', 'Add a reason', { reason: 'required' })
      const am: AssignmentAmendment = { id: nextId('am'), kind: input.kind, proposedBy: role, reason: input.reason.trim(), from: {}, to: {}, status: 'PROPOSED', createdAt: nowISO(), respondedAt: null }
      if (input.kind === 'DEADLINE') {
        if (!input.publishDueDate || input.publishDueDate < today()) err(400, 'INVALID_INPUT', 'Pick a future date', { publishDueDate: 'future_date' })
        am.from.publishDueDate = a.terms.dates.publishDueDate; am.to.publishDueDate = input.publishDueDate
      }
      if (input.kind === 'COMPENSATION') {
        if (!Number.isInteger(input.grossSatang) || input.grossSatang! < a.withholdingSatang) err(400, 'INVALID_INPUT', 'Check the amount', { grossSatang: 'invalid_money' })
        am.from.grossSatang = a.grossSatang; am.to.grossSatang = input.grossSatang
      }
      if (input.kind === 'CANCELLATION') {
        if (!Number.isInteger(input.settlementSatang) || input.settlementSatang! < 0 || input.settlementSatang! > a.netDueSatang) err(400, 'INVALID_INPUT', 'Settlement must be between 0 and the net agreed pay', { settlementSatang: 'range' })
        if (input.settlementSatang! < paymentTotals(a.payments).confirmed) err(400, 'INVALID_INPUT', 'Settlement can’t be below what was already confirmed', { settlementSatang: 'below_paid' })
        am.from.grossSatang = a.grossSatang; am.to.settlementSatang = input.settlementSatang
      }
      a.amendments.push(am)
      event(a, role, 'amendment_proposed', { kind: input.kind })
      touch(a)
      return assignmentView(a, role)
    },
    async amendmentAction(amendmentId, action) {
      await ctx.net()
      const a0 = load().assignments.find((x) => x.amendments.some((m) => m.id === amendmentId))
      if (!a0) err(404, 'NOT_FOUND', 'Change request not found')
      const { a, role } = assignmentAccess(a0!.id, undefined, 'campaign.review')
      const am = a.amendments.find((m) => m.id === amendmentId)!
      if (am.status !== 'PROPOSED') err(409, 'INVALID_TRANSITION', 'Already answered')
      if (action === 'withdraw') { if (am.proposedBy !== role) err(403, 'FORBIDDEN', 'Only the proposer can withdraw'); am.status = 'WITHDRAWN' }
      else {
        if (am.proposedBy === role) err(403, 'FORBIDDEN', 'The other side answers this request')
        am.status = action === 'accept' ? 'ACCEPTED' : 'DECLINED'
        if (action === 'accept') {
          if (am.kind === 'DEADLINE' && am.to.publishDueDate) {
            const old = a.terms.dates.publishDueDate
            a.terms.dates.publishDueDate = am.to.publishDueDate
            for (const d of a.deliverables) if (d.state !== 'ACCEPTED' && d.dueDate === old) d.dueDate = am.to.publishDueDate
          }
          if (am.kind === 'COMPENSATION' && am.to.grossSatang !== undefined) {
            if (am.to.grossSatang > a.grossSatang) {
              const c = load().campaigns.find((x) => x.id === a.campaignId)!
              const cap = capacity(c.id)
              if (cap.reservedSatang + cap.committedSatang + am.to.grossSatang - a.grossSatang > c.budgetSatang) err(409, 'BUDGET_EXCEEDED', 'The new pay goes over the campaign budget')
            }
            a.grossSatang = am.to.grossSatang; a.netDueSatang = a.grossSatang - a.withholdingSatang
          }
          if (am.kind === 'CANCELLATION') {
            // Settlement replaces the net obligation; payments recorded so far stay.
            a.cancelledAt = nowISO(); a.netDueSatang = am.to.settlementSatang ?? 0; a.withholdingSatang = 0; a.paymentDueDate = addDays(today(), a.terms.paymentTermDays)
            const c = load().campaigns.find((x) => x.id === a.campaignId)
            if (c) maybeCompleteCampaign(c)
          }
        }
      }
      am.respondedAt = nowISO()
      event(a, role, `amendment_${am.status.toLowerCase()}`, { kind: am.kind })
      touch(a)
      return assignmentView(a, role)
    },
    async openDispute(assignmentId, input) {
      await ctx.net()
      const { a, role } = assignmentAccess(assignmentId, undefined, 'campaign.review')
      if (openDispute(a)) err(409, 'INVALID_TRANSITION', 'A case is already open')
      if (input.details.trim().length < 10) err(400, 'INVALID_INPUT', 'Describe what happened', { details: 'too_short' })
      a.disputes.push({ id: nextId('dsp'), openedBy: role, reason: input.reason, details: input.details.trim().slice(0, 2000), status: 'OPEN', outcome: null, createdAt: nowISO() })
      event(a, role, 'dispute_opened', { reason: input.reason })
      touch(a)
      return assignmentView(a, role)
    },
    async comment(assignmentId, text) {
      await ctx.net()
      const { a, role } = assignmentAccess(assignmentId)
      const body = text.replace(/[<>]/g, '').trim()
      if (!body) err(400, 'INVALID_INPUT', 'Write a comment', { text: 'required' })
      if (body.length > 1000) err(400, 'INVALID_INPUT', 'Comment is too long', { text: 'too_long' })
      const recent = a.events.filter((e) => e.type === 'comment' && e.actor === role && e.at > new Date(Date.now() - 60_000).toISOString()).length
      if (recent >= 5) err(429, 'RATE_LIMITED', 'Slow down a little')
      event(a, role, 'comment', undefined, body)
      touch(a)
      return assignmentView(a, role)
    },

    // ---------------------------------------------------------- creator workspace
    async externalJobs(opts = {}) {
      await ctx.net()
      return load().jobs.filter((j) => j.userId === me().id && (opts.includeArchived || !j.archivedAt)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(jobView)
    },
    async externalJob(id) {
      await ctx.net()
      return jobView(jobAccess(id))
    },
    async createExternalJob(input) {
      await ctx.net()
      validateJob(input)
      const now = nowISO()
      const j = { ...clone(input), id: nextId('xj'), userId: me().id, origin: 'EXTERNAL_SELF_REPORTED' as const, netDueSatang: jobNet(input), receivedSatang: 0, payments: [], expenses: [], deliveredAt: input.status === 'DELIVERED' || input.status === 'PAID' ? now : null, archivedAt: null, createdAt: now, updatedAt: now, version: 1 }
      load().jobs.push(j)
      save()
      return jobView(j)
    },
    async updateExternalJob(id, input) {
      await ctx.net()
      const j = jobAccess(id)
      if (input.version !== j.version) err(409, 'VERSION_CONFLICT', 'This job changed')
      const { version: _v, ...rest } = input
      validateJob(rest)
      const now = nowISO()
      Object.assign(j, clone(rest), { netDueSatang: jobNet(rest), updatedAt: now, version: j.version + 1 })
      if ((rest.status === 'DELIVERED' || rest.status === 'PAID') && !j.deliveredAt) j.deliveredAt = now
      save()
      return jobView(j)
    },
    async archiveExternalJob(id, archived) {
      await ctx.net()
      const j = jobAccess(id)
      j.archivedAt = archived ? nowISO() : null; j.version++; j.updatedAt = nowISO()
      save()
      return jobView(j)
    },
    async addExternalPayment(jobId, input) {
      await ctx.net()
      const j = jobAccess(jobId)
      if (!Number.isInteger(input.amountSatang) || input.amountSatang <= 0) err(400, 'INVALID_INPUT', 'Enter the amount received', { amount: 'invalid_money' })
      if (!input.receivedAt || input.receivedAt > today()) err(400, 'INVALID_INPUT', 'Check the date', { receivedAt: 'invalid_date' })
      j.payments.push({ id: nextId('xp'), amountSatang: input.amountSatang, receivedAt: input.receivedAt, note: input.note.trim().slice(0, 300), createdAt: nowISO() })
      j.receivedSatang = sum(j.payments.map((p) => p.amountSatang))
      if (j.netDueSatang !== null && j.receivedSatang >= j.netDueSatang && j.status === 'DELIVERED') j.status = 'PAID'
      j.version++; j.updatedAt = nowISO()
      save()
      return jobView(j)
    },
    async addExpense(jobId, input) {
      await ctx.net()
      const j = jobAccess(jobId)
      if (!Number.isInteger(input.amountSatang) || input.amountSatang <= 0) err(400, 'INVALID_INPUT', 'Enter the amount', { amount: 'invalid_money' })
      if (!input.incurredAt) err(400, 'INVALID_INPUT', 'Pick a date', { incurredAt: 'invalid_date' })
      j.expenses.push({ id: nextId('xe'), amountSatang: input.amountSatang, category: input.category, incurredAt: input.incurredAt, note: input.note.trim().slice(0, 300) })
      j.version++; j.updatedAt = nowISO()
      save()
      return jobView(j)
    },

    async earnings(q) {
      await ctx.net()
      sweep()
      if (!q.from || !q.to || q.to < q.from) err(400, 'INVALID_INPUT', 'Check the dates', { range: 'date_order' })
      return earnings(q)
    },
    async overview(brandId) {
      await ctx.net()
      sweep()
      const d = load()
      const mine = new Set(ctx.myBrandIds().filter((id) => (!brandId || id === brandId) && can(id, 'campaign.read')))
      const cs = d.campaigns.filter((c) => mine.has(c.brandId))
      const live = cs.filter((c) => c.lifecycle !== 'DRAFT')
      const fin = live.filter((c) => can(c.brandId, 'campaign.finance.read'))
      const asg = d.assignments.filter((a) => mine.has(a.brandId))
      const caps = fin.map((c) => capacity(c.id))
      const finAsg = asg.filter((a) => fin.some((c) => c.id === a.campaignId))
      const counts = { DRAFT: 0, RECRUITING: 0, ACTIVE: 0, COMPLETED: 0, PAUSED: 0, CANCELLED: 0 } as Record<CampaignLifecycle, number>
      for (const c of cs) counts[c.lifecycle]++
      const apps = d.applications.filter((a) => live.some((c) => c.id === a.campaignId))
      const t = today()
      const accepted = asg.flatMap((a) => a.deliverables.filter((x) => x.state === 'ACCEPTED')).length
      const paid = sum(finAsg.map((a) => paymentTotals(a.payments).confirmed))
      const slotLimit = sum(live.filter((c) => c.lifecycle !== 'CANCELLED').map((c) => c.slotLimit))
      const acceptedCreators = asg.length
      const planned = sum(fin.map((c) => c.budgetSatang))
      const reserved = sum(caps.map((x) => x.reservedSatang))
      const committed = sum(caps.map((x) => x.committedSatang))
      const out: HiringOverview = {
        campaigns: counts,
        money: { plannedSatang: planned, budgetSatang: planned, reservedSatang: reserved, committedSatang: committed, paidNetSatang: paid, withholdingSatang: sum(finAsg.map((a) => a.withholdingSatang)), remainingSatang: planned - reserved - committed },
        recruiting: { applicants: apps.length, offered: apps.filter((a) => a.offers.length).length, accepted: acceptedCreators, slotLimit, fillRate: slotLimit ? acceptedCreators / slotLimit : null },
        delivery: {
          assignments: asg.length, deliverablesApproved: accepted, deliverablesTotal: sum(asg.map((a) => a.deliverables.length)),
          overdue: asg.filter((a) => !a.completedAt && !a.cancelledAt && a.deliverables.some((x) => isDeliverableOverdue(x, t))).length,
          delivered: asg.filter((a) => a.deliveryAcceptedAt).length, completed: asg.filter((a) => a.completedAt).length, disputes: asg.filter(openDispute).length,
          outstandingSatang: sum(finAsg.filter((a) => a.deliveryAcceptedAt || a.cancelledAt).map((a) => Math.max(0, a.netDueSatang - paymentTotals(a.payments).confirmed))),
        },
        creditsConsumed: sum(live.map((c) => c.feeCredits ?? 0)),
        // Settled cost basis only, over accepted assets; null when nothing is accepted yet.
        costPerAssetSatang: accepted && paid ? Math.round(paid / accepted) : null,
      }
      return out
    },
    async summary() {
      await ctx.net()
      sweep()
      const prefs = load().prefs[me().id]
      const view = prefs?.activeView ?? 'hiring'
      const d = load()
      const mine = new Set(ctx.myBrandIds())
      const hiringCs = d.campaigns.filter((c) => mine.has(c.brandId))
      const hiringAsg = d.assignments.filter((a) => mine.has(a.brandId))
      const p = myProfile()
      const apps = p ? d.applications.filter((a) => a.profileId === p.id) : []
      const myAsg = p ? d.assignments.filter((a) => a.profileId === p.id) : []
      const out: CampboardSummary = {
        view,
        hiring: hiringCs.length ? {
          recruiting: hiringCs.filter((c) => c.recruitmentState === 'OPEN' && (c.lifecycle === 'RECRUITING' || c.lifecycle === 'ACTIVE')).length,
          toReview: hiringAsg.filter((a) => !a.completedAt && a.deliverables.some((x) => x.state === 'DRAFT_SUBMITTED' || x.state === 'POSTED')).length,
          awaitingPayment: hiringAsg.filter((a) => !a.completedAt && (a.deliveryAcceptedAt || a.cancelledAt) && !settled(a)).length,
          applicants: d.applications.filter((a) => a.status === 'APPLIED' && hiringCs.some((c) => c.id === a.campaignId)).length,
        } : null,
        creator: p ? {
          applied: apps.filter((a) => a.status === 'APPLIED' || a.status === 'SHORTLISTED').length,
          offers: apps.filter((a) => a.status === 'OFFERED').length,
          active: myAsg.filter((a) => !a.completedAt && !a.cancelledAt).length,
          awaitingSatang: sum(myAsg.filter((a) => (a.deliveryAcceptedAt || a.cancelledAt) && !a.completedAt).map((a) => Math.max(0, a.netDueSatang - paymentTotals(a.payments).confirmed))),
        } : null,
      }
      return out
    },

    // ---------------------------------------------------------- demo: the other side
    async simulate(target) {
      simulating = true
      try { return await simulateStep(target) } finally { simulating = false }
    },
  }
  /** One step for the other party (or staff review). Events it records have no real person behind them. */
  async function simulateStep(target: DemoTarget): Promise<{ did: string }> {
    {
      await ctx.net()
      sweep()
      const d = load()
      const done = (did: string) => { save(); return { did } }
      if (target.kind === 'identity') {
        const p = requireProfile()
        if (p.identity.status !== 'PENDING') err(409, 'INVALID_TRANSITION', 'Request verification first')
        p.identity = { status: 'VERIFIED', method: 'MANUAL_REVIEW', verifiedAt: nowISO(), expiresAt: hoursFromNow(24 * 365), reasonCode: null }
        return done('identity_verified')
      }
      if (target.kind === 'social') {
        const p = requireProfile()
        const s = p.socials.find((x) => x.id === target.id)
        if (!s || s.ownership !== 'PENDING_REVIEW') err(409, 'INVALID_TRANSITION', 'Submit the bio code first')
        s!.ownership = 'VERIFIED'; s!.verifiedAt = nowISO(); s!.method = 'BIO_CHALLENGE'; s!.challengeCode = null; s!.challengeExpiresAt = null
        return done('social_verified')
      }
      if (target.kind === 'brand') {
        if (!ctx.roleIn(target.id)) err(404, 'NOT_FOUND', 'Brand not found')
        if (verifOf(target.id).status !== 'PENDING') err(409, 'INVALID_TRANSITION', 'Request verification first')
        d.brandVerif[target.id] = { status: 'VERIFIED', requestedAt: verifOf(target.id).requestedAt }
        return done('brand_verified')
      }
      if (target.kind === 'application') {
        const { a, c, mine } = applicationAccess(target.id)
        if (mine) {
          // The brand side answers my application.
          if (a.status === 'APPLIED') { a.status = 'SHORTLISTED'; a.version++; return done('brand_shortlisted') }
          if (a.status === 'SHORTLISTED' || a.status === 'OFFER_EXPIRED') {
            const b = brief(c)
            a.offers.push({ id: nextId('off'), applicationId: a.id, status: 'PENDING', grossSatang: b.cashPerCreatorSatang, withholdingSatang: Math.round(b.cashPerCreatorSatang * 0.03), netSatang: b.cashPerCreatorSatang - Math.round(b.cashPerCreatorSatang * 0.03), giftValueSatang: b.giftValueSatang, message: 'We loved your pitch! Here is our offer.', expiresAt: hoursFromNow(48), createdAt: nowISO(), respondedAt: null, terms: clone(b) })
            a.status = 'OFFERED'; a.version++
            return done('brand_offered')
          }
          err(409, 'INVALID_TRANSITION', 'Nothing for the brand to do now')
        }
        // A demo creator answers my offer.
        const o = a.offers[a.offers.length - 1]
        if (a.status !== 'OFFERED' || !o || o.status !== 'PENDING') err(409, 'INVALID_TRANSITION', 'Send an offer first')
        o!.status = 'ACCEPTED'; o!.respondedAt = nowISO(); a.status = 'ACCEPTED'; a.version++
        const asg = newAssignment(a, c, o!)
        d.assignments.push(asg); a.assignmentId = asg.id
        if (c.lifecycle === 'RECRUITING') c.lifecycle = 'ACTIVE'
        c.version++
        return done('creator_accepted')
      }
      // assignment: one step for the other party
      const { a, role } = assignmentAccess(target.id)
      const other: AssignmentRole = role === 'creator' ? 'hiring' : 'creator'
      const dispute = a.disputes.find((x) => x.status === 'OPEN' || x.status === 'UNDER_REVIEW')
      if (dispute) {
        dispute.status = 'RESOLVED'; dispute.outcome = 'Demo: staff mediated, both parties agreed to continue.'
        for (const p of a.payments) if (p.status === 'DISPUTED') p.status = 'CONFIRMED'
        event(a, 'system', 'dispute_resolved'); maybeComplete(a); touch(a); return { did: 'dispute_resolved' }
      }
      const am = a.amendments.find((x) => x.status === 'PROPOSED' && x.proposedBy === role)
      if (am) {
        am.status = 'ACCEPTED'; am.respondedAt = nowISO()
        if (am.kind === 'DEADLINE' && am.to.publishDueDate) { const old = a.terms.dates.publishDueDate; a.terms.dates.publishDueDate = am.to.publishDueDate; for (const x of a.deliverables) if (x.state !== 'ACCEPTED' && x.dueDate === old) x.dueDate = am.to.publishDueDate }
        if (am.kind === 'COMPENSATION' && am.to.grossSatang !== undefined) { a.grossSatang = am.to.grossSatang; a.netDueSatang = a.grossSatang - a.withholdingSatang }
        if (am.kind === 'CANCELLATION') { a.cancelledAt = nowISO(); a.netDueSatang = am.to.settlementSatang ?? 0; a.withholdingSatang = 0; a.paymentDueDate = addDays(today(), a.terms.paymentTermDays) }
        event(a, other, 'amendment_accepted', { kind: am.kind }); touch(a); return { did: 'amendment_accepted' }
      }
      if (a.completedAt) err(409, 'INVALID_TRANSITION', 'This assignment is complete')
      if (other === 'creator') {
        const s = a.shipping
        if (s.state === 'AWAITING_ADDRESS') { s.address = '99/9 Sukhumvit 55, Watthana, Bangkok 10110 (demo)'; s.state = 'ADDRESS_SHARED'; event(a, 'creator', 'address_shared'); touch(a); return { did: 'creator_address' } }
        if (s.state === 'SHIPPED') { s.state = 'RECEIVED'; s.receivedAt = nowISO(); event(a, 'creator', 'received'); touch(a); return { did: 'creator_received' } }
        const pending = a.payments.find((p) => p.status === 'SUBMITTED')
        if (pending) { pending.status = 'CONFIRMED'; pending.respondedAt = nowISO(); event(a, 'creator', 'payment_confirmed', { amount: pending.amountSatang }); maybeComplete(a, 'creator'); touch(a); return { did: 'creator_confirmed_payment' } }
        if (s.state === 'NOT_REQUIRED' || s.state === 'RECEIVED') {
          const todo = a.deliverables.find((x) => x.state === 'NOT_STARTED' || x.state === 'REVISION_REQUESTED')
          if (todo && (todo.requiresDraft || !todo.requiresPost)) {
            todo.revisions.push({ revisionNumber: todo.revisions.length + 1, url: 'https://drive.google.com/file/d/demo-draft/view', notes: todo.revisions.length ? 'Updated as requested.' : 'First cut, music is a placeholder.', submittedAt: nowISO(), review: null })
            todo.state = 'DRAFT_SUBMITTED'; event(a, 'creator', 'draft_submitted', { n: todo.ordinal, rev: todo.revisions.length }); touch(a); return { did: 'creator_submitted' }
          }
          const post = a.deliverables.find((x) => x.requiresPost && (x.state === 'APPROVED' || (!x.requiresDraft && x.state === 'NOT_STARTED')))
          if (post) {
            post.evidence = { url: `https://www.tiktok.com/@demo/video/7${String(Date.now()).slice(-12)}`, publishedAt: today(), disclosureAcknowledged: true, verificationState: 'USER_REPORTED', submittedAt: nowISO() }
            post.state = 'POSTED'; event(a, 'creator', 'posted', { n: post.ordinal }); touch(a); return { did: 'creator_posted' }
          }
        }
        err(409, 'INVALID_TRANSITION', 'Waiting on you, not the creator')
      }
      // other === hiring
      const s = a.shipping
      if (s.state === 'ADDRESS_SHARED') { s.carrier = 'Kerry Express'; s.tracking = 'KEX•••4821'; s.state = 'SHIPPED'; s.shippedAt = nowISO(); event(a, 'hiring', 'shipped', { carrier: s.carrier }); touch(a); return { did: 'brand_shipped' } }
      const review = a.deliverables.find((x) => x.state === 'DRAFT_SUBMITTED')
      if (review) {
        review.state = 'APPROVED'
        review.revisions[review.revisions.length - 1]!.review = { action: 'APPROVE', notes: 'Looks great, go ahead!', reviewerName: brandInfo(a.brandId).name, at: nowISO() }
        event(a, 'hiring', 'draft_approved', { n: review.ordinal }); touch(a); return { did: 'brand_approved' }
      }
      const accept = a.deliverables.find((x) => (x.requiresPost && x.state === 'POSTED') || (!x.requiresPost && x.state === 'APPROVED'))
      if (accept) {
        accept.state = 'ACCEPTED'; accept.acceptedAt = nowISO(); event(a, 'hiring', 'delivery_accepted', { n: accept.ordinal })
        if (a.deliverables.every((x) => x.state === 'ACCEPTED')) { a.deliveryAcceptedAt = nowISO(); a.paymentDueDate = addDays(today(), a.terms.paymentTermDays); event(a, 'system', a.netDueSatang > 0 ? 'all_delivered' : 'all_delivered_no_cash'); maybeComplete(a) }
        touch(a); return { did: 'brand_accepted' }
      }
      const left = paymentHeadroom(a.netDueSatang, a.payments)
      if ((a.deliveryAcceptedAt || a.cancelledAt) && left > 0) {
        a.payments.push({ id: nextId('pay'), key: `demo-${Date.now()}`, amountSatang: left, transferDate: today(), maskedReference: 'xxx-x-x1234', note: 'Transferred via bank app (demo)', status: 'SUBMITTED', submittedByName: brandInfo(a.brandId).name, createdAt: nowISO(), respondedAt: null, responseNote: '' })
        event(a, 'hiring', 'payment_reported', { amount: left }); touch(a); return { did: 'brand_paid' }
      }
      return err(409, 'INVALID_TRANSITION', 'Waiting on you, not the brand')
    }
  }
  return api
}

// ---------------------------------------------------------------- demo seed (fictitious people and brands)
function buildSeed(): Store {
  const t = todayISO()
  const d = (n: number) => addDays(t, n)
  const s: Store = { seq: 100, prefs: {}, profiles: [], marketBrands: [], brandVerif: {}, campaigns: [], applications: [], assignments: [], jobs: [] }

  s.prefs.u_demo = { accountTypes: ['brand', 'creator'], primaryIntent: 'brand', activeView: 'hiring', onboardingSeenAt: at(d(-30)), marketplaceTermsVersion: CAMPBOARD_CONFIG.termsVersion }

  // Marketplace demo brands (not real companies).
  s.marketBrands = [
    { id: 'mb_lumi', name: 'Lumi Cosmetics (demo)', color: '#FF6FAE', logoUrl: null },
    { id: 'mb_sabai', name: 'Sabai Tea House (demo)', color: '#A7E66B', logoUrl: null },
    { id: 'mb_runway', name: 'RunWay Sportswear (demo)', color: '#62C5F4', logoUrl: null },
    { id: 'mb_nimman', name: 'Nimman Bakery (demo)', color: '#FFB23F', logoUrl: null },
  ]
  for (const b of s.marketBrands) s.brandVerif[b.id] = { status: 'VERIFIED', requestedAt: at(d(-60)) }
  s.brandVerif.b_doidee = { status: 'VERIFIED', requestedAt: at(d(-40)) }
  s.brandVerif.b_glowlab = { status: 'VERIFIED', requestedAt: at(d(-50)) }

  const idOk = (days: number) => ({ status: 'VERIFIED' as const, method: 'MANUAL_REVIEW' as const, verifiedAt: at(d(-days)), expiresAt: at(d(365 - days)), reasonCode: null })
  const social = (id: string, platform: 'tiktok' | 'instagram' | 'facebook' | 'youtube', handle: string, followers: number, verified = true) => ({
    id, platform, handle, profileUrl: `${{ tiktok: 'https://www.tiktok.com/@', instagram: 'https://www.instagram.com/', facebook: 'https://www.facebook.com/', youtube: 'https://www.youtube.com/@' }[platform]}${handle}`,
    ownership: (verified ? 'VERIFIED' : 'UNVERIFIED') as 'VERIFIED' | 'UNVERIFIED', challengeCode: null, challengeExpiresAt: null, verifiedAt: verified ? at(d(-20)) : null, method: verified ? 'BIO_CHALLENGE' as const : null,
    followers, metricOrigin: 'USER_REPORTED' as const, metricAsOf: at(d(-3)),
  })
  const profile = (id: string, userId: string, displayName: string, bio: string, categories: CreatorProfile['categories'], region: CreatorProfile['region'], socials: CreatorProfile['socials'], rate: number | null): StoredProfile => ({
    id, userId, displayName, avatarUrl: null, bio, categories, languages: ['th', 'en'], region, portfolioLinks: [], rateFromSatang: rate, visibility: 'MARKETPLACE', availability: 'AVAILABLE',
    ageConfirmed: true, status: 'ACTIVE', termsAcceptedAt: at(d(-25)), identity: idOk(22), socials, updatedAt: at(d(-3)),
  })
  s.profiles = [
    profile('cp_demo', 'u_demo', 'Mint Creates', 'รีวิวคาเฟ่ ของกิน และไลฟ์สไตล์สายชิล ถ่ายเองตัดเองทุกคลิป', ['food', 'lifestyle', 'beauty'], 'bangkok',
      [social('so_demo_tt', 'tiktok', 'mintcreates', 18400), social('so_demo_ig', 'instagram', 'mint.creates', 6200, false)], 150000),
    profile('cp_ploy', 'u_cb_ploy', 'Ploy Reviews', 'Honest skincare & café reviews. 5 years on TikTok.', ['beauty', 'food'], 'bangkok', [social('so_ploy_tt', 'tiktok', 'ployreviews', 48200)], 250000),
    profile('cp_benz', 'u_cb_benz', 'Benz Eats', 'Street food hunter around Chiang Mai.', ['food', 'travel'], 'north', [social('so_benz_tt', 'tiktok', 'benzeats', 23100), social('so_benz_ig', 'instagram', 'benz.eats', 9100)], 120000),
    profile('cp_fah', 'u_cb_fah', 'Fah Daily', 'UGC creator: product demos, unboxing, voice-over.', ['lifestyle', 'home'], 'central', [social('so_fah_tt', 'tiktok', 'fahdaily', 7400)], 80000),
    profile('cp_tonkla', 'u_cb_tonkla', 'Tonkla Fit', 'Home workouts and healthy cafés.', ['fitness', 'food'], 'bangkok', [social('so_tonkla_tt', 'tiktok', 'tonklafit', 31500)], 180000),
  ]

  const spec = (key: string, platform: CbPlatform, format: CampaignBrief['deliverables'][number]['format'], requiresDraft = true, revisionLimit = 2, quantity = 1, guidance = '') => ({ key, platform, format, quantity, requiresDraft, revisionLimit, guidance })
  const mkBrief = (b: Partial<CampaignBrief> & Pick<CampaignBrief, 'title' | 'type' | 'objective' | 'category' | 'description' | 'deliverables' | 'cashPerCreatorSatang' | 'dates'>, createdAt: string): CampaignBrief => ({
    revisionNumber: 1, eligibility: { categories: [b.category], region: null, minFollowers: null }, giftValueSatang: 0, giftDescription: '', paymentTermDays: 15,
    withholdingNote: 'บริษัทหักภาษี ณ ที่จ่าย 3% และออกหนังสือรับรองให้', shippingRequired: false, rights: { scope: 'ORGANIC', termDays: 90, channels: 'Brand Facebook & Instagram' },
    disclosure: 'ติด #ad หรือ #ได้รับสินค้าจากแบรนด์ และเปิด Branded content toggle', permittedClaims: '', createdAt, ...b,
  })
  type CB = CampaignBrief
  const camp = (id: string, brandId: string, lifecycle: CampaignLifecycle, recruitmentState: RecruitmentState, slotLimit: number, budget: number, br: CB, publishedDays: number | null, createdBy = 'u_demo', source: { id: string; title: string } | null = null): StoredCampaign => ({
    id, brandId, sourceContentId: source?.id ?? null, sourceContentTitle: source?.title ?? null, createdBy, lifecycle, recruitmentState, slotLimit, budgetSatang: budget,
    briefs: [br], publishedAt: publishedDays === null ? null : at(d(publishedDays)), feeCredits: publishedDays === null ? null : CAMPBOARD_CONFIG.publishCredits,
    publishKey: null, version: 3, createdAt: at(d((publishedDays ?? -1) - 2)), updatedAt: at(d(publishedDays ?? -1)),
  })

  const cLumiSerum = camp('cmp_lumi_serum', 'mb_lumi', 'RECRUITING', 'OPEN', 10, 2_000_000, mkBrief({
    title: 'รีวิวเซรั่มวิตามินซีสูตรใหม่ 14 วัน', type: 'KOC_REVIEW', objective: 'PRODUCT_REVIEW', category: 'beauty',
    description: 'ใช้จริง 14 วันแล้วเล่าผลลัพธ์แบบตรงไปตรงมา ไม่ต้องเชียร์เกินจริง เน้นเนื้อสัมผัส กลิ่น และความรู้สึกหลังใช้ ห้ามกล่าวอ้างทางการแพทย์',
    deliverables: [spec('tt', 'tiktok', 'SHORT_VIDEO', true, 2, 1, '30–60 วินาที, โชว์ผลิตภัณฑ์ในเฟรมแรก 3 วิ')],
    cashPerCreatorSatang: 150_000, giftValueSatang: 89_000, giftDescription: 'เซรั่ม 30ml 2 ขวด', shippingRequired: true,
    eligibility: { categories: ['beauty'], region: null, minFollowers: 5000 }, permittedClaims: 'ผิวดูกระจ่างใสขึ้น (ความรู้สึกส่วนตัว), เนื้อบางเบา',
    dates: { applicationClosesAt: d(9), draftDueDate: d(24), publishDueDate: d(30) },
  }, at(d(-4))), -3)
  const cSabai = camp('cmp_sabai_ugc', 'mb_sabai', 'RECRUITING', 'OPEN', 6, 1_500_000, mkBrief({
    title: 'UGC ชาไทยเย็น 2 คลิปสำหรับโฆษณา', type: 'UGC', objective: 'CONTENT_PRODUCTION', category: 'food',
    description: 'ถ่ายคลิปแนวตั้ง 2 คลิป ชงชาและดื่มจริง เสียงพูดธรรมชาติ แบรนด์นำไปใช้ยิงโฆษณาได้ 6 เดือน ไม่ต้องโพสต์ลงบัญชีของคุณ',
    deliverables: [spec('ugc', 'ugc', 'SHORT_VIDEO', true, 2, 2, '9:16, 20–30 วินาที, ไม่มีเพลงติดลิขสิทธิ์')],
    cashPerCreatorSatang: 200_000, rights: { scope: 'ORGANIC_AND_PAID', termDays: 180, channels: 'Meta & TikTok ads, brand pages' }, disclosure: 'ไม่ต้องติดแท็ก (ไม่ได้โพสต์บนบัญชีครีเอเตอร์)',
    eligibility: { categories: ['food', 'lifestyle'], region: null, minFollowers: null },
    dates: { applicationClosesAt: d(5), draftDueDate: d(15), publishDueDate: d(18) },
  }, at(d(-6))), -5)
  const cRunway = camp('cmp_runway', 'mb_runway', 'RECRUITING', 'OPEN', 4, 2_400_000, mkBrief({
    title: 'Reels + Story รองเท้าวิ่งรุ่นใหม่', type: 'SPONSORED', objective: 'AWARENESS', category: 'fitness',
    description: 'ใส่วิ่งจริงอย่างน้อย 3 ครั้ง แล้วทำ Reels 1 ชิ้นและ Story 3 เฟรม พร้อมลิงก์ไปหน้าสินค้า',
    deliverables: [spec('reel', 'instagram', 'SHORT_VIDEO', true, 1), spec('story', 'instagram', 'STORY', false, 0, 3)],
    cashPerCreatorSatang: 500_000, giftValueSatang: 329_000, giftDescription: 'รองเท้าวิ่ง 1 คู่ (เลือกไซส์ได้)', shippingRequired: true,
    eligibility: { categories: ['fitness', 'lifestyle'], region: 'bangkok', minFollowers: 10000 },
    dates: { applicationClosesAt: d(14), draftDueDate: d(26), publishDueDate: d(32) },
  }, at(d(-2))), -1)
  const cNimman = camp('cmp_nimman', 'mb_nimman', 'RECRUITING', 'OPEN', 8, 0, mkBrief({
    title: 'ชิมครัวซองต์ใหม่ รับเซ็ตขนมฟรี (ไม่มีค่าตอบแทนเงินสด)', type: 'KOC_REVIEW', objective: 'ENGAGEMENT', category: 'food',
    description: 'มาชิมที่ร้านหรือรับเซ็ตส่งถึงบ้าน แล้วโพสต์ TikTok 1 คลิปตามความเห็นจริง ไม่มีค่าตอบแทนเป็นเงิน',
    deliverables: [spec('tt', 'tiktok', 'SHORT_VIDEO', false, 0)], cashPerCreatorSatang: 0, giftValueSatang: 60_000, giftDescription: 'เซ็ตครัวซองต์ 6 ชิ้น',
    eligibility: { categories: ['food'], region: 'north', minFollowers: null }, rights: { scope: 'NONE', termDays: 0, channels: '' },
    dates: { applicationClosesAt: d(3), draftDueDate: null, publishDueDate: d(12) },
  }, at(d(-8))), -7)

  // Demo's own brand: one live campaign with applicants, one draft, one completed (GlowLab).
  const cDrip = camp('cmp_doidee_drip', 'b_doidee', 'ACTIVE', 'OPEN', 5, 800_000, mkBrief({
    title: 'รีวิวกาแฟดริปซองดอยดี 3 รสชาติ', type: 'KOC_REVIEW', objective: 'AWARENESS', category: 'food',
    description: 'ชงกาแฟดริปซองทั้ง 3 รส แล้วเล่าความต่างของแต่ละรสแบบเข้าใจง่าย ถ่ายในบรรยากาศบ้านหรือที่ทำงาน ปิดท้ายด้วยรสที่ชอบที่สุด',
    deliverables: [spec('tt', 'tiktok', 'SHORT_VIDEO', true, 2, 1, '45–90 วินาที, เห็นซองชัดในช่วงแรก')],
    cashPerCreatorSatang: 120_000, giftValueSatang: 45_000, giftDescription: 'ดริปซอง 3 รส รวม 30 ซอง', shippingRequired: true,
    eligibility: { categories: ['food', 'lifestyle'], region: null, minFollowers: 3000 },
    dates: { applicationClosesAt: d(6), draftDueDate: d(13), publishDueDate: d(18) },
  }, at(d(-12))), -11)
  const cColdBrew = camp('cmp_doidee_draft', 'b_doidee', 'DRAFT', 'CLOSED', 3, 450_000, mkBrief({
    title: 'Cold brew หน้าร้อน UGC', type: 'UGC', objective: 'CONTENT_PRODUCTION', category: 'food',
    description: 'คลิปแนวตั้งโชว์การเทโคลด์บรูว์ใส่น้ำแข็ง ใช้ทำโฆษณาหน้าร้อน ส่งไฟล์ให้แบรนด์ ไม่ต้องโพสต์',
    deliverables: [spec('ugc', 'ugc', 'SHORT_VIDEO', true, 2, 1)], cashPerCreatorSatang: 150_000,
    rights: { scope: 'ORGANIC_AND_PAID', termDays: 120, channels: 'Meta ads, brand page' }, disclosure: 'ไม่ต้องติดแท็ก (ไม่ได้โพสต์บนบัญชีครีเอเตอร์)',
    dates: { applicationClosesAt: d(10), draftDueDate: d(20), publishDueDate: d(24) },
  }, at(d(-1))), null)
  const cGlow = camp('cmp_glow_done', 'b_glowlab', 'COMPLETED', 'CLOSED', 1, 300_000, mkBrief({
    title: 'UGC กันแดดสำหรับโฆษณา', type: 'UGC', objective: 'CONTENT_PRODUCTION', category: 'beauty',
    description: 'คลิปทากันแดดก่อนออกจากบ้าน 1 คลิป สำหรับยิงโฆษณา', deliverables: [spec('ugc', 'ugc', 'SHORT_VIDEO', true, 2)],
    cashPerCreatorSatang: 250_000, rights: { scope: 'ORGANIC_AND_PAID', termDays: 90, channels: 'Meta ads' }, disclosure: 'ไม่ต้องติดแท็ก',
    dates: { applicationClosesAt: d(-40), draftDueDate: d(-30), publishDueDate: d(-27) },
  }, at(d(-50))), -48)
  // Demo as creator: an older Lumi campaign (recruitment closed) and a finished Sabai one.
  const cLumiLip = camp('cmp_lumi_lip', 'mb_lumi', 'ACTIVE', 'CLOSED', 6, 1_200_000, mkBrief({
    title: 'ลิปทินท์เนื้อแมตต์ 5 เฉดสี', type: 'SPONSORED', objective: 'AWARENESS', category: 'beauty',
    description: 'สวอชทั้ง 5 เฉดบนผิวจริง เล่าความรู้สึกหลังทาทั้งวัน',
    deliverables: [spec('tt', 'tiktok', 'SHORT_VIDEO', true, 2)], cashPerCreatorSatang: 180_000, giftValueSatang: 129_000, giftDescription: 'ลิปทินท์ 5 แท่ง', shippingRequired: true,
    dates: { applicationClosesAt: d(-14), draftDueDate: d(-3), publishDueDate: d(4) },
  }, at(d(-22))), -21, 'u_lumi')
  const cSabaiOld = camp('cmp_sabai_old', 'mb_sabai', 'COMPLETED', 'CLOSED', 3, 450_000, mkBrief({
    title: 'ชานมไข่มุกโฮมเมด UGC', type: 'UGC', objective: 'CONTENT_PRODUCTION', category: 'food', description: 'คลิปชงชานมไข่มุกที่บ้าน 1 คลิป ส่งไฟล์ให้แบรนด์',
    deliverables: [spec('ugc', 'ugc', 'SHORT_VIDEO', true, 2)], cashPerCreatorSatang: 150_000, rights: { scope: 'ORGANIC_AND_PAID', termDays: 90, channels: 'Meta ads' }, disclosure: 'ไม่ต้องติดแท็ก',
    dates: { applicationClosesAt: d(-60), draftDueDate: d(-50), publishDueDate: d(-45) },
  }, at(d(-70))), -68, 'u_sabai')
  s.campaigns = [cLumiSerum, cSabai, cRunway, cNimman, cDrip, cColdBrew, cGlow, cLumiLip, cSabaiOld]

  const app = (id: string, campaign: StoredCampaign, profileId: string, status: Application['status'], days: number, pitch: string, socials: string[]): StoredApplication => ({
    id, campaignId: campaign.id, profileId, briefRevision: 1, status, pitch, selectedSocialIds: socials, submittedAt: at(d(days), 14), version: 2, offers: [], assignmentId: null,
  })
  const offer = (a: StoredApplication, c: StoredCampaign, status: Offer['status'], gross: number, createdDays: number, expiresAt: string): StoredOffer => ({
    id: `off_${a.id}`, applicationId: a.id, status, grossSatang: gross, withholdingSatang: Math.round(gross * 0.03), netSatang: gross - Math.round(gross * 0.03),
    giftValueSatang: c.briefs[0]!.giftValueSatang, message: '', expiresAt, createdAt: at(d(createdDays)), respondedAt: status === 'PENDING' ? null : at(d(createdDays + 1)), terms: clone(c.briefs[0]!),
  })

  // Doidee drip: Ploy accepted (draft waiting for review), Tonkla has a pending offer, Benz applied, Fah shortlisted.
  const aPloy = app('app_drip_ploy', cDrip, 'cp_ploy', 'ACCEPTED', -10, 'ดื่มกาแฟดริปทุกเช้าอยู่แล้ว คลิปรีวิวคาเฟ่ของพลอยได้ยอดวิวเฉลี่ย 30K ค่ะ', ['so_ploy_tt'])
  const oPloy = offer(aPloy, cDrip, 'ACCEPTED', 120_000, -8, at(d(-6)))
  aPloy.offers.push(oPloy)
  const aTonkla = app('app_drip_tonkla', cDrip, 'cp_tonkla', 'OFFERED', -9, 'ชอบกาแฟก่อนออกกำลังกาย ทำคอนเทนต์ morning routine ได้ครับ', ['so_tonkla_tt'])
  aTonkla.offers.push(offer(aTonkla, cDrip, 'PENDING', 120_000, 0, hoursFromNow(30)))
  const aBenz = app('app_drip_benz', cDrip, 'cp_benz', 'APPLIED', -2, 'อยู่เชียงใหม่ ใกล้แหล่งกาแฟ เล่าเรื่องดอยได้ดีครับ', ['so_benz_tt'])
  const aFah = app('app_drip_fah', cDrip, 'cp_fah', 'SHORTLISTED', -5, 'ถนัดคลิปชงเครื่องดื่มแบบ ASMR ค่ะ', ['so_fah_tt'])
  // GlowLab: Fah, finished and paid.
  const aFahGlow = app('app_glow_fah', cGlow, 'cp_fah', 'ACCEPTED', -45, 'UGC สกินแคร์เป็นงานหลักค่ะ', [])
  const oFahGlow = offer(aFahGlow, cGlow, 'ACCEPTED', 250_000, -42, at(d(-40)))
  aFahGlow.offers.push(oFahGlow)
  // Demo (creator): Lumi lip accepted, Sabai old accepted+paid, Nimman applied.
  const aDemoLip = app('app_lip_demo', cLumiLip, 'cp_demo', 'ACCEPTED', -18, 'รีวิวลิปบนผิวสองสีได้ค่ะ', ['so_demo_tt'])
  const oDemoLip = offer(aDemoLip, cLumiLip, 'ACCEPTED', 180_000, -16, at(d(-14)))
  aDemoLip.offers.push(oDemoLip)
  const aDemoSabai = app('app_sabai_demo', cSabaiOld, 'cp_demo', 'ACCEPTED', -64, 'ทำ UGC เครื่องดื่มบ่อยค่ะ', [])
  const oDemoSabai = offer(aDemoSabai, cSabaiOld, 'ACCEPTED', 150_000, -62, at(d(-60)))
  aDemoSabai.offers.push(oDemoSabai)
  const aDemoNimman = app('app_nimman_demo', cNimman, 'cp_demo', 'APPLIED', -1, 'ชอบครัวซองต์มาก จะไปชิมที่ร้านค่ะ', ['so_demo_tt'])
  s.applications = [aPloy, aTonkla, aBenz, aFah, aFahGlow, aDemoLip, aDemoSabai, aDemoNimman]

  const ev = (actor: AssignmentEvent['actor'], actorName: string, type: string, days: number, params?: AssignmentEvent['params']): AssignmentEvent => ({ id: `ev_${actorName}_${type}_${days}`, at: at(d(days), 11), actor, actorName, type, ...(params ? { params } : {}) })
  const dl = (id: string, platform: CbPlatform, dueDate: ISODate, state: StoredDeliverable['state'], extra: Partial<StoredDeliverable> = {}): StoredDeliverable => ({
    id, specKey: platform === 'ugc' ? 'ugc' : 'tt', platform, format: 'SHORT_VIDEO', ordinal: 1, requiresPost: platform !== 'ugc', requiresDraft: true, revisionLimit: 2, revisionsRequested: 0,
    dueDate, state, revisions: [], evidence: null, acceptedAt: null, ...extra,
  })
  const asg = (id: string, a: StoredApplication, c: StoredCampaign, o: StoredOffer, extra: Partial<StoredAssignment>): StoredAssignment => {
    a.assignmentId = id
    return {
      id, campaignId: c.id, applicationId: a.id, offerId: o.id, profileId: a.profileId, brandId: c.brandId, terms: clone(o.terms), grossSatang: o.grossSatang,
      withholdingSatang: o.withholdingSatang, netDueSatang: o.netSatang, giftValueSatang: o.giftValueSatang,
      shipping: { state: 'NOT_REQUIRED', carrier: '', tracking: '', address: null, shippedAt: null, receivedAt: null },
      deliverables: [], payments: [], amendments: [], disputes: [], events: [], paymentDueDate: null, deliveryAcceptedAt: null, completedAt: null, cancelledAt: null, version: 4, createdAt: o.respondedAt ?? at(d(-1)), ...extra,
    }
  }
  const asgPloy = asg('asg_drip_ploy', aPloy, cDrip, oPloy, {
    shipping: { state: 'RECEIVED', carrier: 'Flash Express', tracking: 'TH0123•••88', address: null, shippedAt: at(d(-6)), receivedAt: at(d(-4)) },
    deliverables: [dl('dl_ploy_1', 'tiktok', d(18), 'DRAFT_SUBMITTED', { revisions: [{ revisionNumber: 1, url: 'https://drive.google.com/file/d/ploy-drip-draft-1/view', notes: 'ร่างแรกค่ะ เสียงพากย์ยังเป็นไกด์', submittedAt: at(d(-1), 16), review: null }] })],
    events: [ev('creator', 'Ploy Reviews', 'offer_accepted', -7), ev('creator', 'Ploy Reviews', 'address_shared', -7), ev('hiring', 'บ้านกาแฟดอยดี', 'shipped', -6, { carrier: 'Flash Express' }), ev('creator', 'Ploy Reviews', 'received', -4), ev('creator', 'Ploy Reviews', 'draft_submitted', -1, { n: 1, rev: 1 })],
  })
  const asgFahGlow = asg('asg_glow_fah', aFahGlow, cGlow, oFahGlow, {
    deliverables: [dl('dl_fah_1', 'ugc', d(-30), 'ACCEPTED', { acceptedAt: at(d(-29)), revisions: [{ revisionNumber: 1, url: 'https://drive.google.com/file/d/fah-sunscreen/view', notes: '', submittedAt: at(d(-31)), review: { action: 'APPROVE', notes: 'Perfect', reviewerName: 'มิ้นท์ ครีเอเตอร์', at: at(d(-30)) } }] })],
    payments: [{ id: 'pay_glow_1', key: 'seed-glow-1', amountSatang: oFahGlow.netSatang, transferDate: d(-20), maskedReference: 'xxx-x-x5521', note: '', status: 'CONFIRMED', submittedByName: 'มิ้นท์ ครีเอเตอร์', createdAt: at(d(-20)), respondedAt: at(d(-19)), responseNote: '' }],
    deliveryAcceptedAt: at(d(-29)), paymentDueDate: d(-14), completedAt: at(d(-19)),
    events: [ev('creator', 'Fah Daily', 'offer_accepted', -41), ev('creator', 'Fah Daily', 'draft_submitted', -31, { n: 1, rev: 1 }), ev('hiring', 'GlowLab Skincare', 'draft_approved', -30, { n: 1 }), ev('hiring', 'GlowLab Skincare', 'delivery_accepted', -29, { n: 1 }), ev('hiring', 'GlowLab Skincare', 'payment_reported', -20, { amount: oFahGlow.netSatang }), ev('creator', 'Fah Daily', 'payment_confirmed', -19, { amount: oFahGlow.netSatang }), ev('system', 'Plannity', 'completed', -19)],
  })
  const asgDemoLip = asg('asg_lip_demo', aDemoLip, cLumiLip, oDemoLip, {
    shipping: { state: 'RECEIVED', carrier: 'Kerry Express', tracking: 'KEX•••1190', address: null, shippedAt: at(d(-13)), receivedAt: at(d(-11)) },
    deliverables: [dl('dl_demo_lip', 'tiktok', d(4), 'APPROVED', { revisionsRequested: 1, revisions: [
      { revisionNumber: 1, url: 'https://drive.google.com/file/d/mint-lip-v1/view', notes: 'ร่างแรก', submittedAt: at(d(-6)), review: { action: 'REQUEST_REVISION', notes: 'ขอเพิ่มช็อตสวอชบนแขนให้ชัดขึ้นอีกนิดค่ะ', reviewerName: 'Lumi Cosmetics (demo)', at: at(d(-5)) } },
      { revisionNumber: 2, url: 'https://drive.google.com/file/d/mint-lip-v2/view', notes: 'เพิ่มช็อตสวอชแล้วค่ะ', submittedAt: at(d(-3)), review: { action: 'APPROVE', notes: 'สวยมาก โพสต์ได้เลย!', reviewerName: 'Lumi Cosmetics (demo)', at: at(d(-2)) } },
    ] })],
    events: [ev('creator', 'Mint Creates', 'offer_accepted', -15), ev('creator', 'Mint Creates', 'address_shared', -15), ev('hiring', 'Lumi Cosmetics (demo)', 'shipped', -13, { carrier: 'Kerry Express' }), ev('creator', 'Mint Creates', 'received', -11), ev('creator', 'Mint Creates', 'draft_submitted', -6, { n: 1, rev: 1 }), ev('hiring', 'Lumi Cosmetics (demo)', 'revision_requested', -5, { n: 1 }), ev('creator', 'Mint Creates', 'draft_submitted', -3, { n: 1, rev: 2 }), ev('hiring', 'Lumi Cosmetics (demo)', 'draft_approved', -2, { n: 1 })],
  })
  const asgDemoSabai = asg('asg_sabai_demo', aDemoSabai, cSabaiOld, oDemoSabai, {
    deliverables: [dl('dl_demo_sabai', 'ugc', d(-50), 'ACCEPTED', { acceptedAt: at(d(-48)), revisions: [{ revisionNumber: 1, url: 'https://drive.google.com/file/d/mint-sabai/view', notes: '', submittedAt: at(d(-51)), review: { action: 'APPROVE', notes: 'Great', reviewerName: 'Sabai Tea House (demo)', at: at(d(-49)) } }] })],
    payments: [
      { id: 'pay_sabai_1', key: 'seed-sabai-1', amountSatang: 70_000, transferDate: d(-40), maskedReference: 'xxx-x-x0911', note: 'Deposit', status: 'CONFIRMED', submittedByName: 'Sabai Tea House (demo)', createdAt: at(d(-40)), respondedAt: at(d(-40)), responseNote: '' },
      { id: 'pay_sabai_2', key: 'seed-sabai-2', amountSatang: oDemoSabai.netSatang - 70_000, transferDate: d(-33), maskedReference: 'xxx-x-x0911', note: 'Balance', status: 'CONFIRMED', submittedByName: 'Sabai Tea House (demo)', createdAt: at(d(-33)), respondedAt: at(d(-32)), responseNote: '' },
    ],
    deliveryAcceptedAt: at(d(-48)), paymentDueDate: d(-33), completedAt: at(d(-32)),
    events: [ev('creator', 'Mint Creates', 'offer_accepted', -61), ev('hiring', 'Sabai Tea House (demo)', 'delivery_accepted', -48, { n: 1 }), ev('hiring', 'Sabai Tea House (demo)', 'payment_reported', -40, { amount: 70_000 }), ev('creator', 'Mint Creates', 'payment_confirmed', -40, { amount: 70_000 }), ev('system', 'Plannity', 'completed', -32)],
  })
  s.assignments = [asgPloy, asgFahGlow, asgDemoLip, asgDemoSabai]

  // Demo's private external jobs (self-reported).
  const job = (id: string, j: Partial<ExternalJob> & Pick<ExternalJob, 'clientName' | 'title' | 'status'>): ExternalJob & { userId: string } => {
    const base: ExternalJob & { userId: string } = {
      id, userId: 'u_demo', origin: 'EXTERNAL_SELF_REPORTED', platform: 'tiktok', source: 'LINE', grossSatang: null, withholdingSatang: null, giftValueSatang: null,
      startDate: null, dueDate: null, deliverables: '', postUrl: '', notes: '', netDueSatang: null, receivedSatang: 0, payments: [], expenses: [], deliveredAt: null, archivedAt: null,
      createdAt: at(d(-30)), updatedAt: at(d(-2)), version: 2, ...j,
    }
    base.netDueSatang = base.grossSatang === null ? null : base.grossSatang - (base.withholdingSatang ?? 0)
    base.receivedSatang = sum(base.payments.map((p) => p.amountSatang))
    return base
  }
  s.jobs = [
    job('xj_seed_1', { clientName: 'ร้านข้าวซอยป้าแดง', title: 'รีวิวเมนูใหม่ 1 คลิป', status: 'PAID', source: 'LINE', grossSatang: 300_000, startDate: d(-35), dueDate: d(-28), deliveredAt: at(d(-28)), postUrl: 'https://www.tiktok.com/@mintcreates/video/7300000000000000001', payments: [{ id: 'xp_1', amountSatang: 300_000, receivedAt: d(-25), note: 'โอนครบ', createdAt: at(d(-25)) }], expenses: [{ id: 'xe_1', amountSatang: 18_000, category: 'TRAVEL', incurredAt: d(-29), note: 'แท็กซี่ไปร้าน' }] }),
    job('xj_seed_2', { clientName: 'Agency: Happy Media', title: 'แคมเปญคาเฟ่สาขาใหม่ (IG + TikTok)', status: 'DELIVERED', source: 'AGENCY', platform: 'instagram', grossSatang: 450_000, withholdingSatang: 13_500, startDate: d(-20), dueDate: d(-6), deliveredAt: at(d(-6)), deliverables: 'Reels 1 + TikTok 1', payments: [{ id: 'xp_2', amountSatang: 200_000, receivedAt: d(-12), note: 'มัดจำ', createdAt: at(d(-12)) }], expenses: [{ id: 'xe_2', amountSatang: 45_000, category: 'PRODUCTION', incurredAt: d(-10), note: 'เช่าไฟ' }] }),
    job('xj_seed_3', { clientName: 'แบรนด์เสื้อผ้า Linen Day', title: 'ลุคทำงาน 3 ชุด (FB)', status: 'IN_PROGRESS', source: 'FACEBOOK', platform: 'facebook', grossSatang: 250_000, startDate: d(-3), dueDate: d(6), giftValueSatang: 150_000, deliverables: 'โพสต์อัลบั้ม 1 + Story' }),
  ]
  return s
}

