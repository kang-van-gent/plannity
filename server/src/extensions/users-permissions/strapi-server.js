'use strict';

/**
 * Apple returns the user's email/name only with response_mode=form_post, which
 * means Apple POSTs to /api/connect/apple/callback. users-permissions only
 * registers that route for GET, so add the POST variant (same handler; grant
 * reads the form body).
 */
const APPLE_FORM_POST = {
  method: 'POST',
  path: '/connect/apple/callback',
  handler: 'auth.connect',
  config: { middlewares: ['plugin::users-permissions.rateLimit'], prefix: '' },
};

module.exports = (plugin) => {
  // Display name and UI language for the app (users-permissions has neither).
  const attrs = plugin.contentTypes.user.schema.attributes;
  attrs.name = { type: 'string', maxLength: 80 };
  attrs.locale = { type: 'enumeration', enum: ['th', 'en'], default: 'th' };
  // Profile photo (Settings → Profile): an uploaded image, the email's Gravatar, or the Google account photo.
  // avatarUrl is the resolved, absolute URL the app shows; null = initials.
  attrs.avatar = { type: 'media', multiple: false, allowedTypes: ['images'] };
  attrs.avatarUrl = { type: 'string', maxLength: 500 };
  attrs.avatarSource = { type: 'enumeration', enum: ['upload', 'gravatar', 'google'] };
  attrs.googleAvatarUrl = { type: 'string', maxLength: 500, private: true };
  // CampBoard account types and hiring/creator view (a display preference, never a permission).
  attrs.campboardPrefs = { type: 'json', private: true };

  // Invite & Earn (02-rewards-events.md §3): an optional referral code on the sign-up form is
  // attached only after the account was created, and only to that new account. register()
  // rejects unknown body keys, so the code is taken out first. A bad or unknown code never
  // blocks sign-up and the response never says whether a code exists.
  const authFactory = plugin.controllers.auth;
  plugin.controllers.auth = (deps) => {
    const ctrl = typeof authFactory === 'function' ? authFactory(deps) : authFactory;
    const register = ctrl.register;
    return {
      ...ctrl,
      async register(ctx) {
        const body = ctx.request.body || {};
        const code = typeof body.referralCode === 'string' ? body.referralCode.slice(0, 24) : null;
        const source = body.referralSource === 'LINK' ? 'LINK' : 'CODE';
        delete body.referralCode;
        delete body.referralSource;
        await register.call(this, ctx);
        const userId = ctx.body?.user?.id;
        if (!code || !userId) return;
        try {
          await require('../../rewards/referrals').createReferrals(deps.strapi).attach(userId, code, source);
        } catch (e) {
          deps.strapi.log.warn(`[rewards] referral attribution at sign-up failed for user ${userId}: ${e.message}`);
        }
      },
    };
  };

  const api = plugin.routes['content-api'];
  if (typeof api === 'function') {
    plugin.routes['content-api'] = (...args) => {
      const r = api(...args);
      r.routes.push(APPLE_FORM_POST);
      return r;
    };
  } else if (api && Array.isArray(api.routes)) {
    api.routes.push(APPLE_FORM_POST);
  }
  return plugin;
};
