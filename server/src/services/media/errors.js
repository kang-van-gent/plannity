'use strict';

/**
 * User-facing media errors (spec §6). The message is safe to show; provider
 * errors, bucket names and keys never go into it.
 */
const STATUS = {
  INVALID_INPUT: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  QUOTA_EXCEEDED: 409,
  FOLDER_NOT_EMPTY: 409,
  UPLOAD_EXPIRED: 410,
  FILE_TOO_LARGE: 413,
  UNSUPPORTED_TYPE: 415,
  INVALID_MEDIA: 422,
  SIZE_MISMATCH: 422,
  PROCESSING_FAILED: 422,
  RATE_LIMITED: 429,
  UPLOADS_DISABLED: 503,
  UPLOADS_PAUSED: 503,
  GLOBAL_STORAGE_LIMIT: 503,
  STORAGE_UNAVAILABLE: 503,
  // External links & media references (plannity-hybrid-media-spec.md §10)
  INVALID_EXTERNAL_URL: 400,
  SOURCE_NOT_SUPPORTED: 400,
  EXTERNAL_LINKS_DISABLED: 503,
  MEDIA_IN_USE: 409,
  EXTERNAL_AUTO_PUBLISH_UNSUPPORTED: 409,
};

class MediaError extends Error {
  /**
   * @param {keyof STATUS} code
   * @param {string} message  shown to the user
   * @param {{ permanent?: boolean, fieldErrors?: object, retryAfter?: number }} [opts]
   *   permanent: a verification failure that retrying can't fix (bad file); false = try again later.
   */
  constructor(code, message, opts = {}) {
    super(message);
    this.name = 'MediaError';
    this.code = code;
    this.status = STATUS[code] ?? 400;
    this.permanent = opts.permanent ?? true;
    this.fieldErrors = opts.fieldErrors ?? {};
    this.retryAfter = opts.retryAfter;
  }
}

/** A storage provider call failed (network, 5xx, timeout). Always retryable; details stay in the log. */
class StorageUnavailable extends MediaError {
  constructor(detail) {
    super('STORAGE_UNAVAILABLE', 'Media storage is temporarily unavailable. Please try again.', { permanent: false });
    this.detail = String(detail ?? '').slice(0, 300);
  }
}

const isMediaError = (e) => e instanceof MediaError;

module.exports = { MediaError, StorageUnavailable, isMediaError, STATUS };
