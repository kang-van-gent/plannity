'use strict';

// Workroom chat (04-realtime-chat.md §7). Session user only; access re-derived on every call.
const r = (method, path, handler, config) => ({ method, path, handler: `chat.${handler}`, ...(config ? { config } : {}) });

module.exports = {
  routes: [
    r('GET', '/chat/status', 'status', { auth: false }),
    r('GET', '/chat/conversations', 'list'),
    r('GET', '/chat/unread-count', 'unreadCount'),
    r('POST', '/assignments/:id/conversation/ensure', 'ensure'),
    r('POST', '/campboard/board/:id/conversation/ensure', 'ensureInquiry'),
    r('GET', '/chat/conversations/:id', 'detail'),
    r('GET', '/chat/conversations/:id/messages', 'messages'),
    r('POST', '/chat/conversations/:id/messages', 'send'),
    r('POST', '/chat/conversations/:id/attachments', 'sendAttachment'),
    r('GET', '/chat/attachments/:id/file', 'attachmentFile'),
    r('POST', '/chat/conversations/:id/read', 'read'),
    r('PATCH', '/chat/conversations/:id/mute', 'mute'),
    r('POST', '/chat/conversations/:id/messages/:messageId/report', 'report'),
  ],
};
