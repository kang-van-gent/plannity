/** Notification Center (03-notifications.md). Mirrors server/src/notifications. */
export type NotificationCategory = 'ACCOUNT' | 'TEAM' | 'CONTENT' | 'CAMPBOARD' | 'MESSAGES' | 'BILLING' | 'REWARDS' | 'FEEDBACK' | 'REMINDERS' | 'NEWS' | 'STAFF'
export const NOTIFICATION_CATEGORIES: NotificationCategory[] = ['ACCOUNT', 'TEAM', 'CONTENT', 'CAMPBOARD', 'MESSAGES', 'BILLING', 'REWARDS', 'FEEDBACK', 'REMINDERS', 'NEWS', 'STAFF']

export interface AppNotification {
  id: string
  seq: number
  category: NotificationCategory
  templateKey: string
  /** Short plain-text values for the template. Empty when the person lost access to the resource. */
  params: Record<string, string | number>
  /** False when the linked resource is gone or no longer accessible: show a generic text, no link. */
  accessible: boolean
  /** Server-resolved in-app path ("/app/…"), or null. Never an arbitrary URL. */
  link: string | null
  priority: 'LOW' | 'NORMAL' | 'HIGH'
  essential: boolean
  groupKey: string | null
  brand: { id: string; name: string | null } | null
  createdAt: string
  readAt: string | null
}

export interface NotificationPage { items: AppNotification[]; nextCursor: string | null; cutoff: number }
export interface UnreadCount { count: number; capped: boolean; cutoff: number }

export interface CategoryPreference { in_app: boolean; email: boolean; locked: boolean }
export interface NotificationPreferences {
  categories: Record<NotificationCategory, CategoryPreference>
  digestMode: 'OFF' | 'DAILY' | 'WEEKLY'
  quietStart: string | null
  quietEnd: string | null
  timezone: string
  version: number
}

export interface NotificationHealth {
  enabled: boolean
  inbox: { created24h: number; unreadTotal: number; byCategory: Record<string, number> }
  consumer: { key: string; DONE?: number; FAILED?: number }
  queueLagSeconds: number
  reminders: { PENDING: number; SENT: number; SKIPPED: number; CANCELLED: number; pendingLate: number }
  realtime: { enabled: boolean; connections: number; users: number; roomSubscriptions: number; roomTypes: string[]; connects: number; rejected: number; closedByServer: number; sent: number; dropped: number; memoryMb: number }
  channels: Record<string, boolean>
}
export interface NotificationFailures {
  deliveries: { id: string; channel: string; eventType: string | null; attempts: number; errorCode: string; at: string }[]
  remindersSkipped7d: Record<string, number>
}
