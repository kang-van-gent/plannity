'use strict';

/**
 * Staff alerts: every piece of work that waits for a staff decision tells the people who can
 * decide it, by email and in the notification bell (same inbox in the app and the console).
 *
 *  - Sources (outbox events): a review case opened (identity, social account, business,
 *    campaign report, dispute, payment slip, chat report), a new feedback ticket, a referral
 *    held for review, a TikTok access request.
 *  - Recipients: ACTIVE platform staff whose role has the permission for that work, minus the
 *    person who caused it and the person the case is about. Plus STAFF_ALERT_EMAILS (a shared
 *    ops inbox), email only.
 *  - Email honours the person's "Staff work" email switch (on by default); in-app honours their
 *    in-app switch and the notifications flag. Mail off (local) → logged, nothing sent.
 *  - At-least-once delivery: the in-app notice is idempotent (semantic key); a mail failure is
 *    logged and never rethrown, so a retry can't email the people who already got it.
 *  - TikTok requests already have their own detailed email (tiktok-access.js): in-app only here.
 */
const perms = require('./permissions');
const caps = require('./capabilities');

const STAFF = 'api::platform.platform-staff';
const CASE = 'api::platform.review-case';
const FEEDBACK = 'api::feedback.feedback';

/** Work kind → who can act on it, where it opens, and how urgent it is. */
const KINDS = Object.freeze({
  IDENTITY: { permission: 'platform.verification.review', path: (id) => `/admin/reviews/${id}` },
  SOCIAL: { permission: 'platform.verification.review', path: (id) => `/admin/reviews/${id}` },
  BUSINESS: { permission: 'platform.verification.review', path: (id) => `/admin/reviews/${id}` },
  CAMPAIGN_REPORT: { permission: 'platform.campaign.moderate', path: (id) => `/admin/reviews/${id}` },
  DISPUTE: { permission: 'platform.dispute.review', path: (id) => `/admin/reviews/${id}`, priority: 'HIGH' },
  PAYMENT_EXCEPTION: { permission: 'platform.billing.review', path: () => '/admin/billing', priority: 'HIGH' },
  CHAT_REPORT: { permission: 'platform.chat.report.review', path: () => '/admin/chat-reports' },
  FEEDBACK: { permission: 'platform.feedback.manage', path: (id) => `/admin/feedback/${id}` },
  REFERRAL: { permission: 'platform.rewards.manage', path: () => '/admin/rewards' },
  TIKTOK: { permission: 'platform.integrations.manage', path: () => '/admin/tiktok', emailElsewhere: true },
});

const s = (v) => (v === null || v === undefined || v === '' ? null : String(v));

/** Event → the work item it announces (or null). Reads current state: closed work isn't announced. */
async function itemFor(strapi, event) {
  const d = event.data ?? {};
  switch (event.type) {
    case 'admin.case.opened': {
      if (!KINDS[d.caseType]) return null;
      const c = await strapi.documents(CASE).findOne({ documentId: d.caseId, fields: ['status', 'title', 'subjectUserId', 'reviewCycle'] });
      if (!c || !['OPEN', 'IN_REVIEW', 'NEEDS_INFORMATION', 'ESCALATED', 'PENDING_ACTION'].includes(c.status)) return null;
      return { kind: d.caseType, refId: d.caseId, title: c.title || null, exclude: [s(c.subjectUserId)], key: `case:${d.caseId}` };
    }
    case 'feedback.submitted': {
      const f = await strapi.documents(FEEDBACK).findOne({ documentId: d.feedbackId, fields: ['subject', 'type', 'status'] });
      if (!f || ['RESOLVED', 'CLOSED'].includes(f.status)) return null;
      return { kind: 'FEEDBACK', refId: d.feedbackId, title: f.subject || null, exclude: [s(d.userId)], key: `feedback:${d.feedbackId}` };
    }
    case 'reward.referral.review_requested': {
      const r = await strapi.documents('api::reward.referral').findOne({ documentId: d.referralId, fields: ['status'] }).catch(() => null);
      if (!r || r.status !== 'UNDER_REVIEW') return null;
      return { kind: 'REFERRAL', refId: d.referralId, title: null, exclude: [], key: `referral:${d.referralId}` };
    }
    case 'social.tiktok_access.requested': {
      const r = await strapi.db.connection('tiktok_access_requests').where({ id: Number(d.requestId) }).first('status', 'tiktok_username').catch(() => null);
      if (!r || r.status !== 'PENDING') return null;
      return { kind: 'TIKTOK', refId: String(d.requestId), title: r.tiktok_username ? `@${r.tiktok_username}` : null, exclude: [], key: `tiktok:${d.requestId}` };
    }
    default: return null;
  }
}

