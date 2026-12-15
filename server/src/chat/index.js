'use strict';

/**
 * Workroom chat module (04-realtime-chat.md). Installed from src/index.js bootstrap, after
 * notifications (it reuses that module's realtime gateway; it never opens its own socket).
 *   - database guards: unique room per assignment, unique (room, seq), idempotent sends,
 *     one cursor / mute per (room, user), one active report per (reporter, message)
 *   - registers the 'chat' module (capabilities, admin nav slot) and the `conversation:{id}`
 *     realtime room, authorized from current assignment/brand access on join and delivery
 *   - consumers: open the room when an offer is accepted; drop live subscriptions the moment
 *     a membership changes or an account is suspended
 *   - the CHAT_REPORT review-case type (reports → admin review queue → moderation)
 *   - the expired-attachment cleanup (bytes deleted after the staff policy's days)
 * Flag: chat_enabled (new rooms + sends). Off = existing history stays readable; no new writes.
 */
const platform = require('../platform');
const { flag } = require('../platform/capabilities');
const { registerCaseType } = require('../platform/reviews');
const gateway = require('../notifications/gateway');
const { createChat } = require('./service');

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[chat] ${sql.slice(0, 70)}…: ${e.message}`));
  await run('create unique index if not exists chat_conv_key_uq on chat_conversations (conversation_key)');
  await run('create unique index if not exists chat_conv_assignment_uq on chat_conversations (assignment_ref)');
  await run('create index if not exists chat_conv_creator_idx on chat_conversations (creator_user_id, last_activity_at desc)');
  await run('create index if not exists chat_conv_brand_idx on chat_conversations (brand_id, last_activity_at desc)');
  await run('create unique index if not exists chat_msg_seq_uq on chat_messages (conversation_id, seq)');
  await run('create unique index if not exists chat_msg_client_uq on chat_messages (conversation_id, sender_user_id, client_message_id) where client_message_id is not null');
  await run('create unique index if not exists chat_cursor_uq on chat_read_cursors (conversation_id, user_id)');
  await run('create index if not exists chat_cursor_user_idx on chat_read_cursors (user_id)');
  await run('create unique index if not exists chat_mute_uq on chat_mutes (conversation_id, user_id)');
  await run('create unique index if not exists chat_report_active_uq on chat_reports (active_key) where active_key is not null');
  await run('create index if not exists chat_report_state_idx on chat_reports (status, created_at)');
  await run('create index if not exists chat_report_msg_idx on chat_reports (message_id)');
  await run('create index if not exists chat_restrict_idx on chat_restrictions (user_id, conversation_id) where active');
  // Pre-hire rooms: one per campaign × creator, found again by those two.
  await run('create index if not exists chat_conv_campaign_creator_idx on chat_conversations (campaign_id, creator_user_id)');
  await run('create index if not exists chat_att_expiry_idx on chat_attachments (expires_at) where purged_at is null');
  await run('create index if not exists chat_att_msg_idx on chat_attachments (message_id)');
}

/** Opens the room when the work starts (canonical fact). Duplicates are no-ops. */
const conversations = {
  key: 'chat.conversations',
  types: ['campaign.assignment.created'],
  enabled: () => flag('chat_enabled'),
  async handle(event, { strapi }) { await createChat(strapi).ensureForAssignment(String(event.data.assignmentId)); },
};

/** Access changes take effect on live sockets now, not at the next 5-minute lease. */
const access = {
  key: 'chat.access',
  types: ['brand.membership.changed', 'user.account.suspended'],
  async handle(event) { if (event.data?.userId) await gateway.revalidateUser(event.data.userId); },
};

/** Review-case adapter: subject = the reported message. Users see a tombstone; the text stays as evidence. */
function caseAdapter() {
  return {
    subjectType: 'chat_message',
    actions: ['HIDE_MESSAGE', 'RESTRICT_SENDER', 'DISMISS', 'ESCALATE'],
    statusFor: { HIDE_MESSAGE: 'RESOLVED', RESTRICT_SENDER: 'RESOLVED', DISMISS: 'CLOSED' },
    load: (s, id) => createChat(s).reportedSubject(id),
    needsReview: (m, extra) => Boolean(m) && (m.openReports > 0 || (extra?.reportCount ?? 0) > 0),
    // The sender and every reporter are parties: none of them may decide this case.
    parties: (m) => [m?.senderUserId, ...(m?.reports ?? []).map((r) => r.reporterId)],
    meta: (m) => ({ subjectUserId: m.senderUserId, brandId: m.brandId, title: `Chat · ${m.campaignTitle ?? ''}`.trim() }),
    summary: (m) => {
      const reasons = {};
      for (const r of m.reports.filter((x) => x.status === 'OPEN')) reasons[r.reasonCode] = (reasons[r.reasonCode] ?? 0) + 1;
      return {
        kind: 'Reported chat message', campaign: m.campaignTitle, brand: m.brandName, creator: m.creatorName,
        senderSide: String(m.senderSide ?? '').toLowerCase(), hidden: m.hidden, senderRestricted: m.restricted, reasons,
        reports: m.reports.slice(0, 10).map((r) => ({ reasonCode: r.reasonCode, description: r.description, status: r.status, createdAt: r.createdAt })),
        assignmentId: m.assignmentId,
      };
    },
    // Restricted evidence (sensitive permission + reason, audited by the console): the message and a little context.
    evidence: async (m) => (await createChat(strapi).reportContext(m.id)) ?? {},
    async apply(s, m, action, d) {
      const ok = await createChat(s).moderate(m, action, { caseId: d.caseId, reasonCode: d.reasonCode });
      return ok ? { none: true } : null;
    },
    async pending(s, start) {
      const rows = await s.db.connection('chat_reports').where({ status: 'OPEN' }).distinct('message_id').orderBy('message_id', 'asc').offset(start).limit(100);
      return rows.map((r) => ({ documentId: String(r.message_id) }));
    },
  };
}

async function bootstrap(strapi) {
  await guards(strapi);
  platform.registerModule('chat');
  platform.registerConsumer(conversations);
  platform.registerConsumer(access);
  registerCaseType('CHAT_REPORT', caseAdapter(), {
    'chat.message.reported': (e) => ({ caseType: 'CHAT_REPORT', subjectId: e.data.messageId, report: true }),
  });
  // No `enabled` gate: with chat off, history stays readable (and live); the flag stops sends.
  gateway.registerRoom('conversation', { authorize: (user, id) => createChat(strapi).canRead(user, id) });

  // Rooms for assignments that started before chat was switched on. Bounded and idempotent.
  let busy = false;
  const tick = async () => {
    if (busy || !flag('chat_enabled')) return;
    busy = true;
    try { await createChat(strapi).backfill(200); } catch (e) { strapi.log.warn(`[chat] backfill: ${e.message}`); } finally { busy = false; }
  };
  const timer = setInterval(tick, 10 * 60_000);
  timer.unref?.();
  setTimeout(tick, 20_000).unref?.();

  // Expired attachments: delete the bytes (staff policy sets how many days files stay). Runs with chat on or off.
  let purging = false;
  const purge = async () => {
    if (purging) return;
    purging = true;
    try {
      const n = await createChat(strapi).purgeExpiredAttachments(200);
      if (n) strapi.log.info(`[chat] removed ${n} expired attachment(s)`);
    } catch (e) { strapi.log.warn(`[chat] attachment cleanup: ${e.message}`); } finally { purging = false; }
  };
  const purgeTimer = setInterval(purge, 15 * 60_000);
  purgeTimer.unref?.();
  setTimeout(purge, 60_000).unref?.();
  strapi.log.info(`[chat] ${flag('chat_enabled') ? 'on' : 'off (App settings → chatEnabled)'}`);
}

module.exports = { bootstrap, caseAdapter };
