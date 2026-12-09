'use strict';

/**
 * Feedback & support tickets (01-super-admin-panel.md §5). Extends the existing Feedback
 * collection: legacy rating/comment submissions keep working and show as GENERAL / NEW.
 * Users see their own tickets and USER_VISIBLE replies only; INTERNAL notes are never
 * serialized to users. A support ticket never changes campaign/assignment state.
 */
const crypto = require('node:crypto');
const { createEvent } = require('./outbox');

const FEEDBACK = 'api::feedback.feedback';
const REPLY = 'api::feedback.feedback-reply';
const CAMPAIGN = 'api::campboard.campaign';
const CONTENT = 'api::content.content';
const AUDIT = 'api::platform.admin-audit';

const TYPES = ['BUG', 'FEATURE', 'GENERAL', 'SUPPORT', 'CAMPAIGN_ISSUE'];
const STATUSES = ['NEW', 'TRIAGED', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const PER_HOUR = 10;
const reopenDays = () => Number(process.env.FEEDBACK_REOPEN_DAYS) || 14;

class FeedbackError extends Error {
  constructor(status, code, message, fieldErrors = {}) { super(message); Object.assign(this, { status, code, fieldErrors }); }
}
const err = (status, code, message, fieldErrors) => { throw new FeedbackError(status, code, message, fieldErrors); };

const clean = (v, max) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);
/** Only a path: queries/hashes can carry tokens, so they are dropped. */
const cleanRoute = (r) => { const p = String(r ?? '').split(/[?#]/)[0].slice(0, 200); return /^\/[\w\-/.[\]]*$/.test(p) ? p : null; };
/** Only known reference ids survive; nothing else from the page is stored. */
function cleanContext(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  const out = {};
  for (const k of ['brandId', 'contentId', 'campaignId', 'assignmentId']) if (typeof ctx[k] === 'string' && /^[\w-]{1,64}$/.test(ctx[k])) out[k] = ctx[k];
  return Object.keys(out).length ? out : null;
}

const statusOf = (f) => f.status ?? 'NEW';
const typeOf = (f) => f.type ?? 'GENERAL';

function createFeedback(strapi) {
  const docs = (uid) => strapi.documents(uid);
  const outbox = () => require('./index').events(strapi);
  const emit = (type, f, actorUserId, extra = {}) => outbox().append(createEvent({
    type, aggregateType: 'feedback', aggregateId: f.documentId, actorUserId, correlationId: crypto.randomUUID(),
    data: { feedbackId: f.documentId, userId: String(f.owner?.id ?? f.ownerId ?? ''), ...extra },
  }));

  const userView = (f, replies = []) => ({
    id: f.documentId, type: typeOf(f), subject: f.subject ?? null, description: f.description ?? f.comment ?? '', rating: f.rating ?? null,
    status: statusOf(f), route: f.route ?? null, campaignId: f.campaign?.documentId ?? null, createdAt: f.createdAt, lastActivityAt: f.lastActivityAt ?? f.updatedAt,
    canReply: statusOf(f) !== 'CLOSED' && !(statusOf(f) === 'RESOLVED' && f.closedAt && Date.now() - new Date(f.closedAt).getTime() > reopenDays() * 86400_000),
    replies: replies.filter((r) => r.visibility === 'USER_VISIBLE').map((r) => ({ id: r.documentId, from: r.authorRole === 'STAFF' ? 'STAFF' : 'YOU', body: r.body, createdAt: r.createdAt })),
  });

  const staffView = (f, replies = []) => ({
    ...userView(f, []),
    comment: f.comment ?? null, priority: f.priority ?? 'NORMAL', assignedStaffId: f.assignedStaffId ?? null, tags: Array.isArray(f.tags) ? f.tags : [], version: f.version ?? 1,
    contextRef: f.contextRef ?? null, contentId: f.content?.documentId ?? null,
    user: f.owner ? { id: f.owner.id, username: f.owner.username?.includes('@') ? `${f.owner.username.slice(0, 2)}•••@${f.owner.username.split('@')[1]}` : f.owner.username, name: f.owner.name ?? null, avatarUrl: f.owner.avatarUrl ?? null } : null,
    replies: replies.map((r) => ({ id: r.documentId, from: r.authorRole, visibility: r.visibility, body: r.body, createdAt: r.createdAt, author: r.author ? { id: r.author.id, name: r.author.name || (r.author.username?.includes('@') ? r.author.username.split('@')[0] : r.author.username), avatarUrl: r.author.avatarUrl ?? null } : null })),
  });

  const repliesOf = (f) => docs(REPLY).findMany({ filters: { feedback: { documentId: f.documentId } }, sort: 'createdAt:asc', populate: { author: { fields: ['id', 'username', 'name', 'avatarUrl'] } }, limit: 500 });
  const POP = { owner: { fields: ['id', 'username', 'name', 'avatarUrl'] }, campaign: { fields: ['documentId', 'title'] }, content: { fields: ['documentId'] } };

  async function ownOrHidden(user, id) {
    const f = await docs(FEEDBACK).findOne({ documentId: id, populate: POP });
    if (!f || f.owner?.id !== user.id) err(404, 'NOT_FOUND', 'Not found'); // never reveal others' tickets
    return f;
  }

  return {
    /** POST /feedbacks — legacy {rating, comment, content} and the new ticket fields. */
    async submit(user, input = {}) {
      const since = new Date(Date.now() - 3600_000).toISOString();
      if ((await docs(FEEDBACK).count({ filters: { owner: { id: user.id }, createdAt: { $gt: since } } })) >= PER_HOUR) err(429, 'RATE_LIMITED', 'Too many requests. Try again later.');
      const legacy = input.type === undefined && input.rating !== undefined;
      const type = legacy ? 'GENERAL' : input.type;
      if (!TYPES.includes(type)) err(400, 'INVALID_INPUT', 'Choose a type', { type: 'invalid' });
      const rating = input.rating === undefined || input.rating === null ? null : Number(input.rating);
      if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) err(400, 'INVALID_INPUT', 'Rating is 1–5', { rating: 'invalid' });
      const description = clean(input.description ?? input.comment, 5000);
      const subject = clean(input.subject, 160) || null;
      if (!legacy && description.length < 5) err(400, 'INVALID_INPUT', 'Describe it in a few words', { description: 'too_short' });
      if (legacy && rating === null) err(400, 'INVALID_INPUT', 'Rating is required', { rating: 'required' });

      const data = { owner: user.id, type, subject, description: description || null, comment: legacy ? description || null : null, rating, route: cleanRoute(input.route), contextRef: cleanContext(input.contextRef), status: 'NEW', priority: 'NORMAL', version: 1, lastActivityAt: new Date().toISOString() };
      const contentId = input.content ?? input.contentId;
      if (contentId) {
        const c = await docs(CONTENT).findOne({ documentId: String(contentId), populate: { owner: { fields: ['id'] } } });
        if (!c || c.owner?.id !== user.id) err(404, 'NOT_FOUND', 'Content not found');
        data.content = c.id;
      }
      let campaign = null;
      if (type === 'CAMPAIGN_ISSUE') {
        const id = input.campaignId ?? input.contextRef?.campaignId;
        if (!id) err(400, 'INVALID_INPUT', 'Which campaign?', { campaignId: 'required' });
        campaign = await docs(CAMPAIGN).findOne({ documentId: String(id), fields: ['documentId', 'lifecycle'] });
        if (!campaign || campaign.lifecycle === 'DRAFT') err(404, 'NOT_FOUND', 'Campaign not found');
        data.campaign = campaign.id;
      }
      return strapi.db.transaction(async () => {
        const f = await docs(FEEDBACK).create({ data, populate: POP });
        await emit('feedback.submitted', f, user.id);
        if (campaign) await outbox().append(createEvent({ type: 'campaign.reported', aggregateType: 'campaign', aggregateId: campaign.documentId, actorUserId: user.id, data: { campaignId: campaign.documentId, reportId: f.documentId } }));
        return userView(f);
      });
    },

    async mine(user, { cursor } = {}) {
      const filters = { owner: { id: user.id }, ...(cursor ? { id: { $lt: Number(cursor) } } : {}) };
      const rows = await docs(FEEDBACK).findMany({ filters, sort: 'id:desc', limit: 21, populate: POP });
      const page = rows.slice(0, 20);
      return { items: page.map((f) => userView(f)), nextCursor: rows.length > 20 ? String(page[page.length - 1].id) : null };
    },

    async one(user, id) {
      const f = await ownOrHidden(user, id);
      return userView(f, await repliesOf(f));
    },

    async userReply(user, id, body) {
      const text = clean(body, 4000);
      if (text.length < 1) err(400, 'INVALID_INPUT', 'Write a reply', { body: 'required' });
      return strapi.db.transaction(async () => {
        const f = await ownOrHidden(user, id);
        const view = userView(f);
        if (!view.canReply) err(409, 'INVALID_TRANSITION', 'This request is closed. Send a new one.');
        await docs(REPLY).create({ data: { feedback: f.id, author: user.id, authorRole: 'USER', visibility: 'USER_VISIBLE', body: text } });
        const st = statusOf(f);
        const next = st === 'WAITING_USER' || st === 'RESOLVED' ? 'IN_PROGRESS' : st;
        const g = await docs(FEEDBACK).update({ documentId: f.documentId, data: { status: next, closedAt: null, lastActivityAt: new Date().toISOString(), version: Number(f.version ?? 1) + 1 }, populate: POP });
        await emit('feedback.updated', g, user.id, { status: next });
        return userView(g, await repliesOf(g));
      });
    },

    // ------------------------------------------------------------------ staff
    async list({ status, type, assigned, q, cursor } = {}, me) {
      const filters = {};
      if (status === 'open' || !status) filters.$or = [{ status: { $in: ['NEW', 'TRIAGED', 'IN_PROGRESS', 'WAITING_USER'] } }, { status: { $null: true } }];
      else if (STATUSES.includes(status)) filters.status = status === 'NEW' ? { $in: ['NEW'] } : status;
      if (TYPES.includes(type)) filters.type = type;
      if (assigned === 'me') filters.assignedStaffId = String(me);
      if (assigned === 'none') filters.assignedStaffId = { $null: true };
      if (q) filters.$and = [{ $or: [{ subject: { $containsi: String(q).slice(0, 80) } }, { description: { $containsi: String(q).slice(0, 80) } }] }];
      if (cursor) filters.id = { $lt: Number(cursor) };
      const rows = await docs(FEEDBACK).findMany({ filters, sort: 'id:desc', limit: 26, populate: POP });
      const page = rows.slice(0, 25);
      return { items: page.map((f) => ({ ...staffView(f), replies: undefined })), nextCursor: rows.length > 25 ? String(page[page.length - 1].id) : null };
    },

    async detail(id) {
      const f = await docs(FEEDBACK).findOne({ documentId: id, populate: POP });
      if (!f) err(404, 'NOT_FOUND', 'Not found');
      return staffView(f, await repliesOf(f));
    },

    async staffReply(who, id, { body, visibility = 'USER_VISIBLE', waitForUser = false } = {}, requestId) {
      const text = clean(body, 4000);
      if (!text) err(400, 'INVALID_INPUT', 'Write a reply', { body: 'required' });
      if (!['USER_VISIBLE', 'INTERNAL'].includes(visibility)) err(400, 'INVALID_INPUT', 'Invalid visibility');
      return strapi.db.transaction(async () => {
        const f = await docs(FEEDBACK).findOne({ documentId: id, populate: POP });
        if (!f) err(404, 'NOT_FOUND', 'Not found');
        await docs(REPLY).create({ data: { feedback: f.id, author: who.user.id, authorRole: 'STAFF', visibility, body: text } });
        let g = f;
        if (visibility === 'USER_VISIBLE') {
          const st = statusOf(f);
          const next = waitForUser ? 'WAITING_USER' : (st === 'NEW' || st === 'TRIAGED' ? 'IN_PROGRESS' : st);
          g = await docs(FEEDBACK).update({ documentId: f.documentId, data: { status: next, lastActivityAt: new Date().toISOString(), version: Number(f.version ?? 1) + 1 }, populate: POP });
          // Public replies notify; internal notes never do.
          await emit('feedback.replied', g, who.user.id);
        }
        await docs(AUDIT).create({ data: { actorUserId: String(who.user.id), staffRole: who.staff.roleKey, permission: 'platform.feedback.manage', action: visibility === 'INTERNAL' ? 'feedback.note' : 'feedback.reply', targetType: 'feedback', targetId: f.documentId, occurredAt: new Date().toISOString(), requestId: requestId ?? null } });
        return staffView(g, await repliesOf(g));
      });
    },

    async transition(who, id, input = {}, requestId) {
      return strapi.db.transaction(async () => {
        const f = await docs(FEEDBACK).findOne({ documentId: id, populate: POP });
        if (!f) err(404, 'NOT_FOUND', 'Not found');
        if (Number(input.expectedVersion) !== Number(f.version ?? 1)) err(409, 'STALE', 'This ticket changed. Reload it.');
        const data = {};
        if (input.status !== undefined) {
          if (!STATUSES.includes(input.status)) err(400, 'INVALID_INPUT', 'Invalid status');
          if (statusOf(f) === 'CLOSED' && input.status !== 'IN_PROGRESS') err(409, 'INVALID_TRANSITION', 'Reopen a closed ticket first');
          data.status = input.status;
          data.closedAt = input.status === 'RESOLVED' || input.status === 'CLOSED' ? new Date().toISOString() : null;
        }
        if (input.priority !== undefined) { if (!PRIORITIES.includes(input.priority)) err(400, 'INVALID_INPUT', 'Invalid priority'); data.priority = input.priority; }
        if (input.assignedStaffId !== undefined) data.assignedStaffId = input.assignedStaffId ? String(input.assignedStaffId) : null;
        if (input.tags !== undefined) data.tags = (Array.isArray(input.tags) ? input.tags : []).map((t) => clean(t, 30)).filter(Boolean).slice(0, 10);
        if (!Object.keys(data).length) err(400, 'INVALID_INPUT', 'Nothing to change');
        data.version = Number(f.version ?? 1) + 1;
        data.lastActivityAt = new Date().toISOString();
        const g = await docs(FEEDBACK).update({ documentId: f.documentId, data, populate: POP });
        await docs(AUDIT).create({ data: { actorUserId: String(who.user.id), staffRole: who.staff.roleKey, permission: 'platform.feedback.manage', action: 'feedback.transition', targetType: 'feedback', targetId: f.documentId, sanitizedDiff: { status: [statusOf(f), statusOf(g)], priority: [f.priority ?? 'NORMAL', g.priority], assignedStaffId: g.assignedStaffId ?? null }, occurredAt: new Date().toISOString(), requestId: requestId ?? null } });
        if (data.status && data.status !== statusOf(f)) await emit('feedback.updated', g, who.user.id, { status: data.status });
        return staffView(g, await repliesOf(g));
      });
    },

    async counts() {
      return {
        new: await docs(FEEDBACK).count({ filters: { $or: [{ status: 'NEW' }, { status: { $null: true } }] } }),
        open: await docs(FEEDBACK).count({ filters: { status: { $in: ['TRIAGED', 'IN_PROGRESS', 'WAITING_USER'] } } }),
      };
    },
  };
}

module.exports = { createFeedback, FeedbackError, cleanRoute, cleanContext, TYPES, STATUSES };