/** Active, unblocked staff who can act on this kind of work. */
async function staffFor(strapi, permission, exclude = []) {
  const rows = await strapi.documents(STAFF).findMany({ filters: { status: 'ACTIVE' }, fields: ['userKey', 'roleKey'], limit: 500 });
  const ids = rows.filter((r) => perms.roleHas(r.roleKey, permission)).map((r) => Number(r.userKey))
    .filter((id) => Number.isInteger(id) && !exclude.includes(String(id)));
  if (!ids.length) return [];
  return strapi.db.connection('up_users').whereIn('id', ids).where((q) => q.where({ blocked: false }).orWhereNull('blocked')).select('id', 'email', 'name', 'username', 'locale');
}

/** Extra addresses that get every staff alert by email (a shared ops inbox). */
const extraEmails = (env = process.env) => String(env.STAFF_ALERT_EMAILS || '').split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));

function consumer() {
  return {
    key: 'platform.staff-alerts',
    types: ['admin.case.opened', 'feedback.submitted', 'reward.referral.review_requested', 'social.tiktok_access.requested'],
    async handle(event, { strapi }) {
      const item = await itemFor(strapi, event);
      if (!item) return;
      const kind = KINDS[item.kind];
      const actor = s(event.actorUserId);
      const staff = await staffFor(strapi, kind.permission, [...item.exclude.filter(Boolean), ...(actor ? [actor] : [])]);
      const link = kind.path(item.refId);

      // In the bell (idempotent per person + item).
      if (staff.length && caps.flag('notifications_enabled')) {
        const svc = require('../notifications/service').createNotifications(strapi);
        const users = await svc.create(staff.map((u) => ({
          userId: String(u.id), category: 'STAFF', templateKey: `staff.${item.kind.toLowerCase()}`, params: { title: item.title ?? '' },
          resource: { type: 'staff_work', id: `${item.kind}:${item.refId}` }, priority: kind.priority ?? 'NORMAL', groupKey: `staff:${item.kind}`,
          semanticKey: `staff:${item.key}`,
        })), { sourceEventId: event.id });
        if (users.length) svc.hint(users);
      }

      if (kind.emailElsewhere) return;
      const mail = require('../services/mail');
      const C = require('../notifications/catalog');
      const prefs = await strapi.documents('api::notification.notification-preference').findMany({ filters: { userId: { $in: staff.map((u) => String(u.id)) } }, fields: ['userId', 'categories'], limit: 500 }).catch(() => []);
      const emailOff = new Set(prefs.filter((p) => !C.effective(p).categories.STAFF.email).map((p) => String(p.userId)));
      const to = new Map();
      for (const u of staff) if (u.email && !emailOff.has(String(u.id))) to.set(u.email.toLowerCase(), u);
      for (const e of extraEmails()) if (!to.has(e)) to.set(e, { email: e });
      if (!to.size) {
        strapi.log.warn(`[staff-alerts] ${item.kind} ${item.refId}: nobody to email (no active staff with ${kind.permission}, and STAFF_ALERT_EMAILS is empty)`);
        return;
      }
      for (const u of to.values()) {
        await mail.sendTemplate(strapi, 'staffWorkWaiting', u.email, {
          locale: u.locale, name: u.name || u.username || null, kind: item.kind, title: item.title, path: link, priority: kind.priority ?? 'NORMAL', at: event.occurredAt,
        }, { tags: ['staff-alert', `staff-${item.kind.toLowerCase()}`] }).catch((e) => strapi.log.warn(`[staff-alerts] mail: ${e.message}`));
      }
    },
  };
}

/** Link for a 'staff_work' notice: only while the reader is still staff allowed to do that work. */
async function resolveLink(strapi, actor, id) {
  const [kindKey, ...rest] = String(id).split(':');
  const kind = KINDS[kindKey];
  const refId = rest.join(':');
  if (!kind || !refId) return null;
    const staff = caps.devBypass() ? { status: 'ACTIVE', roleKey: 'SUPER_ADMIN' } : await strapi.documents(STAFF).findFirst({ filters: { userKey: String(actor.id), status: 'ACTIVE' }, fields: ['roleKey', 'status'] });
  return perms.staffCan(staff, kind.permission) ? kind.path(refId) : null;
}

module.exports = { consumer, resolveLink, itemFor, KINDS, extraEmails };
