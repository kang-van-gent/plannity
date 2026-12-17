'use strict';

/**
 * Product analytics event catalog v1 (spec §4.3). The ONLY events and properties accepted.
 *
 *  - source 'client': intent / navigation, sent by the browser (POST /api/journey/batch).
 *  - source 'server': authoritative outcomes, written after commit (outbox consumer or auth hook).
 *    The ingestion endpoint refuses server names, so a browser can never claim an outcome.
 *  - `meaningful`: counts toward meaningful-active users (ACTIVE_DEFINITION_VERSION). Passive
 *    events (page views, heartbeats, logins) never do.
 *  - `instrumented: false`: listed so dashboards show "not instrumented" instead of zero.
 *
 * Property values are enums or short keys (lowercase, [a-z0-9_.:-]); never free text, URLs,
 * emails, captions, briefs, chat or payment data.
 */

const KEY = /^[a-z0-9][a-z0-9_.:-]{0,59}$/;
const OPAQUE = /^[A-Za-z0-9_-]{6,64}$/;

const key = () => ({ check: (v) => typeof v === 'string' && KEY.test(v) });
const oneOf = (...values) => ({ check: (v) => values.includes(v), values });
const int = (min, max) => ({ check: (v) => Number.isInteger(v) && v >= min && v <= max });
const bool = () => ({ check: (v) => typeof v === 'boolean' });
const opaque = () => ({ check: (v) => typeof v === 'string' && OPAQUE.test(v) });

const PLATFORM = oneOf('facebook', 'instagram', 'tiktok', 'youtube', 'line', 'x', 'linkedin');
const CONTENT_STATUS = oneOf('draft', 'in_review', 'approved', 'scheduled', 'published');
const AUTH_METHOD = oneOf('email', 'google', 'facebook', 'apple');
const ROLE = oneOf('owner', 'admin', 'editor', 'viewer');
const UTM = key();
const DEVICE = oneOf('mobile', 'tablet', 'desktop', 'other');
const CHANNEL = oneOf('direct', 'search', 'social', 'referral', 'email', 'campaign', 'internal', 'unknown');
const PLACEMENT = oneOf('board', 'banner', 'inbox', 'detail');

// feature keys used for adoption and filters
const FEATURES = Object.freeze(['onboarding', 'content_planning', 'graphic_brief', 'team', 'auto_post', 'campboard', 'announcements', 'account', 'navigation', 'reliability']);

