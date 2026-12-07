'use strict';

// Library media attached to a post's platforms (plannity-hybrid-media-spec.md §10).
// Spec route /content-destinations/:id/media follows the app's /destinations/:id/… convention here.
module.exports = {
  routes: [
    { method: 'GET', path: '/contents/:id/media', handler: 'media-reference.list' },
    { method: 'POST', path: '/destinations/:id/media', handler: 'media-reference.attach' },
    { method: 'DELETE', path: '/destinations/:id/media/:refId', handler: 'media-reference.detach' },
    { method: 'POST', path: '/destinations/:id/media/:refId/review', handler: 'media-reference.review' },
    { method: 'POST', path: '/destinations/:id/media/:refId/revision', handler: 'media-reference.revision' },
  ],
};
