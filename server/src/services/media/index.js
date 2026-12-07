'use strict';

/**
 * Media storage foundation (plannity-context-backblaze-b2.md). Loading this
 * module registers the job handlers; bootstrap() reports the config and starts
 * the worker.
 */
const { mediaConfig } = require('./config');
const uploads = require('./uploads');
const library = require('./library');
const folders = require('./folders');
const external = require('./external');
const references = require('./references');
const capacity = require('./capacity');
const reconcile = require('./reconcile');
const jobs = require('./jobs');
const { storage } = require('./providers');

let lastState = null;
/** At startup and after every App settings save: report the storage config, start the worker once it's usable. */
function bootstrap(strapi) {
  const c = mediaConfig();
  const bucket = { backblaze: c.b2.mediaBucket, r2: c.r2.mediaBucket }[c.provider] ?? '';
  const state = c.canUpload ? `on:${c.provider}:${bucket}` : c.problems.length ? `broken:${c.problems.join('|')}` : 'off';
  if (state !== lastState) {
    lastState = state;
    if (c.canUpload) strapi.log.info(`[media] uploads on (${c.provider}${bucket ? `: ${bucket}` : ''}${c.provider === 'backblaze' && !c.b2.conditionalWrites ? ', conditional writes off' : ''})`);
    else if (c.problems.length && (c.uploadEnabled || process.env.MEDIA_STORAGE_PROVIDER || process.env.S3_ENDPOINT || process.env.R2_ACCOUNT_ID)) {
      strapi.log.error(`[media] storage is not usable — uploads stay off: ${c.problems.join('; ')}`);
    } else if (c.ready) strapi.log.info('[media] storage ready, uploads off (App settings → Media upload enabled)');
  }
  if (c.nativeVideoRequested && !lastVideoWarned) {
    lastVideoWarned = true;
    strapi.log.warn('[media] MEDIA_NATIVE_VIDEO_ENABLED is set, but native video uploads are not part of this build — they stay off (external links work for every plan).');
  }
  if (c.ready && c.workerEnabled) jobs.start(strapi);
}
let lastVideoWarned = false;

/** Readiness without calling the provider (no paid probes). */
function health() {
  const c = mediaConfig();
  return { provider: c.provider, ready: c.ready, uploadsEnabled: c.canUpload, problems: c.problems.length };
}

module.exports = { bootstrap, health, uploads, library, folders, external, references, capacity, reconcile, jobs, storage, mediaConfig };