/** name → definition. */
const EVENTS = Object.freeze({
  // Acquisition (client; anonymous visitors only with analytics consent)
  landing_viewed: { source: 'client', feature: 'navigation', props: { route_key: key(), utm_source: UTM, utm_medium: UTM, utm_campaign: UTM, channel: CHANNEL } },
  cta_clicked: { source: 'client', feature: 'navigation', props: { cta_key: key(), route_key: key() } },
  signup_started: { source: 'client', feature: 'account', props: { entry_point: key(), auth_method: AUTH_METHOD } },
  // Auth (server)
  signup_completed: { source: 'server', feature: 'account', props: { auth_method: AUTH_METHOD } },
  login_succeeded: { source: 'server', feature: 'account', props: { auth_method: AUTH_METHOD } },
  logout_completed: { source: 'server', feature: 'account', props: {}, instrumented: false, note: 'Sign-out only clears the app cookie; Strapi is not called.' },
  // Navigation (client)
  page_viewed: { source: 'client', feature: 'navigation', props: { route_key: key() } },
  feature_opened: { source: 'client', feature: 'navigation', props: { feature_key: key(), route_key: key() } },
  onboarding_step_viewed: { source: 'client', feature: 'onboarding', props: { step_key: key() } },
  onboarding_step_skipped: { source: 'client', feature: 'onboarding', props: { step_key: key() } },
  // Onboarding
  brand_creation_started: { source: 'client', feature: 'onboarding', props: { entry_point: key() } },
  brand_created: { source: 'server', feature: 'onboarding', meaningful: true, props: { onboarding_version: int(1, 99) } },
  onboarding_completed: { source: 'server', feature: 'onboarding', props: {}, instrumented: false, note: 'No onboarding checklist exists; first brand_created is used as the proxy.' },
  // Content planning
  content_creation_started: { source: 'client', feature: 'content_planning', props: { entry_point: key() } },
  content_created: { source: 'server', feature: 'content_planning', meaningful: true, value: true, props: { platform: PLATFORM, creation_method: oneOf('manual', 'ai', 'import') } },
  content_updated: { source: 'server', feature: 'content_planning', meaningful: true, props: { platform: PLATFORM } },
  content_deleted: { source: 'server', feature: 'content_planning', meaningful: true, props: { platform: PLATFORM } },
  content_status_changed: { source: 'server', feature: 'content_planning', meaningful: true, props: { old_status: CONTENT_STATUS, new_status: CONTENT_STATUS } },
  content_scheduled: { source: 'server', feature: 'content_planning', meaningful: true, props: { platform: PLATFORM } },
  // Graphic brief = design tasks (tasks.type = 'design'); covers the spec's task_assigned / task_completed.
  brief_created: { source: 'server', feature: 'graphic_brief', meaningful: true, value: true, props: { status: key(), assignment_type: oneOf('self', 'member', 'unassigned') } },
  brief_updated: { source: 'server', feature: 'graphic_brief', meaningful: true, props: { status: key() } },
  brief_assigned: { source: 'server', feature: 'graphic_brief', meaningful: true, props: { assignment_type: oneOf('self', 'member', 'unassigned') } },
  brief_completed: { source: 'server', feature: 'graphic_brief', meaningful: true, value: true, props: {} },
  // Team
  invitation_sent: { source: 'server', feature: 'team', meaningful: true, value: true, props: { member_role: ROLE } },
  invitation_accepted: { source: 'server', feature: 'team', meaningful: true, props: { member_role: ROLE } },
  member_removed: { source: 'server', feature: 'team', meaningful: true, props: { change: oneOf('removed', 'left') } },
  // Auto post
  facebook_connect_started: { source: 'client', feature: 'auto_post', props: { entry_point: key(), platform: PLATFORM } },
  facebook_connected: { source: 'server', feature: 'auto_post', meaningful: true, props: { platform: PLATFORM } },
  facebook_connection_failed: { source: 'server', feature: 'auto_post', props: { platform: PLATFORM, error_code: key() }, instrumented: false, note: 'Connect errors end in a browser redirect; only the client sees them today.' },
  post_publish_requested: { source: 'server', feature: 'auto_post', meaningful: true, value: true, props: { platform: PLATFORM, mode: oneOf('manual', 'auto') } },
  post_published: { source: 'server', feature: 'auto_post', meaningful: true, value: true, props: { platform: PLATFORM, mode: oneOf('manual', 'auto') } },
  post_publish_failed: { source: 'server', feature: 'auto_post', props: { platform: PLATFORM, error_code: key(), retryable: bool() } },
  // CampBoard
  campaign_list_viewed: { source: 'client', feature: 'campboard', props: { filter_type: key() } },
  campaign_viewed: { source: 'client', feature: 'campboard', props: { entry_point: key() }, entity: 'campaign' },
  application_started: { source: 'client', feature: 'campboard', props: { entry_point: key() }, entity: 'campaign' },
  creator_profile_completed: { source: 'server', feature: 'campboard', meaningful: true, props: {} },
  // campaign_created doubles as the spec's campaign_draft_created (discovery spec §12: reuse existing events).
  campaign_created: { source: 'server', feature: 'campboard', meaningful: true, props: { from_template: bool() } },
  campaign_published: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: {} },
  campaign_application_submitted: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: { quick_apply: bool(), new_creator: bool() } },
  campaign_application_status_changed: { source: 'server', feature: 'campboard', meaningful: true, props: { status: oneOf('APPLIED', 'SHORTLISTED', 'OFFERED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'OFFER_EXPIRED') } },
  // CampBoard activation & creator discovery (plannity-campboard-discovery-spec.md §12). No search text, briefs,
  // notes, messages or contact details: filter KEYS and count buckets only.
  campaign_template_viewed: { source: 'client', feature: 'campboard', props: { template_count: int(0, 200) } },
  campaign_template_selected: { source: 'client', feature: 'campboard', props: { template_key: key(), with_industry: bool(), with_season: bool() } },
  creator_onboarding_started: { source: 'client', feature: 'campboard', props: { entry_point: key() } },
  creator_directory_viewed: { source: 'client', feature: 'campboard', props: { entry_point: key() } },
  creator_search_performed: { source: 'client', feature: 'campboard', props: { filter_keys: key(), result_bucket: oneOf('0', '1_5', '6_20', '21_100', '101_plus'), sort: oneOf('relevance', 'followers', 'engagement', 'newest') } },
  creator_search_no_results: { source: 'client', feature: 'campboard', props: { filter_keys: key() } },
  creator_profile_viewed: { source: 'client', feature: 'campboard', props: { entry_point: key() } },
  creator_directory_opted_in: { source: 'server', feature: 'campboard', meaningful: true, props: {} },
  // Creator discovery v2: external (non-member) lookups are counted apart from member searches.
  external_creator_search_performed: { source: 'client', feature: 'campboard', props: { source: oneOf('youtube'), result_bucket: oneOf('0', '1_5', '6_20', '21_100', '101_plus') } },
  external_source_link_clicked: { source: 'client', feature: 'campboard', props: { source: oneOf('youtube') } },
  creator_shortlisted: { source: 'server', feature: 'campboard', meaningful: true, props: {} },
  creator_invitation_sent: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: {} },
  creator_invitation_accepted: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: {} },
  creator_invitation_declined: { source: 'server', feature: 'campboard', meaningful: true, props: {} },
  // Campaign-led acquisition & ownership transfer (growth spec §11). No tokens, contacts or answers.
  campaign_public_viewed: { source: 'client', feature: 'campboard', props: { source_channel: oneOf('direct', 'facebook', 'line', 'instagram', 'tiktok', 'email', 'other'), utm_source: UTM, utm_medium: UTM, utm_campaign: UTM, state: oneOf('open', 'closed') } },
  campaign_shared: { source: 'client', feature: 'campboard', props: { channel: oneOf('copy', 'native', 'line', 'facebook', 'x') } },
  campaign_apply_started: { source: 'client', feature: 'campboard', props: { signed_in: bool() } },
  quick_auth_completed: { source: 'client', feature: 'campboard', props: { auth_method: AUTH_METHOD, is_new_user: bool() } },
  agency_review_opened: { source: 'server', feature: 'campboard', meaningful: true, props: {} },
  agency_applicant_reviewed: { source: 'server', feature: 'campboard', meaningful: true, props: { outcome: oneOf('shortlist', 'select', 'reject', 'reopen'), actor: oneOf('reviewer', 'brand') } },
  applicant_overlap_marked: { source: 'server', feature: 'campboard', props: { actor: oneOf('reviewer', 'brand') } },
  application_result_resolved: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: { result_type: oneOf('selected', 'not_selected') } },
  campaign_transfer_proposed: { source: 'server', feature: 'campboard', props: {} },
  campaign_transfer_accepted: { source: 'server', feature: 'campboard', meaningful: true, props: {} },
  campaign_transfer_completed: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: {} },
  campaign_transfer_failed: { source: 'server', feature: 'campboard', props: { reason_code: key() } },
  agency_repeat_campaign_published: { source: 'server', feature: 'campboard', meaningful: true, value: true, props: {} },
  // UX (client)
  form_validation_failed: { source: 'client', feature: 'reliability', props: { form_key: key(), field_key: key() } },
  client_error: { source: 'client', feature: 'reliability', props: { error_code: key(), feature_key: key(), route_key: key() } },
  help_opened: { source: 'client', feature: 'navigation', props: { feature_key: key() } },
  // Reliability (server)
  business_action_failed: { source: 'server', feature: 'reliability', props: { operation_key: key(), error_code: key(), retryable: bool() } },
  integration_failed: { source: 'server', feature: 'reliability', props: { operation_key: key(), error_code: key(), retryable: bool() }, instrumented: false, note: 'Integration errors are kept on the publish destination; post_publish_failed covers auto post.' },
  // Session (client)
  session_started: { source: 'client', feature: 'navigation', props: { route_key: key(), device_category: DEVICE, channel: CHANNEL, utm_source: UTM, utm_medium: UTM, utm_campaign: UTM } },
  session_heartbeat: { source: 'client', feature: 'navigation', props: { route_key: key(), visible: bool(), active: bool() } },
  // Announcements
  announcement_viewed: { source: 'client', feature: 'announcements', props: { placement: PLACEMENT }, entity: 'announcement' },
  announcement_cta_clicked: { source: 'client', feature: 'announcements', props: { placement: PLACEMENT }, entity: 'announcement' },
  announcement_read: { source: 'server', feature: 'announcements', props: {}, entity: 'announcement' },
  announcement_dismissed: { source: 'server', feature: 'announcements', props: {}, entity: 'announcement' },
  announcement_acknowledged: { source: 'server', feature: 'announcements', props: { version: int(1, 9999) }, entity: 'announcement' },
});

