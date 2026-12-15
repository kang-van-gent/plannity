'use strict';

// Creator private documents and brand document requests (src/private-files/documents.js).
const r = (method, path, handler) => ({ method, path: `/campboard${path}`, handler: `private-file.${handler}` });

module.exports = {
  routes: [
    r('GET', '/creator-docs', 'mine'),
    r('POST', '/creator-docs', 'upload'),
    r('DELETE', '/creator-docs/:id', 'remove'),
    r('GET', '/creator-docs/:id/file', 'ownFile'),
    r('POST', '/creator-docs/requests/:id/:action', 'decide'),

    r('GET', '/campaigns/:id/doc-requests', 'forCampaign'),
    r('POST', '/campaigns/:id/doc-requests', 'request'),
    r('POST', '/doc-requests/:id/cancel', 'cancel'),
    r('GET', '/doc-requests/:id/files/:docId', 'brandFile'),
  ],
};
