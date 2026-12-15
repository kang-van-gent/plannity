'use strict';

/**
 * Creator private documents (ID card, bank book…) and brand requests to see them.
 *
 *   creator  uploads files to their profile — never public, never listed to brands by content
 *   brand    asks an applicant of its campaign (one, a selection, or every applicant) for
 *            document kinds or for everything; sees only which kinds exist, not the files
 *   creator  approves (choosing exactly which files), declines, or later revokes
 *   brand    team members who may review applicants download approved files until the
 *            access ends (staff policy: N days from approval); every download is logged
 *            and shown to the creator
 *
 * Access is re-derived on every call from the brand role and the request row; ids that the
 * caller may not see answer 404. Deleting a document removes it from every approval at once.
 */
const crypto = require('node:crypto');
const { roleFor } = require('../utils/brand-access');
const { roleCan } = require('../utils/permissions');
const policy = require('./policy');
const blob = require('./blob');

const KINDS = ['ID_CARD', 'PASSPORT', 'BANK_BOOK', 'TAX_DOC', 'COMPANY_DOC', 'OTHER'];
const T = { DOC: 'creator_documents', REQ: 'creator_document_requests', LOG: 'creator_document_downloads' };
const UID = { CAMPAIGN: 'api::campboard.campaign', APP: 'api::campboard.campaign-application', PROFILE: 'api::campboard.creator-profile' };
const MAX_DOCS = 20;
const MAX_BULK = 300;
/** Application states a brand may still ask documents from. */
const REQUESTABLE = ['APPLIED', 'SHORTLISTED', 'OFFERED', 'OFFER_EXPIRED', 'ACCEPTED'];

const fail = (status, code, message, fieldErrors) => { throw new blob.FileError(status, code, message, fieldErrors); };
const notFound = (what = 'Not found') => fail(404, 'NOT_FOUND', what);
const num = (v) => Number(v ?? 0);
const iso = (v) => (v ? new Date(v).toISOString() : null);
const idOk = (v) => /^\d{1,12}$/.test(String(v));
const arr = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? (() => { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; } })() : []);
const newDocId = () => crypto.randomBytes(12).toString('hex');

const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 20_000) hits.clear();
  return list.length > max;
}

/** PENDING / APPROVED / EXPIRED (approved but past its end) / DECLINED / CANCELLED / REVOKED. */
const statusOf = (r, at = Date.now()) => (r.status === 'APPROVED' && r.access_expires_at && new Date(r.access_expires_at).getTime() <= at ? 'EXPIRED' : r.status);
const isLive = (r) => r.status === 'PENDING' || statusOf(r) === 'APPROVED';

