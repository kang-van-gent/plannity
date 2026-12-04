'use strict';

/**
 * Backblaze B2 through its S3-compatible API (plannity-context-backblaze-b2.md
 * §3–4, §17).
 *
 *  - Two private buckets, each with its own restricted application key
 *    (the master key doesn't work with the S3 API).
 *  - Buckets keep every version: deletes remove each version by VersionId,
 *    reads of a staging object are pinned to the version that was checked.
 *  - `If-None-Match: *` on PUT is not relied on unless S3_CONDITIONAL_WRITES=true
 *    after test/b2.integration.test.js proved it on the real account.
 */
const { createS3Storage } = require('./s3');

function createB2Storage(c, { log } = {}) {
  const b = c.b2;
  const at = { endpoint: b.endpoint, region: b.region };
  return createS3Storage({
    provider: 'backblaze',
    media: { ...at, bucket: b.mediaBucket, accessKeyId: b.mediaAccessKeyId, secretAccessKey: b.mediaSecretAccessKey },
    quarantine: { ...at, bucket: b.quarantineBucket, accessKeyId: b.quarantineAccessKeyId, secretAccessKey: b.quarantineSecretAccessKey },
    conditionalWrites: b.conditionalWrites,
    versioned: true,
    log,
  });
}

module.exports = { createB2Storage };
