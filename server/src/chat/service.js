'use strict';

/**
 * Workroom chat (04-realtime-chat.md). One conversation per accepted assignment.
 *
 * Access is re-derived from the source on EVERY call (never from a cached member list):
 *   - creator: the assignment's creator (snapshotted from the assignment when the room opens)
 *   - hiring:  an active member of the assignment's brand whose effective role has
 *              campaign.chat.read (send needs campaign.chat.send: viewers read only)
 *   Anyone else gets 404, so conversation ids can't be probed.
 *
 * Send is REST and authoritative: the conversation row is locked, permission re-checked, the
 * next sequence assigned and the message inserted together with the `chat.message.created`
 * fact (ids only). Realtime gets a content-free hint after commit; clients refetch.
 * Retrying with the same clientMessageId returns the original message (no ghost duplicates).
 */
const crypto = require('node:crypto');
const { roleCan } = require('../utils/permissions');
const { roleFor, rolesFor } = require('../utils/brand-access');
const { flag } = require('../platform/capabilities');
const policy = require('../private-files/policy');
const blob = require('../private-files/blob');

const T = { CONV: 'chat_conversations', MSG: 'chat_messages', CURSOR: 'chat_read_cursors', MUTE: 'chat_mutes', REPORT: 'chat_reports', RESTRICT: 'chat_restrictions', ATT: 'chat_attachments' };
const UID = {
  ASG: 'api::campboard.campaign-assignment',
  CAMPAIGN: 'api::campboard.campaign',
  APP: 'api::campboard.campaign-application',
  PROFILE: 'api::campboard.creator-profile',
  DISPUTE: 'api::campboard.campaign-dispute',
  USER: 'plugin::users-permissions.user',
};
const MAX_BODY = () => Math.max(100, Math.min(10_000, Number(process.env.CHAT_MAX_MESSAGE_CHARS) || 2000));
const PAGE_MAX = 100;
/** Follow-up window after the work closes; then the room is read-only (an open dispute keeps it open). */
const FOLLOW_UP_DAYS = 30;
const REPORT_REASONS = ['SPAM', 'HARASSMENT', 'SCAM', 'INAPPROPRIATE', 'PERSONAL_DATA', 'OTHER'];
/** Message types people write (they count as unread, can be reported). */
const USER_TYPES = ['TEXT', 'ATTACHMENT'];
/** An inquiry (pre-hire) room becomes read-only when its campaign has ended or was taken down. */
const ENDED = ['COMPLETED', 'CANCELLED'];

class ChatError extends Error {
  constructor(status, code, message, fieldErrors) { super(message); Object.assign(this, { status, code, fieldErrors }); }
}
const fail = (status, code, message, fieldErrors) => { throw new ChatError(status, code, message, fieldErrors); };
const notFound = () => fail(404, 'NOT_FOUND', 'Conversation not found');

// ------------------------------------------------------------------ text rules
// C0 controls except tab/newline, DEL, C1, bidi overrides/isolates (text spoofing), BOM.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F‪-‮⁦-⁩﻿]/;
function cleanBody(raw) {
  if (typeof raw !== 'string') fail(400, 'INVALID_INPUT', 'Write a message', { bodyText: 'required' });
  const text = raw.replace(/\r\n?/g, '\n').trim();
  if (!text) fail(400, 'INVALID_INPUT', 'Write a message', { bodyText: 'required' });
  if ([...text].length > MAX_BODY()) fail(400, 'MESSAGE_TOO_LONG', `Messages can be up to ${MAX_BODY()} characters`, { bodyText: 'too_long' });
  if (UNSAFE.test(text)) fail(400, 'INVALID_INPUT', 'The message contains characters that can’t be sent', { bodyText: 'invalid' });
  return text.replace(/\n{4,}/g, '\n\n\n');
}
const hashOf = (text) => crypto.createHash('sha256').update(text).digest('hex');
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const preview = (text) => (text ? text.replace(/\s+/g, ' ').slice(0, 140) : null);

// ------------------------------------------------------------------ rate limits (per process)
const hits = new Map();
function limited(key, max, windowMs = 60_000) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 50_000) hits.clear();
  return list.length > max;
}
const sendLimit = () => Math.max(1, Number(process.env.CHAT_SEND_PER_MINUTE) || 30);

const iso = (v) => (v ? new Date(v).toISOString() : null);
const num = (v) => Number(v ?? 0);
const mask = (v) => {
  const s = String(v ?? '');
  if (!s.includes('@')) return s || null;
  const [a] = s.split('@');
  return `${a.slice(0, 2)}${'•'.repeat(Math.max(1, a.length - 2))}`;
};

