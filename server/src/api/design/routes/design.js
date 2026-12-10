'use strict';

// The palette is edited in the staff console (/api/admin/design/*); this is the read-only public copy.
module.exports = {
  routes: [
    { method: 'GET', path: '/design/theme', handler: 'design.theme', config: { auth: false } },
  ],
};
