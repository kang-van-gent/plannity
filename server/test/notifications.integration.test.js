'use strict';

/**
 * Notification Center end to end against a LOCAL Strapi (03-notifications.md §8). Needs the
 * seeded test accounts (scripts/seed-test-accounts.js) and a server started with:
 *   NOTIFICATIONS_ENABLED=true REALTIME_ENABLED=true PLATFORM_ADMIN_DEV_BYPASS=true PORT=1338 npx strapi develop
 * then: NOTIFY_IT_API=http://localhost:1338/api node --test test/notifications.integration.test.js
 * It deletes the test accounts' notifications, team memberships/invitations between them, and
 * notification preferences. Never point it at shared data.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const API = process.env.NOTIFY_IT_API || '';
const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API);
const skip = !API ? 'set NOTIFY_IT_API to run' : !local ? 'NOTIFY_IT_API must be localhost (this test deletes data)' : process.env.NODE_ENV === 'production' ? 'never in production' : false;
const PW = 'Plannity123!';
const SERVER = path.join(__dirname, '..');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function dbEnv() {
  const file = path.join(SERVER, '.env');
  const env = { ...process.env };
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && env[m[1]] === undefined) env[m[1]] = m[2]; }
  return env;
}

test('Notification Center end to end', { skip, timeout: 300_000 }, async (t) => {
  const { Client } = require('pg');
  const e = dbEnv();
  const db = new Client({ host: e.DATABASE_HOST, port: Number(e.DATABASE_PORT || 5432), database: e.DATABASE_NAME, user: e.DATABASE_USERNAME, password: e.DATABASE_PASSWORD });
  await db.connect();
  t.after(() => db.end());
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
      const res = await fetch(`${API}${p}`, { method, headers: { authorization: `Bearer ${j.jwt}`, 'content-type': 'application/json', 'idempotency-key': `it-${Math.random().toString(36).slice(2)}-${Date.now()}` }, body: data === undefined ? undefined : JSON.stringify({ data }) });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, data: body.data, error: body.error };
    };
    return { id: String(j.user.id), get: (p) => call('GET', p), post: (p, d = {}) => call('POST', p, d), patch: (p, d) => call('PATCH', p, d), del: (p) => call('DELETE', p) };
  }
  const must = (r, what) => { assert.ok(r.status < 400, `${what}: ${r.status} ${JSON.stringify(r.error)}`); return r.data; };
  /** The dispatcher runs every 3 s: wait for a notice with this template. */
  async function waitFor(u, templateKey, n = 1, ms = 20_000) {
    const until = Date.now() + ms;
    let items = [];
    while (Date.now() < until) {
      items = must(await u.get('/notifications?limit=50'), 'list').items.filter((x) => x.templateKey === templateKey);
      if (items.length >= n) return items;
      await sleep(700);
    }
    assert.fail(`no ${templateKey} for user ${u.id} (got ${items.length})`);
  }

  // ---- fresh state
  const owner = await login('team@plannity.test');
  const invitee = await login('solo@plannity.test');
  const ids = [owner.id, invitee.id];
  await sql('delete from ntf_notifications where user_id = any($1)', [ids]);
  await sql('delete from ntf_preferences where user_id = any($1)', [ids]);
  const brand = (await sql(`select b.document_id from brands b join brands_owner_lnk l on l.brand_id = b.id where l.user_id = $1 and b.archived_at is null order by b.id limit 1`, [Number(owner.id)]))[0];
  assert.ok(brand, 'team@ owns a brand (run scripts/seed-test-accounts.js)');
  const brandId = brand.document_id;
  await sql(`update brand_invitations set status = 'cancelled', pending_key = null where email = 'solo@plannity.test' and status = 'pending'`);
  await sql(`update brand_memberships set status = 'removed' where id in (select m.id from brand_memberships m join brand_memberships_user_lnk u on u.brand_membership_id = m.id join brand_memberships_brand_lnk b on b.brand_membership_id = m.id join brands br on br.id = b.brand_id where u.user_id = $1 and br.document_id = $2)`, [Number(invitee.id), brandId]);

  let inviteNotice;
  await t.test('existing user invited → one in-app notice; actor not notified', async () => {
    must(await owner.post(`/brands/${brandId}/invitations`, { email: 'solo@plannity.test', role: 'editor' }), 'invite');
    [inviteNotice] = await waitFor(invitee, 'team.invited');
    assert.equal(inviteNotice.category, 'TEAM');
    assert.equal(inviteNotice.link, '/app/brands');
    assert.equal(inviteNotice.readAt, null);
    assert.ok(inviteNotice.params.brand, 'brand name param');
    const ownerItems = must(await owner.get('/notifications'), 'owner list').items.filter((x) => x.templateKey === 'team.invited');
    assert.equal(ownerItems.length, 0, 'sender excluded');
    const c = must(await invitee.get('/notifications/unread-count'), 'count');
    assert.ok(c.count >= 1);
  });

  await t.test('replaying the source event 10 times creates no duplicate', async () => {
    const [row] = await sql(`select event_id from platform_domain_outbox where type = 'brand.invitation.created' order by id desc limit 1`);
    for (let i = 0; i < 10; i++) {
      await sql(`delete from platform_consumer_receipts where consumer_key = 'notifications.inbox' and event_id = $1`, [row.event_id]);
      await sql(`update platform_domain_outbox set status = 'PENDING', attempts = 0, available_at = now(), lease_until = null where event_id = $1`, [row.event_id]);
    }
    await sleep(5000);
    const [{ n }] = await sql(`select count(*)::int n from ntf_notifications where user_id = $1 and template_key = 'team.invited'`, [invitee.id]);
    assert.equal(n, 1);
    const [r] = await sql(`select status from platform_consumer_receipts where consumer_key = 'notifications.inbox' and event_id = $1`, [row.event_id]);
    assert.equal(r?.status, 'DONE', 'replayed and processed');
  });

  await t.test('someone else cannot read or mark my notice', async () => {
    const r = await owner.post(`/notifications/${inviteNotice.id}/read`);
    assert.equal(r.status, 404);
  });

  await t.test('accepting notifies the inviter; the stale invite link goes generic', async () => {
    const mine = must(await invitee.get('/invitations/mine'), 'mine');
    const inv = mine.find((x) => x.brand?.id === brandId || x.brandId === brandId) ?? mine[0];
    must(await invitee.post(`/invitations/mine/${inv.id}/accept`), 'accept');
    const [joined] = await waitFor(owner, 'team.joined');
    assert.equal(joined.link, `/app/brands/${brandId}/team`);
    const again = must(await invitee.get('/notifications?limit=50'), 'list').items.find((x) => x.id === inviteNotice.id);
    assert.equal(again.accessible, false, 'invitation no longer pending');
    assert.equal(again.link, null);
    assert.deepEqual(again.params, {}, 'no stale names once access is gone');
  });

  await t.test('mark read is idempotent; read-all keeps notices newer than the cutoff', async () => {
    must(await invitee.post(`/notifications/${inviteNotice.id}/read`), 'read');
    const twice = must(await invitee.post(`/notifications/${inviteNotice.id}/read`), 'read again');
    assert.ok(twice.readAt);
    const { cutoff } = must(await invitee.get('/notifications/unread-count'), 'count');
    // A notice that arrives after the cutoff (inserted directly: no domain change needed).
    await sql(`insert into ntf_notifications (document_id, user_id, category, template_key, template_version, semantic_key, user_semantic_key, safe_params, priority, essential, created_at, updated_at)
               values ('itnewer' || floor(random()*1e9)::text, $1, 'TEAM', 'team.role_changed', 1, 'it:newer', $2, '{}', 'NORMAL', false, now(), now())`, [invitee.id, `${invitee.id}:it:newer`]);
    const r = must(await invitee.post('/notifications/read-all', { cutoff }), 'read-all');
    assert.ok(r.updated >= 0);
    const unread = must(await invitee.get('/notifications?unread=true'), 'unread').items;
    assert.equal(unread.length, 1);
    assert.equal(unread[0].templateKey, 'team.role_changed', 'newer notice stays unread');
  });

  await t.test('removal notifies the member without a link (no access any more)', async () => {
    const team = must(await owner.get(`/brands/${brandId}/team`), 'team');
    const m = (team.members ?? team).find((x) => String(x.userId ?? x.user?.id) === invitee.id);
    assert.ok(m, 'member listed');
    must(await owner.del(`/brands/${brandId}/members/${m.id}`), 'remove');
    const [removed] = await waitFor(invitee, 'team.removed');
    assert.equal(removed.link, null);
    assert.equal(removed.essential, true);
  });

  await t.test('preferences: mute a category; essential categories cannot be muted', async () => {
    const p = must(await invitee.get('/notifications/preferences'), 'prefs');
    assert.equal(p.categories.ACCOUNT.locked, true);
    const bad = await invitee.patch('/notifications/preferences', { categories: { ACCOUNT: { in_app: false } } });
    assert.equal(bad.status, 400);
    must(await invitee.patch('/notifications/preferences', { categories: { TEAM: { in_app: false } }, quietStart: '22:00', quietEnd: '07:00', digestMode: 'DAILY' }), 'mute TEAM');
    must(await owner.post(`/brands/${brandId}/invitations`, { email: 'solo@plannity.test', role: 'viewer' }), 'invite again');
    await sleep(6000);
    const [{ n }] = await sql(`select count(*)::int n from ntf_notifications where user_id = $1 and template_key = 'team.invited'`, [invitee.id]);
    assert.equal(n, 1, 'muted: no second invite notice');
    await sql(`update brand_invitations set status = 'cancelled', pending_key = null where email = 'solo@plannity.test' and status = 'pending'`);
  });

  await t.test('realtime: ticket handshake, origin allowlist, single-use ticket, hints only', async () => {
    const WebSocket = require('ws');
    const wsUrl = API.replace(/^http/, 'ws').replace(/\/api$/, '') + '/realtime';
    const open = (opts = {}) => new Promise((resolve) => {
      const ws = new WebSocket(opts.url ?? wsUrl, { origin: opts.origin ?? 'http://localhost:3000' });
      const frames = [];
      ws.on('message', (m) => frames.push(JSON.parse(String(m))));
      ws.on('unexpected-response', (_req, res) => resolve({ rejected: res.statusCode }));
      ws.on('open', () => resolve({ ws, frames }));
      ws.on('error', () => resolve({ rejected: -1 }));
    });
    const closed = (ws) => new Promise((ok) => ws.on('close', (code) => ok(code)));

    assert.equal((await open({ origin: 'https://evil.example' })).rejected, 403);
    assert.equal((await open({ url: `${wsUrl}?token=abc` })).rejected, 400);

    const { ticket } = must(await owner.post('/realtime/ticket'), 'ticket');
    const a = await open();
    a.ws.send(JSON.stringify({ type: 'auth', ticket }));
    await sleep(400);
    assert.deepEqual(a.frames[0], { type: 'ready' });
    a.ws.send(JSON.stringify({ type: 'subscribe', room: `user:${invitee.id}` }));
    a.ws.send(JSON.stringify({ type: 'subscribe', room: 'conversation:abc' }));
    await sleep(300);
    assert.ok(a.frames.filter((f) => f.type === 'denied').length === 2, 'no arbitrary or unregistered rooms');

    const b = await open();
    const bClosed = closed(b.ws);
    b.ws.send(JSON.stringify({ type: 'auth', ticket })); // reused ticket
    assert.equal(await bClosed, 4401);

    // A new notice for the owner arrives as a hint, not content.
    must(await invitee.patch('/notifications/preferences', { categories: { TEAM: { in_app: true } } }), 'unmute');
    must(await owner.post(`/brands/${brandId}/invitations`, { email: 'solo@plannity.test', role: 'viewer' }), 'invite');
    const inv = must(await invitee.get('/invitations/mine'), 'mine')[0];
    must(await invitee.post(`/invitations/mine/${inv.id}/accept`), 'accept');
    const until = Date.now() + 15_000;
    while (Date.now() < until && !a.frames.some((f) => f.type === 'notification.changed')) await sleep(300);
    const hint = a.frames.find((f) => f.type === 'notification.changed');
    assert.ok(hint, 'hint received');
    assert.deepEqual(Object.keys(hint), ['type'], 'hint carries no content');
    a.ws.close();
  });

  await t.test('staff health is aggregated and safe', async () => {
    const h = must(await owner.get('/admin/notifications/health'), 'health');
    assert.equal(h.enabled, true);
    assert.ok(h.inbox.created24h >= 1);
    assert.ok('reminders' in h && 'realtime' in h);
    assert.equal(JSON.stringify(h).includes('solo@'), false);
    const f = must(await owner.get('/admin/notifications/failures'), 'failures');
    assert.ok(Array.isArray(f.deliveries));
  });

  // Leave the accounts as they were.
  await sql(`update brand_memberships set status = 'removed' where id in (select m.id from brand_memberships m join brand_memberships_user_lnk u on u.brand_membership_id = m.id join brand_memberships_brand_lnk b on b.brand_membership_id = m.id join brands br on br.id = b.brand_id where u.user_id = $1 and br.document_id = $2)`, [Number(invitee.id), brandId]);
  await sql('delete from ntf_preferences where user_id = any($1)', [ids]);
});
