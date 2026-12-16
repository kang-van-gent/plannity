'use strict';

/**
 * Authoritative server events (spec §4: "emit success events only after commit").
 *
 * Database lifecycles run INSIDE the write's transaction and append a `product.activity` fact
 * to the shared outbox, so the fact exists only if the change committed. The outbox consumer
 * below turns it into an analytics row after commit, using a deterministic event id, so
 * redelivery never double-counts. A failing analytics consumer never undoes the change.
 *
 * Existing domain facts (campaign.published, campaign.application.created,
 * brand.membership.changed) are consumed directly instead of adding a second producer.
 *
 * Nothing here reads request bodies: only ids, enums and status values.
 */
const crypto = require('node:crypto');
const { createEvent } = require('../platform/outbox');
const { flag } = require('../platform/capabilities');
const C = require('./catalog');
const ingest = require('./ingest');

const UID = {
  USER: 'plugin::users-permissions.user',
  BRAND: 'api::brand.brand',
  CONTENT: 'api::content.content',
  TASK: 'api::task.task',
  INVITE: 'api::brand-invitation.brand-invitation',
  SOCIAL: 'api::social-connection.social-connection',
  DEST: 'api::publish-destination.publish-destination',
  CAMPAIGN: 'api::campboard.campaign',
  APPLICATION: 'api::campboard.campaign-application',
  PROFILE: 'api::campboard.creator-profile',
  SHORTLIST: 'api::campboard.creator-shortlist',
  INVITATION: 'api::campboard.campaign-invitation',
};

/** entityType → how to find its brand (link table, fk column). */
const BRAND_LINK = {
  content: ['contents_brand_lnk', 'content_id'],
  task: ['tasks_brand_lnk', 'task_id'],
  publish_destination: ['publish_destinations_brand_lnk', 'publish_destination_id'],
  social_connection: ['social_connections_brand_lnk', 'social_connection_id'],
  campaign: ['cb_campaigns_brand_lnk', 'campaign_id'],
  invitation: ['brand_invitations_brand_lnk', 'brand_invitation_id'],
};

