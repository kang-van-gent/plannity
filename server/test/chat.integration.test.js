'use strict';

/**
 * Workroom chat end to end against a LOCAL Strapi (04-realtime-chat.md §8). Needs the seeded
 * test accounts and an assignment between "Team Bakery" (team@ owner, solo@ editor) and studio@,
 * which test/campboard.integration.test.js creates. Start the server with:
 *   CHAT_ENABLED=true NOTIFICATIONS_ENABLED=true REALTIME_ENABLED=true PLATFORM_ADMIN_DEV_BYPASS=true PORT=1338 npx strapi develop
 * then: CHAT_IT_API=http://localhost:1338/api node --test test/chat.integration.test.js
 * It deletes chat data and the test accounts' notifications. Never point it at shared data.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const API = process.env.CHAT_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set CHAT_IT_API to run' : !local ? 'CHAT_IT_API must be localhost (this test deletes data)' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const PW = 'Plannity123!';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const cid = () => `it_${crypto.randomBytes(9).toString('hex')}`;

function dbEnv() {
  const file = path.join(__dirname, '..', '.env');
  const env = { ...process.env };
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && env[m[1]] === undefined) env[m[1]] = m[2]; }
  return env;
}

test('Workroom chat end to end', { skip, timeout: 300_000 }, async (t) => {
  const { Client } = require('pg');
  const e = dbEnv();
  const db = new Client({ host: e.DATABASE_HOST, port: Number(e.DATABASE_PORT || 5432), database: e.DATABASE_NAME, user: e.DATABASE_USERNAME, password: e.DATABASE_PASSWORD });
  await db.connect();
  const cleanup = [];
  t.after(async () => { for (const fn of cleanup) await fn().catch(() => {}); await db.end(); });
  const sql = async (q, p) => (await db.query(q, p)).rows;

  async function login(email) {
    let j;
    for (let attempt = 0; attempt < 12; attempt++) {
      const r = await fetch(`${API}/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: email, password: PW }) });
      j = await r.json();
      if (r.status !== 429) break;
      await sleep(10_000);
    }
    assert.ok(j.jwt, `login ${email}: ${JSON.stringify(j).slice(0, 160)}`);
    const call = async (method, p, data) => {
      const res = await fetch(`${API}${p}`, { method, headers: { authorization: `Bearer ${j.jwt}`, 'content-type': 'application/json', 'idempotency-key': `it-${crypto.randomUUID()}` }, body: data === undefined ? undefined : JSON.stringify({ data }) });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, data: body.data, error: body.error };
    };
    return { id: String(j.user.id), get: (p) => call('GET', p), post: (p, d = {}) => call('POST', p, d), patch: (p, d) => call('PATCH', p, d) };
  }
  const must = (r, what) => { assert.ok(r.status < 400, `${what}: ${r.status} ${JSON.stringify(r.error)}`); return r.data; };
  const code = (r) => r.error?.code;

  const owner = await login('team@plannity.test');
  const editor = await login('solo@plannity.test');
  const creator = await login('studio@plannity.test');
  const outsider = await login('creator2@plannity.test');
  const ids = [owner.id, editor.id, creator.id, outsider.id];

  const [conv] = await sql(`select c.id, c.assignment_id, c.assignment_ref, c.brand_id from chat_conversations c join brands b on b.document_id = c.brand_id
    where b.name = 'Team Bakery' and c.creator_user_id = $1 order by c.id limit 1`, [Number(creator.id)]);
  assert.ok(conv, 'run test/campboard.integration.test.js first (it creates the Team Bakery ↔ studio@ assignment)');
  const C = `/chat/conversations/${conv.id}`;
  const [{ id: membershipId }] = await sql(`select m.id from brand_memberships m join brand_memberships_user_lnk u on u.brand_membership_id = m.id
    join brand_memberships_brand_lnk b on b.brand_membership_id = m.id join brands br on br.id = b.brand_id where u.user_id = $1 and br.document_id = $2`, [Number(editor.id), conv.brand_id]);
  const asg = (await sql('select completed_at, cancelled_at from cb_campaign_assignments where id = $1', [conv.assignment_ref]))[0];

  // ---- fresh state
  await sql('delete from chat_messages where conversation_id = $1', [conv.id]);
  for (const tb of ['chat_read_cursors', 'chat_mutes', 'chat_reports', 'chat_restrictions']) await sql(`delete from ${tb} where conversation_id = $1`, [conv.id]);
  await sql('update chat_conversations set last_message_seq = 0, next_sequence = 1 where id = $1', [conv.id]);
  await sql(`delete from platform_review_cases where case_type = 'CHAT_REPORT'`).catch(() => {});
  await sql('delete from ntf_notifications where user_id = any($1)', [ids]);
  await sql(`update brand_memberships set role = 'editor', status = 'active' where id = $1`, [membershipId]);
  await sql('update cb_campaign_assignments set completed_at = null, cancelled_at = null where id = $1', [conv.assignment_ref]);
  cleanup.push(() => sql('update cb_campaign_assignments set completed_at = $2, cancelled_at = $3 where id = $1', [conv.assignment_ref, asg.completed_at, asg.cancelled_at]));
  cleanup.push(() => sql(`update brand_memberships set role = 'editor', status = 'active' where id = $1`, [membershipId]));

  const send = (u, bodyText, clientMessageId = cid()) => u.post(`${C}/messages`, { clientMessageId, bodyText });

  await t.test('one room per assignment, even when ensure races; outsiders get 404', async () => {
    const both = await Promise.all([owner, creator, owner].map((u) => u.post(`/assignments/${conv.assignment_id}/conversation/ensure`)));
    for (const r of both) assert.equal(must(r, 'ensure').id, String(conv.id));
    const [{ n }] = await sql('select count(*)::int n from chat_conversations where assignment_ref = $1', [conv.assignment_ref]);
    assert.equal(n, 1);
    assert.equal((await outsider.post(`/assignments/${conv.assignment_id}/conversation/ensure`)).status, 404, 'losing applicant');
    assert.equal((await outsider.get(C)).status, 404);
    assert.equal((await outsider.get(`${C}/messages`)).status, 404);
    assert.equal((await send(outsider, 'hi')).status, 404);
    const d = must(await creator.get(C), 'detail');
    assert.equal(d.myRole, 'creator');
    assert.equal(d.canSend, true);
    assert.equal(d.counterparty.side, 'hiring');
  });

  await t.test('concurrent sends get distinct, gap-free sequences', async () => {
    const rs = await Promise.all([owner, creator, editor, owner, creator, editor].map((u, i) => send(u, `parallel ${i}`)));
    const seqs = rs.map((r) => must(r, 'send').seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6]);
    for (const r of rs) assert.equal(r.status, 201);
  });

  await t.test('retry with the same key returns the original; different text with the same key is rejected', async () => {
    const key = cid();
    const a = await send(creator, 'Draft is uploaded', key);
    const b = await send(creator, 'Draft is uploaded', key);
    assert.equal(a.status, 201);
    assert.equal(b.status, 200);
    assert.equal(a.data.id, b.data.id);
    assert.equal(code(await send(creator, 'Something else', key)), 'IDEMPOTENCY_CONFLICT');
    const [{ n }] = await sql('select count(*)::int n from chat_messages where conversation_id = $1 and client_message_id = $2', [conv.id, key]);
    assert.equal(n, 1, 'no ghost message');
  });

  await t.test('text rules: empty, too long, control characters; markup is stored as text', async () => {
    assert.equal((await send(owner, '   ')).status, 400);
    assert.equal(code(await send(owner, 'x'.repeat(2001))), 'MESSAGE_TOO_LONG');
    assert.equal((await send(owner, 'bad‮text')).status, 400);
    assert.equal((await owner.post(`${C}/messages`, { bodyText: 'no key' })).status, 400);
    const xss = '<img src=x onerror=alert(1)> https://example.com/brief';
    const m = must(await send(owner, xss), 'xss');
    assert.equal(m.bodyText, xss, 'returned verbatim; the app renders it as text');
    const [row] = await sql(`select envelope from platform_domain_outbox where type = 'chat.message.created' order by id desc limit 1`);
    assert.ok(!JSON.stringify(row.envelope).includes('onerror'), 'no message text in the outbox');
    assert.deepEqual(Object.keys(row.envelope.data).sort(), ['conversationId', 'messageId', 'senderId', 'seq']);
  });

  await t.test('history pages backwards and catches up forwards', async () => {
    const last = must(await creator.get(`${C}/messages?limit=3`), 'latest');
    assert.equal(last.items.length, 3);
    assert.equal(last.hasMore, true);
    assert.ok(last.items[0].seq < last.items[2].seq, 'oldest first');
    const older = must(await creator.get(`${C}/messages?beforeSeq=${last.items[0].seq}&limit=100`), 'older');
    assert.equal(older.items[older.items.length - 1].seq, last.items[0].seq - 1);
    const after = must(await creator.get(`${C}/messages?afterSeq=4&limit=2`), 'after');
    assert.deepEqual(after.items.map((m) => m.seq), [5, 6]);
    assert.equal(after.hasMore, true);
  });

  await t.test('read cursor only moves forward; unread counts converge', async () => {
    const before = must(await creator.get('/chat/unread-count'), 'count');
    assert.ok(before.count > 0);
    const five = must(await creator.post(`${C}/read`, { throughSeq: 5 }), 'read 5');
    assert.ok(five.lastReadSeq >= 5);
    const back = must(await creator.post(`${C}/read`, { throughSeq: 2 }), 'read 2');
    assert.equal(back.lastReadSeq, five.lastReadSeq, 'monotonic: never moves back');
    const all = must(await creator.post(`${C}/read`, { throughSeq: 999 }), 'read all');
    const [{ last_message_seq: lastSeq }] = await sql('select last_message_seq from chat_conversations where id = $1', [conv.id]);
    assert.equal(all.lastReadSeq, lastSeq, 'clamped to the last message');
    assert.equal(all.unread, 0);
    assert.equal(must(await creator.get('/chat/unread-count'), 'count').count, 0);
    // The owner still has unread messages from the others.
    assert.ok(must(await owner.get('/chat/unread-count'), 'owner count').count > 0);
  });

  await t.test('message alerts: one grouped notice per unread burst, none while muted', async () => {
    const notices = async (u) => (must(await u.get('/notifications?limit=50'), 'list').items).filter((x) => x.category === 'MESSAGES');
    await sleep(3500); // earlier messages' alerts settle first
    await sql(`delete from ntf_notifications where category = 'MESSAGES' and user_id = any($1)`, [ids]);
    for (let i = 0; i < 3; i++) must(await send(owner, `burst ${i}`), 'burst');
    let mine = [];
    for (let i = 0; i < 30 && !mine.length; i++) { await sleep(700); mine = await notices(creator); }
    await sleep(3500); // let the dispatcher finish the whole burst
    mine = await notices(creator);
    assert.equal(mine.length, 1, 'grouped');
    assert.equal(mine[0].templateKey, 'chat.message_from_brand');
    assert.equal(mine[0].link, `/app/messages/${conv.id}`);
    assert.ok(!JSON.stringify(mine[0]).includes('burst'), 'no message text in the notice');
    assert.equal((await notices(owner)).length, 0, 'sender not alerted');
    const team = await notices(editor);
    assert.equal(team.length, 1, 'teammate alerted once');
    assert.equal(team[0].templateKey, 'chat.message_from_team');
    must(await creator.post(`${C}/read`, { throughSeq: 999 }), 'read');
    assert.ok((await notices(creator))[0].readAt, 'reading the thread reads its alert');
    must(await creator.patch(`${C}/mute`, { muted: true }), 'mute');
    must(await send(owner, 'while muted'), 'muted send');
    await sleep(4500);
    assert.equal((await notices(creator)).length, 1, 'muted: no new alert');
    assert.ok(must(await creator.get('/chat/unread-count'), 'count').count >= 1, 'but the message is still unread');
    must(await creator.patch(`${C}/mute`, { muted: false }), 'unmute');
  });

  await t.test('viewers read but cannot send; removed members lose access', async () => {
    await sql(`update brand_memberships set role = 'viewer' where id = $1`, [membershipId]);
    const d = must(await editor.get(C), 'viewer detail');
    assert.equal(d.canSend, false);
    assert.equal(d.cannotSendReason, 'VIEWER');
    assert.equal(code(await send(editor, 'x')), 'FORBIDDEN');
    await sql(`update brand_memberships set status = 'removed' where id = $1`, [membershipId]);
    assert.equal((await editor.get(C)).status, 404);
    assert.equal((await editor.get(`${C}/messages`)).status, 404);
    await sql(`update brand_memberships set role = 'editor', status = 'active' where id = $1`, [membershipId]);
  });

  await t.test('realtime: authorized room only, content-free hints, revoked on removal', async () => {
    const WebSocket = require('ws');
    const wsUrl = API.replace(/^http/, 'ws').replace(/\/api$/, '') + '/realtime';
    async function connect(u) {
      const { ticket } = must(await u.post('/realtime/ticket'), 'ticket');
      const ws = new WebSocket(wsUrl, { origin: 'http://localhost:3000' });
      const frames = [];
      ws.on('message', (m) => frames.push(JSON.parse(String(m))));
      await new Promise((ok, no) => { ws.on('open', ok); ws.on('error', no); });
      ws.send(JSON.stringify({ type: 'auth', ticket }));
      await sleep(300);
      return { ws, frames };
    }
    const room = `conversation:${conv.id}`;
    const c = await connect(creator);
    const o = await connect(outsider);
    const ed = await connect(editor);
    c.ws.send(JSON.stringify({ type: 'subscribe', room }));
    o.ws.send(JSON.stringify({ type: 'subscribe', room }));
    ed.ws.send(JSON.stringify({ type: 'subscribe', room }));
    await sleep(500);
    assert.ok(c.frames.some((f) => f.type === 'subscribed' && f.room === room));
    assert.ok(o.frames.some((f) => f.type === 'denied' && f.room === room), 'outsider denied');
    assert.ok(ed.frames.some((f) => f.type === 'subscribed' && f.room === room));
    const sent = must(await send(owner, 'secret plan'), 'send');
    await sleep(600);
    const hint = c.frames.find((f) => f.type === 'chat.message.changed');
    assert.ok(hint, 'creator got a hint');
    assert.equal(hint.messageId, sent.id);
    assert.ok(!JSON.stringify(c.frames).includes('secret'), 'hints carry no text');
    assert.ok(!o.frames.some((f) => f.type === 'chat.message.changed'), 'outsider got nothing');
    // Removing the editor: the next delivery re-checks and drops the subscription.
    await sql(`update brand_memberships set status = 'removed' where id = $1`, [membershipId]);
    ed.frames.length = 0;
    must(await send(owner, 'after removal'), 'send 2');
    await sleep(600);
    assert.ok(ed.frames.some((f) => f.type === 'revoked' && f.room === room), 'subscription revoked');
    assert.ok(!ed.frames.some((f) => f.type === 'chat.message.changed'), 'no hint after removal');
    await sql(`update brand_memberships set status = 'active' where id = $1`, [membershipId]);
    for (const x of [c, o, ed]) x.ws.close();
  });

  await t.test('report → admin case → staff context (audited) → hide; restrict blocks the sender', async () => {
    const msgs = must(await editor.get(`${C}/messages?limit=100`), 'msgs').items;
    const target = msgs.find((m) => m.sender.side === 'creator');
    assert.equal((await creator.post(`${C}/messages/${target.id}/report`, { reasonCode: 'SPAM' })).status, 400, 'not your own message');
    assert.equal((await outsider.post(`${C}/messages/${target.id}/report`, { reasonCode: 'SPAM' })).status, 404);
    must(await editor.post(`${C}/messages/${target.id}/report`, { reasonCode: 'HARASSMENT', description: 'Rude' }), 'report');
    assert.equal(must(await editor.post(`${C}/messages/${target.id}/report`, { reasonCode: 'HARASSMENT' }), 'again').duplicate, true);
    let c = null;
    for (let i = 0; i < 30 && !c; i++) { await sleep(700); c = must(await owner.get('/admin/chat-reports'), 'queue').items[0]; }
    assert.ok(c, 'case opened from the report');
    assert.equal(c.caseType, 'CHAT_REPORT');
    assert.equal((await owner.get(`/admin/chat-reports/${c.id}/context`)).status, 400, 'reason required');
    const ctx = must(await owner.get(`/admin/chat-reports/${c.id}/context?reason=${encodeURIComponent('Checking the report')}`), 'context');
    assert.ok(ctx.messages.some((m) => m.reported && m.bodyText), 'reported message visible to staff');
    assert.ok(ctx.messages.length <= 7, 'only nearby context');
    const [audit] = await sql(`select action, reason from platform_admin_audits where action = 'chat.report.context' order by id desc limit 1`);
    assert.equal(audit.reason, 'Checking the report');
    assert.equal((await creator.post(`/admin/chat-reports/${c.id}/decision`, { action: 'HIDE_MESSAGE', reasonCode: 'harassment', expectedVersion: c.version })).error?.code, 'SELF_REVIEW', 'the sender cannot decide');
    must(await owner.post(`/admin/chat-reports/${c.id}/decision`, { action: 'HIDE_MESSAGE', reasonCode: 'harassment', expectedVersion: c.version }), 'hide');
    const after = must(await creator.get(`${C}/messages?limit=100`), 'after').items.find((m) => m.id === target.id);
    assert.equal(after.hidden, true);
    assert.equal(after.bodyText, null, 'tombstone for users');
    const [{ body_text: kept }] = await sql('select body_text from chat_messages where id = $1', [Number(target.id)]);
    assert.ok(kept, 'original kept as restricted evidence');

    // A second report → restrict the sender in this room.
    const other = msgs.filter((m) => m.sender.side === 'creator' && m.id !== target.id)[0];
    must(await owner.post(`${C}/messages/${other.id}/report`, { reasonCode: 'SPAM' }), 'report 2');
    let c2 = null;
    for (let i = 0; i < 30 && !c2; i++) { await sleep(700); c2 = must(await owner.get('/admin/chat-reports'), 'queue').items.find((x) => x.id !== c.id); }
    must(await editor.post(`/admin/chat-reports/${c2.id}/decision`, { action: 'RESTRICT_SENDER', reasonCode: 'spam', expectedVersion: c2.version }), 'restrict');
    assert.equal(code(await send(creator, 'still here?')), 'CHAT_RESTRICTED');
    assert.equal(must(await creator.get(C), 'detail').cannotSendReason, 'RESTRICTED');
    await sql('update chat_restrictions set active = false where conversation_id = $1', [conv.id]);
  });

  await t.test('closed work stays readable; read-only after the follow-up window', async () => {
    await sql(`update cb_campaign_assignments set completed_at = now() - interval '40 days' where id = $1`, [conv.assignment_ref]);
    // An open dispute keeps the room open past the follow-up window…
    const disputes = await sql(`select d.id, d.status from cb_campaign_disputes d join cb_campaign_disputes_assignment_lnk l on l.campaign_dispute_id = d.id where l.campaign_assignment_id = $1`, [conv.assignment_ref]);
    cleanup.unshift(async () => { for (const x of disputes) await sql('update cb_campaign_disputes set status = $2 where id = $1', [x.id, x.status]); });
    await sql(`update cb_campaign_disputes set status = 'OPEN' where id = any($1)`, [disputes.map((x) => x.id)]);
    if (disputes.length) assert.equal(must(await creator.get(C), 'detail').state, 'OPEN', 'open dispute keeps the chat open');
    // …and once it is settled, the room becomes read-only.
    await sql(`update cb_campaign_disputes set status = 'RESOLVED' where id = any($1)`, [disputes.map((x) => x.id)]);
    const d = must(await creator.get(C), 'detail');
    assert.equal(d.state, 'READ_ONLY');
    assert.equal(d.canSend, false);
    assert.equal(code(await send(creator, 'late')), 'CHAT_READ_ONLY');
    assert.ok(must(await creator.get(`${C}/messages`), 'history').items.length > 0, 'history stays');
    const archived = must(await creator.get('/chat/conversations?archived=true'), 'archived').items;
    assert.ok(archived.some((x) => x.id === String(conv.id)), 'listed under archived');
    await sql('update cb_campaign_assignments set completed_at = null where id = $1', [conv.assignment_ref]);
    for (const x of disputes) await sql('update cb_campaign_disputes set status = $2 where id = $1', [x.id, x.status]);
  });

  await t.test('inbox list: counterparty, preview, unread, filters', async () => {
    const list = must(await owner.get('/chat/conversations'), 'list');
    const row = list.items.find((x) => x.id === String(conv.id));
    assert.ok(row);
    assert.equal(row.myRole, 'hiring');
    assert.equal(row.counterparty.side, 'creator');
    assert.ok(row.lastMessage?.preview);
    const mode = must(await owner.get('/chat/conversations?mode=creator'), 'mode').items;
    assert.ok(!mode.some((x) => x.id === String(conv.id)), 'hiring rooms hidden in creator mode');
    assert.equal(must(await outsider.get('/chat/conversations'), 'outsider').items.length, 0);
  });
});
