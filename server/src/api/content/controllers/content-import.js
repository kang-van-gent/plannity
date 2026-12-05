'use strict';

/**
 * POST /api/brands/:id/contents/import  { data: { rows: [...], dryRun?: boolean } }
 * dryRun (default): validate only — the app's preview table. Otherwise the
 * valid rows are created as manual posts in this brand; invalid rows are skipped.
 * Rules live in services/content-import.js.
 */
const { requireBrand, fail } = require('../../../utils/brand-access');
const importer = require('../../../services/content-import');

module.exports = {
  async import(ctx) {
    const ok = await requireBrand(ctx, ctx.params.id, 'content.create');
    if (!ok) return;
    if (ok.brand.archivedAt) return fail(ctx, 403, 'FORBIDDEN', 'This brand is archived');
    const body = ctx.request.body?.data ?? ctx.request.body ?? {};
    const rows = body.rows;
    if (!Array.isArray(rows) || !rows.length) return fail(ctx, 400, 'INVALID_INPUT', 'No rows to import', { rows: 'required' });
    if (rows.length > importer.MAX_ROWS) return fail(ctx, 400, 'INVALID_INPUT', `At most ${importer.MAX_ROWS} rows per import`, { rows: 'too_many' });
    if (rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) return fail(ctx, 400, 'INVALID_INPUT', 'Invalid rows', { rows: 'invalid' });

    const args = { brandDocumentId: ok.brand.documentId, rows };
    if (body.dryRun !== false) {
      ctx.body = { data: await importer.check(strapi, args) };
      return;
    }
    const result = await importer.commit(strapi, { ...args, user: ctx.state.user });
    if (!result.created.length) return fail(ctx, 400, 'INVALID_INPUT', 'No valid rows to import', { rows: 'none_valid' });
    ctx.body = { data: result };
  },
};
