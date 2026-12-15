'use strict';

/**
 * ข่าวสาร / What's New — the signed-in user's own announcement board (spec §6.1, §7).
 * Identity comes from the session; a notice the user may not see is simply "not found".
 */
const { createAnnouncements, AnnouncementError } = require('../../../announcements/service');
const { flag } = require('../../../platform/capabilities');

const svc = () => createAnnouncements(strapi);
const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};

async function run(ctx, fn) {
  if (!flag('announcements_enabled')) { ctx.status = 404; ctx.body = { data: null, error: { status: 404, code: 'NOT_FOUND', message: 'Not found' } }; return; }
  if (!ctx.state.user) return ctx.unauthorized();
  try {
    ctx.body = { data: await fn(ctx.state.user) };
  } catch (e) {
    if (!(e instanceof AnnouncementError)) throw e;
    ctx.status = e.status;
    ctx.body = { data: null, error: { status: e.status, code: e.code, message: e.message, fieldErrors: e.fieldErrors ?? {}, requestId: ctx.state.requestId ?? null } };
  }
}

module.exports = {
  status(ctx) { ctx.body = { data: { enabled: flag('announcements_enabled') } }; },
  list: (ctx) => run(ctx, (u) => svc().board(u, { filter: ctx.query?.filter === 'unread' ? 'unread' : 'all' })),
  unreadCount: (ctx) => run(ctx, (u) => svc().unreadCount(u)),
  show: (ctx) => run(ctx, (u) => svc().show(u, ctx.params.id)),
  read: (ctx) => run(ctx, (u) => svc().read(u, ctx.params.id)),
  readAll: (ctx) => run(ctx, (u) => svc().readAll(u)),
  dismiss: (ctx) => run(ctx, (u) => svc().dismiss(u, ctx.params.id)),
  acknowledge: (ctx) => run(ctx, (u) => svc().acknowledge(u, ctx.params.id, body(ctx))),
};