function createChat(strapi) {
  const knex = (trx) => trx ?? strapi.db.connection;
  const docs = (uid) => strapi.documents(uid);
  const now = () => new Date();
  const gateway = () => require('../notifications/gateway');

  // ---------------------------------------------------------------- access policy
  /**
   * { read, send, role, reason } for one user on one conversation row, from current state.
   * reason (when send is false): READ_ONLY, VIEWER, RESTRICTED, SUSPENDED, DISABLED.
   */
  async function accessFor(user, conv, trx) {
    const uid = num(user?.id);
    if (!uid || !conv) return { read: false, send: false, role: null };
    let role = null;
    let mayWrite = false;
    if (num(conv.creator_user_id) === uid) { role = 'creator'; mayWrite = true; }
    else {
      const r = await roleFor(strapi, conv.brand_id, uid);
      if (roleCan(r, 'campaign.chat.read')) { role = 'hiring'; mayWrite = roleCan(r, 'campaign.chat.send'); }
    }
    if (!role) return { read: false, send: false, role: null };
    const state = await stateOf(conv, trx);
    let reason = null;
    if (!flag('chat_enabled')) reason = 'DISABLED';
    else if (state !== 'OPEN') reason = 'READ_ONLY';
    else if (!mayWrite) reason = 'VIEWER';
    else {
      const u = await knex(trx)('up_users').where({ id: uid }).first('blocked');
      if (!u || u.blocked) reason = 'SUSPENDED';
      else if (await knex(trx)(T.RESTRICT).where({ user_id: uid, conversation_id: conv.id, active: true }).first('id')) reason = 'RESTRICTED';
    }
    return { read: true, send: !reason, role, state, reason };
  }

  /** OPEN until FOLLOW_UP_DAYS after the work closed; READ_ONLY after (unless a dispute is open). */
  async function stateOf(conv, trx) {
    if (conv.state === 'ARCHIVED') return 'ARCHIVED';
    if (!conv.assignment_ref) {
      const k = await knex(trx)('cb_campaigns').where({ document_id: conv.campaign_id }).first('lifecycle', 'moderation_hidden');
      return !k || ENDED.includes(k.lifecycle) || k.moderation_hidden ? 'READ_ONLY' : 'OPEN';
    }
    const a = conv.completed_at !== undefined ? conv : await knex(trx)('cb_campaign_assignments').where({ id: conv.assignment_ref }).first('completed_at', 'cancelled_at');
    const closed = a?.completed_at ?? a?.cancelled_at ?? null;
    if (!closed || Date.now() - new Date(closed).getTime() < FOLLOW_UP_DAYS * 86_400_000) return 'OPEN';
    const disputes = await docs(UID.DISPUTE).count({ filters: { assignment: { documentId: conv.assignment_id }, status: { $in: ['OPEN', 'UNDER_REVIEW'] } } });
    return disputes ? 'OPEN' : 'READ_ONLY';
  }

  const convRow = (id, trx) => (/^\d{1,12}$/.test(String(id)) ? knex(trx)(T.CONV).where({ id: Number(id) }).first() : null);

  /** The conversation if this user may read it; 404 otherwise (no existence leak). */
  async function guard(user, id, trx) {
    const conv = await convRow(id, trx);
    if (!conv) notFound();
    const acc = await accessFor(user, conv, trx);
    if (!acc.read) notFound();
    return { conv, acc };
  }
  /** For the realtime room authorizer: boolean, never throws. */
  async function canRead(user, id) {
    try {
      const conv = await convRow(id);
      return Boolean(conv && (await accessFor(user, conv)).read);
    } catch { return false; }
  }

  // ---------------------------------------------------------------- conversations
  /**
   * Opens the room for an assignment (idempotent: unique conversation_key + ON CONFLICT DO
   * NOTHING, so duplicate events and the lazy endpoint can race safely). Returns the row.
   */
  async function ensureForAssignment(assignmentDocId, trx) {
    const key = `ASSIGNMENT:${assignmentDocId}`;
    const found = await knex(trx)(T.CONV).where({ conversation_key: key }).first();
    if (found) return found;
    const a = await docs(UID.ASG).findOne({ documentId: assignmentDocId, fields: ['id', 'documentId', 'createdAt'], populate: { campaign: { fields: ['documentId'] }, brand: { fields: ['documentId'] }, profile: { fields: ['id'], populate: { user: { fields: ['id'] } } } } });
    if (!a?.brand?.documentId || !a.profile?.user?.id) return null;
    const at = now();
    // The creator and the team may already be talking (pre-hire inquiry): that room becomes the work room.
    if (a.campaign?.documentId) {
      const inquiry = await knex(trx)(T.CONV).where({ campaign_id: a.campaign.documentId, creator_user_id: a.profile.user.id, type: 'INQUIRY' }).first('id');
      if (inquiry) {
        try {
          await knex(trx)(T.CONV).where({ id: inquiry.id, type: 'INQUIRY' }).update({
            conversation_key: key, type: 'ASSIGNMENT', context_type: 'campaign_assignment', context_id: a.documentId, assignment_ref: a.id, assignment_id: a.documentId,
            state: 'OPEN', updated_at: at,
          });
        } catch (e) { if (e?.code !== '23505') throw e; }
        const adopted = await knex(trx)(T.CONV).where({ conversation_key: key }).first();
        if (adopted) return adopted;
      }
    }
    await knex(trx)(T.CONV).insert({
      document_id: crypto.randomBytes(12).toString('hex'), conversation_key: key, type: 'ASSIGNMENT', context_type: 'campaign_assignment', context_id: a.documentId,
      assignment_ref: a.id, assignment_id: a.documentId, campaign_id: a.campaign?.documentId ?? null, brand_id: a.brand.documentId, creator_user_id: a.profile.user.id,
      state: 'OPEN', next_sequence: 1, last_message_seq: 0, last_activity_at: at, version: 1, created_at: at, updated_at: at, published_at: at,
    }).onConflict('conversation_key').ignore();
    return knex(trx)(T.CONV).where({ conversation_key: key }).first();
  }

  /** Lazy ensure from the workroom: only someone who can already open the assignment's chat. */
  async function ensureFor(user, assignmentDocId) {
    if (!/^[\w-]{1,80}$/.test(String(assignmentDocId))) notFound();
    const existing = await knex()(T.CONV).where({ conversation_key: `ASSIGNMENT:${assignmentDocId}` }).first();
    const conv = existing ?? (await ensureForAssignment(String(assignmentDocId)));
    if (!conv) notFound();
    const acc = await accessFor(user, conv);
    if (!acc.read) notFound();
    return detailView(user, conv, acc);
  }

  /**
   * Pre-hire room for one campaign × creator (one only; it becomes the work room once they are hired).
   *  - creator: on a listed campaign, or one they applied to (not their own brand's)
   *  - team:    a member who may send chats, with one of the campaign's applicants (input.applicationId)
   * If the creator is already hired, the work room is returned instead.
   */
  async function ensureInquiry(user, campaignDocId, input = {}) {
    const uid = num(user.id);
    if (!/^[\w-]{1,80}$/.test(String(campaignDocId))) notFound();
    const c = await docs(UID.CAMPAIGN).findOne({ documentId: String(campaignDocId), fields: ['documentId', 'lifecycle', 'moderationHidden'], populate: { brand: { fields: ['documentId', 'campboardVerification', 'archivedAt'] } } });
    if (!c?.brand?.documentId) notFound();
    const role = await roleFor(strapi, c.brand.documentId, uid);
    let creatorUid;
    let assignmentId = null;
    if (input.applicationId) {
      if (!roleCan(role, 'campaign.chat.read')) notFound();
      if (!roleCan(role, 'campaign.chat.send')) fail(403, 'FORBIDDEN', 'Your role can read chats but not start them');
      const app = /^[\w-]{1,80}$/.test(String(input.applicationId))
        ? await docs(UID.APP).findOne({ documentId: String(input.applicationId), fields: ['documentId', 'assignmentId'], populate: { campaign: { fields: ['documentId'] }, profile: { fields: ['id'], populate: { user: { fields: ['id'] } } } } })
        : null;
      if (!app || app.campaign?.documentId !== c.documentId || !app.profile?.user?.id) notFound();
      creatorUid = num(app.profile.user.id);
      assignmentId = app.assignmentId ?? null;
    } else {
      if (role) fail(400, 'OWN_BRAND', 'This campaign belongs to your own brand');
      const prof = await docs(UID.PROFILE).findFirst({ filters: { user: { id: uid } }, fields: ['documentId'] });
      if (!prof) fail(409, 'VERIFICATION_REQUIRED', 'Create your creator profile first');
      const app = await docs(UID.APP).findFirst({ filters: { appKey: `${c.documentId}:${prof.documentId}` }, fields: ['documentId', 'assignmentId'] });
      const listed = ['RECRUITING', 'ACTIVE'].includes(c.lifecycle) && !c.moderationHidden && c.brand.campboardVerification === 'VERIFIED' && !c.brand.archivedAt;
      if (!listed && !app) notFound();
      creatorUid = uid;
      assignmentId = app?.assignmentId ?? null;
    }
    if (assignmentId) return ensureFor(user, assignmentId);
    let conv = await knex()(T.CONV).where({ campaign_id: c.documentId, creator_user_id: creatorUid }).orderBy('id', 'asc').first();
    if (!conv) {
      if (!flag('chat_enabled')) fail(409, 'CHAT_READ_ONLY', 'Messages are switched off right now');
      if (limited(`inq:${uid}`, 30, 3600_000)) fail(429, 'RATE_LIMITED', 'You’re starting chats too quickly. Wait a moment.');
      const at = now();
      await knex()(T.CONV).insert({
        document_id: crypto.randomBytes(12).toString('hex'), conversation_key: `CAMPAIGN:${c.documentId}:${creatorUid}`, type: 'INQUIRY', context_type: 'campaign', context_id: c.documentId,
        assignment_ref: null, assignment_id: null, campaign_id: c.documentId, brand_id: c.brand.documentId, creator_user_id: creatorUid,
        state: 'OPEN', next_sequence: 1, last_message_seq: 0, last_activity_at: at, version: 1, created_at: at, updated_at: at, published_at: at,
      }).onConflict('conversation_key').ignore();
      conv = await knex()(T.CONV).where({ conversation_key: `CAMPAIGN:${c.documentId}:${creatorUid}` }).first()
        ?? await knex()(T.CONV).where({ campaign_id: c.documentId, creator_user_id: creatorUid }).first();
    }
    if (!conv) notFound();
    const acc = await accessFor(user, conv);
    if (!acc.read) notFound();
    return detailView(user, conv, acc);
  }

  /** Brands where this user may read chats (effective role). */
  async function chatBrands(uid) {
    const roles = await rolesFor(strapi, uid);
    return [...roles.entries()].filter(([, r]) => roleCan(r.role, 'campaign.chat.read')).map(([b]) => b);
  }

  /** Base query: conversations this user can see, with their read position and the work's closing dates. */
  function visible(uid, brands, trx) {
    return knex(trx)(`${T.CONV} as c`)
      .leftJoin(`${T.CURSOR} as r`, function on() { this.on('r.conversation_id', 'c.id').andOn('r.user_id', knex().raw('?', [uid])); })
      .leftJoin('cb_campaign_assignments as a', 'a.id', 'c.assignment_ref')
      .leftJoin('cb_campaigns as k', 'k.document_id', 'c.campaign_id')
      .where((q) => { q.where('c.creator_user_id', uid); if (brands.length) q.orWhereIn('c.brand_id', brands); });
  }

  /** Messages from others after my cursor (bounded per conversation). */
  async function unreadIn(convId, uid, afterSeq, trx) {
    const r = await knex(trx)
      .from((q) => q.from(T.MSG).where({ conversation_id: convId }).andWhere('seq', '>', afterSeq).andWhere((w) => w.whereNot('sender_user_id', uid).orWhereNull('sender_user_id')).whereIn('type', USER_TYPES).select('id').limit(100).as('x'))
      .count('* as n').first();
    return num(r?.n);
  }

  async function list(user, q = {}) {
    const uid = num(user.id);
    const brands = await chatBrands(uid);
    const limit = Math.min(50, Math.max(1, Number(q.limit) || 20));
    const archived = q.archived === true || q.archived === 'true';
    let query = visible(uid, brands)
      .select('c.*', knex().raw('coalesce(r.last_read_seq, 0) as read_seq'), 'a.completed_at', 'a.cancelled_at')
      .orderBy([{ column: 'c.last_activity_at', order: 'desc' }, { column: 'c.id', order: 'desc' }])
      .limit(limit + 1);
    // Inquiries (no assignment) move to "ended" with their campaign.
    query = archived
      ? query.where((w) => w.whereNotNull('a.completed_at').orWhereNotNull('a.cancelled_at').orWhere('c.state', 'ARCHIVED').orWhere((x) => x.whereNull('c.assignment_ref').whereIn('k.lifecycle', ENDED)))
      : query.whereNull('a.completed_at').whereNull('a.cancelled_at').whereNot('c.state', 'ARCHIVED').where((x) => x.whereNotNull('c.assignment_ref').orWhereNull('k.lifecycle').orWhereNotIn('k.lifecycle', ENDED));
    if (q.unread === true || q.unread === 'true') query = query.whereRaw('c.last_message_seq > coalesce(r.last_read_seq, 0)');
    if (q.campaign) query = query.where('c.campaign_id', String(q.campaign));
    if (q.mode === 'creator') query = query.where('c.creator_user_id', uid);
    if (q.mode === 'hiring') query = brands.length ? query.whereIn('c.brand_id', brands).whereNot('c.creator_user_id', uid) : query.whereRaw('false');
    if (q.cursor) {
      const [at, id] = String(q.cursor).split('_');
      if (at && /^\d+$/.test(id ?? '') && !Number.isNaN(new Date(at).getTime())) {
        query = query.where((w) => w.where('c.last_activity_at', '<', new Date(at)).orWhere((x) => x.where('c.last_activity_at', '=', new Date(at)).andWhere('c.id', '<', Number(id))));
      }
    }
    const rows = await query;
    const page = rows.slice(0, limit);
    const items = await summaries(uid, page);
    const last = page[page.length - 1];
    return { items, nextCursor: rows.length > limit && last ? `${iso(last.last_activity_at)}_${last.id}` : null };
  }

  /** List rows → views (batched lookups: campaigns, brands, creators, last messages, mutes). */
  async function summaries(uid, rows) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const ctx = await contextFor(rows);
    const lastMsgs = await knex()(T.MSG).whereIn('conversation_id', ids).whereIn(['conversation_id', 'seq'], rows.filter((r) => r.last_message_seq > 0).map((r) => [r.id, r.last_message_seq])).select('conversation_id', 'sender_user_id', 'body_text', 'moderation_state', 'type', 'created_at');
    const byConv = new Map(lastMsgs.map((m) => [m.conversation_id, m]));
    const mutes = new Set((await knex()(T.MUTE).whereIn('conversation_id', ids).where({ user_id: uid }).where((w) => w.whereNull('muted_until').orWhere('muted_until', '>', now())).select('conversation_id')).map((m) => m.conversation_id));
    const out = [];
    for (const r of rows) {
      const m = byConv.get(r.id);
      const unread = r.last_message_seq > num(r.read_seq) ? await unreadIn(r.id, uid, num(r.read_seq)) : 0;
      out.push({
        ...headerOf(r, ctx, uid),
        unread, muted: mutes.has(r.id),
        lastMessage: m ? { preview: m.moderation_state === 'HIDDEN' ? null : preview(m.body_text), attachment: m.type === 'ATTACHMENT', hidden: m.moderation_state === 'HIDDEN', mine: num(m.sender_user_id) === uid, at: iso(m.created_at) } : null,
      });
    }
    return out;
  }

  /**
   * Display context per conversation id: campaign title, brand card, creator card, and the
   * work's dates (work rooms) or the campaign state + application status (inquiries).
   */
  async function contextFor(rows) {
    const out = new Map();
    const work = rows.filter((r) => r.assignment_id);
    const asgIds = [...new Set(work.map((r) => r.assignment_id))];
    const asgs = asgIds.length ? await docs(UID.ASG).findMany({
      filters: { documentId: { $in: asgIds } }, limit: asgIds.length, fields: ['documentId', 'completedAt', 'cancelledAt'],
      populate: { campaign: { fields: ['documentId', 'title'] }, brand: { fields: ['documentId', 'name', 'color', 'logoUrl'] }, profile: { fields: ['displayName', 'avatarUrl'] } },
    }) : [];
    const byAsg = new Map(asgs.map((a) => [a.documentId, a]));
    for (const r of work) if (byAsg.has(r.assignment_id)) out.set(r.id, byAsg.get(r.assignment_id));
    const inq = rows.filter((r) => !r.assignment_id);
    if (inq.length) {
      const campIds = [...new Set(inq.map((r) => r.campaign_id))];
      const uids = [...new Set(inq.map((r) => num(r.creator_user_id)))];
      const [camps, profs] = await Promise.all([
        docs(UID.CAMPAIGN).findMany({ filters: { documentId: { $in: campIds } }, limit: campIds.length, fields: ['documentId', 'title', 'lifecycle'], populate: { brand: { fields: ['documentId', 'name', 'color', 'logoUrl'] } } }),
        docs(UID.PROFILE).findMany({ filters: { user: { id: { $in: uids } } }, limit: uids.length, fields: ['documentId', 'displayName', 'avatarUrl'], populate: { user: { fields: ['id'] } } }),
      ]);
      const campBy = new Map(camps.map((c) => [c.documentId, c]));
      const profBy = new Map(profs.filter((p) => p.user).map((p) => [num(p.user.id), p]));
      const keys = inq.map((r) => profBy.get(num(r.creator_user_id)) && `${r.campaign_id}:${profBy.get(num(r.creator_user_id)).documentId}`).filter(Boolean);
      const apps = keys.length ? await docs(UID.APP).findMany({ filters: { appKey: { $in: keys } }, fields: ['appKey', 'status'], limit: keys.length }) : [];
      const appBy = new Map(apps.map((a) => [a.appKey, a.status]));
      for (const r of inq) {
        const c = campBy.get(r.campaign_id);
        const p = profBy.get(num(r.creator_user_id));
        out.set(r.id, {
          inquiry: true, campaign: c ? { documentId: c.documentId, title: c.title } : null, brand: c?.brand ?? null, profile: p ?? null,
          lifecycle: c?.lifecycle ?? null, applicationStatus: p ? appBy.get(`${r.campaign_id}:${p.documentId}`) ?? null : null,
        });
      }
    }
    return out;
  }
  function headerOf(r, ctx, uid) {
    const a = ctx.get(r.id);
    const role = num(r.creator_user_id) === uid ? 'creator' : 'hiring';
    const work = a?.inquiry ? 'INQUIRY' : a?.cancelledAt ? 'CANCELLED' : a?.completedAt ? 'COMPLETED' : 'ACTIVE';
    const brand = { id: r.brand_id, name: a?.brand?.name ?? '—', color: a?.brand?.color ?? '#6C4CF5', logoUrl: a?.brand?.logoUrl ?? null };
    const creator = { name: a?.profile?.displayName ?? '—', avatarUrl: a?.profile?.avatarUrl ?? null };
    return {
      id: String(r.id), type: r.assignment_id ? 'ASSIGNMENT' : 'INQUIRY', assignmentId: r.assignment_id ?? null, campaignId: r.campaign_id, campaignTitle: a?.campaign?.title ?? '—',
      myRole: role, brand, creator, counterparty: role === 'creator' ? { side: 'hiring', name: brand.name, avatarUrl: brand.logoUrl } : { side: 'creator', name: creator.name, avatarUrl: creator.avatarUrl },
      workStatus: work, applicationStatus: a?.inquiry ? a.applicationStatus : null, lastActivityAt: iso(r.last_activity_at), lastMessageSeq: num(r.last_message_seq),
    };
  }

  async function detailView(user, conv, acc) {
    const uid = num(user.id);
    const ctx = await contextFor([conv]);
    const cursor = await knex()(T.CURSOR).where({ conversation_id: conv.id, user_id: uid }).first('last_read_seq');
    const mute = await knex()(T.MUTE).where({ conversation_id: conv.id, user_id: uid }).first('muted_until');
    const muted = Boolean(mute && (!mute.muted_until || new Date(mute.muted_until) > now()));
    const readSeq = num(cursor?.last_read_seq);
    return {
      ...headerOf(conv, ctx, uid),
      state: acc.state, canSend: acc.send, cannotSendReason: acc.reason ?? null,
      lastReadSeq: readSeq, unread: conv.last_message_seq > readSeq ? await unreadIn(conv.id, uid, readSeq) : 0,
      muted, mutedUntil: muted ? iso(mute.muted_until) : null, maxLength: MAX_BODY(),
      // Work room → the workroom; inquiry → the listing (creator) or the campaign's applicants (team).
      assignmentLink: conv.assignment_id ? `/app/assignments/${conv.assignment_id}` : uid === num(conv.creator_user_id) ? `/app/campboard/${conv.campaign_id}` : `/app/campaigns/${conv.campaign_id}?tab=applicants`,
      attachments: await attachmentPolicy(),
    };
  }

  async function detail(user, id) {
    const { conv, acc } = await guard(user, id);
    return detailView(user, conv, acc);
  }

  // ---------------------------------------------------------------- messages
  const peopleCache = () => new Map();
  async function people(ids, cache = peopleCache()) {
    const want = [...new Set(ids.filter(Boolean).map(Number))].filter((id) => !cache.has(id));
    if (want.length) {
      const rows = await knex()('up_users').whereIn('id', want).select('id', 'name', 'username', 'avatar_url');
      for (const u of rows) cache.set(u.id, { name: u.name || mask(u.username) || null, avatarUrl: u.avatar_url ?? null });
    }
    return cache;
  }
  function messageView(m, uid, ppl, conv, ctx, atts) {
    const mine = num(m.sender_user_id) === uid;
    const hidden = m.moderation_state === 'HIDDEN';
    const side = String(m.sender_side ?? 'SYSTEM').toLowerCase();
    const a = ctx?.get(conv.id);
    const att = m.type === 'ATTACHMENT' && !hidden ? atts?.get(num(m.attachment_id)) : null;
    // Creators appear under their public creator name; hiring members under their own name (+ brand).
    const sender = side === 'creator'
      ? { name: a?.profile?.displayName ?? ppl.get(num(m.sender_user_id))?.name ?? null, avatarUrl: a?.profile?.avatarUrl ?? ppl.get(num(m.sender_user_id))?.avatarUrl ?? null, side }
      : { name: ppl.get(num(m.sender_user_id))?.name ?? null, avatarUrl: ppl.get(num(m.sender_user_id))?.avatarUrl ?? null, side, brand: a?.brand?.name ?? null };
    return {
      id: String(m.id), seq: num(m.seq), type: m.type, mine, sender,
      bodyText: hidden ? null : m.body_text, hidden, attachment: att ? attachmentView(att) : null,
      clientMessageId: mine ? m.client_message_id ?? null : null, createdAt: iso(m.created_at),
    };
  }

  async function messages(user, id, q = {}) {
    const uid = num(user.id);
    const { conv } = await guard(user, id);
    const limit = Math.min(PAGE_MAX, Math.max(1, Number(q.limit) || 50));
    let query = knex()(T.MSG).where({ conversation_id: conv.id });
    const after = q.afterSeq !== undefined && q.afterSeq !== '' ? Number(q.afterSeq) : null;
    const before = q.beforeSeq !== undefined && q.beforeSeq !== '' ? Number(q.beforeSeq) : null;
    if ((after !== null && !Number.isInteger(after)) || (before !== null && !Number.isInteger(before))) fail(400, 'INVALID_INPUT', 'Bad cursor');
    let rows;
    if (after !== null) {
      // Catch-up: oldest first from the last seen sequence.
      rows = await query.andWhere('seq', '>', after).orderBy('seq', 'asc').limit(limit + 1);
    } else {
      if (before !== null) query = query.andWhere('seq', '<', before);
      rows = (await query.orderBy('seq', 'desc').limit(limit + 1)).reverse();
    }
    const more = rows.length > limit;
    if (more) { if (after !== null) rows = rows.slice(0, limit); else rows = rows.slice(1); }
    const ppl = await people(rows.map((m) => m.sender_user_id));
    const ctx = await contextFor([conv]);
    const atts = await attachmentsOf(rows);
    return {
      items: rows.map((m) => messageView(m, uid, ppl, conv, ctx, atts)),
      hasMore: more, lastMessageSeq: num(conv.last_message_seq),
    };
  }

  async function send(user, id, input = {}, meta = {}) {
    const uid = num(user.id);
    const clientMessageId = String(input.clientMessageId ?? '');
    if (!CLIENT_ID.test(clientMessageId)) fail(400, 'INVALID_INPUT', 'Missing message key', { clientMessageId: 'invalid' });
    const text = cleanBody(input.bodyText);
    const hash = hashOf(text);
    if (limited(`u:${uid}`, sendLimit()) || limited(`c:${id}`, sendLimit() * 2) || (meta.ip && limited(`ip:${meta.ip}`, sendLimit() * 4))) {
      fail(429, 'RATE_LIMITED', 'You’re sending messages too quickly. Wait a moment.');
    }
    return strapi.db.transaction(async ({ trx, onCommit }) => {
      // Lock the room: sequences are assigned one at a time, and permission is re-checked under the lock.
      const conv = /^\d{1,12}$/.test(String(id)) ? await knex(trx)(T.CONV).where({ id: Number(id) }).forUpdate().first() : null;
      if (!conv) notFound();
      const acc = await accessFor(user, conv, trx);
      if (!acc.read) notFound();
      const prior = await knex(trx)(T.MSG).where({ conversation_id: conv.id, sender_user_id: uid, client_message_id: clientMessageId }).first();
      if (prior) {
        if (prior.body_hash !== hash) fail(409, 'IDEMPOTENCY_CONFLICT', 'This message key was already used for a different message');
        const ppl = await people([uid]);
        return { message: messageView(prior, uid, ppl, conv, await contextFor([conv]), await attachmentsOf([prior])), duplicate: true };
      }
      if (!acc.send) {
        if (acc.reason === 'READ_ONLY' || acc.reason === 'DISABLED') fail(409, 'CHAT_READ_ONLY', 'This conversation is read-only');
        if (acc.reason === 'RESTRICTED') fail(403, 'CHAT_RESTRICTED', 'You can’t send messages in this conversation. Contact support if you need help.');
        if (acc.reason === 'SUSPENDED') fail(403, 'ACCOUNT_SUSPENDED', 'Your account can’t send messages right now');
        fail(403, 'FORBIDDEN', 'Your role can read this conversation but not send messages');
      }
      const at = now();
      const seq = num(conv.last_message_seq) + 1;
      await knex(trx)(T.CONV).where({ id: conv.id }).update({ last_message_seq: seq, next_sequence: seq + 1, last_activity_at: at, updated_at: at, version: num(conv.version) + 1 });
      const [row] = await knex(trx)(T.MSG).insert({
        document_id: crypto.randomBytes(12).toString('hex'), conversation_id: conv.id, seq, sender_user_id: uid, sender_side: acc.role === 'creator' ? 'CREATOR' : 'HIRING',
        type: 'TEXT', client_message_id: clientMessageId, body_hash: hash, body_text: text, moderation_state: 'VISIBLE',
        created_at: at, updated_at: at, published_at: at,
      }).returning('*');
      // Sending means the thread is in front of me: my cursor moves to my message only when
      // nothing from others is in between (those stay unread until actually seen).
      await knex(trx)(T.CURSOR).insert({ conversation_id: conv.id, user_id: uid, last_read_seq: seq, created_at: at, updated_at: at, published_at: at, document_id: crypto.randomBytes(12).toString('hex') })
        .onConflict(['conversation_id', 'user_id'])
        .merge({ last_read_seq: knex().raw('case when chat_read_cursors.last_read_seq >= ? then ? else chat_read_cursors.last_read_seq end', [seq - 1, seq]), updated_at: at });
      await require('../platform/facts').fact(strapi, {
        type: 'chat.message.created', aggregateType: 'chat_conversation', aggregateId: String(conv.id), aggregateVersion: num(conv.version) + 1,
        actorUserId: uid, brandId: conv.brand_id, data: { conversationId: String(conv.id), messageId: String(row.id), senderId: String(uid), seq },
      });
      onCommit(() => { hint(conv, { type: 'chat.message.changed', conversationId: String(conv.id), messageId: String(row.id), seq }).catch(() => {}); });
      const ppl = await people([uid]);
      return { message: messageView(row, uid, ppl, conv, await contextFor([conv])), duplicate: false };
    });
  }

  // ---------------------------------------------------------------- attachments
  /** What the composer needs: on/off (storage configured), size limit and how long files stay. */
  async function attachmentPolicy() {
    const pol = await policy.get(strapi);
    let ready = false;
    try { ready = require('../services/media/config').mediaConfig().ready; } catch { ready = false; }
    return { enabled: ready, maxMb: pol.maxFileMb, days: pol.chatAttachmentDays, types: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'] };
  }
  const expiredAtt = (a) => Boolean(a.purged_at) || new Date(a.expires_at).getTime() <= Date.now();
  function attachmentView(a) {
    const expired = expiredAtt(a);
    return {
      id: String(a.id), kind: a.kind, filename: a.filename, mime: a.mime, bytes: num(a.bytes), width: a.width ?? null, height: a.height ?? null,
      preview: !expired && Boolean(a.thumb_key), expiresAt: iso(a.expires_at), expired,
    };
  }
  async function attachmentsOf(rows, trx) {
    const ids = [...new Set(rows.filter((m) => m.type === 'ATTACHMENT' && m.attachment_id).map((m) => num(m.attachment_id)))];
    if (!ids.length) return new Map();
    return new Map((await knex(trx)(T.ATT).whereIn('id', ids)).map((a) => [num(a.id), a]));
  }
  function sendDenied(acc) {
    if (acc.reason === 'READ_ONLY' || acc.reason === 'DISABLED') fail(409, 'CHAT_READ_ONLY', 'This conversation is read-only');
    if (acc.reason === 'RESTRICTED') fail(403, 'CHAT_RESTRICTED', 'You can’t send messages in this conversation. Contact support if you need help.');
    if (acc.reason === 'SUSPENDED') fail(403, 'ACCOUNT_SUSPENDED', 'Your account can’t send messages right now');
    fail(403, 'FORBIDDEN', 'Your role can read this conversation but not send messages');
  }

  /**
   * A file or image (optional caption). The bytes are checked and stored first (outside the
   * transaction: no lock held across storage); then the message + attachment row are written
   * like a text send. If that fails the stored bytes are deleted again.
   */
  async function sendAttachment(user, id, file, input = {}, meta = {}) {
    const uid = num(user.id);
    const clientMessageId = String(input.clientMessageId ?? '');
    if (!CLIENT_ID.test(clientMessageId)) fail(400, 'INVALID_INPUT', 'Missing message key', { clientMessageId: 'invalid' });
    const caption = typeof input.bodyText === 'string' && input.bodyText.trim() ? cleanBody(input.bodyText) : null;
    if (limited(`u:${uid}`, sendLimit()) || limited(`att:${uid}`, 20, 10 * 60_000) || (meta.ip && limited(`ip:${meta.ip}`, sendLimit() * 4))) {
      fail(429, 'RATE_LIMITED', 'You’re sending files too quickly. Wait a moment.');
    }
    const { conv, acc } = await guard(user, id);
    const already = await knex()(T.MSG).where({ conversation_id: conv.id, sender_user_id: uid, client_message_id: clientMessageId }).first();
    if (already) return { message: messageView(already, uid, await people([uid]), conv, await contextFor([conv]), await attachmentsOf([already])), duplicate: true };
    if (!acc.send) sendDenied(acc);
    const pol = await policy.get(strapi);
    let f;
    try { f = await blob.prepare(file, { maxBytes: pol.maxFileMb * 1_000_000 }); } catch (e) {
      if (e instanceof blob.FileError) fail(e.status, e.code, e.message, e.fieldErrors);
      throw e;
    }
    const stored = [];
    const keep = async (body, type) => { try { const w = await blob.put(strapi, `chat/${conv.id}`, body, type); stored.push(w); return w; } catch (e) { if (e instanceof blob.FileError) fail(e.status, e.code, e.message); throw e; } };
    try {
      const main = await keep(f.buffer, f.mime);
      const thumb = f.image?.thumb ? await keep(f.image.thumb, 'image/webp') : null;
      return await strapi.db.transaction(async ({ trx, onCommit }) => {
        const locked = await knex(trx)(T.CONV).where({ id: conv.id }).forUpdate().first();
        const acc2 = await accessFor(user, locked, trx);
        if (!acc2.read) notFound();
        const prior = await knex(trx)(T.MSG).where({ conversation_id: conv.id, sender_user_id: uid, client_message_id: clientMessageId }).first();
        if (prior) throw Object.assign(new Error('duplicate'), { duplicateOf: prior });
        if (!acc2.send) sendDenied(acc2);
        const at = now();
        const seq = num(locked.last_message_seq) + 1;
        await knex(trx)(T.CONV).where({ id: conv.id }).update({ last_message_seq: seq, next_sequence: seq + 1, last_activity_at: at, updated_at: at, version: num(locked.version) + 1 });
        const [att] = await knex(trx)(T.ATT).insert({
          document_id: crypto.randomBytes(12).toString('hex'), conversation_id: conv.id, uploader_user_id: uid, kind: f.image ? 'IMAGE' : 'FILE',
          filename: f.filename, mime: f.mime, bytes: f.buffer.length, width: f.image?.width ?? null, height: f.image?.height ?? null, content_hash: f.sha256,
          storage_provider: main.provider, storage_bucket: main.bucket, storage_key: main.key, thumb_key: thumb?.key ?? null,
          expires_at: new Date(at.getTime() + pol.chatAttachmentDays * 86_400_000), created_at: at, updated_at: at, published_at: at,
        }).returning('*');
        const [row] = await knex(trx)(T.MSG).insert({
          document_id: crypto.randomBytes(12).toString('hex'), conversation_id: conv.id, seq, sender_user_id: uid, sender_side: acc2.role === 'creator' ? 'CREATOR' : 'HIRING',
          type: 'ATTACHMENT', attachment_id: att.id, client_message_id: clientMessageId, body_hash: f.sha256, body_text: caption, moderation_state: 'VISIBLE',
          created_at: at, updated_at: at, published_at: at,
        }).returning('*');
        await knex(trx)(T.ATT).where({ id: att.id }).update({ message_id: row.id });
        await knex(trx)(T.CURSOR).insert({ conversation_id: conv.id, user_id: uid, last_read_seq: seq, created_at: at, updated_at: at, published_at: at, document_id: crypto.randomBytes(12).toString('hex') })
          .onConflict(['conversation_id', 'user_id'])
          .merge({ last_read_seq: knex().raw('case when chat_read_cursors.last_read_seq >= ? then ? else chat_read_cursors.last_read_seq end', [seq - 1, seq]), updated_at: at });
        await require('../platform/facts').fact(strapi, {
          type: 'chat.message.created', aggregateType: 'chat_conversation', aggregateId: String(conv.id), aggregateVersion: num(locked.version) + 1,
          actorUserId: uid, brandId: conv.brand_id, data: { conversationId: String(conv.id), messageId: String(row.id), senderId: String(uid), seq },
        });
        onCommit(() => { hint(conv, { type: 'chat.message.changed', conversationId: String(conv.id), messageId: String(row.id), seq }).catch(() => {}); });
        return { message: messageView(row, uid, await people([uid]), conv, await contextFor([conv]), new Map([[num(att.id), { ...att, message_id: row.id }]])), duplicate: false };
      });
    } catch (e) {
      for (const w of stored) await blob.remove(strapi, w);
      if (e?.duplicateOf) return { message: messageView(e.duplicateOf, uid, await people([uid]), conv, await contextFor([conv]), await attachmentsOf([e.duplicateOf])), duplicate: true };
      throw e;
    }
  }

  /** The bytes of an attachment for someone who can read its room. 410 once it expired. */
  async function attachmentFile(user, attachmentId, { thumb = false } = {}) {
    if (!/^\d{1,12}$/.test(String(attachmentId))) notFound();
    const a = await knex()(T.ATT).where({ id: Number(attachmentId) }).first();
    if (!a?.message_id) fail(404, 'NOT_FOUND', 'File not found');
    await guard(user, a.conversation_id);
    const m = await knex()(T.MSG).where({ id: a.message_id }).first('moderation_state');
    if (!m || m.moderation_state === 'HIDDEN') fail(404, 'NOT_FOUND', 'File not found');
    if (expiredAtt(a)) fail(410, 'FILE_EXPIRED', 'This file is no longer available');
    const small = thumb && a.thumb_key;
    const buffer = await (async () => {
      try { return await blob.read(strapi, { provider: a.storage_provider, bucket: a.storage_bucket, key: small ? a.thumb_key : a.storage_key }); } catch (e) {
        if (e instanceof blob.FileError) fail(e.status, e.code, e.message);
        throw e;
      }
    })();
    if (!buffer) fail(410, 'FILE_EXPIRED', 'This file is no longer available');
    return { buffer, mime: small ? 'image/webp' : a.mime, filename: a.filename, inline: a.kind === 'IMAGE' };
  }

  /** Deletes the bytes of expired attachments (rows stay: the message shows "expired"). Bounded per call. */
  async function purgeExpiredAttachments(limit = 200) {
    const rows = await knex()(T.ATT).whereNull('purged_at').where('expires_at', '<=', now()).orderBy('expires_at', 'asc').limit(limit);
    let n = 0;
    for (const a of rows) {
      const ok = await blob.remove(strapi, { provider: a.storage_provider, bucket: a.storage_bucket, key: a.storage_key });
      const okThumb = await blob.remove(strapi, { provider: a.storage_provider, bucket: a.storage_bucket, key: a.thumb_key });
      if (ok && okThumb) { await knex()(T.ATT).where({ id: a.id }).update({ purged_at: now(), updated_at: now() }); n += 1; }
    }
    return n;
  }

  /** Who can read this room right now (for hints and alerts). Small: creator + brand team. */
  async function participants(conv) {
    const ids = new Set([num(conv.creator_user_id)]);
    const members = await strapi.documents('api::brand-membership.brand-membership').findMany({ filters: { brand: { documentId: conv.brand_id }, status: 'active' }, fields: ['role'], populate: { user: { fields: ['id'] } }, limit: 500 });
    for (const m of members) {
      if (!m.user?.id) continue;
      const r = await roleFor(strapi, conv.brand_id, m.user.id);
      if (roleCan(r, 'campaign.chat.read')) ids.add(num(m.user.id));
    }
    return [...ids];
  }

  /** After commit: room hint (re-authorized per socket) + "unread changed" to each participant. Never content. */
  async function hint(conv, roomHint) {
    if (!flag('realtime_enabled')) return;
    const gw = gateway();
    await gw.publishRoomChecked(`conversation:${conv.id}`, roomHint);
    for (const u of await participants(conv)) gw.publish(u, { type: 'chat.unread.changed' });
  }

  async function markRead(user, id, input = {}) {
    const uid = num(user.id);
    const { conv } = await guard(user, id);
    const through = Math.min(num(conv.last_message_seq), Math.max(0, Math.floor(Number(input.throughSeq))));
    if (!Number.isFinite(through)) fail(400, 'INVALID_INPUT', 'throughSeq is required');
    const at = now();
    await knex()(T.CURSOR).insert({ conversation_id: conv.id, user_id: uid, last_read_seq: through, created_at: at, updated_at: at, published_at: at, document_id: crypto.randomBytes(12).toString('hex') })
      .onConflict(['conversation_id', 'user_id'])
      .merge({ last_read_seq: knex().raw('greatest(chat_read_cursors.last_read_seq, excluded.last_read_seq)'), updated_at: at });
    const cur = await knex()(T.CURSOR).where({ conversation_id: conv.id, user_id: uid }).first('last_read_seq');
    // Seen in the thread → the grouped message alert for this room is read too.
    try {
      if (through >= num(conv.last_message_seq)) await require('../notifications/service').createNotifications(strapi).readAll(user, { groupKey: `chat:${conv.id}` });
    } catch { /* notifications module off: chat still works */ }
    if (flag('realtime_enabled')) gateway().publish(uid, { type: 'chat.unread.changed' });
    return { lastReadSeq: num(cur?.last_read_seq), unread: await unreadIn(conv.id, uid, num(cur?.last_read_seq)) };
  }

  async function unreadCount(user) {
    const uid = num(user.id);
    const brands = await chatBrands(uid);
    const rows = await visible(uid, brands)
      .whereRaw('c.last_message_seq > coalesce(r.last_read_seq, 0)')
      .whereNot('c.state', 'ARCHIVED')
      .select('c.id', knex().raw('coalesce(r.last_read_seq, 0) as read_seq'))
      .orderBy('c.last_activity_at', 'desc')
      .limit(200);
    let total = 0;
    let conversations = 0;
    for (const r of rows) {
      const n = await unreadIn(r.id, uid, num(r.read_seq));
      if (n) { total += n; conversations += 1; }
      if (total >= 999) break;
    }
    return { count: Math.min(total, 999), conversations, capped: total >= 999 };
  }

  async function mute(user, id, input = {}) {
    const uid = num(user.id);
    const { conv } = await guard(user, id);
    const at = now();
    if (input.muted === false) {
      await knex()(T.MUTE).where({ conversation_id: conv.id, user_id: uid }).del();
      return { muted: false, mutedUntil: null };
    }
    let until = null;
    if (input.until) {
      const d = new Date(String(input.until));
      if (Number.isNaN(d.getTime()) || d <= at || d.getTime() - at.getTime() > 366 * 86_400_000) fail(400, 'INVALID_INPUT', 'Pick a time within a year', { until: 'invalid' });
      until = d;
    }
    await knex()(T.MUTE).insert({ conversation_id: conv.id, user_id: uid, muted_until: until, created_at: at, updated_at: at, published_at: at, document_id: crypto.randomBytes(12).toString('hex') })
      .onConflict(['conversation_id', 'user_id']).merge({ muted_until: until, updated_at: at });
    return { muted: true, mutedUntil: iso(until) };
  }

  async function report(user, id, messageId, input = {}) {
    const uid = num(user.id);
    if (limited(`rep:${uid}`, 10, 3600_000)) fail(429, 'RATE_LIMITED', 'Too many reports. Contact support if this is urgent.');
    const reasonCode = String(input.reasonCode ?? '');
    if (!REPORT_REASONS.includes(reasonCode)) fail(400, 'INVALID_INPUT', 'Choose a reason', { reasonCode: 'required' });
    const description = input.description ? cleanReportText(input.description) : null;
    return strapi.db.transaction(async ({ trx }) => {
      const { conv } = await guard(user, id, trx);
      const m = /^\d{1,12}$/.test(String(messageId)) ? await knex(trx)(T.MSG).where({ id: Number(messageId), conversation_id: conv.id }).first() : null;
      // Only a message this person can see, written by someone else.
      if (!m || !USER_TYPES.includes(m.type) || m.moderation_state === 'HIDDEN') fail(404, 'NOT_FOUND', 'Message not found');
      if (num(m.sender_user_id) === uid) fail(400, 'INVALID_INPUT', 'You can’t report your own message');
      const activeKey = `${uid}:${m.id}`;
      const open = await knex(trx)(T.REPORT).where({ active_key: activeKey }).first('id');
      if (open) return { reportId: String(open.id), status: 'OPEN', duplicate: true };
      const at = now();
      const [row] = await knex(trx)(T.REPORT).insert({
        document_id: crypto.randomBytes(12).toString('hex'), conversation_id: conv.id, message_id: m.id, reporter_id: uid, reason_code: reasonCode, description,
        status: 'OPEN', active_key: activeKey, created_at: at, updated_at: at, published_at: at,
      }).returning(['id']);
      await require('../platform/facts').fact(strapi, {
        type: 'chat.message.reported', aggregateType: 'chat_message', aggregateId: String(m.id), actorUserId: uid, brandId: conv.brand_id,
        data: { reportId: String(row.id), conversationId: String(conv.id), messageId: String(m.id), reasonCode },
      });
      return { reportId: String(row.id), status: 'OPEN', duplicate: false };
    });
  }
  function cleanReportText(v) {
    const s = String(v).replace(/\r\n?/g, '\n').trim();
    if (UNSAFE.test(s)) fail(400, 'INVALID_INPUT', 'Remove special characters', { description: 'invalid' });
    return s.slice(0, 500) || null;
  }

  // ---------------------------------------------------------------- moderation (staff, via review cases)
  /** Review-case subject for a reported message: no text here (text is in the audited context). */
  async function reportedSubject(messageId) {
    if (!/^\d{1,12}$/.test(String(messageId))) return null;
    const m = await knex()(T.MSG).where({ id: Number(messageId) }).first();
    if (!m) return null;
    const conv = await knex()(T.CONV).where({ id: m.conversation_id }).first();
    const reports = await knex()(T.REPORT).where({ message_id: m.id }).orderBy('id', 'desc').limit(50);
    const ctx = conv ? await contextFor([conv]) : new Map();
    const a = conv ? ctx.get(conv.id) : null;
    const restricted = conv ? Boolean(await knex()(T.RESTRICT).where({ user_id: m.sender_user_id, conversation_id: conv.id, active: true }).first('id')) : false;
    return {
      id: m.id, documentId: String(m.id), updatedAt: m.updated_at, conversationId: m.conversation_id, senderUserId: m.sender_user_id, senderSide: m.sender_side,
      hidden: m.moderation_state === 'HIDDEN', restricted, brandId: conv?.brand_id ?? null, assignmentId: conv?.assignment_id ?? null,
      campaignTitle: a?.campaign?.title ?? null, brandName: a?.brand?.name ?? null, creatorName: a?.profile?.displayName ?? null,
      reports: reports.map((r) => ({ id: r.id, reporterId: r.reporter_id, reasonCode: r.reason_code, description: r.description, status: r.status, createdAt: iso(r.created_at) })),
      openReports: reports.filter((r) => r.status === 'OPEN').length,
    };
  }

  /** The reported message plus a little surrounding context (3 before, 3 after). Staff only, audited by the caller. */
  async function reportContext(messageId) {
    const s = await reportedSubject(messageId);
    if (!s) return null;
    const rows = await knex()(T.MSG).where({ conversation_id: s.conversationId })
      .andWhere('seq', '>=', knex()(T.MSG).where({ id: s.id }).select(knex().raw('seq - 3')))
      .andWhere('seq', '<=', knex()(T.MSG).where({ id: s.id }).select(knex().raw('seq + 3')))
      .orderBy('seq', 'asc');
    return {
      messages: await (async () => {
        const atts = await attachmentsOf(rows);
        return rows.map((m) => {
          const att = m.type === 'ATTACHMENT' ? atts.get(num(m.attachment_id)) : null;
          return { id: String(m.id), seq: num(m.seq), side: String(m.sender_side ?? '').toLowerCase(), reported: m.id === s.id, hidden: m.moderation_state === 'HIDDEN', bodyText: m.body_text, attachment: att ? { filename: att.filename, mime: att.mime, bytes: num(att.bytes) } : null, createdAt: iso(m.created_at) };
        });
      })(),
      reports: s.reports.map(({ reporterId: _r, ...r }) => r),
    };
  }

  /** Applies a staff decision. Original text is kept (restricted evidence); users see a tombstone. */
  async function moderate(subject, action, { caseId, reasonCode }) {
    const at = now();
    const closeReports = (status) => knex()(T.REPORT).where({ message_id: subject.id, status: 'OPEN' }).update({ status, active_key: null, case_id: caseId ?? null, updated_at: at });
    if (action === 'HIDE_MESSAGE') {
      await knex()(T.MSG).where({ id: subject.id }).update({ moderation_state: 'HIDDEN', moderated_at: at, updated_at: at });
      await closeReports('ACTIONED');
    } else if (action === 'RESTRICT_SENDER') {
      if (subject.senderUserId) {
        const exists = await knex()(T.RESTRICT).where({ user_id: subject.senderUserId, conversation_id: subject.conversationId, active: true }).first('id');
        if (!exists) await knex()(T.RESTRICT).insert({ document_id: crypto.randomBytes(12).toString('hex'), user_id: subject.senderUserId, conversation_id: subject.conversationId, active: true, case_id: caseId ?? null, reason_code: reasonCode ?? null, created_at: at, updated_at: at, published_at: at });
      }
      await knex()(T.MSG).where({ id: subject.id }).update({ moderation_state: 'HIDDEN', moderated_at: at, updated_at: at });
      await closeReports('ACTIONED');
    } else if (action === 'DISMISS') {
      await closeReports('DISMISSED');
    } else return false;
    const conv = await knex()(T.CONV).where({ id: subject.conversationId }).first();
    if (conv) strapi.db.transaction(async ({ onCommit }) => onCommit(() => hint(conv, { type: 'chat.message.changed', conversationId: String(conv.id), messageId: String(subject.id) }).catch(() => {}))).catch(() => {});
    return true;
  }

  /** Recipients for the grouped message alert (notifications consumer): readers except the sender, not muted. */
  async function alertRecipients(conversationId, messageId) {
    const conv = await convRow(conversationId);
    if (!conv) return null;
    const m = await knex()(T.MSG).where({ id: Number(messageId), conversation_id: conv.id }).first();
    if (!m || m.moderation_state === 'HIDDEN') return null;
    const users = (await participants(conv)).filter((u) => u !== num(m.sender_user_id));
    if (!users.length) return { conv, message: m, recipients: [] };
    const mutes = new Set((await knex()(T.MUTE).where({ conversation_id: conv.id }).whereIn('user_id', users).where((w) => w.whereNull('muted_until').orWhere('muted_until', '>', now())).select('user_id')).map((r) => num(r.user_id)));
    const cursors = new Map((await knex()(T.CURSOR).where({ conversation_id: conv.id }).whereIn('user_id', users).select('user_id', 'last_read_seq')).map((r) => [num(r.user_id), num(r.last_read_seq)]));
    const ctx = await contextFor([conv]);
    const a = ctx.get(conv.id);
    return {
      conv, message: m, campaignTitle: a?.campaign?.title ?? null, brandName: a?.brand?.name ?? null, creatorName: a?.profile?.displayName ?? null,
      senderSide: String(m.sender_side ?? '').toLowerCase(),
      recipients: users.filter((u) => !mutes.has(u) && (cursors.get(u) ?? 0) < num(m.seq)).map((u) => ({ userId: u, lastReadSeq: cursors.get(u) ?? 0, role: u === num(conv.creator_user_id) ? 'creator' : 'hiring' })),
    };
  }

  /** Backfill: rooms for active assignments that predate the chat module. Bounded per call. */
  async function backfill(limit = 200) {
    const rows = await knex()('cb_campaign_assignments as a')
      .leftJoin(`${T.CONV} as c`, 'c.assignment_ref', 'a.id')
      .whereNull('c.id').whereNull('a.cancelled_at')
      .where((w) => w.whereNull('a.completed_at').orWhere('a.completed_at', '>', new Date(Date.now() - FOLLOW_UP_DAYS * 86_400_000)))
      .select('a.document_id').limit(limit);
    let n = 0;
    for (const r of rows) if (await ensureForAssignment(r.document_id)) n += 1;
    return n;
  }

  async function health() {
    const since = new Date(Date.now() - 24 * 3600_000);
    const count = async (q) => num((await q.count('* as n').first())?.n);
    return {
      enabled: flag('chat_enabled'),
      conversations: await count(knex()(T.CONV)),
      messages24h: await count(knex()(T.MSG).where('created_at', '>=', since)),
      openReports: await count(knex()(T.REPORT).where({ status: 'OPEN' })),
      hidden: await count(knex()(T.MSG).where({ moderation_state: 'HIDDEN' })),
      restrictions: await count(knex()(T.RESTRICT).where({ active: true })),
    };
  }

  return {
    accessFor, canRead, guard, ensureForAssignment, ensureFor, ensureInquiry, list,
    sendAttachment, attachmentFile, purgeExpiredAttachments, detail, messages, send, markRead, unreadCount, mute, report,
    reportedSubject, reportContext, moderate, alertRecipients, participants, backfill, health,
  };
}

module.exports = { createChat, ChatError, REPORT_REASONS, FOLLOW_UP_DAYS, cleanBody, T };
