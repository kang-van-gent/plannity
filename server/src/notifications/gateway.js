'use strict';

/**
 * Shared realtime gateway (03-notifications.md §6). One WebSocket endpoint on the Strapi HTTP
 * server, used by notifications now and by chat later (chat registers rooms; this file never
 * imports chat). Sockets carry HINTS only ({ type, resourceId?, version? }): the app refetches
 * through the REST API, which stays the source of truth. With the flag off, nothing connects
 * and the app falls back to polling.
 *
 * Handshake:
 *  1. The app gets a ticket from POST /api/realtime/ticket (normal signed-in call through the
 *     BFF). Tickets live 60 s, are single use and never go in the URL.
 *  2. The browser opens wss://<api>/realtime (Origin must be on the allowlist) and sends
 *     { type: 'auth', ticket } as its first frame within 5 s.
 *  3. The server joins the socket to `user:{id}` only. Other rooms exist only through a
 *     registered authorizer (chat), checked on subscribe and re-checked on a short lease.
 *
 * Limits: connections per user and per IP, total connections, frames per socket, subscriptions
 * per socket, 4 KB frames, 64 KB send buffer, 30 s heartbeat. Single process: no Redis adapter
 * until there is more than one API instance.
 */
const crypto = require('node:crypto');
const { flag } = require('../platform/capabilities');

const TICKET_SECONDS = 60;
const AUTH_TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 30_000;
const LEASE_MS = 5 * 60_000;
const MAX_FRAME = 4096;
const MAX_BUFFER = 64 * 1024;
const PER_USER = 5;
const MAX_SUBS = 20;
const FRAMES_PER_10S = 30;
const CONNECTS_PER_IP_PER_MIN = 30;
const maxConnections = () => Math.max(10, Number(process.env.REALTIME_MAX_CONNECTIONS) || 2000);

// ------------------------------------------------------------------ tickets
function key() {
  const base = process.env.REALTIME_TICKET_SECRET || process.env.JWT_SECRET || process.env.ADMIN_JWT_SECRET;
  if (!base) throw new Error('No realtime ticket secret (set JWT_SECRET)');
  return crypto.createHash('sha256').update(`plannity-realtime-ticket:v1:${base}`).digest();
}
const b64 = (buf) => Buffer.from(buf).toString('base64url');
function issueTicket(userId, now = Date.now()) {
  const body = b64(JSON.stringify({ uid: Number(userId), exp: Math.floor(now / 1000) + TICKET_SECONDS, n: crypto.randomBytes(12).toString('base64url') }));
  return `${body}.${b64(crypto.createHmac('sha256', key()).update(body).digest())}`;
}
const usedNonces = new Map(); // nonce → exp (single use)
function redeemTicket(ticket, now = Date.now()) {
  if (typeof ticket !== 'string' || ticket.length > 400 || !ticket.includes('.')) return null;
  const [body, mac] = ticket.split('.');
  const want = b64(crypto.createHmac('sha256', key()).update(body).digest());
  const a = Buffer.from(mac || ''); const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!p?.uid || !p.n || p.exp <= now / 1000 || usedNonces.has(p.n)) return null;
  usedNonces.set(p.n, p.exp);
  if (usedNonces.size > 5000) for (const [k, exp] of usedNonces) if (exp <= now / 1000) usedNonces.delete(k);
  return p;
}

// ------------------------------------------------------------------ origin allowlist
function allowedOrigins() {
  const list = [process.env.FRONTEND_URL, process.env.PUBLIC_SITE_URL, ...(process.env.REALTIME_ALLOWED_ORIGINS || '').split(',')]
    .map((o) => String(o || '').trim().replace(/\/+$/, '')).filter(Boolean);
  if (process.env.NODE_ENV !== 'production') list.push('http://localhost:3000', 'http://127.0.0.1:3000');
  return new Set(list.map((o) => { try { return new URL(o).origin; } catch { return null; } }).filter(Boolean));
}

// ------------------------------------------------------------------ rooms (chat registers here after merge)
const roomTypes = new Map(); // prefix → { authorize(user, id) → Promise<boolean>, enabled?() }
/** registerRoom('conversation', { authorize, enabled }) — subscriptions to `conversation:{id}`. */
function registerRoom(prefix, handler) {
  if (!/^[a-z][a-z-]{1,30}$/.test(prefix) || prefix === 'user' || typeof handler?.authorize !== 'function') throw new Error('Bad room registration');
  roomTypes.set(prefix, handler);
}

// ------------------------------------------------------------------ state
const byUser = new Map(); // userId → Set<ws>
const byRoom = new Map(); // room → Set<ws>
const ipHits = new Map(); // ip → [timestamps]
let wss = null;
let strapiRef = null;
const metrics = { connects: 0, rejected: 0, closedByServer: 0, sent: 0, dropped: 0 };

