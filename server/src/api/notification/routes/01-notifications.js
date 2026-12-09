'use strict';

// Notification Center (03-notifications.md §7). The signed-in user's own inbox only; the user
// always comes from the session. There is no client create/send endpoint.
const r = (method, path, handler, config) => ({ method, path, handler: `notification.${handler}`, ...(config ? { config } : {}) });

module.exports = {
  routes: [
    r('GET', '/notifications', 'list'),
    r('GET', '/notifications/unread-count', 'unreadCount'),
    r('POST', '/notifications/read-all', 'readAll'),
    r('GET', '/notifications/preferences', 'preferences'),
    r('PATCH', '/notifications/preferences', 'updatePreferences'),
    r('POST', '/notifications/:id/read', 'markRead'),
    r('POST', '/realtime/ticket', 'ticket'),
    r('GET', '/notifications/status', 'status', { auth: false }),
  ],
};
