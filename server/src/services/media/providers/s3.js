'use strict';

/**
 * Private object storage through an S3-compatible API (Backblaze B2, Cloudflare
 * R2). Server-only credentials; every bucket is private. Browser uploads are raw
 * PUTs to a short-lived signed URL (no presigned POST forms).
 *
 * Each bucket gets its own client, so each can use its own restricted
 * application key (plannity-context-backblaze-b2.md §3).
 *
 * Provider differences this adapter handles:
 *  - `conditionalWrites`: the provider honours `If-None-Match: *` on PUT. R2
 *    does. On B2 it is unproven, so it is off by default: the upload URL then
 *    can't stop a replayed PUT, and putImmutable() checks with HEAD first (final
 *    keys are fresh UUIDs, so a race there needs two writers of the same new key).
 *  - `versioned`: the bucket keeps old versions (B2 always does — a plain
 *    DeleteObject only adds a hide marker and the bytes stay billed). delete()
 *    then removes every version and marker of the key, by VersionId, and reads
 *    can be pinned to the exact version that was checked.
 *
 * The verification job still checks the real bytes: a signature is not proof
 * of what the file is. (test/b2.integration.test.js and test/r2.integration.test.js
 * check these assumptions against real buckets.)
 */
const {
  S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command, ListObjectVersionsCommand,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { StorageUnavailable } = require('../errors');

const statusOf = (e) => e?.$metadata?.httpStatusCode ?? e?.statusCode;
const isNotFound = (e) => statusOf(e) === 404 || e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.name === 'NoSuchVersion';
const isPrecondition = (e) => statusOf(e) === 412 || e?.name === 'PreconditionFailed';

function makeClient({ endpoint, region, accessKeyId, secretAccessKey }) {
  return new S3Client({
    region,
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    // Newer SDKs add CRC32 checksum headers to every PUT (and to presigned URLs, which
    // a browser can't reproduce). Only send checksums when an operation needs them.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
  });
}

/**
 * @param {object} o
 * @param {string} o.provider   persisted on every record ('backblaze' | 'r2')
 * @param {{ bucket, endpoint, region, accessKeyId, secretAccessKey }} o.media
 * @param {{ bucket, endpoint, region, accessKeyId, secretAccessKey }} o.quarantine
 * @param {boolean} o.conditionalWrites
 * @param {boolean} o.versioned
 */
function createS3Storage({ provider, media, quarantine, conditionalWrites, versioned, log }) {
  const signedUploadHeaders = new Set(['content-type', 'content-length', ...(conditionalWrites ? ['if-none-match'] : [])]);

  const unavailable = (op, e) => {
    // Name and status only: never the URL, key or credentials.
    log?.warn?.(`[media] ${provider} ${op} failed: ${e?.name ?? 'Error'} ${statusOf(e) ?? ''}`.trim());
    return new StorageUnavailable(`${op}: ${e?.name ?? e}`);
  };

  function bucket(spec) {
    const Bucket = spec.bucket;
    const client = makeClient(spec);
    // Bucket names aren't secret; naming the bucket makes a NoSuchBucket/AccessDenied obvious.
    const fail = (op, e) => unavailable(`${op} (${Bucket})`, e);

    async function head(key, { versionId } = {}) {
      try {
        const r = await client.send(new HeadObjectCommand({ Bucket, Key: key, ...(versionId ? { VersionId: versionId } : {}) }));
        return { bytes: Number(r.ContentLength ?? 0), etag: r.ETag ?? null, versionId: r.VersionId ?? null, contentType: r.ContentType ?? null, metadata: r.Metadata ?? {} };
      } catch (e) {
        if (isNotFound(e)) return null;
        throw fail('head', e);
      }
    }

    /** Every version and hide/delete marker of exactly `key` (paged). */
    async function versionsOf(key) {
      const out = [];
      let KeyMarker;
      let VersionIdMarker;
      for (let page = 0; page < 100; page++) {
        let r;
        try {
          r = await client.send(new ListObjectVersionsCommand({ Bucket, Prefix: key, KeyMarker, VersionIdMarker, MaxKeys: 1000 }));
        } catch (e) { throw fail('list versions', e); }
        for (const v of [...(r.Versions ?? []), ...(r.DeleteMarkers ?? [])]) {
          if (v.Key === key) out.push(v.VersionId);
        }
        if (!r.IsTruncated) return out;
        KeyMarker = r.NextKeyMarker;
        VersionIdMarker = r.NextVersionIdMarker;
      }
      throw new StorageUnavailable('list versions: too many versions');
    }

    return {
      provider,
      name: Bucket,
      versioned,

      async signUpload({ key, contentType, bytes, expiresIn }) {
        const cmd = new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: bytes, ...(conditionalWrites ? { IfNoneMatch: '*' } : {}) });
        try {
          const url = await getSignedUrl(client, cmd, { expiresIn, signableHeaders: signedUploadHeaders });
          // Content-Length is set by the browser from the file itself.
          return { url, method: 'PUT', headers: { 'Content-Type': contentType, ...(conditionalWrites ? { 'If-None-Match': '*' } : {}) } };
        } catch (e) { throw fail('sign upload', e); }
      },

      head,

      /**
       * The whole object as a Buffer, read with a hard cap. `versionId` (versioned
       * buckets) or `ifMatch` pins the exact object that was checked with head(),
       * so a replayed PUT can't swap the bytes in between.
       */
      async readBuffer(key, { maxBytes, ifMatch, versionId } = {}) {
        let r;
        try {
          r = await client.send(new GetObjectCommand({ Bucket, Key: key, ...(versionId ? { VersionId: versionId } : {}), ...(ifMatch ? { IfMatch: ifMatch } : {}) }));
        } catch (e) {
          if (isNotFound(e)) return null;
          if (isPrecondition(e)) return { changed: true };
          throw fail('read', e);
        }
        if (ifMatch && r.ETag && r.ETag !== ifMatch) { r.Body?.destroy?.(); return { changed: true }; }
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
        } catch (e) { throw fail('read stream', e); }
        return { buffer: Buffer.concat(chunks), etag: r.ETag ?? null, versionId: r.VersionId ?? null };
      },

      /** Writes only if the key is free. { conflict: true } when something is already there. */
      async putImmutable({ key, body, contentType, metadata = {} }) {
        if (!conditionalWrites && (await head(key))) return { conflict: true };
        try {
          const r = await client.send(new PutObjectCommand({
            Bucket, Key: key, Body: body, ContentType: contentType, ContentLength: body.length,
            Metadata: metadata, CacheControl: 'private, max-age=31536000, immutable',
            ...(conditionalWrites ? { IfNoneMatch: '*' } : {}),
          }));
          return { etag: r.ETag ?? null, versionId: r.VersionId ?? null, conflict: false };
        } catch (e) {
          if (isPrecondition(e)) return { conflict: true };
          throw fail('put', e);
        }
      },

      /**
       * Removes the object for good. On a versioned bucket every version and
       * marker is deleted by VersionId — a plain delete would only hide it and
       * keep the bytes billed. Already gone = fine.
       */
      async delete(key) {
        if (!versioned) {
          try { await client.send(new DeleteObjectCommand({ Bucket, Key: key })); } catch (e) {
            if (!isNotFound(e)) throw fail('delete', e);
          }
          return;
        }
        for (const VersionId of await versionsOf(key)) {
          try { await client.send(new DeleteObjectCommand({ Bucket, Key: key, VersionId })); } catch (e) {
            if (!isNotFound(e)) throw fail('delete version', e);
          }
        }
        if ((await versionsOf(key)).length) throw new StorageUnavailable('delete: versions remain (written meanwhile?)');
      },

      /** Short-lived GET URL. Never logged, stored or put in a shareable link. */
      async signRead({ key, expiresIn, disposition, contentType }) {
        const cmd = new GetObjectCommand({
          Bucket, Key: key,
          ...(disposition ? { ResponseContentDisposition: disposition } : {}),
          ...(contentType ? { ResponseContentType: contentType } : {}),
          ResponseCacheControl: 'private, max-age=300',
        });
        try { return await getSignedUrl(client, cmd, { expiresIn }); } catch (e) { throw fail('sign read', e); }
      },

      /** Visible (current) objects under a prefix, paged. */
      async list({ prefix, cursor, limit = 1000 }) {
        try {
          const r = await client.send(new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: cursor || undefined, MaxKeys: limit }));
          return {
            items: (r.Contents ?? []).map((o) => ({ key: o.Key, bytes: Number(o.Size ?? 0), modifiedAt: o.LastModified ? new Date(o.LastModified).toISOString() : null })),
            cursor: r.IsTruncated ? r.NextContinuationToken : null,
          };
        } catch (e) { throw fail('list', e); }
      },

      /**
       * Versioned buckets only: every stored version under a prefix, paged —
       * including hidden/noncurrent ones that still take (billed) space.
       * `cursor` is opaque.
       */
      ...(versioned ? {
        async listVersions({ prefix, cursor, limit = 1000 }) {
          const [KeyMarker, VersionIdMarker] = cursor ? JSON.parse(cursor) : [];
          try {
            const r = await client.send(new ListObjectVersionsCommand({ Bucket, Prefix: prefix, KeyMarker, VersionIdMarker, MaxKeys: limit }));
            return {
              items: [
                ...(r.Versions ?? []).map((v) => ({ key: v.Key, versionId: v.VersionId, bytes: Number(v.Size ?? 0), latest: !!v.IsLatest, marker: false, modifiedAt: v.LastModified ? new Date(v.LastModified).toISOString() : null })),
                ...(r.DeleteMarkers ?? []).map((v) => ({ key: v.Key, versionId: v.VersionId, bytes: 0, latest: !!v.IsLatest, marker: true, modifiedAt: v.LastModified ? new Date(v.LastModified).toISOString() : null })),
              ],
              cursor: r.IsTruncated ? JSON.stringify([r.NextKeyMarker, r.NextVersionIdMarker]) : null,
            };
          } catch (e) { throw fail('list versions', e); }
        },
      } : {}),

      /** For tests: the underlying client. */
      client,
    };
  }

  return { provider, quarantine: bucket(quarantine), media: bucket(media) };
}

module.exports = { createS3Storage };
