'use strict';

/**
 * /api/notifications/* and /api/realtime/ticket. Owner-scoped: every call uses ctx.state.user.
 * With notifications switched off the inbox still READS (existing notices stay visible) but
 * nothing new is created; the app hides the bell based on /features.
 */
const { flag } = require('../../../platform/capabilities');
const { createNotifications, NotificationError } = require('../../../notifications/service');
const gateway = require('../../../notifications/gateway');

const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const svc = () => createNotifications(strapi);

function fail(ctx, status, code, message, extra = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, code, message, fieldErrors: {}, requestId: ctx.state?.requestId ?? null, ...extra } };
}

// Reads are cheap but polled: 120 per minute per user is far above the 45 s poll.
const hits = new Map();
function limited(key, max = 120, windowMs = 60_000) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 20_000) hits.clear();
  return list.length > max;
}

const handle = (fn, { write = false } = {}) => async (ctx) => {
  const user = ctx.state.user;
  if (!user) return fail(ctx, 401, 'UNAUTHORIZED', 'Sign in first');
  if (limited(`${write ? 'w' : 'r'}:${user.id}`, write ? 60 : 120)) return fail(ctx, 429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  try {
    const data = await fn(ctx, user);
    if (!ctx.body?.error) ctx.body = { data };
  } catch (e) {
    if (e instanceof NotificationError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors ? { fieldErrors: e.fieldErrors } : {});
    throw e;
  }
};

module.exports = {
  /** Public: whether the app should show the bell / connect the socket. */
  async status(ctx) {
    ctx.body = { data: { enabled: flag('notifications_enabled'), realtime: flag('realtime_enabled') } };
  },
  list: handle((ctx, user) => svc().list(user, {
    cursor: ctx.query.cursor, category: ctx.query.category || undefined, brandId: ctx.query.brandId || undefined, unread: ctx.query.unread, limit: ctx.query.limit,
  })),
  unreadCount: handle((ctx, user) => svc().unreadCount(user)),
  markRead: handle((ctx, user) => svc().markRead(user, ctx.params.id), { write: true }),
  readAll: handle((ctx, user) => svc().readAll(user, body(ctx)), { write: true }),
  preferences: handle((ctx, user) => svc().preferences(user)),
  updatePreferences: handle((ctx, user) => svc().updatePreferences(user, body(ctx)), { write: true }),
  /** Short-lived, single-use socket ticket. 404 when the gateway is off: the app polls instead. */
  ticket: handle((ctx, user) => {
    // Shared gateway: used by the inbox and by workroom chat; either one being on is enough.
    if (!flag('realtime_enabled') || !(flag('notifications_enabled') || flag('chat_enabled'))) {
      fail(ctx, 404, 'MODULE_UNAVAILABLE', 'Realtime is switched off');
      return undefined;
    }
    return { ticket: gateway.issueTicket(user.id), expiresIn: gateway.TICKET_SECONDS, path: '/realtime' };
  }, { write: true }),
};