function createDocuments(strapi) {
  const knex = (trx) => trx ?? strapi.db.connection;
  const docs = (uid) => strapi.documents(uid);
  const fact = (input) => require('../platform/facts').fact(strapi, input);

  const docView = (d) => ({ id: String(d.id), kind: d.kind, label: d.label ?? null, filename: d.filename, mime: d.mime, bytes: num(d.bytes), createdAt: iso(d.created_at) });

  async function people(ids) {
    const want = [...new Set(ids.filter(Boolean).map(Number))];
    if (!want.length) return new Map();
    const rows = await knex()('up_users').whereIn('id', want).select('id', 'name', 'username');
    return new Map(rows.map((u) => [u.id, u.name || u.username || null]));
  }
  async function campaignsById(ids) {
    const want = [...new Set(ids.filter(Boolean))];
    if (!want.length) return new Map();
    const rows = await docs(UID.CAMPAIGN).findMany({ filters: { documentId: { $in: want } }, fields: ['documentId', 'brief'], populate: { brand: { fields: ['documentId', 'name', 'color', 'logoUrl'] } }, limit: want.length });
    return new Map(rows.map((c) => [c.documentId, c]));
  }
  const brandCard = (b) => ({ name: b?.name ?? '—', color: b?.color ?? '#6C4CF5', logoUrl: b?.logoUrl ?? null });

  // ---------------------------------------------------------------- creator side
  const liveDocs = (uid, trx) => knex(trx)(T.DOC).where({ owner_user_id: uid }).whereNull('deleted_at');

  /** My documents, the requests I received (newest first) and who downloaded what. */
  async function mine(user) {
    const uid = num(user.id);
    const [rows, reqs, pol] = await Promise.all([
      liveDocs(uid).orderBy('created_at', 'desc'),
      knex()(T.REQ).where({ creator_user_id: uid }).orderBy('created_at', 'desc').limit(100),
      policy.get(strapi),
    ]);
    const logs = reqs.length ? await knex()(T.LOG).whereIn('request_id', reqs.map((r) => r.id)).orderBy('created_at', 'desc').limit(500) : [];
    const names = await people([...reqs.map((r) => r.requested_by), ...logs.map((l) => l.user_id)]);
    const camps = await campaignsById(reqs.map((r) => r.campaign_id));
    const allDocs = new Map((await knex()(T.DOC).where({ owner_user_id: uid }).select('id', 'filename', 'kind', 'deleted_at')).map((d) => [d.id, d]));
    return {
      documents: rows.map(docView),
      requests: reqs.map((r) => {
        const c = camps.get(r.campaign_id);
        return {
          id: String(r.id), status: statusOf(r), kinds: arr(r.kinds), note: r.note ?? null,
          brand: brandCard(c?.brand), campaign: { id: r.campaign_id, title: c?.brief?.title ?? '—' }, requestedBy: names.get(num(r.requested_by)) ?? null,
          documentIds: arr(r.document_ids).map(String).filter((id) => allDocs.has(Number(id)) && !allDocs.get(Number(id)).deleted_at),
          createdAt: iso(r.created_at), decidedAt: iso(r.decided_at), accessExpiresAt: iso(r.access_expires_at),
          downloads: logs.filter((l) => l.request_id === r.id).map((l) => ({ documentId: String(l.document_ref), filename: allDocs.get(num(l.document_ref))?.filename ?? null, by: names.get(num(l.user_id)) ?? null, at: iso(l.created_at) })),
        };
      }),
      policy: { maxFileMb: pol.maxFileMb, documentAccessDays: pol.documentAccessDays, maxDocuments: MAX_DOCS },
      kinds: KINDS,
    };
  }

  async function upload(user, file, input = {}) {
    const uid = num(user.id);
    const kind = String(input.kind ?? '');
    if (!KINDS.includes(kind)) fail(400, 'INVALID_INPUT', 'Choose what this document is', { kind: 'required' });
    const label = input.label ? String(input.label).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || null : null;
    if (limited(`doc-up:${uid}`, 30, 3600_000)) fail(429, 'RATE_LIMITED', 'Too many uploads. Try again later.');
    const count = num((await liveDocs(uid).count('* as n').first())?.n);
    if (count >= MAX_DOCS) fail(409, 'LIMIT_REACHED', `You can keep up to ${MAX_DOCS} documents. Delete one first.`);
    const pol = await policy.get(strapi);
    const f = await blob.prepare(file, { maxBytes: pol.maxFileMb * 1_000_000 });
    const where = await blob.put(strapi, `creator-docs/${uid}`, f.buffer, f.mime);
    const at = new Date();
    try {
      const [row] = await knex()(T.DOC).insert({
        document_id: newDocId(), owner_user_id: uid, kind, label, filename: f.filename, mime: f.mime, bytes: f.buffer.length, content_hash: f.sha256,
        storage_provider: where.provider, storage_bucket: where.bucket, storage_key: where.key, created_at: at, updated_at: at, published_at: at,
      }).returning('*');
      return docView(row);
    } catch (e) {
      await blob.remove(strapi, where);
      throw e;
    }
  }

  async function ownDoc(uid, id) {
    if (!idOk(id)) notFound('Document not found');
    const d = await liveDocs(uid).where({ id: Number(id) }).first();
    if (!d) notFound('Document not found');
    return d;
  }
  async function removeDoc(user, id) {
    const d = await ownDoc(num(user.id), id);
    const at = new Date();
    await knex()(T.DOC).where({ id: d.id }).update({ deleted_at: at, updated_at: at });
    // The bytes go now; the row stays (download logs keep their filename).
    const gone = await blob.remove(strapi, { provider: d.storage_provider, bucket: d.storage_bucket, key: d.storage_key });
    if (gone) await knex()(T.DOC).where({ id: d.id }).update({ storage_key: '' });
    return { removed: true };
  }
  async function ownFile(user, id) {
    const d = await ownDoc(num(user.id), id);
    const buffer = await blob.read(strapi, { provider: d.storage_provider, bucket: d.storage_bucket, key: d.storage_key });
    if (!buffer) notFound('Document not found');
    return { buffer, mime: d.mime, filename: d.filename };
  }

  async function decide(user, requestId, action, input = {}) {
    const uid = num(user.id);
    if (!idOk(requestId)) notFound('Request not found');
    if (!['approve', 'decline', 'revoke'].includes(action)) fail(400, 'INVALID_INPUT', 'Unknown action');
    const pol = await policy.get(strapi);
    return strapi.db.transaction(async ({ trx }) => {
      const r = await knex(trx)(T.REQ).where({ id: Number(requestId), creator_user_id: uid }).forUpdate().first();
      if (!r) notFound('Request not found');
      const at = new Date();
      const st = statusOf(r);
      let patch;
      if (action === 'approve') {
        if (r.status !== 'PENDING') fail(409, 'STATE_CHANGED', 'This request was already answered');
        const wanted = [...new Set(arr(input.documentIds).map(String))];
        if (!wanted.length) fail(400, 'INVALID_INPUT', 'Choose at least one document to share', { documentIds: 'required' });
        const own = await liveDocs(uid, trx).whereIn('id', wanted.filter(idOk).map(Number)).select('id');
        if (own.length !== wanted.length) fail(400, 'INVALID_INPUT', 'Some documents are no longer on your profile', { documentIds: 'invalid' });
        patch = { status: 'APPROVED', document_ids: JSON.stringify(own.map((d) => d.id)), decided_at: at, decided_by: uid, access_expires_at: new Date(at.getTime() + pol.documentAccessDays * 86_400_000) };
      } else if (action === 'decline') {
        if (r.status !== 'PENDING') fail(409, 'STATE_CHANGED', 'This request was already answered');
        patch = { status: 'DECLINED', decided_at: at, decided_by: uid };
      } else {
        if (st !== 'APPROVED') fail(409, 'STATE_CHANGED', 'There is no active access to revoke');
        patch = { status: 'REVOKED', access_expires_at: at };
      }
      await knex(trx)(T.REQ).where({ id: r.id }).update({ ...patch, version: num(r.version) + 1, updated_at: at });
      await fact({
        type: 'creator.documents.decided', aggregateType: 'creator_document_request', aggregateId: String(r.id), aggregateVersion: num(r.version) + 1,
        actorUserId: uid, brandId: r.brand_id, data: { requestId: String(r.id), campaignId: r.campaign_id, status: patch.status },
      });
      return { id: String(r.id), status: patch.status, accessExpiresAt: iso(patch.access_expires_at ?? r.access_expires_at) };
    });
  }

  // ---------------------------------------------------------------- brand side
  async function campaignFor(user, campaignId, perm) {
    if (!/^[\w-]{1,80}$/.test(String(campaignId))) notFound('Campaign not found');
    const c = await docs(UID.CAMPAIGN).findOne({ documentId: String(campaignId), fields: ['documentId', 'brief', 'lifecycle'], populate: { brand: { fields: ['documentId', 'name'] } } });
    const role = c?.brand ? await roleFor(strapi, c.brand.documentId, num(user.id)) : null;
    if (!role || !roleCan(role, 'campaign.read')) notFound('Campaign not found');
    if (perm && !roleCan(role, perm)) fail(403, 'FORBIDDEN', 'Your role can’t request documents');
    return { c, role };
  }
  async function applicants(campaignId) {
    const rows = await docs(UID.APP).findMany({ filters: { campaign: { documentId: campaignId } }, fields: ['documentId', 'status'], populate: { profile: { fields: ['displayName'], populate: { user: { fields: ['id'] } } } }, limit: 2000 });
    return rows.filter((a) => a.profile?.user?.id);
  }

  /** Per applicant: which kinds they have on file, and the latest request with its files when live. */
  async function forCampaign(user, campaignId) {
    const { c, role } = await campaignFor(user, campaignId);
    const apps = await applicants(c.documentId);
    const uids = apps.map((a) => num(a.profile.user.id));
    const [docRows, reqRows, pol] = await Promise.all([
      uids.length ? knex()(T.DOC).whereIn('owner_user_id', uids).whereNull('deleted_at').select('id', 'owner_user_id', 'kind', 'label', 'filename', 'mime', 'bytes', 'created_at') : [],
      knex()(T.REQ).where({ campaign_id: c.documentId }).orderBy('created_at', 'desc'),
      policy.get(strapi),
    ]);
    const latest = new Map();
    for (const r of reqRows) if (!latest.has(num(r.creator_user_id))) latest.set(num(r.creator_user_id), r);
    const items = apps.map((a) => {
      const cu = num(a.profile.user.id);
      const theirs = docRows.filter((d) => num(d.owner_user_id) === cu);
      const r = latest.get(cu);
      const st = r ? statusOf(r) : null;
      const shared = st === 'APPROVED' ? new Set(arr(r.document_ids).map(Number)) : new Set();
      return {
        applicationId: a.documentId, applicationStatus: a.status, creatorName: a.profile.displayName,
        requestable: REQUESTABLE.includes(a.status),
        availableKinds: [...new Set(theirs.map((d) => d.kind))],
        request: r ? {
          id: String(r.id), status: st, kinds: arr(r.kinds), note: r.note ?? null, createdAt: iso(r.created_at), decidedAt: iso(r.decided_at), accessExpiresAt: iso(r.access_expires_at),
          files: theirs.filter((d) => shared.has(d.id)).map(docView),
        } : null,
      };
    });
    return { items, canRequest: roleCan(role, 'campaign.review'), documentAccessDays: pol.documentAccessDays, kinds: KINDS };
  }

  /** Ask one, several or all applicants. Skips anyone with a pending or live request. */
  async function create(user, campaignId, input = {}) {
    const uid = num(user.id);
    const { c } = await campaignFor(user, campaignId, 'campaign.review');
    const kinds = [...new Set(arr(input.kinds).map(String))];
    if (kinds.some((k) => !KINDS.includes(k))) fail(400, 'INVALID_INPUT', 'Unknown document type', { kinds: 'invalid' });
    const note = input.note ? String(input.note).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, 500) || null : null;
    const all = input.all === true;
    const wanted = all ? null : new Set(arr(input.applicationIds).map(String));
    if (!all && !wanted.size) fail(400, 'INVALID_INPUT', 'Choose who to ask', { applicationIds: 'required' });
    if (wanted && wanted.size > MAX_BULK) fail(400, 'INVALID_INPUT', `Up to ${MAX_BULK} creators at a time`, { applicationIds: 'too_many' });
    if (limited(`doc-req:${uid}`, 20, 3600_000)) fail(429, 'RATE_LIMITED', 'Too many requests. Try again later.');
    const apps = (await applicants(c.documentId)).filter((a) => (all || wanted.has(a.documentId)));
    if (!all && apps.length !== wanted.size) notFound('Application not found');
    return strapi.db.transaction(async ({ trx }) => {
      // One request batch per campaign at a time: no duplicate pending requests from double clicks.
      await knex(trx).raw('select pg_advisory_xact_lock(hashtext(?))', [`docreq:${c.documentId}`]);
      const existing = await knex(trx)(T.REQ).where({ campaign_id: c.documentId }).whereIn('status', ['PENDING', 'APPROVED']);
      const busy = new Set(existing.filter(isLive).map((r) => num(r.creator_user_id)));
      const at = new Date();
      let created = 0;
      const skipped = { notRequestable: 0, alreadyAsked: 0 };
      for (const a of apps) {
        const cu = num(a.profile.user.id);
        if (!REQUESTABLE.includes(a.status)) { skipped.notRequestable += 1; continue; }
        if (busy.has(cu)) { skipped.alreadyAsked += 1; continue; }
        const [row] = await knex(trx)(T.REQ).insert({
          document_id: newDocId(), brand_id: c.brand.documentId, campaign_id: c.documentId, application_id: a.documentId, creator_user_id: cu, requested_by: uid,
          kinds: JSON.stringify(kinds), note, status: 'PENDING', document_ids: JSON.stringify([]), version: 1, created_at: at, updated_at: at, published_at: at,
        }).returning(['id']);
        busy.add(cu);
        created += 1;
        await fact({
          type: 'creator.documents.requested', aggregateType: 'creator_document_request', aggregateId: String(row.id), aggregateVersion: 1,
          actorUserId: uid, brandId: c.brand.documentId, data: { requestId: String(row.id), campaignId: c.documentId, creatorUserId: String(cu) },
        });
      }
      return { created, skipped };
    });
  }

  async function brandRequest(user, requestId, perm, trx) {
    if (!idOk(requestId)) notFound('Request not found');
    const r = await knex(trx)(T.REQ).where({ id: Number(requestId) }).first();
    const role = r ? await roleFor(strapi, r.brand_id, num(user.id)) : null;
    if (!r || !roleCan(role, 'campaign.read')) notFound('Request not found');
    if (!roleCan(role, perm)) fail(403, 'FORBIDDEN', 'Your role can’t do this');
    return r;
  }

  async function cancel(user, requestId) {
    const r = await brandRequest(user, requestId, 'campaign.review');
    if (r.status !== 'PENDING') fail(409, 'STATE_CHANGED', 'The creator already answered this request');
    const at = new Date();
    const n = await knex()(T.REQ).where({ id: r.id, status: 'PENDING' }).update({ status: 'CANCELLED', decided_at: at, version: num(r.version) + 1, updated_at: at });
    if (!n) fail(409, 'STATE_CHANGED', 'The creator already answered this request');
    return { id: String(r.id), status: 'CANCELLED' };
  }

  /** One approved file, for a team member who may review applicants. Logged before it is sent. */
  async function brandFile(user, requestId, documentId) {
    const r = await brandRequest(user, requestId, 'campaign.review');
    if (statusOf(r) !== 'APPROVED') fail(410, 'ACCESS_ENDED', 'Access to these documents has ended. Ask the creator again.');
    if (!idOk(documentId) || !arr(r.document_ids).map(Number).includes(Number(documentId))) notFound('Document not found');
    const d = await knex()(T.DOC).where({ id: Number(documentId), owner_user_id: r.creator_user_id }).whereNull('deleted_at').first();
    if (!d) fail(410, 'DOCUMENT_REMOVED', 'The creator removed this document');
    if (limited(`doc-dl:${user.id}`, 120, 3600_000)) fail(429, 'RATE_LIMITED', 'Too many downloads. Try again later.');
    const buffer = await blob.read(strapi, { provider: d.storage_provider, bucket: d.storage_bucket, key: d.storage_key });
    if (!buffer) fail(410, 'DOCUMENT_REMOVED', 'The creator removed this document');
    const at = new Date();
    await knex()(T.LOG).insert({ document_id: newDocId(), request_id: r.id, document_ref: d.id, user_id: num(user.id), brand_id: r.brand_id, creator_user_id: r.creator_user_id, created_at: at, updated_at: at, published_at: at });
    return { buffer, mime: d.mime, filename: d.filename };
  }

  /** Notification lookups (ids only in the event; names read here). */
  async function noticeContext(requestId) {
    if (!idOk(requestId)) return null;
    const r = await knex()(T.REQ).where({ id: Number(requestId) }).first();
    if (!r) return null;
    const c = (await campaignsById([r.campaign_id])).get(r.campaign_id);
    const p = await docs(UID.PROFILE).findFirst({ filters: { user: { id: r.creator_user_id } }, fields: ['displayName'] });
    return { request: r, status: statusOf(r), campaignTitle: c?.brief?.title ?? null, brandName: c?.brand?.name ?? null, creatorName: p?.displayName ?? null };
  }

  /** Creator side of the link for a request notification. */
  async function isCreatorOf(user, requestId) {
    if (!idOk(requestId)) return false;
    return Boolean(await knex()(T.REQ).where({ id: Number(requestId), creator_user_id: num(user.id) }).first('id'));
  }

  return { mine, upload, removeDoc, ownFile, decide, forCampaign, create, cancel, brandFile, noticeContext, isCreatorOf };
}

async function guards(strapi) {
  if (strapi.db.config.connection.client !== 'postgres') return;
  const run = (sql) => strapi.db.connection.raw(sql).catch((e) => strapi.log.warn(`[files] ${sql.slice(0, 70)}…: ${e.message}`));
  await run('create index if not exists creator_docs_owner_idx on creator_documents (owner_user_id) where deleted_at is null');
  await run('create index if not exists creator_doc_req_campaign_idx on creator_document_requests (campaign_id, creator_user_id, created_at desc)');
  await run('create index if not exists creator_doc_req_creator_idx on creator_document_requests (creator_user_id, created_at desc)');
  await run("create unique index if not exists creator_doc_req_pending_uq on creator_document_requests (campaign_id, creator_user_id) where status = 'PENDING'");
  await run('create index if not exists creator_doc_dl_request_idx on creator_document_downloads (request_id, created_at desc)');
}

module.exports = { createDocuments, guards, KINDS, REQUESTABLE, statusOf, T };
