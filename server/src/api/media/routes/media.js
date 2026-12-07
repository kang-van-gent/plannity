'use strict';

// Media library & direct uploads (plannity-context-backblaze-b2.md §7). No
// generated CRUD: every route checks the member's role in the asset's brand.
module.exports = {
  routes: [
    { method: 'GET', path: '/brands/:brandId/media', handler: 'media.list' },
    { method: 'GET', path: '/brands/:brandId/storage-usage', handler: 'media.usage' },
    { method: 'GET', path: '/account/storage', handler: 'media.accountStorage' },
    { method: 'GET', path: '/brands/:brandId/media/folders', handler: 'media.folders' },
    { method: 'POST', path: '/brands/:brandId/media/folders', handler: 'media.createFolder' },
    { method: 'POST', path: '/brands/:brandId/media/move', handler: 'media.move' },
    { method: 'PATCH', path: '/media/folders/:folderId', handler: 'media.updateFolder' },
    { method: 'DELETE', path: '/media/folders/:folderId', handler: 'media.deleteFolder' },
    // External links (plannity-hybrid-media-spec.md §10): saved as text, never fetched.
    { method: 'POST', path: '/brands/:brandId/media/external', handler: 'media.createExternal' },
    { method: 'POST', path: '/media/:assetId/revisions/external', handler: 'media.reviseExternal' },
    { method: 'GET', path: '/media/:assetId/revisions', handler: 'media.revisions' },
    { method: 'POST', path: '/brands/:brandId/media/uploads', handler: 'media.initiate' },
    { method: 'GET', path: '/media/uploads/:sessionId', handler: 'media.uploadStatus' },
    { method: 'POST', path: '/media/uploads/:sessionId/url', handler: 'media.renew' },
    { method: 'POST', path: '/media/uploads/:sessionId/complete', handler: 'media.complete' },
    { method: 'DELETE', path: '/media/uploads/:sessionId', handler: 'media.cancel' },
    { method: 'POST', path: '/media/read-urls', handler: 'media.readUrls' },
    { method: 'PATCH', path: '/media/:assetId', handler: 'media.update' },
    { method: 'DELETE', path: '/media/:assetId', handler: 'media.remove' },
    { method: 'POST', path: '/media/:assetId/restore', handler: 'media.restore' },
    { method: 'GET', path: '/media/:assetId/versions/:versionId/read-url', handler: 'media.readUrl' },
    { method: 'GET', path: '/media/:assetId/versions/:versionId/download', handler: 'media.download' },
    // Development storage (MEDIA_STORAGE_PROVIDER=local): the signed token is the only credential.
    { method: 'PUT', path: '/media/local/:token', handler: 'media.localPut', config: { auth: false } },
    { method: 'GET', path: '/media/local/:token', handler: 'media.localGet', config: { auth: false } },
  ],
};
