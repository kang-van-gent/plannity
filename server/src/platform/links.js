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
  invitation: 'api::brand-invitation.brand-invitation',
  application: 'api::campboard.campaign-application',
  profile: 'api::campboard.creator-profile',
  order: 'api::payment-order.payment-order',
  grant: 'api::reward.reward-grant',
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
  /** The team page of a brand the actor still belongs to. */
  async channels(strapi, actor, id) {
    return (await brandPerm(strapi, actor.id, id, 'brand.read')) ? `/app/brands/${id}/channels` : null;
  },
  async team(strapi, actor, id) {
    return (await brandPerm(strapi, actor.id, id, 'member.read')) ? `/app/brands/${id}/team` : null;
  },
  /** A still-pending invitation addressed to the actor's email: answered from the brands page banner. */
  async invitation(strapi, actor, id) {
    const inv = await strapi.documents(UID.invitation).findOne({ documentId: id, fields: ['email', 'status', 'expiresAt'] });
    if (!inv || inv.status !== 'pending' || new Date(inv.expiresAt) < new Date()) return null;
    const u = await strapi.db.query('plugin::users-permissions.user').findOne({ where: { id: actor.id }, select: ['email'] });
    return u?.email && u.email.toLowerCase() === String(inv.email).toLowerCase() ? '/app/brands' : null;
  },
  /** Creator side of a campaign: open while listed, or while the actor has an application on it. */
  async listing(strapi, actor, id) {
    const c = await strapi.documents(UID.campaign).findOne({ documentId: id, fields: ['lifecycle', 'moderationHidden'] });
    if (!c) return null;
    if (['RECRUITING', 'ACTIVE'].includes(c.lifecycle) && !c.moderationHidden) return `/app/campboard/${id}`;
    const mine = await strapi.documents(UID.application).findFirst({ filters: { campaign: { documentId: id }, profile: { user: { id: actor.id } } }, fields: ['id'] });
    return mine ? `/app/campboard/${id}` : null;
  },
  async creator_profile(strapi, actor, id) {
    const p = await strapi.documents(UID.profile).findOne({ documentId: id, fields: ['documentId'], populate: { user: { fields: ['id'] } } });
    return p?.user?.id === actor.id ? '/app/creator/profile' : null;
  },
  async order(strapi, actor, id) {
    const o = await strapi.documents(UID.order).findOne({ documentId: id, fields: ['kind'], populate: { user: { fields: ['id'] } } });
    if (o?.user?.id !== actor.id) return null;
    return !o.kind || o.kind === 'credits' ? '/app/credits' : '/app/plan';
  },
  /** Creator → their documents; brand team → the campaign's applicants. */
  async document_request(strapi, actor, id) {
    if (!/^\d{1,12}$/.test(String(id))) return null;
    const r = await strapi.db.connection('creator_document_requests').where({ id: Number(id) }).first('creator_user_id', 'brand_id', 'campaign_id');
    if (!r) return null;
    if (Number(r.creator_user_id) === Number(actor.id)) return '/app/creator/profile?tab=documents';
    return (await brandPerm(strapi, actor.id, r.brand_id, 'campaign.read')) ? `/app/campaigns/${r.campaign_id}?tab=applicants` : null;
  },
  async conversation(strapi, actor, id) {
    return (await require('../chat/service').createChat(strapi).canRead(actor, id)) ? `/app/messages/${id}` : null;
  },
  async reward(strapi, actor, id) {
    const g = await strapi.documents(UID.grant).findOne({ documentId: id, fields: ['beneficiaryId'] });
    return g && String(g.beneficiaryId) === String(actor.id) ? '/app/rewards?tab=my-rewards' : null;
  },
  /** Invitation: the creator opens the campaign (with the invitation); the brand team opens its campaign. */
  async campaign_invitation(strapi, actor, id) {
    const i = await strapi.documents('api::campboard.campaign-invitation').findOne({ documentId: id, fields: ['campaignId', 'brandId', 'creatorUserId', 'status'] });
    if (!i) return null;
    if (String(i.creatorUserId) === String(actor.id)) return `/app/campboard/${i.campaignId}?invite=${encodeURIComponent(id)}`;
    return (await brandPerm(strapi, actor.id, i.brandId, 'campaign.read')) ? `/app/campaigns/${i.campaignId}?tab=invitations` : null;
  },
  /** Transfer proposal: the destination brand's billing owner answers it; the proposing staff member follows it in the console. */
  async campaign_transfer(strapi, actor, id) {
    const t = await strapi.documents('api::campboard.campaign-transfer').findOne({ documentId: id, fields: ['destinationBrandId', 'requestedBy'] });
    if (!t) return null;
    const b = await strapi.documents('api::brand.brand').findOne({ documentId: t.destinationBrandId, fields: ['documentId'], populate: { owner: { fields: ['id'] } } });
    if (b?.owner?.id === actor.id) return `/app/transfers/${id}`;
    if (String(t.requestedBy) === String(actor.id)) {
      const staff = await require('./guard').staffFor(strapi, actor.id).catch(() => null);
      if (require('./permissions').staffCan(staff, 'platform.campaign.transfer')) return '/admin/campboard-transfers';
    }
    return null;
  },
  /** Staff work (review case, ticket, payment…): only while the reader is still staff allowed to do it. */
  staff_work: (strapi, actor, id) => require('./staff-alerts').resolveLink(strapi, actor, id),
  /** Announcement board: only while the notice is live and the user is in its audience. */
  async announcement(strapi, actor, id) {
    const a = await strapi.documents('api::announcement.announcement').findOne({ documentId: id });
    return a && (await require('../announcements/service').createAnnouncements(strapi).eligible(actor, a)) ? `/app/news?id=${encodeURIComponent(id)}` : null;
  },
};

/** resourceRef = { type, id }. Unknown types and any lookup error resolve to null. */
async function resolveResourceLink(strapi, actor, resourceRef) {
  const fn = RESOLVERS[resourceRef?.type];
  if (!fn || !actor?.id || !resourceRef.id) return null;
  try { return await fn(strapi, actor, String(resourceRef.id)); } catch { return null; }
}

module.exports = { resolveResourceLink, RESOLVER_TYPES: Object.keys(RESOLVERS) };
