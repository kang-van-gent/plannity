'use strict';

// Staff health view for the Notification Center inside the shared console (same guard as /admin/*).
const r = (method, path, handler) => ({ method, path: `/admin/notifications${path}`, handler: `admin-notifications.${handler}` });

module.exports = {
  routes: [
    r('GET', '/health', 'health'),
    r('GET', '/failures', 'failures'),
    r('POST', '/deliveries/:id/retry', 'retry'),
  ],
};
