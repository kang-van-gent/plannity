'use strict';

/**
 * DEVELOPMENT ONLY storage that behaves like the real object storage: files under server/.private/media
 * (never under /public), direct browser PUTs to a signed, expiring URL served
 * by this API (/api/media/local/:token), no overwrite, exact size and type.
 * config.js refuses it when NODE_ENV=production.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');

const DEFAULT_DIR = path.resolve(__dirname, '../../../../.private/media');

const secret = () => process.env.MEDIA_LOCAL_SECRET || process.env.APP_KEYS || 'plannity-local-media';
const b64 = (s) => Buffer.from(s).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', secret()).update(payload).digest('base64url');

function makeToken(data) {
  const payload = b64(JSON.stringify(data));
  return `${payload}.${sign(payload)}`;
}

/** The token's data, or null if it was tampered with or has expired. */
function readToken(token) {
  const [payload, sig] = String(token ?? '').split('.');
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let data;
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch { return null; }
  if (!data || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
  return data;
}

function createLocalStorage(c) {
  const root = path.resolve(c.local.dir || DEFAULT_DIR);
  const fileOf = (bucket, key) => {
    const abs = path.resolve(root, bucket, key);
    if (!abs.startsWith(path.resolve(root, bucket) + path.sep)) throw new Error('media: key outside storage');
    return abs;
  };
  const metaOf = (abs) => `${abs}.meta.json`;
  const etagOf = (buf) => `"${crypto.createHash('md5').update(buf).digest('hex')}"`;
  const url = (token) => `${c.local.publicUrl}/api/media/local/${token}`;

  async function readMeta(abs) {
    try { return JSON.parse(await fsp.readFile(metaOf(abs), 'utf8')); } catch { return {}; }
  }

  function bucket(name) {
    return {
      provider: 'local',
      name,

      async signUpload({ key, contentType, bytes, expiresIn }) {
        const token = makeToken({ op: 'put', b: name, k: key, ct: contentType, len: bytes, exp: Date.now() + expiresIn * 1000 });
        return { url: url(token), method: 'PUT', headers: { 'Content-Type': contentType } };
      },

      async head(key) {
        const abs = fileOf(name, key);
        try {
          const st = await fsp.stat(abs);
          const meta = await readMeta(abs);
          return { bytes: st.size, etag: meta.etag ?? null, contentType: meta.contentType ?? null, metadata: meta.metadata ?? {} };
        } catch { return null; }
      },

      async readBuffer(key, { maxBytes, ifMatch } = {}) {
        const abs = fileOf(name, key);
        let st;
        try { st = await fsp.stat(abs); } catch { return null; }
        if (maxBytes && st.size > maxBytes) return { tooLarge: true, bytes: st.size };
        const buffer = await fsp.readFile(abs);
        const etag = etagOf(buffer);
        if (ifMatch && ifMatch !== etag) return { changed: true };
        return { buffer, etag };
      },

      async putImmutable({ key, body, contentType, metadata = {} }) {
        const abs = fileOf(name, key);
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        try {
          await fsp.writeFile(abs, body, { flag: 'wx' });
        } catch (e) {
          if (e.code === 'EEXIST') return { conflict: true };
          throw e;
        }
        const etag = etagOf(body);
        await fsp.writeFile(metaOf(abs), JSON.stringify({ etag, contentType, metadata }));
        return { etag, conflict: false };
      },

      async delete(key) {
        const abs = fileOf(name, key);
        await fsp.rm(abs, { force: true });
        await fsp.rm(metaOf(abs), { force: true });
      },

      async signRead({ key, expiresIn, disposition, contentType }) {
        return url(makeToken({ op: 'get', b: name, k: key, cd: disposition ?? null, ct: contentType ?? null, exp: Date.now() + expiresIn * 1000 }));
      },

      async list({ prefix = '', cursor, limit = 1000 }) {
        const base = path.resolve(root, name);
        const out = [];
        async function walk(dir) {
          let entries = [];
          try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
          for (const e of entries) {
            const abs = path.join(dir, e.name);
            if (e.isDirectory()) await walk(abs);
            else if (!e.name.endsWith('.meta.json') && !e.name.endsWith('.part')) {
              const key = path.relative(base, abs).split(path.sep).join('/');
              if (key.startsWith(prefix)) {
                const st = await fsp.stat(abs);
                out.push({ key, bytes: st.size, modifiedAt: st.mtime.toISOString() });
              }
            }
          }
        }
        await walk(base);
        out.sort((a, b) => a.key.localeCompare(b.key));
        const start = cursor ? out.findIndex((o) => o.key > cursor) : 0;
        const page = start < 0 ? [] : out.slice(start, start + limit);
        return { items: page, cursor: start >= 0 && start + limit < out.length ? page[page.length - 1].key : null };
      },
    };
  }

  const quarantine = bucket('quarantine');
  const media = bucket('media');
  const buckets = { quarantine, media };

  /** PUT /api/media/local/:token — what the object storage does with a signed PUT. */
  async function handlePut(ctx) {
    const t = readToken(ctx.params.token);
    if (!t || t.op !== 'put' || !buckets[t.b]) { ctx.status = 403; ctx.body = 'Signature does not match or URL expired'; return; }
    if (String(ctx.get('content-type')).toLowerCase() !== t.ct) { ctx.status = 403; ctx.body = 'Content-Type does not match the signature'; return; }
    const declared = Number(ctx.get('content-length'));
    if (declared !== t.len) { ctx.status = 403; ctx.body = 'Content-Length does not match the signature'; return; }
    const abs = fileOf(t.b, t.k);
    if (fs.existsSync(abs)) { ctx.status = 412; ctx.body = 'At least one of the pre-conditions you specified did not hold'; return; }
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.${crypto.randomUUID()}.part`;
    const hash = crypto.createHash('md5');
    let total = 0;
    const cap = new Transform({
      transform(chunk, _enc, cb) {
        total += chunk.length;
        if (total > t.len) return cb(new Error('too large'));
        hash.update(chunk);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(ctx.req, cap, fs.createWriteStream(tmp, { flags: 'wx' }));
      if (total !== t.len) throw new Error('size');
      await fsp.link(tmp, abs); // fails if the key appeared meanwhile — never overwrite
    } catch (e) {
      await fsp.rm(tmp, { force: true });
      ctx.status = e.code === 'EEXIST' ? 412 : 400;
      ctx.body = e.code === 'EEXIST' ? 'At least one of the pre-conditions you specified did not hold' : 'Upload incomplete';
      return;
    }
    await fsp.rm(tmp, { force: true });
    const etag = `"${hash.digest('hex')}"`;
    await fsp.writeFile(metaOf(abs), JSON.stringify({ etag, contentType: t.ct, metadata: {} }));
    ctx.set('ETag', etag);
    ctx.status = 200;
    ctx.body = '';
  }

  /** GET /api/media/local/:token — a signed read. */
  async function handleGet(ctx) {
    const t = readToken(ctx.params.token);
    if (!t || t.op !== 'get' || !buckets[t.b]) { ctx.status = 403; ctx.body = 'Request has expired'; return; }
    const abs = fileOf(t.b, t.k);
    let st;
    try { st = await fsp.stat(abs); } catch { ctx.status = 404; ctx.body = 'NoSuchKey'; return; }
    const meta = await readMeta(abs);
    ctx.set('Content-Type', t.ct || meta.contentType || 'application/octet-stream');
    ctx.set('Content-Length', String(st.size));
    ctx.set('Cache-Control', 'private, max-age=300');
    ctx.set('X-Content-Type-Options', 'nosniff');
    if (t.cd) ctx.set('Content-Disposition', t.cd);
    ctx.body = fs.createReadStream(abs);
  }

  return { provider: 'local', quarantine, media, handlePut, handleGet, root };
}

module.exports = { createLocalStorage, makeToken, readToken };
