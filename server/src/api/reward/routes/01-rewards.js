'use strict';

// Rewards Center (02-rewards-events.md §7). Signed-in user's own rewards only; amounts and
// eligibility are always decided by the server. status and referral/validate are public.
const r = (method, path, handler, config) => ({ method, path: `/rewards${path}`, handler: `reward.${handler}`, ...(config ? { config } : {}) });

module.exports = {
  routes: [
    r('GET', '/status', 'status', { auth: false }),
    r('GET', '/events', 'events'),
    r('GET', '/me/summary', 'summary'),
    r('GET', '/me/progress', 'progress'),
    r('GET', '/me/grants', 'grants'),
    r('POST', '/me/sync', 'sync'),
    r('POST', '/events/:id/claim', 'claim'),
    r('POST', '/grants/:id/redeem', 'redeem'),
    r('GET', '/referral/me', 'referralMe'),
    r('POST', '/referral/validate', 'validateReferral', { auth: false }),
    r('POST', '/referral/attach', 'attachReferral'),
    r('POST', '/coupons/quote', 'quoteCoupons'),
  ],
};
