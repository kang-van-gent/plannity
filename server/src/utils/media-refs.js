'use strict';

/**
 * Media attached to a publish destination (plannity-hybrid-media-spec.md §3, §4, §11).
 * Pure rules, shared by services/media/references.js and the tests; mirrored for
 * the in-browser demo by app/app/utils/media-refs.ts.
 *
 * A reference points at one exact revision. Each reference has its own review
 * (pending → approved | changes_requested), so approving it for one platform
 * never approves it for another, and pointing it at another revision starts the
 * review again. Readiness is kept apart, never one "ready" flag:
 *   review  — none | pending | changes_requested | approved
 *   manual  — ready | needs_review (posting by hand: approved source first)
 *   api     — none | external_unsupported | library_unsupported
 *             (external links are never posted automatically; library files
 *              aren't used by automatic posting yet)
 */

const REVIEW_STATUSES = ['pending', 'approved', 'changes_requested'];
const REVIEW_ACTIONS = { approve: 'approved', request_changes: 'changes_requested', reset: 'pending' };
/** Destination states where the media can't change any more (undo "posted" / cancel first). */
const LOCKED_STATUSES = ['scheduled', 'publishing', 'published'];

/** Why `action` can't be applied (null = allowed). */
function reviewError(action, { note } = {}) {
  if (!Object.prototype.hasOwnProperty.call(REVIEW_ACTIONS, action)) return 'invalid_action';
  if (action === 'request_changes' && !String(note ?? '').trim()) return 'note_required';
  if (note !== undefined && note !== null && String(note).length > 1000) return 'too_long';
  return null;
}

/** Why a reference can't be added to a destination (null = allowed). */
function attachError({ destStatus, count, max, alreadyThere, asset, version, sameBrand }) {
  if (!sameBrand) return 'not_found';
  if (LOCKED_STATUSES.includes(destStatus)) return 'destination_locked';
  if (!asset || asset.status !== 'ready') return 'not_ready';
  if (!version || version.status !== 'ready') return 'not_ready';
  if (alreadyThere) return 'duplicate';
  if (count >= max) return 'too_many';
  return null;
}

/** Overall review of a destination's media. */
function reviewOf(refs) {
  if (!refs.length) return 'none';
  if (refs.some((r) => r.reviewStatus === 'changes_requested')) return 'changes_requested';
  if (refs.some((r) => r.reviewStatus !== 'approved')) return 'pending';
  return 'approved';
}

/**
 * @param {{ reviewStatus: string, source: 'native'|'external' }[]} refs
 * @param {{ status: string, mode: string, externalPostUrl?: string|null }} dest
 */
function readiness(refs, dest) {
  const review = reviewOf(refs);
  const manual = review === 'none' || review === 'approved' ? 'ready' : 'needs_review';
  const api = refs.some((r) => r.source === 'external') ? 'external_unsupported' : refs.length ? 'library_unsupported' : 'none';
  return { review, manual, api, publication: publicationOf(dest) };
}

/** What we know about the post being live: confirmed by the platform's API, or reported by a person. */
function publicationOf(dest) {
  if (!dest || dest.status !== 'published') return { status: dest?.status ?? 'draft', verification: null, url: null };
  return { status: 'published', verification: dest.mode === 'auto' ? 'api_confirmed' : 'user_reported', url: dest.externalPostUrl ?? null };
}

/** Publisher check: automatic posting can't use these references. Returns a PublishError code or null. */
function autoPublishBlock(refs) {
  if (refs.some((r) => r.source === 'external')) return 'external_auto_publish_unsupported';
  if (refs.length) return 'library_media_manual_only';
  return null;
}

module.exports = { REVIEW_STATUSES, REVIEW_ACTIONS, LOCKED_STATUSES, reviewError, attachError, reviewOf, readiness, publicationOf, autoPublishBlock };
