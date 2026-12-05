'use strict';

module.exports = {
  routes: [
    // Content plan import from CSV / Excel (validated preview, then create). See services/content-import.js.
    { method: 'POST', path: '/brands/:id/contents/import', handler: 'content-import.import' },
  ],
};