const send = (ws, msg) => {
  if (ws.readyState !== 1) return false;
  if (ws.bufferedAmount > MAX_BUFFER) { metrics.dropped++; ws.terminate(); return false; } // slow consumer: it will resync on reconnect
  ws.send(JSON.stringify(msg));
  metrics.sent++;
  return true;
};

function join(map, key, ws) { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(ws); }
function leave(map, key, ws) { const s = map.get(key); if (!s) return; s.delete(ws); if (!s.size) map.delete(key); }
function forget(ws) {
  if (ws.userId) leave(byUser, ws.userId, ws);
  for (const r of ws.rooms ?? []) leave(byRoom, r, ws);
  ws.rooms?.clear();
}

/** Hint to every socket of one user. No-op when nobody is connected or the gateway is off. */
function publish(userId, hint) {
  const set = byUser.get(String(userId));
  if (!set) return 0;
  let n = 0;
  for (const ws of set) if (send(ws, hint)) n++;
  return n;
}
/** Hint to an authorized room (chat). Membership is re-checked on the lease; stale sockets get dropped there. */
function publishRoom(room, hint) {
  const set = byRoom.get(room);
  if (!set) return 0;
  let n = 0;
  for (const ws of set) if (send(ws, hint)) n++;
  return n;
}
/**
 * Room hint with the permission re-checked per receiving user at delivery time (chat). A user
 * who lost access is unsubscribed instead of receiving the hint.
 */
async function publishRoomChecked(room, hint) {
  const set = byRoom.get(room);
  if (!set) return 0;
  const [prefix, id] = room.split(':');
  const h = roomTypes.get(prefix);
  const verdict = new Map();
  let n = 0;
  for (const ws of [...set]) {
    if (!verdict.has(ws.userId)) {
      let ok = false;
      try { ok = Boolean(h && (!h.enabled || h.enabled()) && (await h.authorize({ id: Number(ws.userId) }, id))); } catch { ok = false; }
      verdict.set(ws.userId, ok);
    }
    if (verdict.get(ws.userId)) { if (send(ws, hint)) n++; } else { leave(byRoom, room, ws); ws.rooms.delete(room); send(ws, { type: 'revoked', room }); }
  }
  return n;
}
/** Membership/role changed: re-authorize this user's room subscriptions now (not at the next lease). */
async function revalidateUser(userId) {
  for (const ws of byUser.get(String(userId)) ?? []) {
    for (const room of [...ws.rooms]) {
      const [prefix, id] = room.split(':');
      const h = roomTypes.get(prefix);
      let still = false;
      try { still = Boolean(h && (!h.enabled || h.enabled()) && (await h.authorize({ id: Number(userId) }, id))); } catch { still = false; }
      if (!still) { leave(byRoom, room, ws); ws.rooms.delete(room); send(ws, { type: 'revoked', room }); }
    }
  }
}
/** Session revoked / account suspended: close now. */
function disconnectUser(userId, reason = 'revoked') {
  for (const ws of byUser.get(String(userId)) ?? []) { metrics.closedByServer++; ws.close(4401, reason); }
}

function stats() {
  let rooms = 0;
  for (const s of byRoom.values()) rooms += s.size;
  return { enabled: flag('realtime_enabled'), connections: [...byUser.values()].reduce((a, s) => a + s.size, 0), users: byUser.size, roomSubscriptions: rooms, roomTypes: [...roomTypes.keys()], ...metrics, memoryMb: Math.round(process.memoryUsage().rss / 1048576) };
}

// ------------------------------------------------------------------ server
async function activeUser(id) {
  const u = await strapiRef.db.query('plugin::users-permissions.user').findOne({ where: { id: Number(id) }, select: ['id', 'blocked'] });
  return u && !u.blocked ? u : null;
}

function rateOk(ws) {
  const now = Date.now();
  ws.frames = (ws.frames ?? []).filter((t) => now - t < 10_000);
  ws.frames.push(now);
  return ws.frames.length <= FRAMES_PER_10S;
}

