import type rwTh from './rewards.th'

// Rewards Center, Invite & Earn and the rewards admin — English. Typed against the Thai source.
const rw: typeof rwTh = {
  title: 'Rewards',
  subtitle: 'Events, discounts and credits for real use of Plannity — not cash, not transferable',
  tabs: { events: 'Events', missions: 'Missions', 'my-rewards': 'My rewards', referrals: 'Invite friends' },
  card: {
    claim: 'Claim reward', claiming: 'Claiming…', claimed: 'Claimed', activate: 'Activate', use: 'Use at checkout', soldOut: 'All claimed',
    scheduled: 'Starts {date}', paused: 'Paused for now', ended: 'Ended', notEligible: 'Not eligible yet', ends: 'Until {date}', claimBy: 'Claim by {date}',
    remaining: '{n} left', autoClaim: 'Added automatically once you qualify', terms: 'Terms', termsVersion: 'Version {v}', requirements: 'You need all of these', anyOf: 'You need one of these',
    weekly: 'Every week (Mon–Sun)', monthly: 'Every month', once: 'Once per account', usableFor: 'Works for: {list}', expiresAfter: 'Expires {n} days after claiming',
  },
  reward: {
    CREDIT: '{n} reward credits', SUBSCRIPTION_TRIAL: '{plan} plan free for {n} days', couponPercent: '{n}% off', couponFixed: '{amount} off', maxDiscount: 'Up to {amount} off',
    firstOnly: 'First purchase only', activateWithin: 'Activate within {n} days of claiming', BADGE: 'Badge', CAMPAIGN_CAPACITY: 'More creator slots',
  },
  sku: { campaign_publish: 'Publishing on CampBoard', ai_generation: 'AI content', plan: '{plan} plan', 'plan:team': 'Team plan', 'plan:studio': 'Studio plan', renewal: 'Renewals', credits: 'Credit top-ups', brand_addon: 'Extra brands', storage_addon: 'Extra storage' },
  req: {
    open: 'Open to everyone', email_verified: 'Email verified', account_created_after_start: 'Signed up after the event started', account_age_max_days: 'Account no older than {days} days',
    plan_is_solo: 'On the Solo plan', has_fulfilled_purchase: 'A completed purchase of at least {amount}', creator_identity_verified: 'Creator identity verified', brand_verified: 'A verified brand',
  },
  reasons: {
    NOT_ELIGIBLE: 'You don’t meet this reward’s conditions yet', ALREADY_CLAIMED: 'You already claimed this reward', REWARD_QUOTA_EXHAUSTED: 'This reward has run out', EXPIRED: 'This reward has ended',
    ENTITLEMENT_CONFLICT: 'You’re on a paid plan. Keep this card and activate it when you’re back on Solo (before it expires).', COUPON_NOT_APPLICABLE: 'This coupon doesn’t apply here', PRICE_CHANGED: 'The price changed. Check the new total.',
  },
  toast: { claimed: 'Reward claimed', claimedCredit: '{n} reward credits added to your wallet', claimedCard: 'Saved in “My rewards”', activated: '{plan} plan is on', activatedBody: 'Until {date} — no auto-renewal, no charge', autoClaimed: '{n} rewards added automatically' },
  confirmActivate: { title: 'Activate {plan} now?', body: 'It runs for {n} days from now, until {date}. No auto-renewal and no charge. Your data stays when the trial ends.', ok: 'Activate' },
  empty: { events: 'No events right now', eventsBody: 'Check back soon — new events show up here', mine: 'No rewards yet', mineBody: 'Claim one from Events, or invite friends to Plannity', missions: 'Missions are coming soon', missionsBody: 'Missions with progress (like weekly check-ins) arrive in a later update' },
  mine: {
    wallet: 'Credits in your wallet', purchased: 'Purchased credits', purchasedHint: 'Never expire', promo: 'Reward credits', promoHint: 'Used before purchased credits, soonest-expiring first',
    expiring: '{n} credits expire {date}', cards: 'Reward cards', history: 'Reward history', status: { AVAILABLE: 'Ready', RESERVED: 'Held for an order', REDEEMED: 'Used', EXPIRED: 'Expired', REVOKED: 'Removed' },
    useBy: 'Use by {date}', usedOn: 'Used {date}', fromReferral: 'From inviting', fromEvent: 'From an event', addedToWallet: 'Added to your wallet · expires {date}',
  },
  ref: {
    title: 'Invite & Earn', off: 'Invite & Earn isn’t running right now',
    how: 'When a friend signs up with your code and really starts using Plannity within {days} days, you get {you} credits and they get {friend} (up to {cap} credits a month for you).',
    real: 'Only real use counts: e.g. 3 posts on 2 or more days, a published campaign from a verified brand, or a campaign application with a verified social account.',
    code: 'Your code', link: 'Invite link', copy: 'Copy', copied: 'Copied', share: 'Share', shareText: 'Plan your content with Plannity — sign up with code {code} for free credits',
    pending: 'Getting started', qualified: 'Qualified', rewarded: 'Rewarded', thisMonth: '{n}/{cap} credits earned this month', history: 'Credits from inviting', none: 'Nothing yet — share your code with a friend',
    privacy: 'For privacy we only show counts, never your friends’ names or emails', terms: 'Reward credits expire {n} days after you receive them, work on Plannity only and are not cash. Suspicious cases are reviewed before rewarding.',
    invitedBy: 'You joined through a friend’s invite', invitedStatus: { ATTRIBUTED: 'Getting started', PENDING: 'Getting started', QUALIFIED: 'Qualified — waiting for reward availability', UNDER_REVIEW: 'Being reviewed', REWARDED: 'Credits received', INELIGIBLE: 'Not eligible', EXPIRED: 'Time ran out' },
    role: { inviter: 'You invited a friend', invitee: 'New-friend bonus' },
  },
  register: { label: 'Invite code (optional)', placeholder: 'e.g. PLAN-8X2K7P', ok: 'Code recognised — you get credits once you start using Plannity', bad: 'We don’t recognise this code. You can sign up without one.', checking: 'Checking code…' },
  coupon: {
    title: 'Your coupons', apply: 'Use a coupon at checkout', saving: 'Save {amount}', none: 'No coupon', pay: 'Pay {amount}', instead: 'instead of {amount}', applied: 'Coupon applied: {amount} off',
    notFor: 'Doesn’t apply here', reasons: { sku: 'Doesn’t apply to this item', min_purchase: 'Below the minimum purchase', first_purchase: 'First purchase only', amount: 'Not usable' },
  },
  credits: { split: '{purchased} purchased · {promo} reward', expiring: '{n} reward credits expire {date}' },
  admin: {
    title: 'Rewards & events', subtitle: 'Events, coupons, reward credits and Invite & Earn — configured without a deploy', newFrom: 'Start from a template', create: 'Create', key: 'Event key', keyHint: 'Lowercase letters, numbers and dashes (can’t change later)',
    templates: { 'welcome-trial': 'Team trial for new users', 'invite-and-earn': 'Invite & Earn', 'studio-starter': 'First Studio coupon', 'credit-drop': 'Reward credit drop' },
    empty: 'No events yet', emptyBody: 'Start from a template above — every number can be changed before publishing', reviewTab: 'Referral review ({n})', eventsTab: 'Events',
    phase: { DRAFT: 'Draft', SCHEDULED: 'Scheduled', ACTIVE: 'Active', PAUSED: 'Paused', ENDED: 'Ended', ARCHIVED: 'Archived' },
    kind: { CLAIMABLE: 'Event', REFERRAL: 'Referral' }, claims: '{n} claims', of: '{used}/{max}', unlimited: 'Unlimited', version: 'v{n}', draftChanged: 'The draft has changes that aren’t published',
    sections: { basics: 'Text', schedule: 'Dates & claiming', audience: 'Audience', rule: 'Conditions', reward: 'Reward', budget: 'Budget & quota', referral: 'Referral rewards', preview: 'Check before publishing', stats: 'Results', versions: 'Version history' },
    f: {
      titleTh: 'Title (Thai)', titleEn: 'Title (English)', descTh: 'Description (Thai)', descEn: 'Description (English)', termsTh: 'Terms (Thai)', termsEn: 'Terms (English)', termsVersion: 'Terms version',
      startAt: 'Starts', endAt: 'Ends', tzNote: 'Thai time (Asia/Bangkok), stored in UTC', recurrence: 'Repeats', maxPerPeriod: 'Claims per period', maxPerLifetime: 'Claims per account, ever', claimMode: 'How to claim', claimGraceDays: 'Claim grace after end (days)',
      manual: 'User claims', automatic: 'Automatic', once: 'Once', weekly: 'Weekly', monthly: 'Monthly', accountMode: 'Account type', any: 'Everyone', hiring: 'Hiring side', creator: 'Creators',
      scope: 'Count per', USER: 'User', BILLING_OWNER: 'Billing owner', op: 'Must pass', AND: 'All', OR: 'Any', addRule: 'Add condition', days: 'days', minBaht: 'Minimum (THB)',
      kind: 'Reward type', amount: 'Credits', expiresInDays: 'Expires after (days)', skus: 'Works for', planKey: 'Plan', trialDays: 'Trial length (days)', activateWithinDays: 'Activate within (days)',
      couponType: 'Discount type', percent: 'Percent', fixed: 'Amount', percentValue: 'Off (%)', amountBaht: 'Off (THB)', maxDiscountBaht: 'Max discount (THB)', minPurchaseBaht: 'Minimum purchase (THB)',
      firstPurchaseOnly: 'First purchase only', redeemWithinDays: 'Use within (days)', quotaTotal: 'Total claims', creditLimit: 'Credit budget', blankUnlimited: 'Empty = unlimited',
      referrerCredits: 'Inviter gets (credits)', inviteeCredits: 'New friend gets (credits)', monthlyInviterCap: 'Inviter cap per month', windowDays: 'Must start using within (days)', creditExpiresInDays: 'Credits expire after (days)', priority: 'Display order',
    },
    kinds: { CREDIT: 'Reward credits', SUBSCRIPTION_TRIAL: 'Plan trial', COUPON: 'Discount coupon', CAMPAIGN_CAPACITY: 'Creator capacity (not available)', BADGE: 'Badge (not available)' },
    save: 'Save draft', saved: 'Saved', publish: 'Publish', republish: 'Publish new version', pause: 'Pause', resume: 'Resume', archive: 'Archive',
    publishTitle: 'Publish {title}?', publishBody: 'This becomes version {v}. People who already claimed keep their terms. Maximum face value: {value} (list price, not cash paid out).', publishUnbounded: 'No claim limit is set — confirm with your authenticator code.',
    published: 'Version {v} is live', paused: 'Paused — rewards people already have stay usable', resumed: 'Resumed', archived: 'Archived',
    exposure: 'Maximum face value', perClaim: 'per claim', total: 'total', faceNote: 'List-price value users could receive — not a cash cost', stepUp: 'Needs an authenticator code (large budget)', fixErrors: 'Fix the highlighted fields before publishing',
    errors: { required: 'Required', invalid: 'Invalid value', too_long: 'Too long', before_start: 'Must be after the start', in_past: 'Already in the past', once_means_one: '“Once” means 1 claim', trial_once_only: 'A trial can only be given once', unsupported: 'Not supported yet', unknown_predicate: 'Unknown condition', nothing_to_give: 'Give at least one side something', below_granted: 'Below what was already given', other: 'Invalid value' },
    stats: { grants: 'Rewards given', outstanding: 'Unused cards', creditsGranted: 'Credits given', unspent: 'Unspent (liability)', spent: 'Spent', recent: 'Recent', none: 'Nobody has claimed yet', budget: 'Quota' },
    review: {
      title: 'Referrals to review', empty: 'No referrals waiting', inviter: 'Inviter', invitee: 'New friend', path: 'Qualified via', signals: 'Signals', approve: 'Approve and reward', reject: 'Reject', reason: 'Reason (team only)',
      approved: 'Rewarded', rejected: 'Marked not eligible', paths: { creator: 'Creator', hiring: 'Hiring side', general: 'General use', reviewed: 'Staff review' },
      signalNames: { velocity: 'Unusually many invites in 24 h', circular: 'Circular invites' },
    },
  },
}

export default rw
