'use strict';

/** GET /api/design/theme: the site's colour palette (public, no sign-in). */
module.exports = {
  async theme(ctx) {
    ctx.set('Cache-Control', 'public, max-age=30');
    ctx.body = { data: await require('../../../platform/design').publicTheme(strapi) };
  },
};
