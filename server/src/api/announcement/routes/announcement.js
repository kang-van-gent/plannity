'use strict';

// Announcement board for signed-in users (spec §7). Static paths before /:id.
const r = (method, path, handler, config) => ({ method, path: `/announcements${path}`, handler: `announcement.${handler}`, ...(config ? { config } : {}) });

module.exports = {
  routes: [
    r('GET', '/status', 'status', { auth: false }),
    r('GET', '', 'list'),
    r('GET', '/unread-count', 'unreadCount'),
    r('POST', '/read-all', 'readAll'),
    r('GET', '/:id', 'show'),
    r('POST', '/:id/read', 'read'),
    r('POST', '/:id/dismiss', 'dismiss'),
    r('POST', '/:id/acknowledge', 'acknowledge'),
  ],
};
