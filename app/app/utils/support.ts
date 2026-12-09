import type { FeedbackPriority, FeedbackStatus } from '~/types/support'
import type { CaseStatus } from '~/types/admin'

// Chip styles for tickets and staff cases (same palette as content statuses).
const TONE = {
  neutral: { dot: 'bg-slate-400', chip: 'bg-slate-500/10 text-slate-600 dark:text-slate-300' },
  waiting: { dot: 'bg-sun', chip: 'bg-sun/15 text-amber-700 dark:text-sun' },
  active: { dot: 'bg-brand-500', chip: 'bg-brand-500/12 text-brand-600 dark:text-brand-300' },
  info: { dot: 'bg-sky', chip: 'bg-sky/15 text-sky-700 dark:text-sky' },
  done: { dot: 'bg-success', chip: 'bg-success/12 text-success' },
  bad: { dot: 'bg-danger', chip: 'bg-danger/12 text-danger' },
} as const

export const TICKET_STATUS_META: Record<FeedbackStatus, { dot: string; chip: string }> = {
  NEW: TONE.info, TRIAGED: TONE.info, IN_PROGRESS: TONE.active, WAITING_USER: TONE.waiting, RESOLVED: TONE.done, CLOSED: TONE.neutral,
}
export const CASE_STATUS_META: Record<CaseStatus, { dot: string; chip: string }> = {
  OPEN: TONE.info, IN_REVIEW: TONE.active, NEEDS_INFORMATION: TONE.waiting, ESCALATED: TONE.bad, PENDING_ACTION: TONE.waiting, RESOLVED: TONE.done, REJECTED: TONE.bad, CLOSED: TONE.neutral,
}
export const PRIORITY_META: Record<FeedbackPriority, string> = {
  LOW: 'text-muted', NORMAL: 'text-muted', HIGH: 'text-warning', URGENT: 'text-danger',
}
/** Generic chip tone by keyword, for statuses the console only displays. */
export function toneChip(kind: keyof typeof TONE) { return TONE[kind] }
