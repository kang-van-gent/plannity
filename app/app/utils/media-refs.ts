// Media attached to a post's platforms — mirror of server/src/utils/media-refs.js
// (the server's copy is authoritative; this one runs the in-browser demo).
import type { MediaReadiness, MediaReviewAction, MediaReviewStatus, MediaSource } from '~/types'

export const REVIEW_ACTIONS: Record<MediaReviewAction, MediaReviewStatus> = { approve: 'approved', request_changes: 'changes_requested', reset: 'pending' }
/** Destination states where the media can't change any more. */
export const LOCKED_DEST_STATUSES = ['scheduled', 'publishing', 'published']

export function reviewOf(refs: { reviewStatus: MediaReviewStatus }[]): MediaReadiness['review'] {
  if (!refs.length) return 'none'
  if (refs.some((r) => r.reviewStatus === 'changes_requested')) return 'changes_requested'
  if (refs.some((r) => r.reviewStatus !== 'approved')) return 'pending'
  return 'approved'
}

export function readiness(refs: { reviewStatus: MediaReviewStatus; source: MediaSource }[], dest: { status: string; mode: string; externalPostUrl?: string | null }): MediaReadiness {
  const review = reviewOf(refs)
  return {
    review,
    manual: review === 'none' || review === 'approved' ? 'ready' : 'needs_review',
    api: refs.some((r) => r.source === 'external') ? 'external_unsupported' : refs.length ? 'library_unsupported' : 'none',
    publication: dest.status === 'published'
      ? { status: 'published', verification: dest.mode === 'auto' ? 'api_confirmed' : 'user_reported', url: dest.externalPostUrl ?? null }
      : { status: dest.status, verification: null, url: null },
  }
}
