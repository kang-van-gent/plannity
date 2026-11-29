'use strict';

/**
 * Verifies an uploaded image from its real bytes (spec §6 step 6) and makes
 * the thumbnail. Only JPEG, PNG and WebP; no animation, SVG or URL inputs.
 * The original bytes are never changed — the thumbnail is a separate file,
 * orientation-corrected and without metadata (sharp drops EXIF unless asked).
 */
const crypto = require('node:crypto');
const sharp = require('sharp');
const { sniffImageType } = require('../../utils/image-type');
const { MediaError } = require('./errors');

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const FORMAT_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const invalid = (message) => new MediaError('INVALID_MEDIA', message, { permanent: true });

/**
 * @param {Buffer} buffer the complete uploaded file
 * @param {{ maxImagePixels: number, maxImageSide: number, thumbnailSize: number, thumbnailBudget: number }} c
 * @param {{ expectedMime?: string }} [opts]
 * @returns {Promise<{ mime, width, height, sha256, bytes, thumbnail: Buffer }>}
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

  // Decodes every pixel: a valid header with corrupt data fails here.
  let thumbnail;
  try {
    thumbnail = await makeThumbnail(buffer, c, opts, 80);
    if (thumbnail.length > c.thumbnailBudget) thumbnail = await makeThumbnail(buffer, c, opts, 55);
  } catch {
    throw invalid('This image is damaged or could not be read.');
  }

  // EXIF orientations 5–8 are stored sideways: report what people see.
  const swapped = (meta.orientation ?? 1) >= 5;
  return {
    mime: sniffed,
    width: swapped ? h : w,
    height: swapped ? w : h,
    bytes: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    thumbnail,
  };
}

function makeThumbnail(buffer, c, opts, quality) {
  return sharp(buffer, { ...opts, animated: false })
    .rotate()
    .resize(c.thumbnailSize, c.thumbnailSize, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality, effort: 4 })
    .toBuffer();
}

module.exports = { inspectImage, ALLOWED };
