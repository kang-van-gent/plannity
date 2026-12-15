import type insightsTh from './insights.th'
import type { news as newsTh } from './insights.th'

// Product analytics + announcement board — English. Typed against the Thai source.

const an: typeof insightsTh.an = {
  title: 'Product analytics', subtitle: 'What people do in Plannity: aggregates and pseudonymous references only, no names, emails or content',
  tabs: { overview: 'Overview', live: 'Live events', users: 'Users', funnels: 'Funnels', retention: 'Retention', features: 'Feature adoption', campboard: 'CampBoard', health: 'Errors & data health' },
  f: { range: 'Range', lastDays: 'Last {n} days', tz: 'Time zone', role: 'Role', device: 'Device', channel: 'Channel', all: 'All', internal: 'Include staff/test accounts' },
  role: { brand_owner: 'Brand owner', team_member: 'Team member', creator: 'Creator', none: 'No role yet', anonymous: 'Visitor' },
  device: { mobile: 'Mobile', tablet: 'Tablet', desktop: 'Desktop', other: 'Other' },
  channel: { direct: 'Direct', search: 'Search', social: 'Social', referral: 'Referral', email: 'Email', campaign: 'Campaign', internal: 'Internal', unknown: 'Unknown' },
  feature: { onboarding: 'Onboarding', content_planning: 'Content planning', graphic_brief: 'Graphic briefs', team: 'Team', auto_post: 'Auto-post', campboard: 'CampBoard', announcements: "What's New", account: 'Account', navigation: 'Navigation', reliability: 'Reliability' },
  ev: {
    page_viewed: 'Page viewed', feature_opened: 'Feature opened', signup_started: 'Sign-up started', signup_completed: 'Signed up', login_succeeded: 'Signed in',
    landing_viewed: 'Landing viewed', brand_creation_started: 'Brand creation started', brand_created: 'Brand created', content_creation_started: 'Content creation started', content_created: 'Content created',
    content_updated: 'Content edited', content_status_changed: 'Content status changed', content_deleted: 'Content deleted', brief_created: 'Graphic brief created',
    facebook_connect_started: 'Facebook connect started', facebook_connected: 'Facebook connected', post_publish_requested: 'Post requested', post_published: 'Post published', post_publish_failed: 'Post failed',
    campaign_created: 'Campaign created', campaign_published: 'Campaign published', campaign_list_viewed: 'Campaign board viewed', campaign_viewed: 'Campaign viewed', application_started: 'Application started',
    campaign_application_submitted: 'Application submitted', creator_profile_completed: 'Creator profile completed', client_error: 'Browser error', business_action_failed: 'Action failed',
    form_validation_failed: 'Form validation failed', cta_clicked: 'CTA clicked', announcement_viewed: 'Notice seen', announcement_read: 'Notice read', announcement_cta_clicked: 'Notice button clicked',
    announcement_dismissed: 'Notice banner dismissed', announcement_acknowledged: 'Notice acknowledged', session_heartbeat: 'Still active',
  },
  export: 'Export CSV', refresh: 'Refresh', more: 'Load more', na: 'N/A', pending: 'Not complete yet', newVsZero: 'new', vsPrev: '{d} vs previous',
  asOf: 'As of {t}', coverage: 'Events collected since {t}', noCoverage: 'No events collected yet', partial: 'This range starts before collection began; event-based numbers may be incomplete',
  internalExcluded: 'Staff/test accounts excluded', off: 'Product analytics is off', notInstrumented: 'not instrumented',
  server: 'Server', client: 'Browser', noEvents: 'No events in this range', noErrors: 'No errors in this range',
  src: { db: 'From the database (includes history)' },
  dur: { s: '{n}s', m: '{n} min', h: '{n} h', d: '{n} days' },
  kpi: {
    signups: 'New sign-ups', brandCreators: 'People who created a brand', brandsCreated: 'Brands created', activeUsers: 'Active users', activation: 'Activation (7 days)',
    timeToValue: 'Time to first value', meaningfulActions: 'Meaningful actions', visitors: 'Unique visitors', sessions: 'Sessions', d1: 'D1 return', d7: 'D7 return',
    brandCreatorsHint: 'People, not brands', dwm: 'DAU {d} · WAU {w} · MAU {m}', activationHint: '{n} of {of} who signed up after collection began · 24 h {h}',
    median: 'Median', totalEvents: 'Of {n} events in total', visitorsHint: 'Estimated from browsers (consented only)', activeTime: 'Median active time ~{d} (estimated)',
    cohort: '{n} of {of} people', matureOnly: 'Only cohorts whose day has passed',
  },
  chart: { active: 'Daily active users', signups: 'Daily sign-ups', brands: 'Brands created per day', total: 'Total {n}', table: 'View as table' },
  funnel: {
    onboarding: 'Brand onboarding funnel', overall: 'Whole-path conversion', pending: '{n} people still inside the window', window: 'Within {n} days',
    stepNote: 'Continued {c} · dropped {drop} · took ~{time}', derived: 'Of these, {n} have a campaign that received an application (database)',
    anonPartial: 'The first step only counts consented visitors, so it is lower than reality', howto: 'Counts people who did the first step in the range, then each next step in order within the window',
    presets: { brand_onboarding: 'Brand onboarding', acquisition: 'Acquisition', auto_post: 'Auto-post', campboard_brand: 'CampBoard (brand)', campboard_creator: 'CampBoard (creator)' },
  },
  adoptionTitle: 'Feature adoption (people)', actionsN: '{n} actions', channelsTitle: 'Acquisition channels (sessions)', rolesTitle: 'Roles of active users',
  recent: 'Recent actions', topErrors: 'Top errors', definitions: 'Metric definitions',
  defs: [
    'Active user: an account that did at least one meaningful action (created a brand, content, brief, post, application…); page views alone do not count',
    'Activation: created a brand and a first content item or brief within 7 days of signing up; only people who signed up after collection began',
    'Dn return: people who signed up that day and did a meaningful action on day n after (in the selected time zone); only cohorts whose day has passed',
    'New sign-ups and brands created come from the database; everything else comes from events collected since this went live',
    'Active time is estimated from signals while the tab is visible and in use; it is not exact',
    'Staff accounts and test domains are excluded by default',
  ],
  live: {
    online: 'Online (estimate)', onlineHint: 'Accounts with an event in the last 5 minutes', last: 'Last event received', delay: 'Ingestion delay',
    delayV: 'median {p50}s · p95 {p95}s', paused: 'Paused', polling: 'Updates every 20 seconds', pause: 'Pause', resume: 'Resume',
    allEvents: 'All events', meaningful: 'Meaningful only', failures: 'Failures only', role: 'Role', session: 'Session', brand: 'Brand', entity: 'Item',
    cap: 'Shows the newest 100 within 7 days; not a streaming system',
  },
  openJourney: "Open this person's journey",
  users: {
    search: 'Reference, e.g. u_1a2b3c4d5e', find: 'Find', none: 'No users found',
    cols: { ref: 'Reference', role: 'Role', signup: 'Signed up', last: 'Last active', brands: 'Brands', meaningful: 'Actions', sessions: 'Sessions', activation: 'Activation' },
    act: { activated_7d: 'Within 7 days', activated_later: 'After 7 days', not_yet: 'Not yet' },
    auditNote: 'Every journey you open is recorded in the audit log', noDetail: 'Your role can see aggregates only',
  },
  tl: {
    title: 'Journey of {ref}', subtitle: 'Pseudonymous reference: no name, email or content. This view was recorded in the audit log.',
    firstValue: 'First value', returnDays: 'Return days', failures: 'Errors', features: 'Features used', sessions: 'Recent sessions',
    sessionLine: '~{d} · {n} events · {entry} → {exit}', estimated: 'Times are estimates', events: 'Events',
  },
  ret: {
    activatedOnly: 'Activated people only', day: 'Day {n} return', weekly: 'Weekly return', week: 'Week {n}',
    returning: 'Returning users', returningHint: 'Active in this range and also active before it', cohort: 'Sign-up day', size: 'Size',
    pending: 'Not complete', no_coverage: 'Before collection', none: 'No sign-ups in this range',
    howto: 'Cohorts that signed up before collection began show "Before collection" and are left out of the totals',
  },
  feat: {
    eligible: '{n} active users in this range (the base for adoption %)', howto: 'Repeat = people who used the feature on at least 2 different days',
    cols: { feature: 'Feature', users: 'People', adoption: 'Adoption', perUser: 'Per person', repeat: 'Repeat', roles: 'Roles', last: 'Last used' },
  },
  cb: {
    publishedCampaigns: 'Campaigns published', campaignsWithApplications: 'With applicants', campaignsWithoutApplicants: 'Without applicants', applications: 'Applications',
    uniqueApplicants: 'Creators who applied', activeCreatorProfiles: 'Active creator profiles', timeToFirst: 'Time to first application (median)',
    source: 'Counted directly from the CampBoard database for campaigns published in the range',
  },
  h: {
    flags: 'Switches', flag: { analytics: 'Analytics', live: 'Live events', announcements: "What's New" }, on: 'On', offShort: 'Off',
    ingestion: 'Ingestion', last24: '24 h: browser {c} · server {s}', lag: 'p95 delay {n}s',
    queue: 'Server event queue', queueV: 'Pending {p} · quarantined {q} · failed {f}', rollup: 'Last daily rollup',
    publish: 'Post failure rate', rejected: 'Rejected events (since server start)', catalog: 'Full event catalog', instrumented: 'Instrumented',
    cols: { event: 'Event', code: 'Code', where: 'Where', count: 'Count', users: 'People', seen: 'Seen', source: 'Source', feature: 'Feature', status: 'Status' },
  },
}

