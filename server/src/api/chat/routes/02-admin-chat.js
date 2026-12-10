'use strict';

// Chat moderation for staff (04-realtime-chat.md §6–7): reported messages only.
const r = (method, path, handler) => ({ method, path: `/admin${path}`, handler: `admin-chat.${handler}` });

module.exports = {
  routes: [
    r('GET', '/chat-reports', 'list'),
    r('GET', '/chat-reports/:id/context', 'context'),
    r('POST', '/chat-reports/:id/decision', 'decision'),
  ],
};
