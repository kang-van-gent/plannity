'use strict';

/**
 * /api/admin/rewards/* — reward administration inside the shared staff console. Same guard as
 * every /admin route (flag → user → staff → MFA session → platform.rewards.manage). State-changing
 * commands need an Idempotency-Key (the same key replays the first result) and are audited.
 */
const G = require('../../../platform/guard');
const session = require('../../../platform/staff-session');
const { flag } = require('../../../platform/capabilities');
const { RewardError } = require('../../../rewards/db');
const { createRewardsAdmin } = require('../../../rewards/admin');

const PERMISSION = 'platform.rewards.manage';
const body = (ctx) => ctx.request.body?.data ?? ctx.request.body ?? {};
const admin = () => createRewardsAdmin(strapi);

async function respond(ctx, fn) {
  try {
    const data = await fn();
    if (!ctx.body?.error) ctx.body = { data };
  } catch (e) {
    if (e instanceof RewardError) return G.fail(ctx, e.status, e.code, e.message, e.fieldErrors ? { fieldErrors: e.fieldErrors } : {});
    if (e?.code === '23505') return G.fail(ctx, 409, 'CONFLICT', 'This was just changed by someone else. Reload.');
    throw e;
  }
}

/** Guarded read. Rewards must be installed and on; otherwise the console shows the module as unavailable. */
const staff = (fn) => async (ctx) => {
  const who = await G.requireStaff(ctx, PERMISSION);
  if (!who) return;
  if (!flag('rewards_enabled')) return G.fail(ctx, 404, 'MODULE_UNAVAILABLE', 'Rewards is switched off (App settings → rewardsEnabled)');
  await respond(ctx, () => fn(ctx, who));
};

/** Guarded, idempotent, audited command. */
const command = (action, fn) => staff(async (ctx, who) => {
  const key = G.idempotencyKey(ctx);
  if (!key) { G.fail(ctx, 400, 'IDEMPOTENCY_KEY_REQUIRED', 'Missing Idempotency-Key header'); return null; }
  const prior = await G.priorResult(strapi, who, key, action);
  if (prior?.conflict) { G.fail(ctx, 409, 'IDEMPOTENCY_KEY_REUSED', 'This key was used for a different action'); return null; }
  if (prior?.replay) return prior.result;
  return strapi.db.transaction(async () => {
    const result = await fn(ctx, who);
    const reason = typeof body(ctx).reason === 'string' ? body(ctx).reason.slice(0, 500) : null;
    await G.audit(strapi, ctx, who, { action, targetType: 'reward', targetId: String(ctx.params.id ?? result?.id ?? ''), reason, idempotencyKey: key, result: { id: result?.id ?? null, status: result?.status ?? null, version: result?.publishedVersion ?? result?.currentVersion ?? null } });
    return result;
  });
});

module.exports = {
  templates: staff(() => admin().templates()),
  list: staff((ctx) => admin().list({ status: typeof ctx.query.status === 'string' ? ctx.query.status : undefined })),
  detail: staff((ctx) => admin().detail(ctx.params.id)),
  stats: staff((ctx) => admin().stats(ctx.params.id)),
  reviewQueue: staff(() => admin().reviewQueue()),

  create: command('rewards.event.create', (ctx, who) => admin().create(body(ctx), who.user.id)),
  saveDraft: command('rewards.event.draft', (ctx) => admin().saveDraft(ctx.params.id, body(ctx))),
  publish: command('rewards.event.publish', (ctx, who) => admin().publish(ctx.params.id, body(ctx), { staffUserId: who.user.id, steppedUp: session.steppedUp(who.token) })),
  pause: command('rewards.event.pause', (ctx) => admin().setStatus(ctx.params.id, 'pause')),
  resume: command('rewards.event.resume', (ctx) => admin().setStatus(ctx.params.id, 'resume')),
  archive: command('rewards.event.archive', (ctx) => admin().setStatus(ctx.params.id, 'archive')),
  decide: command('rewards.referral.decision', async (ctx, who) => {
    const b = body(ctx);
    if (!['approve', 'reject'].includes(b.decision)) throw new RewardError(400, 'INVALID_INPUT', 'Choose approve or reject', { fieldErrors: { decision: 'required' } });
    if (b.decision === 'reject' && !(typeof b.reason === 'string' && b.reason.trim().length >= 3)) throw new RewardError(400, 'INVALID_INPUT', 'Give a reason', { fieldErrors: { reason: 'required' } });
    const status = await admin().decide(ctx.params.id, { approve: b.decision === 'approve', reasonCode: b.decision === 'reject' ? 'STAFF_REJECTED' : null }, who.user.id);
    return { id: ctx.params.id, status };
  }),
};
