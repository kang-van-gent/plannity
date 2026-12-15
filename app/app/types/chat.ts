// Workroom chat (04-realtime-chat.md). Mirrors server/src/chat/service.js views.

export type ChatSide = 'creator' | 'hiring' | 'support' | 'system'
export type ChatState = 'OPEN' | 'READ_ONLY' | 'ARCHIVED'
export type CannotSendReason = 'READ_ONLY' | 'VIEWER' | 'RESTRICTED' | 'SUSPENDED' | 'DISABLED'
export type ChatReportReason = 'SPAM' | 'HARASSMENT' | 'SCAM' | 'INAPPROPRIATE' | 'PERSONAL_DATA' | 'OTHER'
export const CHAT_REPORT_REASONS: ChatReportReason[] = ['SPAM', 'HARASSMENT', 'SCAM', 'INAPPROPRIATE', 'PERSONAL_DATA', 'OTHER']

export type ChatWorkStatus = 'INQUIRY' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'

export interface ChatHeader {
  id: string
  /** INQUIRY: talking before the creator is hired; it becomes the ASSIGNMENT room once they are. */
  type: 'ASSIGNMENT' | 'INQUIRY'
  assignmentId: string | null
  campaignId: string | null
  campaignTitle: string
  myRole: 'creator' | 'hiring'
  brand: { id: string; name: string; color: string; logoUrl: string | null }
  creator: { name: string; avatarUrl: string | null }
  counterparty: { side: 'creator' | 'hiring'; name: string; avatarUrl: string | null }
  workStatus: ChatWorkStatus
  /** Inquiries: the creator's application on the campaign, if any. */
  applicationStatus: string | null
  lastActivityAt: string | null
  lastMessageSeq: number
}

export interface ChatConversationSummary extends ChatHeader {
  unread: number
  muted: boolean
  lastMessage: { preview: string | null; attachment?: boolean; hidden: boolean; mine: boolean; at: string | null } | null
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
  /** Workroom (hired) or the campaign (inquiry). */
  assignmentLink: string
  attachments: ChatAttachmentPolicy
}

export interface ChatAttachmentPolicy { enabled: boolean; maxMb: number; days: number; types: string[] }

export interface ChatAttachment {
  id: string
  kind: 'IMAGE' | 'FILE'
  filename: string
  mime: string
  bytes: number
  width: number | null
  height: number | null
  /** A small preview exists (images, until the file expires). */
  preview: boolean
  expiresAt: string
  expired: boolean
}

export interface ChatMessage {
  id: string
  seq: number
  type: 'TEXT' | 'SYSTEM' | 'ATTACHMENT'
  mine: boolean
  sender: { name: string | null; avatarUrl: string | null; side: ChatSide; brand?: string | null }
  bodyText: string | null
  hidden: boolean
  attachment?: ChatAttachment | null
  clientMessageId: string | null
  createdAt: string
}

/** A message on screen: committed (from the server) or still being sent from this tab. */
export interface ChatLine extends ChatMessage {
  status: 'sent' | 'pending' | 'failed'
  errorCode?: string
  /** A file still being uploaded from this tab (kept for retry; never stored). */
  localFile?: File
  localPreview?: string
}

export interface ChatPage { items: ChatConversationSummary[]; nextCursor: string | null }
export interface ChatMessagePage { items: ChatMessage[]; hasMore: boolean; lastMessageSeq: number }
export interface ChatUnread { count: number; conversations: number; capped: boolean }
