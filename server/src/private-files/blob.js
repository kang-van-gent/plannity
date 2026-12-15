'use strict';

/**
 * Private file bytes (creator documents, chat attachments). Lives in the media storage's
 * private bucket under `private/…` — a prefix the media reconciler never scans or deletes —
 * and is only ever streamed back through an API handler that re-checks access. Keys come
 * from server ids, never from a filename.
 *
 * Accepted types are decided from the bytes, not the name or the browser's claim:
 * PDF, JPEG, PNG, WebP (re-encoded: strips EXIF/GPS, fixes rotation) and HEIC (kept as is:
 * this server can't decode it, so it is offered as a download, without a preview).
 */
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { mediaConfig } = require('../services/media/config');
const { storage, bucketFor } = require('../services/media/providers');

class FileError extends Error {
  constructor(status, code, message, fieldErrors) { super(message); Object.assign(this, { status, code, fieldErrors }); }
}
const fail = (status, code, message, fieldErrors) => { throw new FileError(status, code, message, fieldErrors); };

/** Type from the first bytes. Returns a mime or null. */
function sniff(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(buf.subarray(8, 12).toString('latin1'))) return 'image/heic';
  return null;
}
const EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' };
const PREVIEWABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Display filename: letters in any script (Thai too), digits and a few separators; no paths,
 * controls or header-breaking characters; extension forced to match the real type.
 */
function safeName(raw, mime) {
  const base = String(raw ?? '').split(/[\\/]/).pop()
    .normalize('NFC')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'file';
  return `${base}.${EXT[mime] ?? 'bin'}`;
}

/** RFC 6266 header: ASCII fallback + UTF-8 name (Thai filenames survive). */
function disposition(kind, filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

/**
 * Reads and checks an uploaded (formidable) file. Returns { buffer, mime, filename, image }
 * where image = { width, height, thumb } for previewable images (thumb: small WebP).
 */
async function prepare(file, { maxBytes, label = 'file' } = {}) {
  if (!file?.filepath) fail(400, 'INVALID_INPUT', 'Choose a file', { [label]: 'required' });
  if (file.size > maxBytes) fail(400, 'FILE_TOO_LARGE', `Files can be up to ${Math.round(maxBytes / 1_000_000)} MB`, { [label]: 'too_large' });
  if (!file.size) fail(400, 'INVALID_INPUT', 'This file is empty', { [label]: 'empty' });
  let buffer = await fs.readFile(file.filepath);
  const mime = sniff(buffer);
  if (!mime) fail(400, 'FILE_TYPE', 'Use a PDF, JPG, PNG, WebP or HEIC file', { [label]: 'file_type' });
  let image = null;
  if (PREVIEWABLE.has(mime)) {
    const sharp = require('sharp');
    try {
      const src = sharp(buffer, { limitInputPixels: 50_000_000, failOn: 'error' }).rotate();
      // Same format out, metadata dropped (sharp keeps none unless asked).
      const out = mime === 'image/png' ? src.png({ compressionLevel: 8 }) : mime === 'image/webp' ? src.webp({ quality: 88 }) : src.jpeg({ quality: 88, mozjpeg: true });
      const { data, info } = await out.toBuffer({ resolveWithObject: true });
      buffer = data;
      const thumb = await sharp(buffer).resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
      image = { width: info.width, height: info.height, thumb };
    } catch {
      fail(400, 'FILE_TYPE', 'This image could not be read', { [label]: 'unreadable' });
    }
    if (buffer.length > maxBytes) fail(400, 'FILE_TOO_LARGE', `Files can be up to ${Math.round(maxBytes / 1_000_000)} MB`, { [label]: 'too_large' });
  }
  return { buffer, mime, filename: safeName(file.originalFilename ?? file.name, mime), image, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
}

/** The bucket new private files go to. STORAGE_UNAVAILABLE (503) when storage isn't configured. */
function target(strapi) {
  try {
    const st = storage(strapi);
    return { provider: mediaConfig().provider, bucket: st.media };
  } catch {
    return fail(503, 'STORAGE_UNAVAILABLE', 'File storage isn’t available right now. Try again later.');
  }
}

/** Writes bytes under private/<scope>/… and returns where. */
async function put(strapi, scope, body, contentType) {
  const { provider, bucket } = target(strapi);
  const key = `private/${scope}/${crypto.randomUUID()}`;
  let r;
  try { r = await bucket.putImmutable({ key, body, contentType }); } catch (e) {
    strapi.log?.error?.(`[files] store failed: ${e.message}`);
    fail(503, 'STORAGE_UNAVAILABLE', 'File storage isn’t available right now. Try again later.');
  }
  if (r?.conflict) fail(409, 'CONFLICT', 'Try again');
  return { provider, bucket: bucket.name, key };
}

async function read(strapi, { provider, bucket, key }, maxBytes = 40_000_000) {
  try {
    const r = await bucketFor(strapi, provider, bucket).readBuffer(key, { maxBytes });
    return r?.buffer ?? null;
  } catch (e) {
    strapi.log?.error?.(`[files] read failed: ${e.message}`);
    return fail(503, 'STORAGE_UNAVAILABLE', 'File storage isn’t available right now. Try again later.');
  }
}

/** Deletes bytes; never throws (cleanup retries later). Returns true when gone. */
async function remove(strapi, { provider, bucket, key }) {
  if (!key) return true;
  try { await bucketFor(strapi, provider, bucket).delete(key); return true; } catch (e) {
    strapi.log?.warn?.(`[files] delete failed (will retry): ${e.message}`);
    return false;
  }
}

/** Sends bytes from a handler: private, never cached, never sniffed, sandboxed. */
function send(ctx, { buffer, mime, filename, inline = false }) {
  ctx.set('Content-Type', mime);
  ctx.set('Content-Disposition', disposition(inline ? 'inline' : 'attachment', filename));
  ctx.set('Cache-Control', 'private, no-store');
  ctx.set('X-Content-Type-Options', 'nosniff');
  ctx.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  ctx.status = 200;
  ctx.body = buffer;
}

module.exports = { FileError, sniff, safeName, disposition, prepare, put, read, remove, send, PREVIEWABLE, EXT };
