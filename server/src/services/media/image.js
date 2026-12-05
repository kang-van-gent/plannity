'use strict';

/**
 * Verifies an uploaded image from its real bytes (spec §6 step 6), makes the
 * stored copy and the thumbnail. Only JPEG, PNG and WebP; no animation, SVG or
 * URL inputs.
 *
 * Storage is limited, so the file kept is an optimized copy, not the exact
 * upload (product decision 2026-12, replaces "never modify the original"):
 *  - turned upright (EXIF orientation applied), at most `storeMaxSide` px on
 *    the long side (default 2048: enough for Facebook, Instagram and TikTok),
 *    never enlarged;
 *  - opaque images → JPEG (mozjpeg, quality `storeJpegQuality`, default 82),
 *    which every platform accepts (Instagram's API takes JPEG only);
 *  - images with real transparency → PNG (lossless, max compression);
 *  - sRGB, no EXIF/GPS or other metadata.
 * The upload itself is kept instead when it already is the target format and
 * size and re-encoding wouldn't make it smaller.
 *
 * The thumbnail is a separate small WebP, upright and without metadata.
 */
const crypto = require('node:crypto');
const sharp = require('sharp');
const { sniffImageType } = require('../../utils/image-type');
const { MediaError } = require('./errors');

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const FORMAT_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const invalid = (message) => new MediaError('INVALID_MEDIA', message, { permanent: true });
const sha256Of = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * @param {Buffer} buffer the complete uploaded file
 * @param {{ maxImagePixels, maxImageSide, thumbnailSize, thumbnailBudget, storeMaxSide?, storeJpegQuality? }} c
 * @param {{ expectedMime?: string }} [opts]
 * @returns {Promise<{ mime, width, height, bytes, sha256, body: Buffer, optimized: boolean,
 *   source: { mime, width, height, bytes, sha256 }, thumbnail: Buffer }>}
 *   mime/width/height/bytes/sha256 describe `body`, the file to store.
 */
async function inspectImage(buffer, c, { expectedMime } = {}) {
  const sniffed = sniffImageType(buffer.subarray(0, 16));
  if (!sniffed || !ALLOWED.includes(sniffed)) throw invalid('This file is not a JPG, PNG or WebP image.');
  if (expectedMime && sniffed !== expectedMime) throw invalid('The file type does not match what was declared.');

  // failOn 'warning' (sharp's default, set explicitly): truncated or corrupt data is an error, not a grey half-image.
  const opts = { failOn: 'warning', limitInputPixels: c.maxImagePixels, animated: true };
  let meta;
  try {
    meta = await sharp(buffer, opts).metadata();
  } catch (e) {
    if (/pixel limit/i.test(e.message)) throw invalid('This image has too many pixels.');
    throw invalid('This image is damaged or could not be read.');
  }
  if (FORMAT_MIME[meta.format] !== sniffed) throw invalid('This image is damaged or could not be read.');
  if ((meta.pages ?? 1) > 1) throw invalid('Animated images are not supported yet.');
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (!w || !h) throw invalid('This image is damaged or could not be read.');
  if (w > c.maxImageSide || h > c.maxImageSide) throw invalid(`Images can be at most ${c.maxImageSide} pixels wide or tall.`);
  if (w * h > c.maxImagePixels) throw invalid('This image has too many pixels.');

  // EXIF orientations 5–8 are stored sideways: report what people see.
  const orientation = meta.orientation ?? 1;
  const swapped = orientation >= 5;
  const source = { mime: sniffed, width: swapped ? h : w, height: swapped ? w : h, bytes: buffer.length, sha256: sha256Of(buffer) };

  // Every step below decodes all pixels: a valid header with corrupt data fails here.
  let stored;
  let thumbnail;
  try {
    stored = await optimize(buffer, meta, source, c, opts);
    thumbnail = await makeThumbnail(buffer, c, opts, 80);
    if (thumbnail.length > c.thumbnailBudget) thumbnail = await makeThumbnail(buffer, c, opts, 55);
  } catch {
    throw invalid('This image is damaged or could not be read.');
  }

  return { ...stored, bytes: stored.body.length, sha256: sha256Of(stored.body), source, thumbnail };
}

/** The copy to store (see the header). */
async function optimize(buffer, meta, source, c, opts) {
  const maxSide = c.storeMaxSide ?? 2048;
  const quality = c.storeJpegQuality ?? 82;
  const base = () => sharp(buffer, { ...opts, animated: false });

  // Only real transparency keeps PNG: an alpha channel that is fully opaque doesn't count.
  const transparent = meta.hasAlpha ? !(await base().stats()).isOpaque : false;
  const mime = transparent ? 'image/png' : 'image/jpeg';

  let p = base().rotate().resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true });
  p = transparent
    ? p.png({ compressionLevel: 9, adaptiveFiltering: true })
    : p.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true });
  const { data, info } = await p.toBuffer({ resolveWithObject: true });

  // Already right-sized, upright, in the target format, and re-encoding doesn't help: keep the upload.
  const fits = source.width <= maxSide && source.height <= maxSide;
  if (source.mime === mime && fits && (meta.orientation ?? 1) === 1 && data.length >= buffer.length) {
    return { mime, width: source.width, height: source.height, body: buffer, optimized: false };
  }
  return { mime, width: info.width, height: info.height, body: data, optimized: true };
}

function makeThumbnail(buffer, c, opts, quality) {
  return sharp(buffer, { ...opts, animated: false })
    .rotate()
    .resize(c.thumbnailSize, c.thumbnailSize, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality, effort: 4 })
    .toBuffer();
}

module.exports = { inspectImage, ALLOWED };
