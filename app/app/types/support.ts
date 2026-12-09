// Feedback & support tickets (01-super-admin-panel.md §5). Users see their own tickets and the
// team's public replies only; internal staff notes never reach the app.
export type FeedbackType = 'BUG' | 'FEATURE' | 'GENERAL' | 'SUPPORT' | 'CAMPAIGN_ISSUE'
export type FeedbackStatus = 'NEW' | 'TRIAGED' | 'IN_PROGRESS' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED'
export type FeedbackPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'

export interface FeedbackReply {
  id: string
  from: 'YOU' | 'STAFF'
  body: string
  createdAt: string
}

export interface FeedbackTicket {
  id: string
  type: FeedbackType
  subject: string | null
  description: string
  rating: number | null
  status: FeedbackStatus
  route: string | null
  campaignId: string | null
  createdAt: string
  lastActivityAt: string
  canReply: boolean
  replies: FeedbackReply[]
}

export interface TicketInput {
  type: FeedbackType
  subject?: string
  description: string
  rating?: number | null
  /** Path only (no query/hash); added automatically by the panel. */
  route?: string | null
  contextRef?: { brandId?: string; contentId?: string; campaignId?: string; assignmentId?: string } | null
  campaignId?: string | null
  contentId?: string | null
}

export interface Page<T> { items: T[]; nextCursor: string | null }