async function onFrame(ws, raw) {
  if (!rateOk(ws)) { metrics.closedByServer++; return ws.close(1008, 'rate'); }
  let msg;
  try { msg = JSON.parse(String(raw)); } catch { return ws.close(1003, 'bad frame'); }
  if (!msg || typeof msg.type !== 'string') return ws.close(1003, 'bad frame');

  if (!ws.userId) {
    if (msg.type !== 'auth') return ws.close(4401, 'auth first');
    const t = redeemTicket(msg.ticket);
    const user = t ? await activeUser(t.uid) : null;
    if (!user) { metrics.rejected++; return ws.close(4401, 'invalid ticket'); }
    const mine = byUser.get(String(user.id));
    if (mine && mine.size >= PER_USER) { metrics.rejected++; return ws.close(4429, 'too many connections'); }
    clearTimeout(ws.authTimer);
    ws.userId = String(user.id);
    ws.leaseAt = Date.now();
    join(byUser, ws.userId, ws);
    return send(ws, { type: 'ready' });
  }

  if (msg.type === 'ping') return send(ws, { type: 'pong' });
  if (msg.type === 'subscribe' || msg.type === 'unsubscribe') {
    const room = typeof msg.room === 'string' ? msg.room : '';
    const m = /^([a-z][a-z-]{1,30}):([\w-]{1,80})$/.exec(room);
    const handler = m && roomTypes.get(m[1]);
    if (msg.type === 'unsubscribe') { leave(byRoom, room, ws); ws.rooms.delete(room); return send(ws, { type: 'unsubscribed', room }); }
    // Never an arbitrary room: only registered types, authorized for this user right now.
    if (!handler || (handler.enabled && !handler.enabled())) return send(ws, { type: 'denied', room });
    if (ws.rooms.size >= MAX_SUBS) return send(ws, { type: 'denied', room, reason: 'limit' });
    let ok = false;
    try { ok = await handler.authorize({ id: Number(ws.userId) }, m[2]); } catch { ok = false; }
    if (!ok) return send(ws, { type: 'denied', room });
    ws.rooms.add(room);
    join(byRoom, room, ws);
    return send(ws, { type: 'subscribed', room });
  }
  return send(ws, { type: 'error', code: 'UNKNOWN_TYPE' });
}

/** Re-checks the account and every room on a short lease; anything stale is closed (fail closed). */
async function sweepLeases() {
  const now = Date.now();
  for (const [userId, set] of byUser) {
    const sample = [...set][0];
    if (!sample || now - sample.leaseAt < LEASE_MS) continue;
    const ok = await activeUser(userId).catch(() => null);
    if (!ok) { disconnectUser(userId, 'revoked'); continue; }
    for (const ws of set) {
      ws.leaseAt = now;
      for (const room of [...ws.rooms]) {
        const [prefix, id] = room.split(':');
        const h = roomTypes.get(prefix);
        let still = false;
        try { still = Boolean(h && (!h.enabled || h.enabled()) && (await h.authorize({ id: Number(userId) }, id))); } catch { still = false; }
        if (!still) { leave(byRoom, room, ws); ws.rooms.delete(room); send(ws, { type: 'revoked', room }); }
      }
    }
  }
}

function ipAllowed(ip) {
  const now = Date.now();
  const hits = (ipHits.get(ip) ?? []).filter((t) => now - t < 60_000);
  hits.push(now);
  ipHits.set(ip, hits);
  if (ipHits.size > 10_000) for (const [k, v] of ipHits) if (!v.some((t) => now - t < 60_000)) ipHits.delete(k);
  return hits.length <= CONNECTS_PER_IP_PER_MIN;
}

const reject = (socket, code, text) => { metrics.rejected++; socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); };

/** Attaches the upgrade handler once. The flag is read per connection, so App settings can switch it live. */
function attach(strapi) {
  if (wss) return;
  const server = strapi.server?.httpServer;
  if (!server) { strapi.log.warn('[realtime] no HTTP server; gateway not attached'); return; }
  const { WebSocketServer } = require('ws');
  strapiRef = strapi;
  wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME, perMessageDeflate: false });

  server.on('upgrade', (req, socket, head) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { return; }
    if (url.pathname !== '/realtime') return; // not ours (leave other upgrade handlers alone)
    if (!flag('realtime_enabled')) return reject(socket, 404, 'Not Found');
    if (url.search) return reject(socket, 400, 'Bad Request'); // nothing secret (or anything) in the query
    if (!allowedOrigins().has(req.headers.origin)) return reject(socket, 403, 'Forbidden');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (!ipAllowed(ip)) return reject(socket, 429, 'Too Many Requests');
    if (wss.clients.size >= maxConnections()) return reject(socket, 503, 'Service Unavailable');
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws) => {
    metrics.connects++;
    ws.rooms = new Set();
    ws.alive = true;
    ws.authTimer = setTimeout(() => { if (!ws.userId) ws.close(4401, 'auth timeout'); }, AUTH_TIMEOUT_MS);
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (raw) => { onFrame(ws, raw).catch(() => ws.close(1011, 'error')); });
    ws.on('close', () => { clearTimeout(ws.authTimer); forget(ws); });
    ws.on('error', () => forget(ws));
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { forget(ws); ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
    // Flag switched off: close everything; clients fall back to polling.
    if (!flag('realtime_enabled')) for (const ws of wss.clients) ws.close(1001, 'disabled');
    sweepLeases().catch((e) => strapi.log.warn(`[realtime] lease sweep: ${e.message}`));
  }, HEARTBEAT_MS);
  beat.unref?.();
  strapi.log.info(`[realtime] gateway attached at /realtime (${flag('realtime_enabled') ? 'on' : 'off: App settings → realtimeEnabled'})`);
}

module.exports = { attach, publish, publishRoom, publishRoomChecked, revalidateUser, disconnectUser, registerRoom, issueTicket, redeemTicket, allowedOrigins, stats, TICKET_SECONDS };
