'use strict';

/**
 * Media library folders (plannity-context-cloudflare-r2.md §5, §10, §12).
 *
 *  - Any name people like (Thai included), nested up to MAX_DEPTH levels.
 *  - No two folders with the same name side by side (case-insensitive) — a
 *    unique siblingKey enforces it even under concurrent requests.
 *  - A folder can't be moved into itself or one of its own subfolders.
 *  - Folders exist only in the database: renaming or moving one never touches
 *    a stored file.
 *  - Deleting a folder that still holds files needs an explicit choice:
 *    move them up one level, or move them to the trash. Nothing is lost silently.
 */
const keys = require('./keys');
const { MediaError } = require('./errors');
const { record } = require('../activity');

const FOLDER = 'api::media.media-folder';
const ASSET = 'api::media.media-asset';
const MAX_DEPTH = 8;
const MAX_FOLDERS = 1000;
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** Display name: trimmed, single spaces, no slashes or control characters. */
function cleanName(value) {
  const name = String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw new MediaError('INVALID_INPUT', 'A folder name is required', { fieldErrors: { name: 'required' } });
  return name;
}
const normalized = (name) => name.toLocaleLowerCase('en');
const siblingKey = (brandId, parentUuid, name) => `${brandId}:${parentUuid ?? 'root'}:${normalized(name)}`;

const view = (f, counts = {}) => ({
  id: f.uuid,
  brandId: f.brand?.documentId ?? null,
  parentId: f.parentUuid ?? null,
  name: f.name,
  revision: f.revision ?? 1,
  fileCount: counts.files?.get(f.uuid) ?? 0,
  folderCount: counts.folders?.get(f.uuid) ?? 0,
  createdAt: iso(f.createdAt),
});

async function allOf(strapi, brandId) {
  return strapi.documents(FOLDER).findMany({ filters: { brand: { documentId: brandId } }, populate: { brand: { fields: ['documentId'] } }, sort: [{ name: 'asc' }], limit: MAX_FOLDERS + 50 });
}

async function find(strapi, uuid) {
  if (typeof uuid !== 'string' || uuid.length > 64) return null;
  return strapi.documents(FOLDER).findFirst({ filters: { uuid }, populate: { brand: { fields: ['documentId'] } } });
}

/** A folder of this brand, or NOT_FOUND (folders of other brands don't exist for the caller). */
async function inBrand(strapi, brandId, uuid) {
  const f = await find(strapi, uuid);
  if (!f || f.brand?.documentId !== brandId) throw new MediaError('NOT_FOUND', 'Folder not found');
  return f;
}

/** Number of ready files directly in each folder. */
async function fileCounts(strapi, brandId) {
  const rows = await strapi.db.query(ASSET).findMany({ where: { brand: { documentId: brandId }, status: 'ready', folderUuid: { $notNull: true } }, select: ['folderUuid'] });
  const out = new Map();
  for (const r of rows) out.set(r.folderUuid, (out.get(r.folderUuid) ?? 0) + 1);
  return out;
}

/** Every folder of a brand with its file and subfolder counts (brands have at most MAX_FOLDERS). */
async function list(strapi, brandId) {
  const [rows, files] = await Promise.all([allOf(strapi, brandId), fileCounts(strapi, brandId)]);
  const folders = new Map();
  for (const f of rows) if (f.parentUuid) folders.set(f.parentUuid, (folders.get(f.parentUuid) ?? 0) + 1);
  return rows.map((f) => view(f, { files, folders }));
}

/** Depth of a folder (top level = 1) and whether `ancestor` is on its path. */
function pathInfo(byId, uuid, ancestor = null) {
  let depth = 0;
  let cur = uuid;
  let hit = false;
  const seen = new Set();
  while (cur) {
    if (seen.has(cur)) return { depth: Infinity, hit: true }; // a cycle: treat as invalid
    seen.add(cur);
    if (cur === ancestor) hit = true;
    depth++;
    cur = byId.get(cur)?.parentUuid ?? null;
  }
  return { depth, hit };
}

function subtreeOf(rows, rootUuid) {
  const children = new Map();
  for (const f of rows) if (f.parentUuid) children.set(f.parentUuid, [...(children.get(f.parentUuid) ?? []), f.uuid]);
  const out = [];
  const stack = [rootUuid];
  while (stack.length) {
    const u = stack.pop();
    out.push(u);
    stack.push(...(children.get(u) ?? []));
  }
  return out;
}

