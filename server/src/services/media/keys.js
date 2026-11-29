'use strict';

/**
 * Object keys are built only from server-generated ids (spec §5) — never from a
 * filename, SKU or anything the client sends — so they can't collide, traverse
 * or leak names. Folders/renames only change the database; keys never move.
 */
const crypto = require('node:crypto');

const uuid = () => crypto.randomUUID();
const ID = /^[a-zA-Z0-9-]{1,64}$/;

function part(v, label) {
  const s = String(v ?? '');
  if (!ID.test(s)) throw new Error(`media key: invalid ${label}`);
  return s;
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Quarantine (staging) key of one upload session. */
function stagingKey({ ownerId, brandId, sessionId }) {
  return `tmp/${part(ownerId, 'owner')}/${part(brandId, 'brand')}/${part(sessionId, 'session')}/source`;
}

function versionPrefix({ ownerId, brandId, assetId, versionId }) {
  return `owners/${part(ownerId, 'owner')}/brands/${part(brandId, 'brand')}/assets/${part(assetId, 'asset')}/versions/${part(versionId, 'version')}`;
}
function originalKey(ids, mime) {
  const ext = EXT[mime];
  if (!ext) throw new Error('media key: unsupported type');
  return `${versionPrefix(ids)}/original.${ext}`;
}
const thumbnailKey = (ids) => `${versionPrefix(ids)}/thumb.webp`;

/**
 * Display filename: keeps letters in any script (Thai included), digits and a
 * few separators; drops paths, control characters and anything risky in a
 * Content-Disposition header. Never used in a key.
 */
function safeFilename(name, fallback = 'image') {
  let s = String(name ?? '').normalize('NFC');
  s = s.split(/[\\/]/).pop() ?? '';
  s = s.replace(/[\u0000-\u001f\u007f"<>|:*?%;]/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+/, '');
  if (s.length > 120) {
    const dot = s.lastIndexOf('.');
    const ext = dot > 0 && s.length - dot <= 6 ? s.slice(dot) : '';
    s = s.slice(0, 120 - ext.length) + ext;
  }
  return s || fallback;
}

/** Filename with the extension of the verified type (a .png that is really a JPEG downloads as .jpg). */
function downloadName(name, mime) {
  const ext = EXT[mime];
  const base = safeFilename(name).replace(/\.(jpe?g|png|webp|gif|heic|avif)$/i, '');
  return ext ? `${base}.${ext}` : base;
}

/** RFC 6266 Content-Disposition with an ASCII fallback and the UTF-8 name. */
function contentDisposition(name, kind = 'attachment') {
  const safe = safeFilename(name);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/[\\"]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

module.exports = { uuid, stagingKey, originalKey, thumbnailKey, safeFilename, downloadName, contentDisposition, EXT };
