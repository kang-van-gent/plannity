'use strict';

/**
 * Cloudflare R2 (legacy / optional provider). Kept so any object already
 * recorded with storageProvider "r2" stays readable and deletable; new uploads
 * go to the provider in MEDIA_STORAGE_PROVIDER. One token for both buckets,
 * conditional writes (If-None-Match: *) supported, no object versioning.
 */
const { createS3Storage } = require('./s3');

function createR2Storage(c, { log } = {}) {
  const creds = { endpoint: c.r2.endpoint, region: c.r2.region || 'auto', accessKeyId: c.r2.accessKeyId, secretAccessKey: c.r2.secretAccessKey };
  return createS3Storage({
    provider: 'r2',
    media: { ...creds, bucket: c.r2.mediaBucket },
    quarantine: { ...creds, bucket: c.r2.quarantineBucket },
    conditionalWrites: true,
    versioned: false,
    log,
  });
}

module.exports = { createR2Storage };