/** Stable id for "the same outcome" so retries / repeated saves collapse into one event. */
const stableId = (...parts) => {
  const h = crypto.createHash('sha256').update(parts.join('|')).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const bucket10 = () => Math.floor(Date.now() / 600_000);

/** The signed-in user (and analytics session) of the HTTP request that caused this write, if any. */
function requestActor(strapi) {
  try {
    const ctx = strapi.requestContext.get();
    const sid = ctx?.request?.headers?.['x-analytics-session'];
    return { actorId: ctx?.state?.user?.id ?? null, sessionId: typeof sid === 'string' && ingest.UUID.test(sid) ? sid : null };
  } catch { return { actorId: null, sessionId: null }; }
}

const rel = (v) => (v && typeof v === 'object' ? v.id ?? v.documentId ?? null : v ?? null);
const has = (data, ...keys) => keys.some((k) => data && Object.prototype.hasOwnProperty.call(data, k));
const CONTENT_FIELDS = ['title', 'caption', 'pillar', 'objective', 'platform', 'format', 'cta', 'hashtags', 'scheduledDate', 'scheduledTime', 'notes', 'imagePrompt', 'designBrief'];

/** Pure mapping: lifecycle → activity input(s). Exported for tests. */
function activityFor(uid, action, data = {}, row = {}, before = null) {
  if (!row?.id) return [];
  const out = [];
  const add = (name, entityType, extra = {}) => out.push({ name, entityType, entityRowId: row.id, entityId: row.documentId ?? null, ...extra });
  switch (uid) {
    case UID.USER:
      if (action === 'afterCreate') add('signup_completed', 'user', { actorId: row.id, props: { auth_method: row.provider === 'local' || !row.provider ? 'email' : String(row.provider) }, dedupe: `signup:${row.id}` });
      break;
    case UID.BRAND:
      if (action === 'afterCreate') add('brand_created', 'brand', { brandId: row.documentId, props: { onboarding_version: 1 }, dedupe: `brand:${row.id}` });
      break;
    case UID.CONTENT: {
      const platform = row.platform ?? before?.platform;
      if (action === 'afterCreate') { add('content_created', 'content', { props: { platform, creation_method: row.source === 'ai' ? 'ai' : 'manual' }, dedupe: `content:${row.id}` }); break; }
      if (action === 'afterDelete') { add('content_deleted', 'content', { props: { platform }, dedupe: `content-del:${row.id}` }); break; }
      if (action !== 'afterUpdate') break;
      if (has(data, 'archivedAt') && data.archivedAt && !before?.archived_at) { add('content_deleted', 'content', { props: { platform }, dedupe: `content-del:${row.id}` }); break; }
      if (has(data, 'status') && before && data.status && data.status !== before.status) {
        add('content_status_changed', 'content', { props: { old_status: before.status, new_status: data.status } });
        if (data.status === 'scheduled') add('content_scheduled', 'content', { props: { platform } });
      } else if (has(data, ...CONTENT_FIELDS)) add('content_updated', 'content', { props: { platform }, dedupe: `content-upd:${row.id}:${bucket10()}`, actorScoped: true });
      break;
    }
    case UID.TASK: {
      if (row.type && row.type !== 'design') break;
      if (action === 'afterCreate') { add('brief_created', 'task', { props: { status: row.status ?? 'todo' }, assignment: true, dedupe: `brief:${row.id}` }); break; }
      if (action !== 'afterUpdate') break;
      if (has(data, 'assignee') && before !== null) add('brief_assigned', 'task', { assignment: true });
      if (has(data, 'status') && data.status === 'completed' && before?.status !== 'completed') add('brief_completed', 'task', { props: {}, dedupe: `brief-done:${row.id}` });
      else if (has(data, 'status') && before && data.status !== before.status) add('brief_updated', 'task', { props: { status: data.status } });
      break;
    }
    case UID.INVITE:
      if (action === 'afterCreate') add('invitation_sent', 'invitation', { props: { member_role: row.role }, dedupe: `invite:${row.id}` });
      if (action === 'afterUpdate' && data.status === 'accepted' && before?.status !== 'accepted') add('invitation_accepted', 'invitation', { props: { member_role: row.role ?? before?.role }, dedupe: `invite-ok:${row.id}` });
      break;
    case UID.SOCIAL:
      if ((action === 'afterCreate' && (row.status ?? 'connected') === 'connected') || (action === 'afterUpdate' && data.status === 'connected' && before?.status !== 'connected')) {
        add('facebook_connected', 'social_connection', { props: { platform: row.platform ?? before?.platform }, dedupe: `social:${row.id}:${new Date().toISOString().slice(0, 10)}` });
      }
      break;
    case UID.DEST: {
      const status = data.status;
      if (!status || (before && before.status === status)) break;
      const platform = row.platform ?? before?.platform;
      const mode = row.mode ?? before?.mode ?? 'manual';
      const attempt = row.scheduledAt ?? before?.scheduled_at ?? '';
      if (status === 'scheduled') add('post_publish_requested', 'publish_destination', { props: { platform, mode }, dedupe: `post-req:${row.id}:${attempt}` });
      if (status === 'published') add('post_published', 'publish_destination', { props: { platform, mode }, dedupe: `post-ok:${row.id}` });
      if (status === 'failed') add('post_publish_failed', 'publish_destination', { props: { platform, error_code: C.normalizeKey(row.lastErrorCode ?? data.lastErrorCode ?? 'unknown') || 'unknown', retryable: false }, dedupe: `post-fail:${row.id}:${attempt}` });
      break;
    }
    case UID.CAMPAIGN:
      if (action === 'afterCreate') add('campaign_created', 'campaign', { props: { from_template: Boolean(row.templateId) }, dedupe: `campaign:${row.id}` });
      break;
    case UID.SHORTLIST:
      if (action === 'afterCreate') add('creator_shortlisted', 'creator_shortlist', { brandId: row.brandId ?? null, props: {}, dedupe: `shortlist:${row.id}` });
      break;
    case UID.INVITATION:
      if (action === 'afterCreate') add('creator_invitation_sent', 'campaign_invitation', { brandId: row.brandId ?? null, props: {}, dedupe: `invite-sent:${row.id}` });
      if (action === 'afterUpdate' && before && data.status && data.status !== before.status) {
        if (data.status === 'ACCEPTED') add('creator_invitation_accepted', 'campaign_invitation', { brandId: row.brandId ?? null, props: {}, dedupe: `invite-acc:${row.id}` });
        if (data.status === 'DECLINED') add('creator_invitation_declined', 'campaign_invitation', { brandId: row.brandId ?? null, props: {}, dedupe: `invite-dec:${row.id}` });
      }
      break;
    case UID.APPLICATION:
      if (action === 'afterUpdate' && data.status && before && data.status !== before.status) add('campaign_application_status_changed', 'campaign_application', { props: { status: data.status } });
      break;
    case UID.PROFILE:
      if (action === 'afterUpdate' && data.status === 'ACTIVE' && before && before.status !== 'ACTIVE') add('creator_profile_completed', 'creator_profile', { props: {}, dedupe: `profile:${row.id}` });
      if (action === 'afterUpdate' && data.directoryVisibility === 'DISCOVERABLE' && before && before.directory_visibility !== 'DISCOVERABLE') add('creator_directory_opted_in', 'creator_profile', { props: {}, dedupe: `optin:${row.id}:${new Date().toISOString().slice(0, 10)}` });
      break;
    default:
  }
  return out;
}

/** Old values needed to tell what changed (read before the update; committed state). */
const BEFORE = {
  [UID.CONTENT]: ['contents', ['status', 'platform', 'archived_at']],
  [UID.TASK]: ['tasks', ['status', 'type']],
  [UID.INVITE]: ['brand_invitations', ['status', 'role']],
  [UID.SOCIAL]: ['social_connections', ['status', 'platform']],
  [UID.DEST]: ['publish_destinations', ['status', 'platform', 'mode', 'scheduled_at']],
  [UID.APPLICATION]: ['cb_campaign_applications', ['status']],
  [UID.PROFILE]: ['cb_creator_profiles', ['status', 'directory_visibility']],
  [UID.INVITATION]: ['cb_campaign_invitations', ['status']],
};

function subscribe(strapi) {
  const append = async (inputs, actor) => {
    for (const a of inputs) {
      try {
        const data = {
          name: a.name, entityType: a.entityType, entityRowId: String(a.entityRowId), entityId: a.entityId ? String(a.entityId) : null,
          actorId: a.actorId ? String(a.actorId) : actor.actorId ? String(actor.actorId) : null, sessionId: actor.sessionId,
          brandId: a.brandId ?? null, props: a.props ?? {}, dedupe: a.dedupe ? `${a.dedupe}${a.actorScoped ? `:${actor.actorId ?? ''}` : ''}` : null, assignment: Boolean(a.assignment),
        };
        await require('../platform').events(strapi).append(createEvent({ type: 'product.activity', aggregateType: a.entityType, aggregateId: String(a.entityRowId), actorUserId: data.actorId, data }));
      } catch (e) {
        strapi.log.warn(`[analytics] could not queue ${a.name}: ${e.message}`);
      }
    }
  };
  const before = async (event) => {
    if (!flag('analytics_enabled')) return;
    const spec = BEFORE[event.model.uid];
    if (!spec) return;
    try {
      const where = event.params?.where;
      const id = where?.id ?? null;
      const docId = where?.documentId ?? null;
      if (!id && !docId) return;
      const q = strapi.db.connection(spec[0]).first(spec[1]);
      event.state = { ...(event.state ?? {}), analyticsBefore: (await (id ? q.where({ id }) : q.where({ document_id: docId }))) ?? null };
    } catch { /* missing old values only means fewer change events */ }
  };
  const after = async (event) => {
    if (!flag('analytics_enabled')) return;
    const inputs = activityFor(event.model.uid, event.action, event.params?.data ?? {}, event.result ?? {}, event.state?.analyticsBefore ?? null);
    if (inputs.length) await append(inputs, requestActor(strapi));
  };
  const models = Object.values(UID);
  strapi.db.lifecycles.subscribe({ models, beforeUpdate: before, afterCreate: after, afterUpdate: after, afterDelete: after });
}

/** product.activity + selected domain facts → analytics rows (after commit, idempotent). */
function consumer() {
  return {
    key: 'analytics.events',
    types: ['product.activity', 'campaign.published', 'campaign.application.created', 'brand.membership.changed', 'campaign.review.opened', 'campaign.application.reviewed', 'campaign.transfer.proposed', 'campaign.transfer.answered', 'campaign.transfer.completed', 'campaign.transfer.failed'],
    enabled: () => flag('analytics_enabled'),
    async handle(env, { strapi }) {
      const knex = strapi.db.connection;
      const d = env.data ?? {};
      const base = { occurredAt: env.occurredAt, actorId: d.actorId ?? env.actorUserId ?? null, sessionId: d.sessionId ?? null };
      if (env.type === 'campaign.published') {
        const n = await ingest.record(strapi, { ...base, eventId: stableId('campaign-pub', d.campaignId), name: 'campaign_published', brandId: env.brandId ?? null, entityType: 'campaign', entityId: d.campaignId, props: {} });
        // Growth spec §11: an Agency that received a transferred campaign now publishes its own.
        const received = env.brandId ? await strapi.documents('api::campboard.campaign-transfer').count({ filters: { destinationBrandId: env.brandId, status: 'COMPLETED', campaignId: { $ne: d.campaignId } } }).catch(() => 0) : 0;
        if (received) await ingest.record(strapi, { ...base, eventId: stableId('agency-repeat', d.campaignId), name: 'agency_repeat_campaign_published', brandId: env.brandId, entityType: 'campaign', entityId: d.campaignId, props: {} });
        return n;
      }
      if (env.type === 'campaign.application.created') return ingest.record(strapi, { ...base, eventId: stableId('application', d.applicationId), name: 'campaign_application_submitted', brandId: env.brandId ?? null, entityType: 'campaign_application', entityId: d.applicationId, props: { quick_apply: d.quickApply === true, new_creator: d.newCreator === true } });
      if (env.type === 'campaign.review.opened') return ingest.record(strapi, { ...base, actorId: null, eventId: env.id, name: 'agency_review_opened', brandId: env.brandId ?? null, entityType: 'campaign', entityId: d.campaignId, props: {} });
      if (env.type === 'campaign.application.reviewed') {
        const actor = d.actorType === 'brand' ? 'brand' : 'reviewer';
        const common = { ...base, brandId: env.brandId ?? null, entityType: 'campaign_application', entityId: d.applicationId };
        if (d.action === 'overlap') return ingest.record(strapi, { ...common, eventId: env.id, name: 'applicant_overlap_marked', props: { actor } });
        if (!['shortlist', 'select', 'reject', 'reopen'].includes(d.action)) return 0;
        await ingest.record(strapi, { ...common, eventId: env.id, name: 'agency_applicant_reviewed', props: { outcome: d.action, actor } });
        if (d.action === 'select' || d.action === 'reject') return ingest.record(strapi, { ...common, eventId: stableId('result', d.applicationId, env.aggregateVersion ?? env.id), name: 'application_result_resolved', props: { result_type: d.action === 'select' ? 'selected' : 'not_selected' } });
        return 1;
      }
      if (env.type.startsWith('campaign.transfer.')) {
        const name = env.type === 'campaign.transfer.answered' ? (d.status === 'ACCEPTED' ? 'campaign_transfer_accepted' : null) : `campaign_transfer_${env.type.split('.').pop()}`;
        if (!name) return 0;
        return ingest.record(strapi, { ...base, eventId: env.id, name, brandId: env.brandId ?? null, entityType: 'campaign', entityId: d.campaignId, props: name === 'campaign_transfer_failed' ? { reason_code: C.normalizeKey(String(d.reasonCode ?? 'unknown').toLowerCase()) || 'unknown' } : {} });
      }
      if (env.type === 'brand.membership.changed') {
        if (!['removed', 'left'].includes(d.change)) return 0;
        return ingest.record(strapi, { ...base, eventId: env.id, name: 'member_removed', brandId: d.brandId, entityType: 'brand_membership', entityId: env.aggregateId, props: { change: d.change } });
      }
      // product.activity
      if (!C.EVENTS[d.name]) return 0;
      let brandId = d.brandId ?? null;
      const link = BRAND_LINK[d.entityType];
      if (!brandId && link) {
        const r = await knex(`${link[0]} as l`).join('brands as b', 'b.id', 'l.brand_id').where(`l.${link[1]}`, Number(d.entityRowId)).first('b.document_id').catch(() => null);
        brandId = r?.document_id ?? null;
      }
      const props = { ...(d.props ?? {}) };
      if (d.assignment) {
        // Assignee of a design task is a brand membership: self / member / unassigned.
        const a = await knex('tasks_assignee_lnk as t').join('brand_memberships_user_lnk as u', 'u.brand_membership_id', 't.brand_membership_id').where('t.task_id', Number(d.entityRowId)).first('u.user_id').catch(() => null);
        props.assignment_type = !a ? 'unassigned' : String(a.user_id) === String(base.actorId) ? 'self' : 'member';
      }
      const { props: clean, error } = C.cleanProps(d.name, props);
      if (error) { strapi.log.warn(`[analytics] ${d.name}: ${error}`); return 0; }
      return ingest.record(strapi, { ...base, eventId: d.dedupe ? stableId(d.dedupe) : env.id, name: d.name, brandId, entityType: d.entityType, entityId: d.entityId, props: clean });
    },
  };
}

/**
 * HTTP hook for outcomes that have no database write of their own:
 *  - login_succeeded (POST /api/auth/local, OAuth callback) — the user id from the response body
 *  - business_action_failed (5xx on a non-admin API route) — route template + status only
 */
function middleware(strapi) {
  return async (ctx, next) => {
    let failed = null;
    try {
      await next();
    } catch (e) {
      failed = e;
      throw e;
    } finally {
      if (flag('analytics_enabled')) {
        const status = failed ? (failed.status ?? 500) : ctx.status;
        const path = ctx.path || '';
        try {
          if (ctx.method === 'POST' && path === '/api/auth/local' && status === 200 && ctx.body?.user?.id) {
            void ingest.record(strapi, { name: 'login_succeeded', actorId: ctx.body.user.id, props: { auth_method: 'email' } });
          } else if (ctx.method === 'GET' && /^\/api\/auth\/(google|facebook|apple)\/callback$/.test(path) && status === 200 && ctx.body?.user?.id) {
            void ingest.record(strapi, { name: 'login_succeeded', actorId: ctx.body.user.id, props: { auth_method: path.split('/')[3] } });
          } else if (status >= 500 && path.startsWith('/api/') && !path.startsWith('/api/admin/') && !path.startsWith('/api/analytics/')) {
            const matched = ctx._matchedRoute;
            const route = typeof matched === 'string' && matched.startsWith('/') && matched !== '/(.*)' ? matched : path.replace(/\/[0-9a-z]{20,}|\/\d+/gi, '/:id');
            const op = C.normalizeKey(`${ctx.method}.${route}`.replace(/\//g, '.')) || 'unknown';
            void ingest.record(strapi, { name: 'business_action_failed', actorId: ctx.state?.user?.id ?? null, props: { operation_key: op, error_code: `http_${status}`, retryable: status === 503 || status === 504 } });
          }
        } catch { /* never affect the response */ }
      }
    }
  };
}

module.exports = { subscribe, consumer, middleware, activityFor, stableId, UID, BRAND_LINK };