const isUnique = (e) => /unique|duplicate|SQLITE_CONSTRAINT/i.test(`${e?.message} ${e?.code} ${e?.details?.errors?.map?.((x) => x.message).join(' ') ?? ''}`);
const taken = () => new MediaError('CONFLICT', 'There is already a folder with this name here.', { fieldErrors: { name: 'taken' } });

async function create(strapi, { brand, user, input }) {
  const body = input && typeof input === 'object' ? input : {};
  const name = cleanName(body.name);
  const parentUuid = body.parentId ? String(body.parentId) : null;
  const rows = await allOf(strapi, brand.documentId);
  if (rows.length >= MAX_FOLDERS) throw new MediaError('CONFLICT', `A brand can have up to ${MAX_FOLDERS} folders.`);
  const byId = new Map(rows.map((f) => [f.uuid, f]));
  if (parentUuid) {
    if (!byId.has(parentUuid)) throw new MediaError('NOT_FOUND', 'Folder not found');
    if (pathInfo(byId, parentUuid).depth >= MAX_DEPTH) throw new MediaError('CONFLICT', `Folders can be nested up to ${MAX_DEPTH} levels.`, { fieldErrors: { parentId: 'too_deep' } });
  }
  const key = siblingKey(brand.documentId, parentUuid, name);
  if (rows.some((f) => f.siblingKey === key)) throw taken();
  let created;
  try {
    created = await strapi.documents(FOLDER).create({
      data: { uuid: keys.uuid(), brand: brand.documentId, parentUuid, name, siblingKey: key, revision: 1, addedBy: user.id },
      populate: { brand: { fields: ['documentId'] } },
    });
  } catch (e) {
    if (isUnique(e)) throw taken();
    throw e;
  }
  await record(strapi, { brandId: brand.documentId, actor: user, action: 'media.folder_created', entityType: 'media', entityId: created.uuid, entityTitle: name });
  return view(created);
}

/** Rename and/or move ({ name?, parentId? (null = top level), revision }). */
async function update(strapi, { folder, user, input }) {
  const body = input && typeof input === 'object' ? input : {};
  const revision = Number(body.revision);
  if (!Number.isInteger(revision)) throw new MediaError('INVALID_INPUT', 'revision is required', { fieldErrors: { revision: 'required' } });
  const brandId = folder.brand.documentId;
  const name = body.name !== undefined ? cleanName(body.name) : folder.name;
  const parentUuid = body.parentId !== undefined ? (body.parentId ? String(body.parentId) : null) : folder.parentUuid ?? null;
  if (name === folder.name && parentUuid === (folder.parentUuid ?? null)) return view(folder);

  const rows = await allOf(strapi, brandId);
  const byId = new Map(rows.map((f) => [f.uuid, f]));
  if (parentUuid) {
    if (!byId.has(parentUuid)) throw new MediaError('NOT_FOUND', 'Folder not found');
    if (parentUuid === folder.uuid || pathInfo(byId, parentUuid, folder.uuid).hit) {
      throw new MediaError('CONFLICT', 'A folder can’t be moved into itself.', { fieldErrors: { parentId: 'cycle' } });
    }
    // Depth after the move: parent's depth + the height of this folder's own subtree.
    const height = Math.max(...subtreeOf(rows, folder.uuid).map((u) => pathInfo(byId, u).depth - pathInfo(byId, folder.uuid).depth + 1));
    if (pathInfo(byId, parentUuid).depth + height > MAX_DEPTH) throw new MediaError('CONFLICT', `Folders can be nested up to ${MAX_DEPTH} levels.`, { fieldErrors: { parentId: 'too_deep' } });
  }
  const key = siblingKey(brandId, parentUuid, name);
  if (rows.some((f) => f.siblingKey === key && f.uuid !== folder.uuid)) throw taken();
  let count;
  try {
    ({ count } = await strapi.db.query(FOLDER).updateMany({ where: { uuid: folder.uuid, revision }, data: { name, parentUuid, siblingKey: key, revision: revision + 1 } }));
  } catch (e) {
    if (isUnique(e)) throw taken();
    throw e;
  }
  if (!count) throw new MediaError('CONFLICT', 'This folder was changed by someone else. Reload and try again.');

  // Two people moving folders into each other at the same moment: undo ours.
  if (parentUuid) {
    const after = new Map((await allOf(strapi, brandId)).map((f) => [f.uuid, f]));
    if (pathInfo(after, parentUuid, folder.uuid).hit) {
      await strapi.db.query(FOLDER).updateMany({ where: { uuid: folder.uuid }, data: { parentUuid: folder.parentUuid ?? null, siblingKey: folder.siblingKey, name: folder.name } });
      throw new MediaError('CONFLICT', 'A folder can’t be moved into itself.', { fieldErrors: { parentId: 'cycle' } });
    }
  }
  const changes = [];
  if (name !== folder.name) changes.push({ field: 'folderName', from: folder.name, to: name });
  if (parentUuid !== (folder.parentUuid ?? null)) changes.push({ field: 'folder', from: byId.get(folder.parentUuid)?.name ?? null, to: byId.get(parentUuid)?.name ?? null });
  await record(strapi, { brandId, actor: user, action: name !== folder.name ? 'media.folder_renamed' : 'media.folder_moved', entityType: 'media', entityId: folder.uuid, entityTitle: name, changes });
  const fresh = await find(strapi, folder.uuid);
  return view(fresh);
}

