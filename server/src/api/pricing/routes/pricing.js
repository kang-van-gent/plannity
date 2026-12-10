'use strict';

// Plan tiers are managed in the staff console (/api/admin/pricing/*); this is the read-only public list.
module.exports = {
  routes: [
    { method: 'GET', path: '/billing/catalog', handler: 'pricing.catalog', config: { auth: false } },
  ],
};