const ann: typeof insightsTh.ann = {
  title: 'Announcements', subtitle: "Tell users about new features, maintenance and policies — on the What's New board, a banner and the inbox",
  new: 'New announcement', newTitle: 'New announcement', editTitle: 'Edit announcement', all: 'All', search: 'Search titles', off: 'Announcements are off',
  empty: 'No announcements yet', emptyHint: 'Create a draft, check the preview, then publish now or schedule it',
  status: { DRAFT: 'Draft', SCHEDULED: 'Scheduled', PUBLISHED: 'Published', ARCHIVED: 'Archived', EXPIRED: 'Expired' },
  cat: { feature: 'New feature', maintenance: 'Maintenance', service: 'Service status', tip: 'Tip', event: 'Event', policy: 'Policy', general: 'General' },
  prio: { normal: 'Normal', important: 'Important', critical: 'Critical' },
  place: { board: "What's New", banner: 'Banner', inbox: 'Inbox', boardAlways: "Always shown on the What's New board", inboxHint: 'Send to the inbox (once, when published)', bannerHint: 'Show a banner on the home screen' },
  aud: { ALL: 'Everyone', ROLES: 'By role', USERS: 'Specific users', usersN: '{n} users', estimate: 'About {n} people will see this', locked: 'The audience of a published notice cannot change' },
  f: {
    title: 'Title', summary: 'Summary', summaryHint: 'Shown in the list and banner (up to 300 characters)', body: 'Body',
    bodyHint: 'Simple Markdown: # heading, **bold**, *italic*, - list, [text](/app/... or https://...). HTML is removed.',
    category: 'Category', priority: 'Priority', placements: 'Show in', pinned: 'Pinned', pinnedHint: 'Pin to the top', requiresAck: 'Needs acknowledgement',
    requiresAckHint: 'Users must press "Acknowledge" (e.g. a new policy)', materialRevision: 'Material change: ask everyone to acknowledge again (no new notification)',
    ctaLabel: 'Button text', ctaUrl: 'Button link', audience: 'Audience', userIdsHint: 'User ids, comma separated (up to 500)',
    expiresAt: 'Expires', scheduleAt: 'Schedule (optional)', scheduledAt: 'Will publish', releasedAt: 'Published', version: 'Version',
  },
  fe: { required: 'Fill this in', invalid: 'Invalid value', unsafe_link: 'Only in-app links (/app/...) or https:// are allowed', too_many: 'Too many' },
  composerHint: 'Save a draft first, then publish when ready', liveEditNote: 'Editing a published notice: users see it right away, with no new notification',
  preview: 'Preview', write: 'Edit', save: 'Save', saveDraft: 'Save draft', saved: 'Saved', edit: 'Edit',
  publishNow: 'Publish now', schedule: 'Schedule', cancel: 'Cancel schedule', archive: 'Archive', delete: 'Delete draft',
  published: 'Published', scheduled: 'Scheduled for {t}', stale: 'Someone changed this announcement first. Reload and try again.',
  at: 'Publishes {t}', edited: 'Edited {t}', readersN: '{n} read', prev: 'Previous', next: 'Next',
  confirm: {
    publish: 'Publish this announcement?', schedule: 'Schedule this announcement?', publishBody: 'About {n} people will see it. If the inbox is selected, it is sent once.',
    cancel: 'Cancel the schedule?', cancelBody: 'The announcement goes back to draft', archive: 'Archive this announcement?', archiveBody: 'Users will no longer see it; its numbers stay available',
    delete: 'Delete this draft?', deleteBody: 'This cannot be undone',
  },
  done: { cancel: 'Back to draft', archive: 'Archived', delete: 'Deleted' },
  m: {
    title: 'Reach', eligible: 'Audience', atRelease: 'At release · now {n}', estimate: 'Estimate', readers: 'Read',
    readRate: '{r}% ({n} of {of})', viewers: 'Seen', viewersNote: 'From browsers; incomplete when users opted out', cta: 'Button clicks',
    dismissed: 'Banner dismissed', acks: 'Acknowledged (this version)', acksAll: 'All versions {n} · current v{v}', inbox: 'Inbox',
    del: { pending: 'Pending', sent: 'Sent', skipped: 'Skipped', failed: 'Failed' },
    howto: 'A read % is shown only for notices sent to specific users; for everyone or by role you see counts against the estimate',
  },
}

