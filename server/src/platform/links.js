'use strict';

/**
 * Safe resource links (00-shared-integration-contract.md §4). Notifications, chat and
 * admin never build URLs themselves: they ask here, and get an in-app path only if the
 * actor may open the resource RIGHT NOW (null otherwise, so a stale or foreign link
 * reveals nothing). Paths are relative; the app prefixes its own origin.
 */
const { roleFor } = require('../utils/brand-access');
const { roleCan } = require('../utils/permissions');

const UID = {
  content: 'api::content.content',
  brand: 'api::brand.brand',
  campaign: 'api::campboard.campaign',
  assignment: 'api::campboard.campaign-assignment',
  feedback: 'api::feedback.feedback',
};

async function brandPerm(strapi, userId, brandId, perm) {
  return Boolean(brandId && roleCan(await roleFor(strapi, brandId, userId), perm));
}

const RESOLVERS = {
  async brand(strapi, actor, id) {
    return (await brandPerm(strapi, actor.id, id, 'brand.read')) ? `/app/brands/${id}` : null;
  },
  async content(strapi, actor, id) {
    const row = await strapi.documents(UID.content).findOne({ documentId: id, fields: ['documentId'], populate: { brand: { fields: ['documentId'] } } });
    return row && (await brandPerm(strapi, actor.id, row.brand?.documentId, 'content.read')) ? `/app/content/${id}` : null;
  },
  async campaign(strapi, actor, id) {
    const row = await strapi.documents(UID.campaign).findOne({ documentId: id, fields: ['documentId'], populate: { brand: { fields: ['documentId'] } } });
    return row && (await brandPerm(strapi, actor.id, row.brand?.documentId, 'campaign.read')) ? `/app/campaigns/${id}` : null;
  },
  async assignment(strapi, actor, id) {
    const row = await strapi.documents(UID.assignment).findOne({
      documentId: id, fields: ['documentId'],
      populate: { brand: { fields: ['documentId'] }, profile: { populate: { user: { fields: ['id'] } } } },
    });
    if (!row) return null;
    const isCreator = row.profile?.user?.id === actor.id;
    return isCreator || (await brandPerm(strapi, actor.id, row.brand?.documentId, 'campaign.read')) ? `/app/assignments/${id}` : null;
  },
  async feedback(strapi, actor, id) {
    const row = await strapi.documents(UID.feedback).findOne({ documentId: id, fields: ['documentId'], populate: { owner: { fields: ['id'] } } });
    return row?.owner?.id === actor.id ? `/app/feedback/${id}` : null;
  },
};

/** resourceRef = { type, id }. Unknown types and any lookup error resolve to null. */
async function resolveResourceLink(strapi, actor, resourceRef) {
  const fn = RESOLVERS[resourceRef?.type];
  if (!fn || !actor?.id || !resourceRef.id) return null;
  try { return await fn(strapi, actor, String(resourceRef.id)); } catch { return null; }
}

module.exports = { resolveResourceLink, RESOLVER_TYPES: Object.keys(RESOLVERS) };
