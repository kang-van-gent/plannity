'use strict';

const { mediaConfig } = require('../config');
const { MediaError } = require('../errors');
const { createR2Storage } = require('./r2');
const { createLocalStorage } = require('./local');

/**
 * The storage in use, built from the current config (rebuilt when it changes).
 * Throws STORAGE_UNAVAILABLE if the config is incomplete — never falls back.
 */
let cached = null;
function storage(strapi) {
  const c = mediaConfig();
  if (!c.ready) throw new MediaError('STORAGE_UNAVAILABLE', 'Media storage is not configured yet.', { permanent: false });
  const fingerprint = JSON.stringify([c.provider, c.r2, c.local]);
  if (cached?.fingerprint !== fingerprint) {
    const impl = c.provider === 'local' ? createLocalStorage(c) : createR2Storage(c, { log: strapi?.log });
    cached = { fingerprint, impl };
  }
  return cached.impl;
}

/** Tests: use a fake storage. */
function setStorageForTests(impl) {
  cached = impl ? { fingerprint: JSON.stringify([mediaConfig().provider, mediaConfig().r2, mediaConfig().local]), impl } : null;
}

module.exports = { storage, setStorageForTests };
