'use strict';

/**
 * /api/chat/* — workroom conversations (04-realtime-chat.md §7). The user always comes from the
 * session; every handler re-checks access from the assignment and brand membership. There is
 * no endpoint to create a room with arbitrary people or to join by user id.
 */
const { flag } = require('../../../platform/capabilities');
const { createChat, ChatError } = require('../../../chat/service');
const blob = require('../../../private-files/blob');

const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const svc = () => createChat(strapi);

function fail(ctx, status, code, message, extra = {}) {
  ctx.status = status;
  ctx.body = { data: null, error: { status, code, message, fieldErrors: {}, requestId: ctx.state?.requestId ?? null, ...extra } };
}

// Reads are polled (open thread every few seconds): generous, but bounded.
const hits = new Map();
function limited(key, max, windowMs = 60_000) {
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
  if (limited(`${write ? 'w' : 'r'}:${user.id}`, write ? 90 : 240)) return fail(ctx, 429, 'RATE_LIMITED', 'Too many requests. Try again in a minute.');
  try {
    const data = await fn(ctx, user);
    if (Buffer.isBuffer(ctx.body)) return;
    if (!ctx.body?.error) ctx.body = { data };
  } catch (e) {
    if (e instanceof ChatError || e instanceof blob.FileError) return fail(ctx, e.status, e.code, e.message, e.fieldErrors ? { fieldErrors: e.fieldErrors } : {});
    throw e;
  }
};

module.exports = {
  /** Public: whether the app should show Messages. */
  async status(ctx) {
    ctx.body = { data: { enabled: flag('chat_enabled'), realtime: flag('realtime_enabled') } };
  },
  list: handle((ctx, user) => svc().list(user, { cursor: ctx.query.cursor, unread: ctx.query.unread, campaign: ctx.query.campaign || ctx.query.context, mode: ctx.query.mode, archived: ctx.query.archived, limit: ctx.query.limit })),
  unreadCount: handle((_ctx, user) => svc().unreadCount(user)),
  ensure: handle((ctx, user) => svc().ensureFor(user, ctx.params.id), { write: true }),
  /** Pre-hire room: the creator from a listing, or the team with one applicant ({ applicationId }). */
  ensureInquiry: handle((ctx, user) => svc().ensureInquiry(user, ctx.params.id, body(ctx)), { write: true }),
  detail: handle((ctx, user) => svc().detail(user, ctx.params.id)),
  messages: handle((ctx, user) => svc().messages(user, ctx.params.id, { beforeSeq: ctx.query.beforeSeq, afterSeq: ctx.query.afterSeq, limit: ctx.query.limit })),
  send: handle(async (ctx, user) => {
    const r = await svc().send(user, ctx.params.id, body(ctx), { ip: ctx.request.ip });
    if (!r.duplicate) ctx.status = 201;
    return r.message;
  }, { write: true }),
  /** multipart: file + clientMessageId (+ optional bodyText caption). */
  sendAttachment: handle(async (ctx, user) => {
    const f = ctx.request.files?.file;
    const r = await svc().sendAttachment(user, ctx.params.id, Array.isArray(f) ? f[0] : f, ctx.request.body ?? {}, { ip: ctx.request.ip });
    if (!r.duplicate) ctx.status = 201;
    return r.message;
  }, { write: true }),
  /** The bytes (?thumb=1 for an image preview). Streams through here so access is checked on every read. */
  attachmentFile: handle(async (ctx, user) => {
    const file = await svc().attachmentFile(user, ctx.params.id, { thumb: ctx.query.thumb === '1' });
    blob.send(ctx, { ...file, inline: file.inline && ctx.query.download !== '1' });
  }),
  read: handle((ctx, user) => svc().markRead(user, ctx.params.id, body(ctx)), { write: true }),
  mute: handle((ctx, user) => svc().mute(user, ctx.params.id, body(ctx)), { write: true }),
  report: handle((ctx, user) => svc().report(user, ctx.params.id, ctx.params.messageId, body(ctx)), { write: true }),
};