const inc: typeof insightsTh.inc = {
  title: 'Income', subtitle: 'Money actually received from orders (plans, renewals, add-ons and credits), counted on the day it arrived',
  export: 'Export orders (CSV)', bahtUnit: 'THB',
  preset: { '7': '7 days', '30': '30 days', '90': '90 days', month: 'This month', lastMonth: 'Last month', '365': '12 months' },
  range: '{from} to {to} ({tz})', firstPayment: 'First payment received {t}', noPayments: 'No payment received yet', mixed: 'Several currencies ({c}); totals may be wrong',
  kpi: {
    net: 'Net income', orders: 'Paid orders', payers: 'Paying customers', averageOrder: 'Average order', discounts: 'Discounts given',
    netHint: 'Received {g} − refunded {r}', refundedN: '{n} refunded', noRefunds: 'No refunds', payersHint: '{n} new · {r} returning',
    perPayer: '{v} per customer', discountsHint: 'From coupons and promotions (not part of income)',
  },
  chart: 'Daily income', byKind: 'By type', byPlan: 'By plan', byMethod: 'How payment was confirmed',
  groupNote: '{o} orders · {p} people · {s}', noPlanIncome: 'No plan income in this range',
  kind: { plan: 'New plan', renewal: 'Renewal', brand_addon: 'Extra brand', storage_addon: 'Extra storage', credits: 'Credits', other: 'Other' },
  method: { slip2go: 'Automatic slip check', staff: 'Confirmed by staff', unknown: 'Not recorded' },
  pipeline: 'Not counted as income yet', slipReview: 'Slip sent, waiting for a check', waiting: 'Waiting for a transfer', pipelineHint: 'Unconfirmed right now; some will expire unpaid', openBilling: 'Review slips',
  checkout: 'Checkout success', checkoutLine: 'Started {s} · paid {p} · expired {e} · rejected {r} · still open {o}', checkoutHint: 'Orders created in this range, excluding ones still open',
  subs: 'Accounts with an active plan', subsLine: '{n} active plans · {e} end within 7 days', expiringN: '{n} end within 7 days',
  recent: 'Latest payments', creditsN: '{n} credits', discountOff: '{v} off', refunded: 'Refunded',
  cols: { paidAt: 'Received', reference: 'Reference', what: 'Item', amount: 'Amount', method: 'Confirmed by' },
  empty: 'No income in this range', emptyHint: 'Pick another range, or see the unconfirmed amounts below',
  defs: [
    'Income = paid orders, counted on the day the money arrived (paidAt) in the selected time zone',
    'Refunds: there is no refund date, so a refund is subtracted on the original payment date',
    'Amounts are what customers actually paid after discounts, before any taxes',
    'CampBoard fees are paid in credits, so they are already inside credit income. Money brands pay creators is not Plannity income',
    'New customer = someone whose first ever payment falls in this range',
    'Staff accounts and test domains are excluded by default',
  ],
}

export const news: typeof newsTh = {
  nav: "What's New", title: "What's New", subtitle: 'New features, maintenance and notices from the Plannity team',
  tabs: { all: 'All', unread: 'Unread' }, allCategories: 'All categories', markAll: 'Mark all read', refresh: 'Refresh',
  empty: 'Nothing new yet', emptyBody: 'Notices from the Plannity team will show up here', emptyUnread: "You're all caught up",
  unread: 'Unread', pinned: 'Pinned', needsAck: 'Needs acknowledgement', ack: 'Acknowledge', acked: 'Acknowledgement saved', ackedShort: 'Acknowledged',
  until: 'Shown until {t}', dismiss: 'Dismiss',
  cat: { feature: 'New feature', maintenance: 'Maintenance', service: 'Service status', tip: 'Tip', event: 'Event', policy: 'Policy', general: 'General' },
  prio: { normal: 'Normal', important: 'Important', critical: 'Urgent' },
}

export default { an, ann, inc }