const SCHEMA_VERSION = 1;
/** Versioned definitions (spec §5.4, §5.5): change the number when the lists change. */
const ACTIVE_DEFINITION_VERSION = 1;
const ACTIVATION_DEFINITION_VERSION = 1;
const MEANINGFUL = Object.freeze(Object.entries(EVENTS).filter(([, d]) => d.meaningful).map(([n]) => n));
/** First-value events by role (hypotheses, spec §5.4). */
const VALUE_EVENTS = Object.freeze({
  brand_owner: ['content_created', 'brief_created', 'post_publish_requested', 'post_published', 'campaign_published', 'invitation_sent'],
  team_member: ['content_created', 'content_updated', 'content_status_changed', 'brief_completed', 'brief_updated'],
  creator: ['campaign_application_submitted'],
  none: ['content_created', 'brief_created', 'campaign_published', 'campaign_application_submitted'],
});
const ALL_VALUE = Object.freeze([...new Set(Object.values(VALUE_EVENTS).flat())]);

/** Funnel presets (spec §5.4). `relation` steps are derived from DB relations, not actor order. */
const FUNNELS = Object.freeze({
  acquisition: { steps: ['landing_viewed', 'signup_started', 'signup_completed'], anonymous: true },
  brand_onboarding: { steps: ['signup_completed', 'brand_created', 'content_created', 'brief_created'], sameBrandFrom: 1 },
  auto_post: { steps: ['facebook_connect_started', 'facebook_connected', 'post_publish_requested', 'post_published'] },
  campboard_brand: { steps: ['signup_completed', 'campaign_created', 'campaign_published'], derived: 'first_application' },
  campboard_creator: { steps: ['signup_completed', 'creator_profile_completed', 'campaign_viewed', 'campaign_application_submitted'] },
  // Discovery spec §12 funnels A–C.
  campboard_template: { steps: ['campaign_template_viewed', 'campaign_template_selected', 'campaign_created', 'campaign_published'] },
  campboard_onboarding: { steps: ['creator_onboarding_started', 'creator_profile_completed', 'campaign_application_submitted'] },
  // Growth spec §11: public link → apply start → submitted (unique sessions/users per the funnel engine's rules).
  campboard_public_apply: { steps: ['campaign_public_viewed', 'campaign_apply_started', 'campaign_application_submitted'] },
  creator_discovery: { steps: ['creator_directory_viewed', 'creator_search_performed', 'creator_profile_viewed', 'creator_invitation_sent', 'creator_invitation_accepted'] },
});

/** Error codes a browser may report: short keys only. */
const normalizeKey = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9_.:-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);

/** Validates one event's properties. Returns { props } or { error }. Unknown keys are rejected. */
function cleanProps(name, input) {
  const def = EVENTS[name];
  if (!def) return { error: 'unknown_event' };
  const out = {};
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  for (const [k, v] of Object.entries(src)) {
    if (v === null || v === undefined || v === '') continue;
    const rule = def.props[k];
    if (!rule) return { error: `unexpected_property:${normalizeKey(k)}` };
    if (!rule.check(v)) return { error: `invalid_property:${k}` };
    out[k] = v;
  }
  return { props: out };
}

const featureOf = (name) => EVENTS[name]?.feature ?? null;

module.exports = {
  EVENTS, FEATURES, SCHEMA_VERSION, ACTIVE_DEFINITION_VERSION, ACTIVATION_DEFINITION_VERSION, MEANINGFUL, VALUE_EVENTS, ALL_VALUE, FUNNELS,
  cleanProps, featureOf, normalizeKey, OPAQUE, KEY,
};
