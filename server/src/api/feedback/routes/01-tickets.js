'use strict';

// My Feedback (01-super-admin-panel.md §5): a user's own tickets and the public reply thread.
// POST /feedbacks (core router) stays the submission endpoint, legacy payloads included.
module.exports = {
  routes: [
    { method: 'GET', path: '/feedback/me', handler: 'feedback.mine' },
    { method: 'GET', path: '/feedback/:id', handler: 'feedback.mineOne' },
    { method: 'POST', path: '/feedback/:id/replies', handler: 'feedback.reply' },
  ],
};
