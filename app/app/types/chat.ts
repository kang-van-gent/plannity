// Workroom chat (04-realtime-chat.md). Mirrors server/src/chat/service.js views.

export type ChatSide = 'creator' | 'hiring' | 'support' | 'system'
export type ChatState = 'OPEN' | 'READ_ONLY' | 'ARCHIVED'
export type CannotSendReason = 'READ_ONLY' | 'VIEWER' | 'RESTRICTED' | 'SUSPENDED' | 'DISABLED'
export type ChatReportReason = 'SPAM' | 'HARASSMENT' | 'SCAM' | 'INAPPROPRIATE' | 'PERSONAL_DATA' | 'OTHER'
export const CHAT_REPORT_REASONS: ChatReportReason[] = ['SPAM', 'HARASSMENT', 'SCAM', 'INAPPROPRIATE', 'PERSONAL_DATA', 'OTHER']

export interface ChatHeader {
  id: string
  type: 'ASSIGNMENT'
  assignmentId: string
  campaignId: string | null
  campaignTitle: string
  myRole: 'creator' | 'hiring'
  brand: { id: string; name: string; color: string; logoUrl: string | null }
  creator: { name: string; avatarUrl: string | null }
  counterparty: { side: 'creator' | 'hiring'; name: string; avatarUrl: string | null }
  workStatus: 'ACTIVE' | 'COMPLETED' | 'CANCELLED'
  lastActivityAt: string | null
  lastMessageSeq: number
}

export interface ChatConversationSummary extends ChatHeader {
  unread: number
  muted: boolean
  lastMessage: { preview: string | null; hidden: boolean; mine: boolean; at: string | null } | null
}

export interface ChatConversation extends ChatHeader {
  state: ChatState
  canSend: boolean
  cannotSendReason: CannotSendReason | null
  lastReadSeq: number
  unread: number
  muted: boolean
  mutedUntil: string | null
  maxLength: number
  assignmentLink: string
}

export interface ChatMessage {
  id: string
  seq: number
  type: 'TEXT' | 'SYSTEM'
  mine: boolean
  sender: { name: string | null; avatarUrl: string | null; side: ChatSide; brand?: string | null }
  bodyText: string | null
  hidden: boolean
  clientMessageId: string | null
  createdAt: string
}

/** A message on screen: committed (from the server) or still being sent from this tab. */
export interface ChatLine extends ChatMessage {
  status: 'sent' | 'pending' | 'failed'
  errorCode?: string
}

export interface ChatPage { items: ChatConversationSummary[]; nextCursor: string | null }
export interface ChatMessagePage { items: ChatMessage[]; hasMore: boolean; lastMessageSeq: number }
export interface ChatUnread { count: number; conversations: number; capped: boolean }