/** A free name among the destination's folders: "Name", "Name (2)", "Name (3)"… */
function freeName(rows, brandId, parentUuid, name, except) {
  for (let i = 1; i < 1000; i++) {
    const candidate = i === 1 ? name : `${name.slice(0, 74)} (${i})`;
    const key = siblingKey(brandId, parentUuid, candidate);
    if (!rows.some((f) => f.siblingKey === key && f.uuid !== except)) return { name: candidate, key };
  }
  return { name: `${name.slice(0, 60)} ${Date.now()}`, key: siblingKey(brandId, parentUuid, `${name.slice(0, 60)} ${Date.now()}`) };
}

/**
 * Deletes a folder. Without files anywhere inside, it (and its empty subfolders)
 * just go. With files, `files` must say what happens to them:
 *   move  → its files and subfolders move up one level (names kept unique)
 *   trash → every file inside goes to the trash; the folders are removed
 */
async function remove(strapi, { folder, user, files }) {
  const brandId = folder.brand.documentId;
  const rows = await allOf(strapi, brandId);
  const subtree = subtreeOf(rows, folder.uuid);
  const inside = await strapi.db.query(ASSET).count({ where: { brand: { documentId: brandId }, status: 'ready', folderUuid: { $in: subtree } } });
  const parent = folder.parentUuid ?? null;
  if (inside && !['move', 'trash'].includes(files)) {
    throw new MediaError('FOLDER_NOT_EMPTY', 'This folder still has files. Choose whether to move them out or to the trash.', { fieldErrors: { files: String(inside) } });
  }
  const q = strapi.db.query(ASSET);
  if (files === 'move') {
    // Direct children move up; deeper folders keep their structure.
    for (const child of rows.filter((f) => f.parentUuid === folder.uuid)) {
      const { name, key } = freeName(rows, brandId, parent, child.name, child.uuid);
      await strapi.db.query(FOLDER).updateMany({ where: { uuid: child.uuid }, data: { parentUuid: parent, name, siblingKey: key, revision: (child.revision ?? 1) + 1 } });
      rows.push({ ...child, parentUuid: parent, name, siblingKey: key });
    }
    await q.updateMany({ where: { brand: { documentId: brandId }, folderUuid: folder.uuid }, data: { folderUuid: parent } });
    await strapi.db.query(FOLDER).deleteMany({ where: { uuid: folder.uuid } });
  } else {
    if (files === 'trash') {
      await q.updateMany({ where: { brand: { documentId: brandId }, status: 'ready', folderUuid: { $in: subtree } }, data: { status: 'trashed', trashedAt: new Date() } });
    }
    // Files already in the trash lose the folder (a restore puts them at the top level).
    await q.updateMany({ where: { brand: { documentId: brandId }, folderUuid: { $in: subtree } }, data: { folderUuid: null } });
    await strapi.db.query(FOLDER).deleteMany({ where: { uuid: { $in: subtree } } });
  }
  await record(strapi, {
    brandId, actor: user, action: 'media.folder_deleted', entityType: 'media', entityId: folder.uuid, entityTitle: folder.name,
    changes: inside ? [{ field: 'files', from: inside, to: files === 'move' ? 'moved' : 'trashed' }] : [],
  });
  return { id: folder.uuid, deleted: true, files: inside, handled: inside ? files : null };
}

module.exports = { list, create, update, remove, find, inBrand, cleanName, siblingKey, pathInfo, subtreeOf, freeName, MAX_DEPTH, MAX_FOLDERS, FOLDER };
