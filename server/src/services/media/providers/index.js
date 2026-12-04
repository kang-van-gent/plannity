'use strict';

const { mediaConfig } = require('../config');
const { MediaError } = require('../errors');
const { createB2Storage } = require('./backblaze');
const { createR2Storage } = require('./r2');
const { createLocalStorage } = require('./local');

/**
 * Registry of storage adapters (plannity-context-backblaze-b2.md §17):
 *
 *  - storage()          the provider NEW uploads go to (MEDIA_STORAGE_PROVIDER).
 *  - storageFor(p)      any configured provider — for objects already recorded
 *                       with storageProvider p.
 *  - bucketFor(p, name) the bucket an existing object lives in. Reads, deletes
 *                       and cleanup route by what was persisted, never by the
 *                       current default.
 *
 * Built from the current config (rebuilt when it changes). Throws
 * STORAGE_UNAVAILABLE if a provider's settings are incomplete — never falls back.
 */
const BUILD = { backblaze: createB2Storage, r2: createR2Storage, local: createLocalStorage };
const settingsOf = (c, p) => ({ backblaze: c.b2, r2: c.r2, local: c.local })[p];

const cache = new Map();
const overrides = new Map();

const unavailable = () => new MediaError('STORAGE_UNAVAILABLE', 'Media storage is not available right now.', { permanent: false });

function storageFor(strapi, provider) {
  if (overrides.has(provider)) return overrides.get(provider);
  const c = mediaConfig();
  if (!BUILD[provider] || c.providerProblems[provider]?.length) throw unavailable();
  const fingerprint = JSON.stringify(settingsOf(c, provider));
  const hit = cache.get(provider);
  if (hit?.fingerprint === fingerprint) return hit.impl;
  const impl = BUILD[provider](c, { log: strapi?.log });
  cache.set(provider, { fingerprint, impl });
  return impl;
}

/** The storage new uploads use. */
function storage(strapi) {
  const c = mediaConfig();
  if (!c.ready) throw new MediaError('STORAGE_UNAVAILABLE', 'Media storage is not configured yet.', { permanent: false });
  return storageFor(strapi, c.provider);
}

/**
 * The bucket a recorded object is in (by its persisted provider and bucket name).
 * `optional`: return null instead of failing when no configured bucket has that
 * name (e.g. the bucket was renamed in App settings since).
 */
function bucketFor(strapi, provider, bucketName, { optional = false } = {}) {
  const st = storageFor(strapi, provider);
  if (st.media.name === bucketName) return st.media;
  if (st.quarantine.name === bucketName) return st.quarantine;
  if (optional) return null;
  strapi?.log?.error?.(`[media] no configured ${provider} bucket named ${bucketName} — check the storage settings`);
  throw unavailable();
}

/** Tests: use a fake storage (for the current provider, or the one named). */
function setStorageForTests(impl, provider = mediaConfig().provider) {
  if (impl) overrides.set(provider, impl);
  else { overrides.clear(); cache.clear(); }
}

module.exports = { storage, storageFor, bucketFor, setStorageForTests };
