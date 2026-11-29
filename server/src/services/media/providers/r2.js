'use strict';

/**
 * Cloudflare R2 through its S3-compatible API (spec §4). Server-only
 * credentials; every bucket is private. Browser uploads are raw PUTs to a
 * short-lived signed URL — R2 doesn't support presigned POST forms.
 *
 * The upload URL signs Content-Type, Content-Length and If-None-Match: *, so
 * the browser must send exactly the declared type and size, and can't
 * overwrite an object that already exists. The verification job still checks
 * the real bytes: a signature is not proof of what the file is.
 * (test/r2.integration.test.js proves these against a real bucket.)
 */
const {
  S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { StorageUnavailable } = require('../errors');

const SIGNED_UPLOAD_HEADERS = new Set(['content-type', 'content-length', 'if-none-match']);

const statusOf = (e) => e?.$metadata?.httpStatusCode ?? e?.statusCode;
const isNotFound = (e) => statusOf(e) === 404 || e?.name === 'NotFound' || e?.name === 'NoSuchKey';
const isPrecondition = (e) => statusOf(e) === 412 || e?.name === 'PreconditionFailed';

function createR2Storage(c, { log } = {}) {
  const client = new S3Client({
    region: c.r2.region || 'auto',
    endpoint: c.r2.endpoint,
    credentials: { accessKeyId: c.r2.accessKeyId, secretAccessKey: c.r2.secretAccessKey },
    // Newer SDKs add CRC32 checksum headers to every PUT (and to presigned URLs, which
    // a browser can't reproduce). Only send checksums when an operation needs them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
  });

  const unavailable = (op, e) => {
    log?.warn?.(`[media] r2 ${op} failed: ${e?.name ?? 'Error'} ${statusOf(e) ?? ''}`.trim());
    return new StorageUnavailable(`${op}: ${e?.name ?? e}`);
  };

  function bucket(Bucket) {
    return {
      provider: 'r2',
      name: Bucket,

      async signUpload({ key, contentType, bytes, expiresIn }) {
        const cmd = new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: bytes, IfNoneMatch: '*' });
        try {
          const url = await getSignedUrl(client, cmd, { expiresIn, signableHeaders: SIGNED_UPLOAD_HEADERS });
          // Content-Length is set by the browser from the file itself.
          return { url, method: 'PUT', headers: { 'Content-Type': contentType, 'If-None-Match': '*' } };
        } catch (e) { throw unavailable('sign upload', e); }
      },

      async head(key) {
        try {
          const r = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
          return { bytes: Number(r.ContentLength ?? 0), etag: r.ETag ?? null, contentType: r.ContentType ?? null, metadata: r.Metadata ?? {} };
        } catch (e) {
          if (isNotFound(e)) return null;
          throw unavailable('head', e);
        }
      },

      /**
       * The whole object as a Buffer, read with a hard cap; `ifMatch` pins the
       * exact object that was checked with head() (a replayed PUT can't swap it).
       */
      async readBuffer(key, { maxBytes, ifMatch } = {}) {
        let r;
        try {
          r = await client.send(new GetObjectCommand({ Bucket, Key: key, ...(ifMatch ? { IfMatch: ifMatch } : {}) }));
        } catch (e) {
          if (isNotFound(e)) return null;
          if (isPrecondition(e)) return { changed: true };
          throw unavailable('read', e);
        }
        const chunks = [];
        let total = 0;
        try {
          for await (const chunk of r.Body) {
            total += chunk.length;
            if (maxBytes && total > maxBytes) {
              r.Body.destroy?.();
              return { tooLarge: true, bytes: total };
            }
            chunks.push(chunk);
          }
        } catch (e) { throw unavailable('read stream', e); }
        return { buffer: Buffer.concat(chunks), etag: r.ETag ?? null };
      },

      /** Writes only if the key is free. { conflict: true } when something is already there. */
      async putImmutable({ key, body, contentType, metadata = {} }) {
        try {
          const r = await client.send(new PutObjectCommand({
            Bucket, Key: key, Body: body, ContentType: contentType, ContentLength: body.length,
            Metadata: metadata, IfNoneMatch: '*', CacheControl: 'private, max-age=31536000, immutable',
          }));
          return { etag: r.ETag ?? null, conflict: false };
        } catch (e) {
          if (isPrecondition(e)) return { conflict: true };
          throw unavailable('put', e);
        }
      },

      async delete(key) {
        try { await client.send(new DeleteObjectCommand({ Bucket, Key: key })); } catch (e) {
          if (!isNotFound(e)) throw unavailable('delete', e);
        }
      },

      /** Short-lived GET URL. Never logged, stored or put in a shareable link. */
      async signRead({ key, expiresIn, disposition, contentType }) {
        const cmd = new GetObjectCommand({
          Bucket, Key: key,
          ...(disposition ? { ResponseContentDisposition: disposition } : {}),
          ...(contentType ? { ResponseContentType: contentType } : {}),
          ResponseCacheControl: 'private, max-age=300',
        });
        try { return await getSignedUrl(client, cmd, { expiresIn }); } catch (e) { throw unavailable('sign read', e); }
      },

      async list({ prefix, cursor, limit = 1000 }) {
        try {
          const r = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: cursor || undefined, MaxKeys: limit }));
          return {
            items: (r.Contents ?? []).map((o) => ({ key: o.Key, bytes: Number(o.Size ?? 0), modifiedAt: o.LastModified ? new Date(o.LastModified).toISOString() : null })),
            cursor: r.IsTruncated ? r.NextContinuationToken : null,
          };
        } catch (e) { throw unavailable('list', e); }
      },
    };
  }

  return {
    provider: 'r2',
    quarantine: bucket(c.r2.quarantineBucket),
    media: bucket(c.r2.mediaBucket),
    /** For tests: the underlying client. */
    client,
  };
}

module.exports = { createR2Storage, SIGNED_UPLOAD_HEADERS };
