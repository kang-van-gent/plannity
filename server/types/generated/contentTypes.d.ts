import type { Schema, Struct } from '@strapi/strapi';

export interface AdminApiToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_tokens';
  info: {
    description: '';
    displayName: 'Api Token';
    name: 'Api Token';
    pluralName: 'api-tokens';
    singularName: 'api-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    adminPermissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::permission'
    >;
    adminUserOwner: Schema.Attribute.Relation<'manyToOne', 'admin::user'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    encryptedKey: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    expiresAt: Schema.Attribute.DateTime;
    kind: Schema.Attribute.Enumeration<['content-api', 'admin']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'content-api'>;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::api-token-permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.Enumeration<['read-only', 'full-access', 'custom']> &
      Schema.Attribute.DefaultTo<'read-only'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminApiTokenPermission extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_api_token_permissions';
  info: {
    description: '';
    displayName: 'API Token Permission';
    name: 'API Token Permission';
    pluralName: 'api-token-permissions';
    singularName: 'api-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::api-token-permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminAuditLog extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_audit_logs';
  info: {
    displayName: 'Audit Log';
    pluralName: 'audit-logs';
    singularName: 'audit-log';
  };
  options: {
    draftAndPublish: false;
    timestamps: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::audit-log'> &
      Schema.Attribute.Private;
    payload: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<'oneToOne', 'admin::user'>;
  };
}

export interface AdminPermission extends Struct.CollectionTypeSchema {
  collectionName: 'admin_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'Permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    actionParameters: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    apiToken: Schema.Attribute.Relation<'manyToOne', 'admin::api-token'>;
    conditions: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<[]>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::permission'> &
      Schema.Attribute.Private;
    properties: Schema.Attribute.JSON & Schema.Attribute.DefaultTo<{}>;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<'manyToOne', 'admin::role'>;
    subject: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminRole extends Struct.CollectionTypeSchema {
  collectionName: 'admin_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'Role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::role'> &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<'oneToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    users: Schema.Attribute.Relation<'manyToMany', 'admin::user'>;
  };
}

export interface AdminSession extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_sessions';
  info: {
    description: 'Session Manager storage';
    displayName: 'Session';
    name: 'Session';
    pluralName: 'sessions';
    singularName: 'session';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
    i18n: {
      localized: false;
    };
  };
  attributes: {
    absoluteExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    childId: Schema.Attribute.String & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deviceId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::session'> &
      Schema.Attribute.Private;
    metadata: Schema.Attribute.JSON & Schema.Attribute.Private;
    origin: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    status: Schema.Attribute.String & Schema.Attribute.Private;
    type: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
  };
}

export interface AdminTransferToken extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_tokens';
  info: {
    description: '';
    displayName: 'Transfer Token';
    name: 'Transfer Token';
    pluralName: 'transfer-tokens';
    singularName: 'transfer-token';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }> &
      Schema.Attribute.DefaultTo<''>;
    expiresAt: Schema.Attribute.DateTime;
    lastUsedAt: Schema.Attribute.DateTime;
    lifespan: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token-permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminTransferTokenPermission
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_transfer_token_permissions';
  info: {
    description: '';
    displayName: 'Transfer Token Permission';
    name: 'Transfer Token Permission';
    pluralName: 'transfer-token-permissions';
    singularName: 'transfer-token-permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'admin::transfer-token-permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    token: Schema.Attribute.Relation<'manyToOne', 'admin::transfer-token'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface AdminUser extends Struct.CollectionTypeSchema {
  collectionName: 'admin_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'User';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    apiTokens: Schema.Attribute.Relation<'oneToMany', 'admin::api-token'> &
      Schema.Attribute.Private;
    blocked: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    firstname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    isActive: Schema.Attribute.Boolean &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<false>;
    lastname: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'admin::user'> &
      Schema.Attribute.Private;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    preferedLanguage: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    registrationToken: Schema.Attribute.String & Schema.Attribute.Private;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    resetPasswordTokenExpiresAt: Schema.Attribute.DateTime &
      Schema.Attribute.Private;
    roles: Schema.Attribute.Relation<'manyToMany', 'admin::role'> &
      Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String;
  };
}

export interface ApiActivityLogActivityLog extends Struct.CollectionTypeSchema {
  collectionName: 'activity_logs';
  info: {
    description: 'Append-only record of who changed what in a brand, and when. Written by the server only; never edited or deleted through the API.';
    displayName: 'Activity Log';
    pluralName: 'activity-logs';
    singularName: 'activity-log';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    actor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    actorName: Schema.Attribute.String & Schema.Attribute.Required;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    changes: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    entityId: Schema.Attribute.String & Schema.Attribute.Required;
    entityTitle: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    entityType: Schema.Attribute.Enumeration<
      ['brand', 'content', 'member', 'media']
    > &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::activity-log.activity-log'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAnalyticsAnalyticsEvent
  extends Struct.CollectionTypeSchema {
  collectionName: 'analytics_events';
  info: {
    description: 'First-party product telemetry (spec \u00A74). Allowlisted event names and properties only: no captions, briefs, chats, credentials, emails, full URLs or file contents. actorId is the internal user key (never shown to staff; they see actorRef). Raw rows are purged after ANALYTICS_RAW_RETENTION_DAYS.';
    displayName: 'Analytics event';
    pluralName: 'analytics-events';
    singularName: 'analytics-event';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    actorId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    actorRef: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 16;
      }>;
    anonymousId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    brandId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    entityId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    entityType: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    environment: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    eventName: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    feature: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::analytics.analytics-event'
    > &
      Schema.Attribute.Private;
    meaningful: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    occurredAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    properties: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    receivedAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    roleSnapshot: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    schemaVersion: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    source: Schema.Attribute.Enumeration<['client', 'server']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAnalyticsAnalyticsRollup
  extends Struct.CollectionTypeSchema {
  collectionName: 'analytics_daily_rollups';
  info: {
    description: 'Aggregate counts per day (Asia/Bangkok calendar day) that outlive the raw events. Unique per date/metric/dimension; recomputed for recent days when late events arrive.';
    displayName: 'Analytics daily rollup';
    pluralName: 'analytics-rollups';
    singularName: 'analytics-rollup';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    computedAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dateBucket: Schema.Attribute.Date & Schema.Attribute.Required;
    dimensionKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }> &
      Schema.Attribute.DefaultTo<'all'>;
    dimensionValue: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }> &
      Schema.Attribute.DefaultTo<'all'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::analytics.analytics-rollup'
    > &
      Schema.Attribute.Private;
    metric: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    value: Schema.Attribute.Decimal & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiAnalyticsAnalyticsSession
  extends Struct.CollectionTypeSchema {
  collectionName: 'analytics_sessions';
  info: {
    description: 'Estimated app sessions (spec \u00A74.4): 30-minute inactivity timeout; end and active time are estimates from the last event / visible heartbeats, never from browser close.';
    displayName: 'Analytics session';
    pluralName: 'analytics-sessions';
    singularName: 'analytics-session';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    acquisitionChannel: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    activeSeconds: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    actorId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    anonymousId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deviceCategory: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    entryRoute: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    environment: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    eventCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    exitRoute: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    lastHeartbeatAt: Schema.Attribute.DateTime;
    lastSeenAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::analytics.analytics-session'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sessionId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    startedAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiAnnouncementAnnouncement
  extends Struct.CollectionTypeSchema {
  collectionName: 'announcements';
  info: {
    description: "Official one-to-many notices from Plannity staff (spec \u00A76), shown under \u0E02\u0E48\u0E32\u0E27\u0E2A\u0E32\u0E23 / What's New. Body is sanitized Markdown (no HTML). releasedAt = when it went live (Strapi reserves publishedAt). version = content version for acknowledgements; rowVersion = optimistic concurrency for edits.";
    displayName: 'Announcement';
    pluralName: 'announcements';
    singularName: 'announcement';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    archivedAt: Schema.Attribute.DateTime;
    audienceAtRelease: Schema.Attribute.Integer;
    audienceRoles: Schema.Attribute.JSON;
    audienceType: Schema.Attribute.Enumeration<['ALL', 'ROLES', 'USERS']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ALL'>;
    audienceUserIds: Schema.Attribute.JSON;
    authorId: Schema.Attribute.Integer;
    body: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 10000;
      }>;
    category: Schema.Attribute.Enumeration<
      ['feature', 'maintenance', 'service', 'tip', 'event', 'policy', 'general']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'general'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    ctaLabel: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    ctaUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    editorId: Schema.Attribute.Integer;
    expiresAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::announcement.announcement'
    > &
      Schema.Attribute.Private;
    media: Schema.Attribute.JSON;
    pinned: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    placements: Schema.Attribute.JSON;
    priority: Schema.Attribute.Enumeration<
      ['normal', 'important', 'critical']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'normal'>;
    publishedAt: Schema.Attribute.DateTime;
    releasedAt: Schema.Attribute.DateTime;
    requiresAck: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    rowVersion: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    scheduledAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'EXPIRED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'DRAFT'>;
    summary: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 140;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiAnnouncementAnnouncementDelivery
  extends Struct.CollectionTypeSchema {
  collectionName: 'announcement_deliveries';
  info: {
    description: 'Notification-inbox fan-out record (snapshot at publish time). Unique per announcement, user, channel and version, so retries never deliver twice.';
    displayName: 'Announcement delivery';
    pluralName: 'announcement-deliverys';
    singularName: 'announcement-delivery';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    announcementId: Schema.Attribute.Integer & Schema.Attribute.Required;
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    channel: Schema.Attribute.Enumeration<['inbox']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'inbox'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::announcement.announcement-delivery'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    sentAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['PENDING', 'SENT', 'SKIPPED', 'FAILED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PENDING'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.Integer & Schema.Attribute.Required;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiAnnouncementAnnouncementUserState
  extends Struct.CollectionTypeSchema {
  collectionName: 'announcement_user_states';
  info: {
    description: 'Per-user read / dismiss / acknowledge state (sparse: a row exists only after the user did something). Unique per announcement and user.';
    displayName: 'Announcement user state';
    pluralName: 'announcement-user-states';
    singularName: 'announcement-user-state';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    acknowledgedAt: Schema.Attribute.DateTime;
    acknowledgedVersion: Schema.Attribute.Integer;
    announcementId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dismissedAt: Schema.Attribute.DateTime;
    firstViewedAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::announcement.announcement-user-state'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    readAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiAppSettingAppSetting extends Struct.SingleTypeSchema {
  collectionName: 'app_settings';
  info: {
    description: 'Integration settings managed here instead of server/.env: Social channels (Meta, TikTok), PromptPay, Slip2Go, the mail server (Brevo) media storage (Backblaze B2), the CampBoard and staff console switches. A filled field overrides .env; an empty field uses .env. Saved changes apply within seconds, no restart. Secret fields are encrypted when saved (they then show as v1.\u2026): to change one, clear it and paste the new value. Secret fields need SOCIAL_TOKEN_KEY in .env (it encrypts them). Server-only settings (database, JWT, SOCIAL_TOKEN_KEY, PUBLIC_URL) stay in .env.';
    displayName: 'App settings';
    pluralName: 'app-settings';
    singularName: 'app-setting';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    analyticsEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    analyticsLiveEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    announcementsEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    brevoApiKey: Schema.Attribute.Text & Schema.Attribute.Private;
    campboardEnabled: Schema.Attribute.Boolean;
    campboardExternalReviewEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    campboardInvitationsEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    campboardPublicApplyEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    campboardSourcingBrandIds: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    campboardTemplatesEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    campboardTransferEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    chatEnabled: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creatorDiscoveryEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    creatorYoutubeLookupEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    creatorYoutubeSearchBudgetPerDay: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 10000;
          min: 1;
        },
        number
      >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::app-setting.app-setting'
    > &
      Schema.Attribute.Private;
    mailEnabled: Schema.Attribute.Boolean;
    mailFromEmail: Schema.Attribute.Email &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    mailFromName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    mailReplyTo: Schema.Attribute.Email &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    mediaAlertEmail: Schema.Attribute.Email &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    mediaControlReason: Schema.Attribute.Text;
    mediaGlobalBudgetGb: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 1000000;
          min: 0;
        },
        number
      >;
    mediaGlobalMode: Schema.Attribute.Enumeration<
      ['beta_free_guard', 'paid_capacity', 'uploads_paused']
    >;
    mediaMaxImageMb: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 100;
          min: 0.1;
        },
        number
      >;
    mediaQuotaSoloGb: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 100000;
          min: 0;
        },
        number
      >;
    mediaQuotaStudioGb: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 100000;
          min: 0;
        },
        number
      >;
    mediaQuotaTeamGb: Schema.Attribute.Decimal &
      Schema.Attribute.SetMinMax<
        {
          max: 100000;
          min: 0;
        },
        number
      >;
    mediaStorageAddonsEnabled: Schema.Attribute.Boolean;
    mediaStorageProvider: Schema.Attribute.Enumeration<
      ['backblaze', 'r2', 'local']
    >;
    mediaTrashDays: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 365;
          min: 0;
        },
        number
      >;
    mediaUploadEnabled: Schema.Attribute.Boolean;
    metaAppId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    metaAppSecret: Schema.Attribute.Text & Schema.Attribute.Private;
    metaGraphVersion: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 10;
      }>;
    metaLoginConfigId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    notificationsEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    paymentOrderTtlMinutes: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 1440;
          min: 5;
        },
        number
      >;
    platformAdminEnabled: Schema.Attribute.Boolean;
    promptpayId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    promptpayName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    promptpayType: Schema.Attribute.Enumeration<
      ['phone_number', 'citizen_id', 'e_wallet']
    >;
    publishedAt: Schema.Attribute.DateTime;
    r2AccessKeyId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 128;
      }>;
    r2AccountId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    r2Endpoint: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    r2MediaBucket: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 63;
      }>;
    r2QuarantineBucket: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 63;
      }>;
    r2SecretAccessKey: Schema.Attribute.Text & Schema.Attribute.Private;
    realtimeEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    receiverAccountNumber: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    receiverAccountType: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 5;
      }>;
    receiverBankAccount: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    receiverBankType: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 5;
      }>;
    receiverNameTh: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    rewardReferralsEnabled: Schema.Attribute.Boolean;
    rewardsEnabled: Schema.Attribute.Boolean;
    s3ConditionalWrites: Schema.Attribute.Boolean;
    s3Endpoint: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    s3MediaAccessKeyId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 128;
      }>;
    s3MediaBucket: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 63;
      }>;
    s3MediaSecretAccessKey: Schema.Attribute.Text & Schema.Attribute.Private;
    s3QuarantineAccessKeyId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 128;
      }>;
    s3QuarantineBucket: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 63;
      }>;
    s3QuarantineSecretAccessKey: Schema.Attribute.Text &
      Schema.Attribute.Private;
    s3Region: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    slip2goApiUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    slip2goAutoApprove: Schema.Attribute.Boolean;
    slip2goGenerateQr: Schema.Attribute.Boolean;
    slip2goSecretKey: Schema.Attribute.Text & Schema.Attribute.Private;
    slip2goTimeoutMs: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 60000;
          min: 2000;
        },
        number
      >;
    socialTestMode: Schema.Attribute.Boolean;
    tiktokAudited: Schema.Attribute.Boolean;
    tiktokClientKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    tiktokClientSecret: Schema.Attribute.Text & Schema.Attribute.Private;
    tiktokSandbox: Schema.Attribute.Boolean;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    youtubeApiKey: Schema.Attribute.Text & Schema.Attribute.Private;
  };
}

export interface ApiBlogPostBlogPost extends Struct.CollectionTypeSchema {
  collectionName: 'blog_posts';
  info: {
    description: 'Public articles shown at /blog. Only published entries appear on the site.';
    displayName: 'Blog post';
    pluralName: 'blog-posts';
    singularName: 'blog-post';
  };
  options: {
    draftAndPublish: true;
  };
  attributes: {
    author: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }> &
      Schema.Attribute.DefaultTo<'Plannity Team'>;
    category: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    content: Schema.Attribute.Blocks & Schema.Attribute.Required;
    cover: Schema.Attribute.Media<'images'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    excerpt: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    featured: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::blog-post.blog-post'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    seoDescription: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    seoTitle: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 70;
      }>;
    slug: Schema.Attribute.UID<'title'> & Schema.Attribute.Required;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBrandInvitationBrandInvitation
  extends Struct.CollectionTypeSchema {
  collectionName: 'brand_invitations';
  info: {
    description: 'Invitation to join a brand. Only a SHA-256 hash of the token is stored.';
    displayName: 'Brand Invitation';
    pluralName: 'brand-invitations';
    singularName: 'brand-invitation';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    acceptedAt: Schema.Attribute.DateTime;
    acceptedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email & Schema.Attribute.Required;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    invitedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::brand-invitation.brand-invitation'
    > &
      Schema.Attribute.Private;
    pendingKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    positionKeys: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Enumeration<['admin', 'editor', 'viewer']> &
      Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<
      ['pending', 'accepted', 'declined', 'cancelled', 'expired']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    tokenHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiBrandMembershipBrandMembership
  extends Struct.CollectionTypeSchema {
  collectionName: 'brand_memberships';
  info: {
    description: "A user's role in one brand (Team Workspace). Permissions are derived from this, never from a global user role.";
    displayName: 'Brand Membership';
    pluralName: 'brand-memberships';
    singularName: 'brand-membership';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    joinedAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::brand-membership.brand-membership'
    > &
      Schema.Attribute.Private;
    memberKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    positionKeys: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Enumeration<['owner', 'admin', 'editor', 'viewer']> &
      Schema.Attribute.Required;
    roleUpdatedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<['active', 'removed']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'active'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
  };
}

export interface ApiBrandBrand extends Struct.CollectionTypeSchema {
  collectionName: 'brands';
  info: {
    description: 'A brand profile owned by a user (spec \u00A78).';
    displayName: 'Brand';
    pluralName: 'brands';
    singularName: 'brand';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    archivedAt: Schema.Attribute.DateTime;
    campboardVerification: Schema.Attribute.Enumeration<
      ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED']
    > &
      Schema.Attribute.DefaultTo<'NOT_STARTED'>;
    campboardVerificationNote: Schema.Attribute.Text & Schema.Attribute.Private;
    campboardVerificationRequestedAt: Schema.Attribute.DateTime;
    campboardVerificationReviewedAt: Schema.Attribute.DateTime;
    color: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 9;
      }> &
      Schema.Attribute.DefaultTo<'#6C4CF5'>;
    contents: Schema.Attribute.Relation<'oneToMany', 'api::content.content'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    invitations: Schema.Attribute.Relation<
      'oneToMany',
      'api::brand-invitation.brand-invitation'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::brand.brand'> &
      Schema.Attribute.Private;
    logo: Schema.Attribute.Media<'images'>;
    logoUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    maxSeats: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    memberships: Schema.Attribute.Relation<
      'oneToMany',
      'api::brand-membership.brand-membership'
    >;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    profile: Schema.Attribute.JSON & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCampaign extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaigns';
  info: {
    description: 'A marketplace campaign of one brand. `brief` is the current brief; `briefHistory` keeps every earlier revision (never edited).';
    displayName: 'Campaign';
    pluralName: 'campaigns';
    singularName: 'campaign';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    author: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    brief: Schema.Attribute.JSON;
    briefHistory: Schema.Attribute.JSON;
    briefRevision: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    budgetSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    cancelReason: Schema.Attribute.Text;
    claimsRequired: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    closesOn: Schema.Attribute.Date;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    feeCredits: Schema.Attribute.Integer;
    industryKey: Schema.Attribute.String;
    lifecycle: Schema.Attribute.Enumeration<
      ['DRAFT', 'RECRUITING', 'ACTIVE', 'COMPLETED', 'PAUSED', 'CANCELLED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'DRAFT'>;
    listedAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign'
    > &
      Schema.Attribute.Private;
    moderationHidden: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    moderationReasonCode: Schema.Attribute.String;
    originalBrandId: Schema.Attribute.String;
    ownerChangedAt: Schema.Attribute.DateTime;
    publicLink: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    publicSlug: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    publishKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    recruitmentState: Schema.Attribute.Enumeration<
      ['OPEN', 'PAUSED', 'CLOSED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'CLOSED'>;
    resultDueOn: Schema.Attribute.Date;
    seasonalTag: Schema.Attribute.String;
    slotLimit: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 200;
          min: 1;
        },
        number
      >;
    sourceContent: Schema.Attribute.Relation<
      'manyToOne',
      'api::content.content'
    >;
    sourceContentTitle: Schema.Attribute.String;
    templateId: Schema.Attribute.String;
    templateVersion: Schema.Attribute.Integer;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiCampboardCampaignApplication
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_applications';
  info: {
    description: "One creator's application to one campaign, including the offer (terms snapshot + pay). A pending offer holds one slot until answered or expired.";
    displayName: 'Campaign Application';
    pluralName: 'campaign-applications';
    singularName: 'campaign-application';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    answers: Schema.Attribute.JSON;
    appKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    assignmentId: Schema.Attribute.String;
    briefRevision: Schema.Attribute.Integer & Schema.Attribute.Required;
    campaign: Schema.Attribute.Relation<'manyToOne', 'api::campboard.campaign'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    externalOverlap: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    feeSnapshotCredits: Schema.Attribute.Integer &
      Schema.Attribute.DefaultTo<0>;
    flags: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-application'
    > &
      Schema.Attribute.Private;
    newCreator: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    noticeAckAt: Schema.Attribute.DateTime;
    noticeVersion: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    offerCreatedAt: Schema.Attribute.DateTime;
    offerExpiresAt: Schema.Attribute.DateTime;
    offerGiftValueSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    offerGrossSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    offerHistory: Schema.Attribute.JSON;
    offerMessage: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    offerNetSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    offerNumber: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    offerRespondedAt: Schema.Attribute.DateTime;
    offerStatus: Schema.Attribute.Enumeration<
      ['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'REVOKED']
    >;
    offerTerms: Schema.Attribute.JSON;
    offerWithholdingSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    outcome: Schema.Attribute.Enumeration<['SELECTED', 'NOT_SELECTED']>;
    outcomeAt: Schema.Attribute.DateTime;
    outcomeBy: Schema.Attribute.String;
    overdueNotifiedAt: Schema.Attribute.DateTime;
    overlapMarkedAt: Schema.Attribute.DateTime;
    overlapMarkedBy: Schema.Attribute.String;
    pitch: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1500;
      }>;
    profile: Schema.Attribute.Relation<
      'manyToOne',
      'api::campboard.creator-profile'
    >;
    publishedAt: Schema.Attribute.DateTime;
    quickApply: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    reviewNote: Schema.Attribute.Text &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    reviewNoteAt: Schema.Attribute.DateTime;
    selectedSocialIds: Schema.Attribute.JSON;
    socialSnapshot: Schema.Attribute.JSON;
    status: Schema.Attribute.Enumeration<
      [
        'APPLIED',
        'SHORTLISTED',
        'OFFERED',
        'ACCEPTED',
        'REJECTED',
        'WITHDRAWN',
        'OFFER_EXPIRED',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'APPLIED'>;
    submittedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiCampboardCampaignAssignment
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_assignments';
  info: {
    description: 'The shared workroom after an offer is accepted (not brand membership). Deliverables, change requests and the timeline are kept here; payments and disputes have their own lists.';
    displayName: 'Campaign Assignment';
    pluralName: 'campaign-assignments';
    singularName: 'campaign-assignment';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amendments: Schema.Attribute.JSON;
    application: Schema.Attribute.Relation<
      'manyToOne',
      'api::campboard.campaign-application'
    >;
    applicationKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    campaign: Schema.Attribute.Relation<'manyToOne', 'api::campboard.campaign'>;
    cancelledAt: Schema.Attribute.DateTime;
    completedAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deliverables: Schema.Attribute.JSON;
    deliveryAcceptedAt: Schema.Attribute.DateTime;
    events: Schema.Attribute.JSON;
    giftValueSatang: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    grossSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-assignment'
    > &
      Schema.Attribute.Private;
    netDueSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    paymentDueDate: Schema.Attribute.Date;
    profile: Schema.Attribute.Relation<
      'manyToOne',
      'api::campboard.creator-profile'
    >;
    publishedAt: Schema.Attribute.DateTime;
    receivedAt: Schema.Attribute.DateTime;
    shippedAt: Schema.Attribute.DateTime;
    shippingAddress: Schema.Attribute.Text & Schema.Attribute.Private;
    shippingCarrier: Schema.Attribute.String;
    shippingState: Schema.Attribute.Enumeration<
      [
        'NOT_REQUIRED',
        'AWAITING_ADDRESS',
        'ADDRESS_SHARED',
        'SHIPPED',
        'RECEIVED',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'NOT_REQUIRED'>;
    shippingTracking: Schema.Attribute.String;
    terms: Schema.Attribute.JSON;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    withholdingSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
  };
}

export interface ApiCampboardCampaignDispute
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_disputes';
  info: {
    description: 'STAFF: review the case, then set status and write the outcome (a mediated outcome, not a legal ruling).';
    displayName: 'Campaign Dispute';
    pluralName: 'campaign-disputes';
    singularName: 'campaign-dispute';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    assignment: Schema.Attribute.Relation<
      'manyToOne',
      'api::campboard.campaign-assignment'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    details: Schema.Attribute.Text & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-dispute'
    > &
      Schema.Attribute.Private;
    openedBy: Schema.Attribute.Enumeration<['creator', 'hiring']> &
      Schema.Attribute.Required;
    opener: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    outcome: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Enumeration<
      ['NONPAYMENT', 'NON_DELIVERY', 'UNAUTHORIZED_CHANGE', 'SAFETY', 'OTHER']
    > &
      Schema.Attribute.Required;
    resolvedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'OPEN'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCampaignInvitation
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_invitations';
  info: {
    description: 'A brand invited a creator to apply to an existing campaign (spec \u00A79). Not hiring, a contract or a payment promise: accepting starts a normal application.';
    displayName: 'CampBoard \u00B7 Campaign invitation';
    pluralName: 'campaign-invitations';
    singularName: 'campaign-invitation';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activeKey: Schema.Attribute.String & Schema.Attribute.Unique;
    applicationId: Schema.Attribute.String;
    brandId: Schema.Attribute.String & Schema.Attribute.Required;
    campaignId: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creatorUserId: Schema.Attribute.String;
    expiresAt: Schema.Attribute.DateTime;
    history: Schema.Attribute.JSON;
    invitedBy: Schema.Attribute.String & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-invitation'
    > &
      Schema.Attribute.Private;
    message: Schema.Attribute.Text;
    profileId: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    respondedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PENDING'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiCampboardCampaignPayment
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_payments';
  info: {
    description: 'A direct transfer reported by the brand and confirmed (or disputed) by the creator. Records only: no money moves through Plannity and nothing is bank-verified.';
    displayName: 'Campaign Payment';
    pluralName: 'campaign-payments';
    singularName: 'campaign-payment';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amountSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    assignment: Schema.Attribute.Relation<
      'manyToOne',
      'api::campboard.campaign-assignment'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    idempotencyKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-payment'
    > &
      Schema.Attribute.Private;
    maskedReference: Schema.Attribute.String;
    note: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    respondedAt: Schema.Attribute.DateTime;
    responseNote: Schema.Attribute.Text;
    status: Schema.Attribute.Enumeration<
      ['SUBMITTED', 'CONFIRMED', 'DISPUTED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'SUBMITTED'>;
    submittedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    submittedByName: Schema.Attribute.String;
    transferDate: Schema.Attribute.Date;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCampaignReviewEvent
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_review_events';
  info: {
    description: 'Growth spec \u00A76: append-only history of every review change (actor, before/after state, overlap). Internal note text is not copied here.';
    displayName: 'CampBoard \u00B7 Application review event';
    pluralName: 'campaign-review-events';
    singularName: 'campaign-review-event';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    actorRef: Schema.Attribute.String;
    actorType: Schema.Attribute.Enumeration<
      ['REVIEWER', 'BRAND', 'STAFF', 'SYSTEM']
    >;
    applicationId: Schema.Attribute.String & Schema.Attribute.Required;
    applicationVersion: Schema.Attribute.Integer;
    campaignId: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    fromState: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-review-event'
    > &
      Schema.Attribute.Private;
    noteChanged: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    overlap: Schema.Attribute.Boolean;
    publishedAt: Schema.Attribute.DateTime;
    toState: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCampaignReviewGrant
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_review_grants';
  info: {
    description: "Growth spec \u00A76: a scoped, expiring invitation for one named reviewer to review one campaign's applicants. Only a hash of the link secret is stored; the link alone never grants access (an email code is required).";
    displayName: 'CampBoard \u00B7 Agency review grant';
    pluralName: 'campaign-review-grants';
    singularName: 'campaign-review-grant';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    accessCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    brandId: Schema.Attribute.String & Schema.Attribute.Required;
    campaignId: Schema.Attribute.String & Schema.Attribute.Required;
    claimBrandId: Schema.Attribute.String;
    claimRequestedAt: Schema.Attribute.DateTime;
    claimUserId: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime;
    issuedBy: Schema.Attribute.String;
    lastAccessAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-review-grant'
    > &
      Schema.Attribute.Private;
    otpAttempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    otpExpiresAt: Schema.Attribute.DateTime;
    otpHash: Schema.Attribute.String & Schema.Attribute.Private;
    otpSendCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    otpSentAt: Schema.Attribute.DateTime;
    publishedAt: Schema.Attribute.DateTime;
    recipientEmail: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    recipientName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    redeemedAt: Schema.Attribute.DateTime;
    remindersSent: Schema.Attribute.JSON;
    revokedAt: Schema.Attribute.DateTime;
    revokedReason: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    scopes: Schema.Attribute.JSON;
    tokenHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCampaignReviewSession
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_review_sessions';
  info: {
    description: 'Growth spec \u00A76: a short-lived session created after the invited reviewer proves their email. Only a hash of the session secret is stored.';
    displayName: 'CampBoard \u00B7 Agency review session';
    pluralName: 'campaign-review-sessions';
    singularName: 'campaign-review-session';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    campaignId: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime;
    grantId: Schema.Attribute.String & Schema.Attribute.Required;
    lastSeenAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-review-session'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    revokedAt: Schema.Attribute.DateTime;
    sessionHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCampaignSource
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_sources';
  info: {
    description: "Growth spec \u00A74: where an externally sourced campaign came from and the real Agency's permission. Private: never shown publicly except the hiring-party name and payer the brand chose to disclose.";
    displayName: 'CampBoard \u00B7 Campaign source';
    pluralName: 'campaign-sources';
    singularName: 'campaign-source';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    agencyContactName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    brandId: Schema.Attribute.String & Schema.Attribute.Required;
    campaignId: Schema.Attribute.String & Schema.Attribute.Required;
    confirmedAt: Schema.Attribute.DateTime;
    confirmedBy: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    disclosures: Schema.Attribute.JSON;
    hiringPartyName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    hiringPartyRef: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-source'
    > &
      Schema.Attribute.Private;
    payer: Schema.Attribute.Enumeration<
      ['HIRING_PARTY', 'PUBLISHER', 'OTHER']
    > &
      Schema.Attribute.DefaultTo<'HIRING_PARTY'>;
    payerNote: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    permissionEvidenceRef: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    permissionStatus: Schema.Attribute.Enumeration<
      ['PENDING', 'CONFIRMED', 'REVOKED']
    > &
      Schema.Attribute.DefaultTo<'PENDING'>;
    publishedAt: Schema.Attribute.DateTime;
    reviewCommitmentAt: Schema.Attribute.Date;
    sourceUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiCampboardCampaignTemplate
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_templates';
  info: {
    description: 'Starter templates for the campaign wizard (plannity-campboard-discovery-spec.md \u00A74). Edit them in the staff console (Super Admin \u2192 Campaign setup), which validates the defaults and bumps the version. A template only suggests: it never holds budget, pay, follower minimums, claims or dates.';
    displayName: 'CampBoard \u00B7 Campaign template';
    pluralName: 'campaign-templates';
    singularName: 'campaign-template';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    authorRef: Schema.Attribute.String;
    campaignType: Schema.Attribute.Enumeration<
      ['KOC_REVIEW', 'SPONSORED', 'UGC']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'KOC_REVIEW'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    defaults: Schema.Attribute.JSON;
    description: Schema.Attribute.Text;
    editorRef: Schema.Attribute.String;
    industryKey: Schema.Attribute.String;
    language: Schema.Attribute.Enumeration<['th', 'en']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'th'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-template'
    > &
      Schema.Attribute.Private;
    origin: Schema.Attribute.Enumeration<['SEED', 'STAFF']> &
      Schema.Attribute.DefaultTo<'STAFF'>;
    publishedAt: Schema.Attribute.DateTime;
    purpose: Schema.Attribute.String;
    schemaVersion: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    seasonalTag: Schema.Attribute.String;
    slug: Schema.Attribute.String & Schema.Attribute.Required;
    sortOrder: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<100>;
    status: Schema.Attribute.Enumeration<['DRAFT', 'PUBLISHED', 'ARCHIVED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'DRAFT'>;
    templateKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiCampboardCampaignTransfer
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_campaign_transfers';
  info: {
    description: "Growth spec \u00A77: a proposal to move one campaign from an authorized sourcing brand to the real Agency's brand. Staff propose and execute; the destination owner must accept the exact proposal first.";
    displayName: 'CampBoard \u00B7 Campaign ownership transfer';
    pluralName: 'campaign-transfers';
    singularName: 'campaign-transfer';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    acceptedAt: Schema.Attribute.DateTime;
    acceptedBy: Schema.Attribute.String;
    authorizationRef: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    campaignId: Schema.Attribute.String & Schema.Attribute.Required;
    campaignVersion: Schema.Attribute.Integer;
    cancelledAt: Schema.Attribute.DateTime;
    claimGrantId: Schema.Attribute.String;
    completionKey: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    declinedAt: Schema.Attribute.DateTime;
    dependencySnapshot: Schema.Attribute.JSON;
    destinationBrandId: Schema.Attribute.String & Schema.Attribute.Required;
    destinationIsHiringParty: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    executedAt: Schema.Attribute.DateTime;
    executedBy: Schema.Attribute.String;
    expiresAt: Schema.Attribute.DateTime;
    failureCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    history: Schema.Attribute.JSON;
    idempotencyKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 100;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.campaign-transfer'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    requestedBy: Schema.Attribute.String;
    sourceBrandId: Schema.Attribute.String & Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<
      [
        'PROPOSED',
        'ACCEPTED',
        'COMPLETED',
        'DECLINED',
        'EXPIRED',
        'CANCELLED',
        'FAILED',
      ]
    > &
      Schema.Attribute.DefaultTo<'PROPOSED'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiCampboardCreatorExternalJob
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_creator_external_jobs';
  info: {
    description: 'Private, self-reported work from outside CampBoard (with its payments and expenses). Never listed or verified.';
    displayName: 'Creator External Job';
    pluralName: 'creator-external-jobs';
    singularName: 'creator-external-job';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    archivedAt: Schema.Attribute.DateTime;
    clientName: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deliverables: Schema.Attribute.Text;
    deliveredAt: Schema.Attribute.DateTime;
    dueDate: Schema.Attribute.Date;
    expenses: Schema.Attribute.JSON;
    giftValueSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    grossSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.creator-external-job'
    > &
      Schema.Attribute.Private;
    notes: Schema.Attribute.Text;
    payments: Schema.Attribute.JSON;
    platform: Schema.Attribute.String;
    postUrl: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    source: Schema.Attribute.String;
    startDate: Schema.Attribute.Date;
    status: Schema.Attribute.String;
    title: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    withholdingSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
  };
}

export interface ApiCampboardCreatorProfile
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_creator_profiles';
  info: {
    description: 'STAFF: verify identity here \u2014 set identityStatus to VERIFIED (dates are filled in). Brands never see legal name, contact details or ID data.';
    displayName: 'Creator Profile';
    pluralName: 'creator-profiles';
    singularName: 'creator-profile';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    ageConfirmed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    availability: Schema.Attribute.Enumeration<
      ['AVAILABLE', 'LIMITED', 'UNAVAILABLE']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'AVAILABLE'>;
    avatarUrl: Schema.Attribute.String;
    bio: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 600;
      }>;
    categories: Schema.Attribute.JSON;
    completeness: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creatorTypes: Schema.Attribute.JSON;
    directoryConsentedAt: Schema.Attribute.DateTime;
    directoryConsentVersion: Schema.Attribute.String;
    directoryHidden: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    directoryHiddenReason: Schema.Attribute.String;
    directoryVisibility: Schema.Attribute.Enumeration<
      ['PRIVATE', 'DISCOVERABLE']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PRIVATE'>;
    displayName: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    identityExpiresAt: Schema.Attribute.DateTime;
    identityMethod: Schema.Attribute.Enumeration<['PROVIDER', 'MANUAL_REVIEW']>;
    identityProviderRef: Schema.Attribute.String & Schema.Attribute.Private;
    identityReasonCode: Schema.Attribute.String;
    identityReviewedBy: Schema.Attribute.String & Schema.Attribute.Private;
    identityStatus: Schema.Attribute.Enumeration<
      ['NOT_STARTED', 'PENDING', 'VERIFIED', 'REJECTED', 'REVOKED', 'EXPIRED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'NOT_STARTED'>;
    identityVerifiedAt: Schema.Attribute.DateTime;
    invitationBlocks: Schema.Attribute.JSON;
    languages: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.creator-profile'
    > &
      Schema.Attribute.Private;
    portfolioLinks: Schema.Attribute.JSON;
    primaryType: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    rateFromSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    region: Schema.Attribute.String;
    socials: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.creator-social-account'
    >;
    status: Schema.Attribute.Enumeration<['DRAFT', 'ACTIVE', 'SUSPENDED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'DRAFT'>;
    termsAcceptedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    userKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    visibility: Schema.Attribute.Enumeration<['MARKETPLACE', 'HIDDEN']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'MARKETPLACE'>;
  };
}

export interface ApiCampboardCreatorRateCard
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_creator_rate_cards';
  info: {
    description: "A creator's own service rate (spec \u00A77). Optional, negotiable supported; PRIVATE cards are never returned to brands or matched by filters. No automatic price estimates.";
    displayName: 'CampBoard \u00B7 Creator rate card';
    pluralName: 'creator-rate-cards';
    singularName: 'creator-rate-card';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    currency: Schema.Attribute.Enumeration<['THB', 'USD']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'THB'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.creator-rate-card'
    > &
      Schema.Attribute.Private;
    maxAmount: Schema.Attribute.Integer;
    minAmount: Schema.Attribute.Integer;
    negotiable: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    note: Schema.Attribute.String;
    profileId: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    serviceType: Schema.Attribute.Enumeration<
      [
        'SHORT_VIDEO',
        'PHOTO_POST',
        'CAROUSEL',
        'STORY',
        'LIVE',
        'UGC_VIDEO',
        'REVIEW',
        'STORE_VISIT',
        'OTHER',
      ]
    > &
      Schema.Attribute.Required;
    socialId: Schema.Attribute.String;
    unit: Schema.Attribute.Enumeration<
      ['PER_DELIVERABLE', 'PER_CAMPAIGN', 'PER_DAY']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PER_DELIVERABLE'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    visibility: Schema.Attribute.Enumeration<['BRANDS', 'PRIVATE']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'BRANDS'>;
  };
}

export interface ApiCampboardCreatorShortlist
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_creator_shortlists';
  info: {
    description: 'Creators a brand saved from Discover Creators (spec \u00A79). Per brand; never visible to the creator or to other brands.';
    displayName: 'CampBoard \u00B7 Brand shortlist';
    pluralName: 'creator-shortlists';
    singularName: 'creator-shortlist';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brandId: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.creator-shortlist'
    > &
      Schema.Attribute.Private;
    note: Schema.Attribute.Text;
    profileId: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    savedBy: Schema.Attribute.String;
    shortlistKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiCampboardCreatorSocialAccount
  extends Struct.CollectionTypeSchema {
  collectionName: 'cb_creator_social_accounts';
  info: {
    description: 'STAFF: open the profile URL, check the bio code, then set ownership to VERIFIED. Proves ownership only \u2014 follower numbers stay self-reported.';
    displayName: 'Creator Social Account';
    pluralName: 'creator-social-accounts';
    singularName: 'creator-social-account';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    avgComments: Schema.Attribute.Integer;
    avgLikes: Schema.Attribute.Integer;
    avgShares: Schema.Attribute.Integer;
    avgViews: Schema.Attribute.Integer;
    challengeCode: Schema.Attribute.String & Schema.Attribute.Private;
    challengeCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    challengeExpiresAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    engagementFormula: Schema.Attribute.String;
    engagementRate: Schema.Attribute.Decimal;
    followers: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    handle: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 30;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.creator-social-account'
    > &
      Schema.Attribute.Private;
    method: Schema.Attribute.Enumeration<['OAUTH', 'BIO_CHALLENGE']>;
    metricAsOf: Schema.Attribute.DateTime;
    metricOrigin: Schema.Attribute.Enumeration<
      ['USER_REPORTED', 'MANUAL_REVIEWED', 'API_CONFIRMED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'USER_REPORTED'>;
    metricReviewedBy: Schema.Attribute.String;
    metricReviewNote: Schema.Attribute.String;
    ownership: Schema.Attribute.Enumeration<
      [
        'UNVERIFIED',
        'CHALLENGE_PENDING',
        'PENDING_REVIEW',
        'VERIFIED',
        'REJECTED',
        'REVOKED',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'UNVERIFIED'>;
    periodEnd: Schema.Attribute.Date;
    periodStart: Schema.Attribute.Date;
    platform: Schema.Attribute.Enumeration<
      ['tiktok', 'instagram', 'facebook', 'youtube']
    > &
      Schema.Attribute.Required;
    profile: Schema.Attribute.Relation<
      'manyToOne',
      'api::campboard.creator-profile'
    >;
    profileUrl: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    sampleCount: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    verifiedAt: Schema.Attribute.DateTime;
    verifiedKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    viewsEngagementFormula: Schema.Attribute.String;
    viewsEngagementRate: Schema.Attribute.Decimal;
  };
}

export interface ApiCampboardTaxonomyTerm extends Struct.CollectionTypeSchema {
  collectionName: 'cb_taxonomy_terms';
  info: {
    description: 'Creator types, creator niches, brand industries and seasonal events (spec \u00A76). Stable slug ids; Thai/English labels and aliases. Edit in the staff console (Campaign setup \u2192 Taxonomy).';
    displayName: 'CampBoard \u00B7 Taxonomy term';
    pluralName: 'taxonomy-terms';
    singularName: 'taxonomy-term';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    aliases: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    kind: Schema.Attribute.Enumeration<
      ['CREATOR_TYPE', 'NICHE', 'INDUSTRY', 'SEASON']
    > &
      Schema.Attribute.Required;
    labelEn: Schema.Attribute.String & Schema.Attribute.Required;
    labelTh: Schema.Attribute.String & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::campboard.taxonomy-term'
    > &
      Schema.Attribute.Private;
    meta: Schema.Attribute.JSON;
    origin: Schema.Attribute.Enumeration<['SEED', 'STAFF']> &
      Schema.Attribute.DefaultTo<'STAFF'>;
    parentSlug: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    slug: Schema.Attribute.String & Schema.Attribute.Required;
    sortOrder: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<100>;
    termKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiChatChatAttachment extends Struct.CollectionTypeSchema {
  collectionName: 'chat_attachments';
  info: {
    description: "A file or image sent in a conversation. Private storage only; readable by the conversation's readers until expiresAt (staff policy), then the bytes are deleted and the message shows that the file expired.";
    displayName: 'Chat Attachment';
    pluralName: 'chat-attachments';
    singularName: 'chat-attachment';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    bytes: Schema.Attribute.Integer & Schema.Attribute.Required;
    contentHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    conversationId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    filename: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    height: Schema.Attribute.Integer;
    kind: Schema.Attribute.Enumeration<['IMAGE', 'FILE']> &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-attachment'
    > &
      Schema.Attribute.Private;
    messageId: Schema.Attribute.Integer;
    mime: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    purgedAt: Schema.Attribute.DateTime;
    storageBucket: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    storageKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    storageProvider: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    thumbKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uploaderUserId: Schema.Attribute.Integer & Schema.Attribute.Required;
    width: Schema.Attribute.Integer;
  };
}

export interface ApiChatChatConversation extends Struct.CollectionTypeSchema {
  collectionName: 'chat_conversations';
  info: {
    description: 'Conversation between a creator and a brand team (04-realtime-chat.md). INQUIRY: opened before the creator is hired (one per campaign \u00D7 creator); it becomes the ASSIGNMENT room when they are hired. Access is always re-derived from the campaign/assignment and brand membership.';
    displayName: 'Chat Conversation';
    pluralName: 'chat-conversations';
    singularName: 'chat-conversation';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    archivedAt: Schema.Attribute.DateTime;
    assignmentId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    assignmentRef: Schema.Attribute.Integer;
    brandId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    campaignId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    contextId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    contextType: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    conversationKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creatorUserId: Schema.Attribute.Integer & Schema.Attribute.Required;
    lastActivityAt: Schema.Attribute.DateTime;
    lastMessageSeq: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<0>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-conversation'
    > &
      Schema.Attribute.Private;
    nextSequence: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    publishedAt: Schema.Attribute.DateTime;
    state: Schema.Attribute.Enumeration<['OPEN', 'READ_ONLY', 'ARCHIVED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'OPEN'>;
    type: Schema.Attribute.Enumeration<['ASSIGNMENT', 'INQUIRY']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ASSIGNMENT'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiChatChatMessage extends Struct.CollectionTypeSchema {
  collectionName: 'chat_messages';
  info: {
    description: 'Conversation message: text, or a file/image (ATTACHMENT, optional caption in bodyText). Never edited or deleted by users. Moderation hides it behind a tombstone.';
    displayName: 'Chat Message';
    pluralName: 'chat-messages';
    singularName: 'chat-message';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    attachmentId: Schema.Attribute.Integer;
    bodyHash: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    bodyText: Schema.Attribute.Text;
    clientMessageId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    conversationId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-message'
    > &
      Schema.Attribute.Private;
    moderatedAt: Schema.Attribute.DateTime;
    moderationState: Schema.Attribute.Enumeration<['VISIBLE', 'HIDDEN']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'VISIBLE'>;
    publishedAt: Schema.Attribute.DateTime;
    senderSide: Schema.Attribute.Enumeration<
      ['CREATOR', 'HIRING', 'SUPPORT', 'SYSTEM']
    > &
      Schema.Attribute.Required;
    senderUserId: Schema.Attribute.Integer;
    seq: Schema.Attribute.Integer & Schema.Attribute.Required;
    systemEventId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    type: Schema.Attribute.Enumeration<['TEXT', 'SYSTEM', 'ATTACHMENT']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'TEXT'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiChatChatMute extends Struct.CollectionTypeSchema {
  collectionName: 'chat_mutes';
  info: {
    description: 'Per-user mute of message alerts for one conversation (null until = until switched back on).';
    displayName: 'Chat Mute';
    pluralName: 'chat-mutes';
    singularName: 'chat-mute';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    conversationId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-mute'
    > &
      Schema.Attribute.Private;
    mutedUntil: Schema.Attribute.DateTime;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiChatChatReadCursor extends Struct.CollectionTypeSchema {
  collectionName: 'chat_read_cursors';
  info: {
    description: 'Highest sequence a user has seen in a conversation. Only ever moves forward.';
    displayName: 'Chat Read Cursor';
    pluralName: 'chat-read-cursors';
    singularName: 'chat-read-cursor';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    conversationId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    lastReadSeq: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<0>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-read-cursor'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiChatChatReport extends Struct.CollectionTypeSchema {
  collectionName: 'chat_reports';
  info: {
    description: 'A user report about one message. Opens (or adds to) a CHAT_REPORT review case.';
    displayName: 'Chat Report';
    pluralName: 'chat-reports';
    singularName: 'chat-report';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activeKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    caseId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    conversationId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-report'
    > &
      Schema.Attribute.Private;
    messageId: Schema.Attribute.Integer & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    reasonCode: Schema.Attribute.Enumeration<
      ['SPAM', 'HARASSMENT', 'SCAM', 'INAPPROPRIATE', 'PERSONAL_DATA', 'OTHER']
    > &
      Schema.Attribute.Required;
    reporterId: Schema.Attribute.Integer & Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<['OPEN', 'ACTIONED', 'DISMISSED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'OPEN'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiChatChatRestriction extends Struct.CollectionTypeSchema {
  collectionName: 'chat_restrictions';
  info: {
    description: 'Moderation: a user may not send in one conversation. Dispute and support routes stay open.';
    displayName: 'Chat Restriction';
    pluralName: 'chat-restrictions';
    singularName: 'chat-restriction';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    active: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<true>;
    caseId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    conversationId: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::chat.chat-restriction'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    reasonCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiContentRevisionContentRevision
  extends Struct.CollectionTypeSchema {
  collectionName: 'content_revisions';
  info: {
    description: 'Immutable snapshot kept on edit/regenerate.';
    displayName: 'Content Revision';
    pluralName: 'content-revisions';
    singularName: 'content-revision';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    content: Schema.Attribute.Relation<'manyToOne', 'api::content.content'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::content-revision.content-revision'
    > &
      Schema.Attribute.Private;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Enumeration<['create', 'edit', 'regenerate']> &
      Schema.Attribute.Required;
    snapshot: Schema.Attribute.JSON & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiContentContent extends Struct.CollectionTypeSchema {
  collectionName: 'contents';
  info: {
    description: 'One planned content item; fields follow the AI output contract (spec \u00A79\u201310).';
    displayName: 'Content';
    pluralName: 'contents';
    singularName: 'content';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    archivedAt: Schema.Attribute.DateTime;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    caption: Schema.Attribute.Text;
    concept: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    cta: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    destinations: Schema.Attribute.Relation<
      'oneToMany',
      'api::publish-destination.publish-destination'
    >;
    format: Schema.Attribute.Enumeration<
      ['static', 'carousel', 'short_video', 'text']
    > &
      Schema.Attribute.Required;
    hashtags: Schema.Attribute.JSON;
    hook: Schema.Attribute.Text;
    imageOrder: Schema.Attribute.JSON & Schema.Attribute.Private;
    images: Schema.Attribute.Media<'images', true>;
    jobItemId: Schema.Attribute.String & Schema.Attribute.Unique;
    lastEditedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::content.content'
    > &
      Schema.Attribute.Private;
    objective: Schema.Attribute.Enumeration<
      ['awareness', 'engagement', 'consideration', 'conversion']
    > &
      Schema.Attribute.DefaultTo<'engagement'>;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    pillar: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    platform: Schema.Attribute.Enumeration<
      ['facebook', 'instagram', 'tiktok', 'youtube', 'line', 'x', 'linkedin']
    > &
      Schema.Attribute.Required;
    postedAt: Schema.Attribute.DateTime;
    postUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    rationale: Schema.Attribute.Text;
    scheduledDate: Schema.Attribute.Date;
    scheduledTime: Schema.Attribute.String;
    source: Schema.Attribute.Enumeration<['ai', 'manual']> &
      Schema.Attribute.DefaultTo<'manual'>;
    status: Schema.Attribute.Enumeration<
      ['draft', 'in_review', 'approved', 'scheduled', 'published']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'draft'>;
    suggestedDate: Schema.Attribute.Date;
    title: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<1>;
    videoScript: Schema.Attribute.Text;
    visualBrief: Schema.Attribute.Text;
  };
}

export interface ApiCreditLedgerCreditLedger
  extends Struct.CollectionTypeSchema {
  collectionName: 'credit_ledgers';
  info: {
    description: 'Append-only ledger; operationKey unique makes every operation idempotent.';
    displayName: 'Credit Ledger Entry';
    pluralName: 'credit-ledgers';
    singularName: 'credit-ledger';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    availableAfter: Schema.Attribute.Integer & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deltaAvailable: Schema.Attribute.Integer & Schema.Attribute.Required;
    deltaReserved: Schema.Attribute.Integer & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::credit-ledger.credit-ledger'
    > &
      Schema.Attribute.Private;
    operationKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    refId: Schema.Attribute.String;
    refType: Schema.Attribute.Enumeration<
      ['job', 'item', 'payment', 'campaign', 'reward']
    >;
    type: Schema.Attribute.Enumeration<
      [
        'trial_grant',
        'purchase',
        'reserve',
        'consume',
        'release',
        'adjustment',
        'promo_grant',
        'promo_expire',
        'promo_revoke',
      ]
    > &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    wallet: Schema.Attribute.Relation<
      'manyToOne',
      'api::credit-wallet.credit-wallet'
    >;
  };
}

export interface ApiCreditWalletCreditWallet
  extends Struct.CollectionTypeSchema {
  collectionName: 'credit_wallets';
  info: {
    description: 'One per user. CHECK(available>=0, reserved>=0) added by migration.';
    displayName: 'Credit Wallet';
    pluralName: 'credit-wallets';
    singularName: 'credit-wallet';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    available: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::credit-wallet.credit-wallet'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    reserved: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'oneToOne',
      'plugin::users-permissions.user'
    >;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
  };
}

export interface ApiDesignBrandTheme extends Struct.SingleTypeSchema {
  collectionName: 'brand_themes';
  info: {
    description: 'Brand colour palette for the whole site and app. Managed in the staff console at /admin/design (validated and audited); do not edit here.';
    displayName: 'Design: Brand palette';
    pluralName: 'brand-themes';
    singularName: 'brand-theme';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    brand: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    danger: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    ink: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    lime: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::design.brand-theme'
    > &
      Schema.Attribute.Private;
    pink: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    sky: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    success: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    sun: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    warning: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 7;
      }>;
  };
}

export interface ApiFeedbackFeedback extends Struct.CollectionTypeSchema {
  collectionName: 'feedbacks';
  info: {
    description: 'User feedback and support tickets: bug reports, feature ideas, support requests and campaign issues (type), handled by staff in the /admin console. Older rating-only feedback has no type/status and shows as GENERAL / NEW.';
    displayName: 'Feedback';
    pluralName: 'feedbacks';
    singularName: 'feedback';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    assignedStaffId: Schema.Attribute.String;
    campaign: Schema.Attribute.Relation<'manyToOne', 'api::campboard.campaign'>;
    closedAt: Schema.Attribute.DateTime;
    comment: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2000;
      }>;
    content: Schema.Attribute.Relation<'manyToOne', 'api::content.content'>;
    contextRef: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 5000;
      }>;
    lastActivityAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::feedback.feedback'
    > &
      Schema.Attribute.Private;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    priority: Schema.Attribute.Enumeration<
      ['LOW', 'NORMAL', 'HIGH', 'URGENT']
    > &
      Schema.Attribute.DefaultTo<'NORMAL'>;
    publishedAt: Schema.Attribute.DateTime;
    rating: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 5;
          min: 1;
        },
        number
      >;
    route: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    status: Schema.Attribute.Enumeration<
      ['NEW', 'TRIAGED', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED']
    > &
      Schema.Attribute.DefaultTo<'NEW'>;
    subject: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    tags: Schema.Attribute.JSON;
    type: Schema.Attribute.Enumeration<
      ['BUG', 'FEATURE', 'GENERAL', 'SUPPORT', 'CAMPAIGN_ISSUE']
    > &
      Schema.Attribute.DefaultTo<'GENERAL'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiFeedbackFeedbackReply extends Struct.CollectionTypeSchema {
  collectionName: 'feedback_replies';
  info: {
    description: 'Thread on a feedback ticket. USER_VISIBLE replies are shown to the user in My Feedback; INTERNAL notes are staff-only and never sent to the user.';
    displayName: 'Feedback reply';
    pluralName: 'feedback-replies';
    singularName: 'feedback-reply';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    author: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    authorRole: Schema.Attribute.Enumeration<['USER', 'STAFF']> &
      Schema.Attribute.Required;
    body: Schema.Attribute.Text &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 4000;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    feedback: Schema.Attribute.Relation<'manyToOne', 'api::feedback.feedback'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::feedback.feedback-reply'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    visibility: Schema.Attribute.Enumeration<['USER_VISIBLE', 'INTERNAL']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'USER_VISIBLE'>;
  };
}

export interface ApiGenerationItemGenerationItem
  extends Struct.CollectionTypeSchema {
  collectionName: 'generation_items';
  info: {
    description: 'One unit of work inside a job; unique (job, ordinal) enforced by migration.';
    displayName: 'Generation Item';
    pluralName: 'generation-items';
    singularName: 'generation-item';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    content: Schema.Attribute.Relation<'oneToOne', 'api::content.content'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    errorCode: Schema.Attribute.String;
    job: Schema.Attribute.Relation<
      'manyToOne',
      'api::generation-job.generation-job'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::generation-item.generation-item'
    > &
      Schema.Attribute.Private;
    ordinal: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['pending', 'running', 'succeeded', 'failed', 'cancelled']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiGenerationJobGenerationJob
  extends Struct.CollectionTypeSchema {
  collectionName: 'generation_jobs';
  info: {
    description: 'A request to generate N items (spec \u00A718). Created only by the custom generation controller.';
    displayName: 'Generation Job';
    pluralName: 'generation-jobs';
    singularName: 'generation-job';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    brandName: Schema.Attribute.String;
    brandSnapshot: Schema.Attribute.JSON;
    cancelledCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    completedCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    failedCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    idempotencyKey: Schema.Attribute.String & Schema.Attribute.Required;
    inputSnapshot: Schema.Attribute.JSON & Schema.Attribute.Required;
    items: Schema.Attribute.Relation<
      'oneToMany',
      'api::generation-item.generation-item'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::generation-job.generation-job'
    > &
      Schema.Attribute.Private;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    publishedAt: Schema.Attribute.DateTime;
    requestedCount: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 30;
          min: 1;
        },
        number
      >;
    status: Schema.Attribute.Enumeration<
      ['queued', 'running', 'completed', 'partial', 'failed', 'cancelled']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'queued'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiHolidayHoliday extends Struct.CollectionTypeSchema {
  collectionName: 'holidays';
  info: {
    description: 'Curated Thai key dates (owner empty) plus user-added ones.';
    displayName: 'Holiday';
    pluralName: 'holidays';
    singularName: 'holiday';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    country: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2;
      }> &
      Schema.Attribute.DefaultTo<'TH'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    date: Schema.Attribute.Date & Schema.Attribute.Required;
    kind: Schema.Attribute.Enumeration<
      ['holiday', 'observance', 'shopping', 'custom']
    > &
      Schema.Attribute.DefaultTo<'custom'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::holiday.holiday'
    > &
      Schema.Attribute.Private;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    publishedAt: Schema.Attribute.DateTime;
    source: Schema.Attribute.String & Schema.Attribute.Required;
    title: Schema.Attribute.JSON & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    verified: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    year: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiMediaMediaAsset extends Struct.CollectionTypeSchema {
  collectionName: 'media_assets';
  info: {
    description: "A brand's library item: an image stored in private object storage (Backblaze B2; legacy R2/local) as immutable versions, or an external link (Drive, Dropbox, a published post) kept as link revisions \u2014 never downloaded. This row is the source of truth for ownership, status and tags. Written only by src/services/media (plannity-context-backblaze-b2.md \u00A75, plannity-hybrid-media-spec.md \u00A75).";
    displayName: 'Media asset';
    pluralName: 'media-assets';
    singularName: 'media-asset';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    currentVersionUuid: Schema.Attribute.String;
    deletedAt: Schema.Attribute.DateTime;
    displayName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    externalProvider: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    folderUuid: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.media-asset'
    > &
      Schema.Attribute.Private;
    mediaKind: Schema.Attribute.Enumeration<['image', 'video', 'link']>;
    originalFilename: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    ownerId: Schema.Attribute.Integer & Schema.Attribute.Required;
    platformTags: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    revision: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    sourceType: Schema.Attribute.Enumeration<['native', 'external']>;
    status: Schema.Attribute.Enumeration<
      [
        'processing',
        'ready',
        'quarantined',
        'trashed',
        'deleting',
        'deleted',
        'error',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ready'>;
    trashedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uploadedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    uuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    versions: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.media-version'
    >;
  };
}

export interface ApiMediaMediaFolder extends Struct.CollectionTypeSchema {
  collectionName: 'media_folders';
  info: {
    description: "A folder in a brand's media library. Database only: storage keys never move when folders are renamed or moved. Written only by src/services/media/folders.js.";
    displayName: 'Media folder';
    pluralName: 'media-folders';
    singularName: 'media-folder';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    addedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.media-folder'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    parentUuid: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    revision: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    siblingKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
  };
}

export interface ApiMediaMediaReference extends Struct.CollectionTypeSchema {
  collectionName: 'media_references';
  info: {
    description: 'One library revision attached to one publish destination (plannity-hybrid-media-spec.md \u00A75 ContentMediaReference + MediaReview). Points at an exact revision; its review belongs to this destination only. Removing it never deletes the file. Written only by src/services/media/references.js.';
    displayName: 'Media reference';
    pluralName: 'media-references';
    singularName: 'media-reference';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    addedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    assetUuid: Schema.Attribute.String & Schema.Attribute.Required;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    destination: Schema.Attribute.Relation<
      'manyToOne',
      'api::publish-destination.publish-destination'
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.media-reference'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    refKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    reviewedAt: Schema.Attribute.DateTime;
    reviewedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    reviewNote: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    reviewStatus: Schema.Attribute.Enumeration<
      ['pending', 'approved', 'changes_requested']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    sortOrder: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    versionUuid: Schema.Attribute.String & Schema.Attribute.Required;
  };
}

export interface ApiMediaMediaUpload extends Struct.CollectionTypeSchema {
  collectionName: 'media_upload_sessions';
  info: {
    description: 'One direct-to-storage upload: reserved \u2192 uploading \u2192 verifying \u2192 ready | failed | expired | cancelled. Holds the quota reservation until it ends.';
    displayName: 'Media upload session';
    pluralName: 'media-uploads';
    singularName: 'media-upload';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    actor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    assetUuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    errorCode: Schema.Attribute.String;
    expectedBytes: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    expectedMime: Schema.Attribute.String & Schema.Attribute.Required;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    filename: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    finishedAt: Schema.Attribute.DateTime;
    folderUuid: Schema.Attribute.String;
    idempotencyKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.media-upload'
    > &
      Schema.Attribute.Private;
    ownerId: Schema.Attribute.Integer & Schema.Attribute.Required;
    platformTags: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    reservedBytes: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    stagingBucket: Schema.Attribute.String & Schema.Attribute.Required;
    stagingKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    stagingReleasedAt: Schema.Attribute.DateTime;
    state: Schema.Attribute.Enumeration<
      [
        'reserved',
        'uploading',
        'verifying',
        'ready',
        'failed',
        'expired',
        'cancelled',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'reserved'>;
    storageProvider: Schema.Attribute.Enumeration<
      ['backblaze', 'r2', 'local']
    > &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    urlExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    uuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    versionUuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
  };
}

export interface ApiMediaMediaVersion extends Struct.CollectionTypeSchema {
  collectionName: 'media_versions';
  info: {
    description: 'One immutable revision of a media asset. Native: a verified file (original + thumbnail objects; a new version always gets new keys). External: a link snapshot \u2014 the file behind it can change outside Plannity, so a changed file needs a new revision and a new review.';
    displayName: 'Media version';
    pluralName: 'media-versions';
    singularName: 'media-version';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    asset: Schema.Attribute.Relation<'manyToOne', 'api::media.media-asset'>;
    bucket: Schema.Attribute.String;
    bytes: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    durationMs: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    etag: Schema.Attribute.String;
    externalProvider: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    externalPurpose: Schema.Attribute.Enumeration<
      ['source_file', 'published_post']
    >;
    externalUrl: Schema.Attribute.Text;
    height: Schema.Attribute.Integer;
    idempotencyKey: Schema.Attribute.String & Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.media-version'
    > &
      Schema.Attribute.Private;
    metadataOrigin: Schema.Attribute.Enumeration<
      ['verified', 'user_reported', 'unknown']
    >;
    mime: Schema.Attribute.String;
    objectKey: Schema.Attribute.String & Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    revisionKey: Schema.Attribute.String & Schema.Attribute.Unique;
    revisionNumber: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    sha256: Schema.Attribute.String;
    sourceType: Schema.Attribute.Enumeration<['native', 'external']>;
    status: Schema.Attribute.Enumeration<['ready', 'deleting', 'deleted']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ready'>;
    storageProvider: Schema.Attribute.Enumeration<['backblaze', 'r2', 'local']>;
    thumbnailBytes: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    thumbnailKey: Schema.Attribute.String & Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    uploadedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    uuid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    width: Schema.Attribute.Integer;
  };
}

export interface ApiMediaStorageAccount extends Struct.CollectionTypeSchema {
  collectionName: 'storage_accounts';
  info: {
    description: "Pooled media storage of a billing owner (ownerKey user:<id>), plus one 'global' row for the operational budget. Changed only by src/services/media/quota.js with a ledger entry \u2014 do not edit by hand. The global row also keeps the guard's state (last reconciliation, drift, orphans, alert level).";
    displayName: 'Storage account';
    pluralName: 'storage-accounts';
    singularName: 'storage-account';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    alertLevel: Schema.Attribute.Enumeration<
      ['ok', 'warning', 'critical', 'full']
    > &
      Schema.Attribute.DefaultTo<'ok'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    driftBytes: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<'0'>;
    inventoryAt: Schema.Attribute.DateTime;
    lastReconciledAt: Schema.Attribute.DateTime;
    limitBytes: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<'0'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.storage-account'
    > &
      Schema.Attribute.Private;
    missingObjects: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    orphanBytes: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<'0'>;
    ownerKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    policyVersion: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    reconcileStatus: Schema.Attribute.Enumeration<['unknown', 'ok', 'drift']> &
      Schema.Attribute.DefaultTo<'unknown'>;
    reservedBytes: Schema.Attribute.BigInteger &
      Schema.Attribute.DefaultTo<'0'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    usedBytes: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<'0'>;
  };
}

export interface ApiMediaStorageControlLog extends Struct.CollectionTypeSchema {
  collectionName: 'storage_control_logs';
  info: {
    description: 'Audit trail of the platform storage guard: who changed the mode, cap or upload switch in App settings, when, and why. Written by the server only.';
    displayName: 'Storage control log';
    pluralName: 'storage-control-logs';
    singularName: 'storage-control-log';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    changedBy: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    field: Schema.Attribute.String & Schema.Attribute.Required;
    fromValue: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.storage-control-log'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Text;
    toValue: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMediaStorageGrant extends Struct.CollectionTypeSchema {
  collectionName: 'storage_grants';
  info: {
    description: 'Extra media storage for a billing owner (a paid storage pack, or one staff added). Storage limit = plan + every active grant. When a grant ends, capacity goes down \u2014 files are never deleted. Paid packs are created exactly once per order (grantKey).';
    displayName: 'Storage grant';
    pluralName: 'storage-grants';
    singularName: 'storage-grant';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    bytes: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    grantKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.storage-grant'
    > &
      Schema.Attribute.Private;
    orderReference: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    ownerId: Schema.Attribute.Integer & Schema.Attribute.Required;
    packKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    startsAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<['active', 'cancelled']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'active'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMediaStorageJob extends Struct.CollectionTypeSchema {
  collectionName: 'storage_jobs';
  info: {
    description: 'Durable media work (verify an upload, clean up staging, purge an asset) claimed with a lease, retried with backoff.';
    displayName: 'Storage job';
    pluralName: 'storage-jobs';
    singularName: 'storage-job';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    lastError: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    leaseUntil: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.storage-job'
    > &
      Schema.Attribute.Private;
    nextRunAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    operationKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    payload: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['queued', 'running', 'done', 'failed']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'queued'>;
    type: Schema.Attribute.Enumeration<
      ['verify', 'cleanup_staging', 'purge_asset']
    > &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiMediaStorageLedger extends Struct.CollectionTypeSchema {
  collectionName: 'storage_ledger_entries';
  info: {
    description: "Every change to a storage account's used/reserved bytes. eventId is unique, so each change is applied exactly once.";
    displayName: 'Storage ledger';
    pluralName: 'storage-ledgers';
    singularName: 'storage-ledger';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::media.storage-ledger'
    > &
      Schema.Attribute.Private;
    ownerKey: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.String;
    ref: Schema.Attribute.String;
    reservedDelta: Schema.Attribute.BigInteger &
      Schema.Attribute.DefaultTo<'0'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    usedDelta: Schema.Attribute.BigInteger & Schema.Attribute.DefaultTo<'0'>;
  };
}

export interface ApiNotificationNotification
  extends Struct.CollectionTypeSchema {
  collectionName: 'ntf_notifications';
  info: {
    description: 'In-app notice for one user (03-notifications.md \u00A75). Safe params only; links resolved at read time.';
    displayName: 'Notification';
    pluralName: 'notifications';
    singularName: 'notification';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brandId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    category: Schema.Attribute.Enumeration<
      [
        'ACCOUNT',
        'TEAM',
        'CONTENT',
        'CAMPBOARD',
        'MESSAGES',
        'BILLING',
        'REWARDS',
        'FEEDBACK',
        'REMINDERS',
        'NEWS',
        'STAFF',
      ]
    > &
      Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    essential: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    groupKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    hiddenAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::notification.notification'
    > &
      Schema.Attribute.Private;
    priority: Schema.Attribute.Enumeration<['LOW', 'NORMAL', 'HIGH']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'NORMAL'>;
    publishedAt: Schema.Attribute.DateTime;
    readAt: Schema.Attribute.DateTime;
    resourceId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    resourceType: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    safeParams: Schema.Attribute.JSON;
    semanticKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    sourceEventId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    templateKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    templateVersion: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    userSemanticKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 250;
      }>;
  };
}

export interface ApiNotificationNotificationPreference
  extends Struct.CollectionTypeSchema {
  collectionName: 'ntf_preferences';
  info: {
    description: 'One row per user: category/channel toggles, digest mode, quiet hours.';
    displayName: 'Notification Preference';
    pluralName: 'notification-preferences';
    singularName: 'notification-preference';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    categories: Schema.Attribute.JSON;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    digestMode: Schema.Attribute.Enumeration<['OFF', 'DAILY', 'WEEKLY']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'OFF'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::notification.notification-preference'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    quietEnd: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 5;
      }>;
    quietStart: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 5;
      }>;
    timezone: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }> &
      Schema.Attribute.DefaultTo<'Asia/Bangkok'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiNotificationNotificationReminder
  extends Struct.CollectionTypeSchema {
  collectionName: 'ntf_reminders';
  info: {
    description: 'Deadline reminder job. Unique per (source, version, kind, recipient); revalidated before sending.';
    displayName: 'Notification Reminder';
    pluralName: 'notification-reminders';
    singularName: 'notification-reminder';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dueAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    kind: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    leaseUntil: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::notification.notification-reminder'
    > &
      Schema.Attribute.Private;
    processedAt: Schema.Attribute.DateTime;
    publishedAt: Schema.Attribute.DateTime;
    recipientId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    reminderKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 250;
      }>;
    skipReason: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    sourceId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    sourceType: Schema.Attribute.Enumeration<
      ['OFFER', 'DELIVERABLE', 'PAYMENT', 'REWARD_GRANT', 'CREDIT_LOT']
    > &
      Schema.Attribute.Required;
    sourceVersion: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    state: Schema.Attribute.Enumeration<
      ['PENDING', 'SENT', 'SKIPPED', 'CANCELLED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PENDING'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPaymentAttemptPaymentAttempt
  extends Struct.CollectionTypeSchema {
  collectionName: 'payment_attempts';
  info: {
    description: 'One uploaded slip for an order and what Slip2Go answered. Saved before the provider is called. The slip file itself is stored privately (open it with Slip link).';
    displayName: 'Payment Attempt';
    pluralName: 'payment-attempts';
    singularName: 'payment-attempt';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    attemptKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    completedAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    failureReason: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    fileHash: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::payment-attempt.payment-attempt'
    > &
      Schema.Attribute.Private;
    order: Schema.Attribute.Relation<
      'manyToOne',
      'api::payment-order.payment-order'
    >;
    providerCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 12;
      }>;
    providerReferenceId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    requester: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    result: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    sanitizedResult: Schema.Attribute.JSON & Schema.Attribute.Private;
    slipLink: Schema.Attribute.String & Schema.Attribute.Private;
    status: Schema.Attribute.Enumeration<
      ['pending', 'passed', 'rejected', 'retry', 'review', 'manual', 'error']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    storageKey: Schema.Attribute.String & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPaymentClaimPaymentClaim
  extends Struct.CollectionTypeSchema {
  collectionName: 'payment_claims';
  info: {
    description: 'A bank transfer that paid an order. Globally unique by sender bank + transaction reference (and QR digest): one transfer can pay for one order only.';
    displayName: 'Payment Claim';
    pluralName: 'payment-claims';
    singularName: 'payment-claim';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amountSatang: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    approvedBy: Schema.Attribute.Enumeration<['slip2go', 'staff']> &
      Schema.Attribute.Required;
    claimKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::payment-claim.payment-claim'
    > &
      Schema.Attribute.Private;
    order: Schema.Attribute.Relation<
      'manyToOne',
      'api::payment-order.payment-order'
    >;
    orderKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    providerReferenceId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    qrDigest: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    senderBankId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 10;
      }>;
    transferAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    transRef: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPaymentEventPaymentEvent
  extends Struct.CollectionTypeSchema {
  collectionName: 'payment_events';
  info: {
    description: 'Verified provider webhook events; providerEventId unique prevents double grants.';
    displayName: 'Payment Event';
    pluralName: 'payment-events';
    singularName: 'payment-event';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::payment-event.payment-event'
    > &
      Schema.Attribute.Private;
    order: Schema.Attribute.Relation<
      'manyToOne',
      'api::payment-order.payment-order'
    >;
    processedAt: Schema.Attribute.DateTime;
    providerEventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPaymentOrderPaymentOrder
  extends Struct.CollectionTypeSchema {
  collectionName: 'payment_orders';
  info: {
    description: 'PromptPay: pending \u2192 verifying (slip being checked by Slip2Go) \u2192 paid / rejected / awaiting_review (staff). Money in satang. Set status to paid to approve manually \u2014 delivery happens exactly once per order.';
    displayName: 'Payment Order';
    pluralName: 'payment-orders';
    singularName: 'payment-order';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amountSatang: Schema.Attribute.BigInteger & Schema.Attribute.Required;
    brandIds: Schema.Attribute.JSON;
    couponId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    credits: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    currency: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 3;
      }> &
      Schema.Attribute.DefaultTo<'THB'>;
    discountSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    expiresAt: Schema.Attribute.DateTime;
    fulfilledAt: Schema.Attribute.DateTime;
    kind: Schema.Attribute.Enumeration<
      ['credits', 'plan', 'brand_addon', 'renewal', 'storage_addon']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'credits'>;
    leaseToken: Schema.Attribute.String & Schema.Attribute.Private;
    leaseUntil: Schema.Attribute.DateTime & Schema.Attribute.Private;
    listAmountSatang: Schema.Attribute.BigInteger;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::payment-order.payment-order'
    > &
      Schema.Attribute.Private;
    paidAt: Schema.Attribute.DateTime;
    planKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 24;
      }>;
    provider: Schema.Attribute.String & Schema.Attribute.Required;
    providerRef: Schema.Attribute.String & Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    qrPayload: Schema.Attribute.Text;
    qrSource: Schema.Attribute.Enumeration<['slip2go', 'local']> &
      Schema.Attribute.DefaultTo<'local'>;
    quantity: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    receiverSnapshot: Schema.Attribute.JSON & Schema.Attribute.Private;
    reference: Schema.Attribute.String &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    resultCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    reviewNote: Schema.Attribute.Text;
    slip: Schema.Attribute.Media<'images'> & Schema.Attribute.Private;
    slipLink: Schema.Attribute.String & Schema.Attribute.Private;
    slipUploadedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      [
        'pending',
        'verifying',
        'awaiting_review',
        'paid',
        'rejected',
        'failed',
        'expired',
        'refunded',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    storageBytes: Schema.Attribute.BigInteger;
    storagePack: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    verification: Schema.Attribute.JSON & Schema.Attribute.Private;
    verifiedBy: Schema.Attribute.Enumeration<['staff', 'slip2go']>;
  };
}

export interface ApiPlatformAdminAudit extends Struct.CollectionTypeSchema {
  collectionName: 'platform_admin_audits';
  info: {
    description: 'Append-only record of staff actions in the /admin console (decisions, suspensions, staff grants, sensitive reads, reconciliations, replays). The database refuses edits and deletes. Holds no secrets, slips, evidence or message bodies.';
    displayName: 'Platform \u00B7 Admin audit';
    pluralName: 'admin-audits';
    singularName: 'admin-audit';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    actorUserId: Schema.Attribute.String & Schema.Attribute.Required;
    caseId: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    idempotencyKey: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::platform.admin-audit'
    > &
      Schema.Attribute.Private;
    occurredAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    permission: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    reasonCode: Schema.Attribute.String;
    requestId: Schema.Attribute.String;
    result: Schema.Attribute.JSON;
    sanitizedDiff: Schema.Attribute.JSON;
    staffRole: Schema.Attribute.String;
    targetId: Schema.Attribute.String;
    targetType: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPlatformConsumerReceipt
  extends Struct.CollectionTypeSchema {
  collectionName: 'platform_consumer_receipts';
  info: {
    description: 'Internal: one row per (consumer, event) so each consumer handles an event at most once, with its own retries.';
    displayName: 'Platform \u00B7 Consumer receipt';
    pluralName: 'consumer-receipts';
    singularName: 'consumer-receipt';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    consumerKey: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    eventId: Schema.Attribute.String & Schema.Attribute.Required;
    lastError: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::platform.consumer-receipt'
    > &
      Schema.Attribute.Private;
    processedAt: Schema.Attribute.DateTime;
    publishedAt: Schema.Attribute.DateTime;
    receiptKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    status: Schema.Attribute.Enumeration<['DONE', 'FAILED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'FAILED'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPlatformDomainOutbox extends Struct.CollectionTypeSchema {
  collectionName: 'platform_domain_outbox';
  info: {
    description: 'Internal: domain events written in the same transaction as the change they describe, then dispatched to consumers. Do not edit; staff replay quarantined events from the admin console.';
    displayName: 'Platform \u00B7 Event outbox';
    pluralName: 'domain-outboxs';
    singularName: 'domain-outbox';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    attempts: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    availableAt: Schema.Attribute.DateTime;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    envelope: Schema.Attribute.JSON;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    lastErrorCode: Schema.Attribute.String;
    leaseUntil: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::platform.domain-outbox'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    schemaVersion: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    status: Schema.Attribute.Enumeration<['PENDING', 'DONE', 'QUARANTINED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PENDING'>;
    type: Schema.Attribute.String & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPlatformPlatformStaff extends Struct.CollectionTypeSchema {
  collectionName: 'platform_staff';
  info: {
    description: 'Platform staff membership for the /admin console. Granted only with the audited CLI (npm run staff -- grant \u2026) or by a super admin in the console; never by sign-up, email domain or brand role. MFA secrets and recovery codes are encrypted / hashed and never shown.';
    displayName: 'Platform \u00B7 Staff';
    pluralName: 'platform-staffs';
    singularName: 'platform-staff';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::platform.platform-staff'
    > &
      Schema.Attribute.Private;
    mfaEnabledAt: Schema.Attribute.DateTime;
    mfaLastStep: Schema.Attribute.BigInteger & Schema.Attribute.Private;
    mfaPendingSecret: Schema.Attribute.Text & Schema.Attribute.Private;
    mfaSecret: Schema.Attribute.Text & Schema.Attribute.Private;
    provisionedBy: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    recoveryCodes: Schema.Attribute.JSON & Schema.Attribute.Private;
    revokedAt: Schema.Attribute.DateTime;
    roleKey: Schema.Attribute.Enumeration<
      [
        'SUPER_ADMIN',
        'MODERATOR',
        'SUPPORT',
        'FINANCE_REVIEWER',
        'GROWTH_MANAGER',
      ]
    > &
      Schema.Attribute.Required;
    sessionEpoch: Schema.Attribute.Integer &
      Schema.Attribute.Private &
      Schema.Attribute.DefaultTo<1>;
    status: Schema.Attribute.Enumeration<['ACTIVE', 'REVOKED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ACTIVE'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    userKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiPlatformReviewCase extends Struct.CollectionTypeSchema {
  collectionName: 'platform_review_cases';
  info: {
    description: 'Work queue pointer for staff review. Not the source of truth: the subject (creator profile, social account, brand, campaign, dispute, payment order) keeps its own status. One case per (caseType, subjectId, reviewCycle).';
    displayName: 'Platform \u00B7 Review case';
    pluralName: 'review-cases';
    singularName: 'review-case';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    assignedStaffId: Schema.Attribute.String;
    assignedUntil: Schema.Attribute.DateTime;
    brandId: Schema.Attribute.String;
    caseKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    caseType: Schema.Attribute.Enumeration<
      [
        'IDENTITY',
        'SOCIAL',
        'BUSINESS',
        'CAMPAIGN_REPORT',
        'DISPUTE',
        'PAYMENT_EXCEPTION',
        'CHAT_REPORT',
      ]
    > &
      Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    lastEventId: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::platform.review-case'
    > &
      Schema.Attribute.Private;
    openedAt: Schema.Attribute.DateTime;
    priority: Schema.Attribute.Enumeration<
      ['LOW', 'NORMAL', 'HIGH', 'URGENT']
    > &
      Schema.Attribute.DefaultTo<'NORMAL'>;
    publishedAt: Schema.Attribute.DateTime;
    reportCount: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    resolvedAt: Schema.Attribute.DateTime;
    reviewCycle: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
    sourceVersion: Schema.Attribute.String;
    status: Schema.Attribute.Enumeration<
      [
        'OPEN',
        'IN_REVIEW',
        'NEEDS_INFORMATION',
        'ESCALATED',
        'PENDING_ACTION',
        'RESOLVED',
        'REJECTED',
        'CLOSED',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'OPEN'>;
    subjectId: Schema.Attribute.String & Schema.Attribute.Required;
    subjectType: Schema.Attribute.String & Schema.Attribute.Required;
    subjectUserId: Schema.Attribute.String;
    title: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiPlatformReviewDecision extends Struct.CollectionTypeSchema {
  collectionName: 'platform_review_decisions';
  info: {
    description: 'One row per staff decision on a review case (approve, reject, request changes, escalate, close, reopen). Append-only.';
    displayName: 'Platform \u00B7 Review decision';
    pluralName: 'review-decisions';
    singularName: 'review-decision';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: true;
    };
  };
  attributes: {
    action: Schema.Attribute.Enumeration<
      [
        'APPROVE',
        'REJECT',
        'REQUEST_CHANGES',
        'ESCALATE',
        'CLOSE',
        'REOPEN',
        'HIDE_LISTING',
        'RESTORE_LISTING',
        'RECORD_OUTCOME',
        'HIDE_MESSAGE',
        'RESTRICT_SENDER',
        'DISMISS',
      ]
    > &
      Schema.Attribute.Required;
    actorUserId: Schema.Attribute.String & Schema.Attribute.Required;
    case: Schema.Attribute.Relation<'manyToOne', 'api::platform.review-case'>;
    caseKey: Schema.Attribute.String;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    idempotencyKey: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::platform.review-decision'
    > &
      Schema.Attribute.Private;
    occurredAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    privateNote: Schema.Attribute.Text &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2000;
      }>;
    publicReason: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    reasonCode: Schema.Attribute.String & Schema.Attribute.Required;
    sourceVersion: Schema.Attribute.String;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPricingPlanTier extends Struct.CollectionTypeSchema {
  collectionName: 'plan_tiers';
  info: {
    description: 'Workspace plans (Solo, Team, Studio, and any tier staff add). Managed in the staff console at /admin/pricing, where every change is validated and audited; do not edit here. Prices apply to new orders only: paid periods keep what was paid.';
    displayName: 'Pricing: Plan tier';
    pluralName: 'plan-tiers';
    singularName: 'plan-tier';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    collaboration: Schema.Attribute.Boolean &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    ctaEn: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    ctaTh: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    discountEndsAt: Schema.Attribute.DateTime;
    discountSatang: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 100000000;
          min: 100;
        },
        number
      >;
    featuresEn: Schema.Attribute.JSON;
    featuresTh: Schema.Attribute.JSON;
    highlight: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    includedBrands: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 1000;
          min: 1;
        },
        number
      >;
    key: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 24;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::pricing.plan-tier'
    > &
      Schema.Attribute.Private;
    maxMembers: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 1000;
          min: 1;
        },
        number
      >;
    monthlySatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 100000000;
          min: 0;
        },
        number
      >;
    nameEn: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    nameTh: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    sortOrder: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 10000;
          min: 0;
        },
        number
      >;
    status: Schema.Attribute.Enumeration<['active', 'hidden', 'archived']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'active'>;
    storageMb: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 100000000;
          min: 1;
        },
        number
      >;
    taglineEn: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    taglineTh: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiPricingPricingSetting extends Struct.SingleTypeSchema {
  collectionName: 'pricing_settings';
  info: {
    description: 'Extra brand slot and AI credit prices. Managed in the staff console at /admin/pricing (validated and audited); do not edit here. Applies to new orders only.';
    displayName: 'Pricing: Add-on and credit prices';
    pluralName: 'pricing-settings';
    singularName: 'pricing-setting';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    additionalBrandMonthlySatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 100000000;
          min: 100;
        },
        number
      >;
    aiBriefCreditSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 10000000;
          min: 100;
        },
        number
      >;
    aiContentCreditSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 10000000;
          min: 100;
        },
        number
      >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::pricing.pricing-setting'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiPrivateFileCreatorDocument
  extends Struct.CollectionTypeSchema {
  collectionName: 'creator_documents';
  info: {
    description: 'A private file a creator keeps on their profile (ID card, bank book\u2026). Never public: a brand team downloads it only through a request the creator approved, and every download is logged.';
    displayName: 'Creator private document';
    pluralName: 'creator-documents';
    singularName: 'creator-document';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    bytes: Schema.Attribute.Integer & Schema.Attribute.Required;
    contentHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    deletedAt: Schema.Attribute.DateTime;
    filename: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    kind: Schema.Attribute.Enumeration<
      ['ID_CARD', 'PASSPORT', 'BANK_BOOK', 'TAX_DOC', 'COMPANY_DOC', 'OTHER']
    > &
      Schema.Attribute.Required;
    label: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::private-file.creator-document'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    ownerUserId: Schema.Attribute.Integer & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    storageBucket: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    storageKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    storageProvider: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPrivateFileDocumentDownload
  extends Struct.CollectionTypeSchema {
  collectionName: 'creator_document_downloads';
  info: {
    description: "One row per download of a creator's private document by a brand team member. The creator sees this log.";
    displayName: 'Creator document download log';
    pluralName: 'document-downloads';
    singularName: 'document-download';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    brandId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creatorUserId: Schema.Attribute.Integer & Schema.Attribute.Required;
    documentRef: Schema.Attribute.Integer & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::private-file.document-download'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    requestId: Schema.Attribute.Integer & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiPrivateFileDocumentRequest
  extends Struct.CollectionTypeSchema {
  collectionName: 'creator_document_requests';
  info: {
    description: "A brand team asks an applicant for private documents. The creator approves (choosing which files) or declines; approved access ends after the policy's days or when the creator revokes it.";
    displayName: 'Creator document request';
    pluralName: 'document-requests';
    singularName: 'document-request';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    accessExpiresAt: Schema.Attribute.DateTime;
    applicationId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    brandId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    campaignId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creatorUserId: Schema.Attribute.Integer & Schema.Attribute.Required;
    decidedAt: Schema.Attribute.DateTime;
    decidedBy: Schema.Attribute.Integer;
    documentIds: Schema.Attribute.JSON;
    kinds: Schema.Attribute.JSON;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::private-file.document-request'
    > &
      Schema.Attribute.Private;
    note: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    requestedBy: Schema.Attribute.Integer & Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<
      ['PENDING', 'APPROVED', 'DECLINED', 'CANCELLED', 'REVOKED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PENDING'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiPrivateFileFilePolicy extends Struct.SingleTypeSchema {
  collectionName: 'file_policies';
  info: {
    description: 'How long chat files stay available, how long approved creator documents stay downloadable, and the size limit. Managed in the staff console at /admin/files (validated and audited); do not edit here.';
    displayName: 'Files: chat attachment and private document policy';
    pluralName: 'file-policies';
    singularName: 'file-policy';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    chatAttachmentDays: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 90;
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<7>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    documentAccessDays: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 90;
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<7>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::private-file.file-policy'
    > &
      Schema.Attribute.Private;
    maxFileMb: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          max: 25;
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<10>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiPromotionInquiryPromotionInquiry
  extends Struct.CollectionTypeSchema {
  collectionName: 'promotion_inquiries';
  info: {
    description: 'Upstify service request; shared only with explicit consent (spec \u00A713).';
    displayName: 'Promotion Inquiry';
    pluralName: 'promotion-inquiries';
    singularName: 'promotion-inquiry';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    brief: Schema.Attribute.Text &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 2000;
      }>;
    budgetSatang: Schema.Attribute.BigInteger;
    contactConsentAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    content: Schema.Attribute.Relation<'manyToOne', 'api::content.content'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::promotion-inquiry.promotion-inquiry'
    > &
      Schema.Attribute.Private;
    objective: Schema.Attribute.Enumeration<
      ['awareness', 'engagement', 'consideration', 'conversion']
    >;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    platform: Schema.Attribute.Enumeration<
      ['facebook', 'instagram', 'tiktok', 'youtube', 'line', 'x', 'linkedin']
    >;
    postUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    reference: Schema.Attribute.String & Schema.Attribute.Unique;
    serviceType: Schema.Attribute.Enumeration<
      ['creator_collab', 'community_promo', 'campaign_consult']
    > &
      Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<
      ['submitted', 'contacted', 'quoted', 'closed']
    > &
      Schema.Attribute.DefaultTo<'submitted'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiPublishDestinationPublishDestination
  extends Struct.CollectionTypeSchema {
  collectionName: 'publish_destinations';
  info: {
    description: 'Where one content item goes: one row per platform. Caption/media/time inherit from the content unless overridden (null = inherit). Written only through /contents/:id/destinations and /destinations/:id/* (plannity-context-social-publishing.md \u00A73).';
    displayName: 'Publish destination';
    pluralName: 'publish-destinations';
    singularName: 'publish-destination';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    addedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    approvedRevision: Schema.Attribute.Integer;
    attemptCount: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    captionOverride: Schema.Attribute.Text;
    content: Schema.Attribute.Relation<'manyToOne', 'api::content.content'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    destinationKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    externalJobId: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    externalPostId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    externalPostUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    idempotencyKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    lastErrorCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    lastErrorMessage: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 300;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::publish-destination.publish-destination'
    > &
      Schema.Attribute.Private;
    mediaOverrideIds: Schema.Attribute.JSON;
    mode: Schema.Attribute.Enumeration<['manual', 'auto']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'manual'>;
    nextAttemptAt: Schema.Attribute.DateTime;
    options: Schema.Attribute.JSON;
    platform: Schema.Attribute.Enumeration<
      ['facebook', 'instagram', 'tiktok', 'youtube', 'line', 'x', 'linkedin']
    > &
      Schema.Attribute.Required;
    postedAt: Schema.Attribute.DateTime;
    publishedAt: Schema.Attribute.DateTime;
    publishStartedAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    revision: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      > &
      Schema.Attribute.DefaultTo<1>;
    scheduledAt: Schema.Attribute.DateTime;
    scheduledBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    status: Schema.Attribute.Enumeration<
      [
        'draft',
        'scheduled',
        'publishing',
        'published',
        'failed',
        'reconciling',
        'cancelled',
        'paused',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'draft'>;
    timezone: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }> &
      Schema.Attribute.DefaultTo<'Asia/Bangkok'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRewardCoupon extends Struct.CollectionTypeSchema {
  collectionName: 'reward_coupons';
  info: {
    description: 'Single-use checkout discount owned by one user; rules frozen at grant.';
    displayName: 'Reward Coupon';
    pluralName: 'coupons';
    singularName: 'coupon';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    expiresAt: Schema.Attribute.DateTime;
    grantId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.coupon'
    > &
      Schema.Attribute.Private;
    ownerId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    rules: Schema.Attribute.JSON & Schema.Attribute.Required;
    state: Schema.Attribute.Enumeration<
      ['AVAILABLE', 'RESERVED', 'REDEEMED', 'EXPIRED', 'REVOKED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'AVAILABLE'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRewardCouponRedemption extends Struct.CollectionTypeSchema {
  collectionName: 'reward_coupon_redemptions';
  info: {
    description: 'Coupon bound to one payment order: reserved while awaiting payment, consumed on fulfilment, released on expiry/rejection.';
    displayName: 'Coupon Redemption';
    pluralName: 'coupon-redemptions';
    singularName: 'coupon-redemption';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    couponId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    discountSatang: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    listSatang: Schema.Attribute.Integer & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.coupon-redemption'
    > &
      Schema.Attribute.Private;
    orderId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    reservedUntil: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<['RESERVED', 'CONSUMED', 'RELEASED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'RESERVED'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRewardCreditLot extends Struct.CollectionTypeSchema {
  collectionName: 'reward_credit_lots';
  info: {
    description: 'Promotional credits inside the one canonical wallet. Purchased credits = wallet.available \u2212 active lots. Spent earliest-expiring first.';
    displayName: 'Promotional Credit Lot';
    pluralName: 'credit-lots';
    singularName: 'credit-lot';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    available: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    eligibleSkus: Schema.Attribute.JSON;
    expiresAt: Schema.Attribute.DateTime;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.credit-lot'
    > &
      Schema.Attribute.Private;
    original: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    reserved: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    sourceRef: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    sourceType: Schema.Attribute.Enumeration<['REWARD_GRANT', 'STAFF']> &
      Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<
      ['ACTIVE', 'EXPIRED', 'REVOKED', 'SPENT']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ACTIVE'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    walletId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
  };
}

export interface ApiRewardCreditLotUse extends Struct.CollectionTypeSchema {
  collectionName: 'reward_credit_lot_uses';
  info: {
    description: 'Which promotional lot paid for which ledger operation (CreditReservationAllocation).';
    displayName: 'Promotional Credit Use';
    pluralName: 'credit-lot-uses';
    singularName: 'credit-lot-use';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    amount: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.credit-lot-use'
    > &
      Schema.Attribute.Private;
    lotId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    operationKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    useKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 220;
      }>;
  };
}

export interface ApiRewardReferral extends Struct.CollectionTypeSchema {
  collectionName: 'reward_referrals';
  info: {
    description: 'Invitee \u2192 inviter, set once at account creation. Inviters only ever see the minimal status.';
    displayName: 'Referral';
    pluralName: 'referrals';
    singularName: 'referral';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    attributedAt: Schema.Attribute.DateTime;
    code: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    decidedAt: Schema.Attribute.DateTime;
    decidedBy: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    eventId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    expiresAt: Schema.Attribute.DateTime;
    inviteeId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    inviterId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.referral'
    > &
      Schema.Attribute.Private;
    policyVersion: Schema.Attribute.Integer;
    publishedAt: Schema.Attribute.DateTime;
    qualifiedPath: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    reasonCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    reviewSignals: Schema.Attribute.JSON & Schema.Attribute.Private;
    source: Schema.Attribute.Enumeration<['CODE', 'LINK']>;
    status: Schema.Attribute.Enumeration<
      [
        'ATTRIBUTED',
        'PENDING',
        'QUALIFIED',
        'INELIGIBLE',
        'UNDER_REVIEW',
        'REWARDED',
        'EXPIRED',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ATTRIBUTED'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiRewardReferralCode extends Struct.CollectionTypeSchema {
  collectionName: 'reward_referral_codes';
  info: {
    description: 'Random, human-friendly code per user (never derived from id or email).';
    displayName: 'Referral Code';
    pluralName: 'referral-codes';
    singularName: 'referral-code';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    code: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.referral-code'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<['ACTIVE', 'DISABLED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'ACTIVE'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    userId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
  };
}

export interface ApiRewardReferralMilestone
  extends Struct.CollectionTypeSchema {
  collectionName: 'reward_referral_milestones';
  info: {
    description: 'One row per (referral, milestone).';
    displayName: 'Referral Milestone';
    pluralName: 'referral-milestones';
    singularName: 'referral-milestone';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    evidenceRefs: Schema.Attribute.JSON & Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.referral-milestone'
    > &
      Schema.Attribute.Private;
    milestoneKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    milestoneUid: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    qualifiedAt: Schema.Attribute.DateTime;
    referralId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    state: Schema.Attribute.Enumeration<
      ['QUALIFIED', 'REWARDED', 'CAPPED', 'INELIGIBLE']
    > &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRewardRewardBudget extends Struct.CollectionTypeSchema {
  collectionName: 'reward_budgets';
  info: {
    description: 'Quota and promotional credit budget counters per event. Locked FOR UPDATE on every claim.';
    displayName: 'Reward Budget';
    pluralName: 'reward-budgets';
    singularName: 'reward-budget';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    creditLimit: Schema.Attribute.Integer;
    creditsGranted: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    granted: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.reward-budget'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    quotaTotal: Schema.Attribute.Integer;
    reserved: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          min: 0;
        },
        number
      > &
      Schema.Attribute.DefaultTo<0>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRewardRewardClaim extends Struct.CollectionTypeSchema {
  collectionName: 'reward_claims';
  info: {
    description: 'One claim per event + scope + period + ordinal (claimKey unique).';
    displayName: 'Reward Claim';
    pluralName: 'reward-claims';
    singularName: 'reward-claim';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    claimedAt: Schema.Attribute.DateTime;
    claimKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    idempotencyKey: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.reward-claim'
    > &
      Schema.Attribute.Private;
    mode: Schema.Attribute.Enumeration<['MANUAL', 'AUTOMATIC']>;
    ordinal: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    periodKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 20;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    scopeId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    scopeType: Schema.Attribute.Enumeration<['USER', 'BILLING_OWNER']> &
      Schema.Attribute.Required;
    state: Schema.Attribute.Enumeration<['CLAIMED', 'EXPIRED']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'CLAIMED'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.Required;
  };
}

export interface ApiRewardRewardEvent extends Struct.CollectionTypeSchema {
  collectionName: 'reward_events';
  info: {
    description: 'Marketing reward event (02-rewards-events.md \u00A74). Written only through the /admin/rewards API: the draft is editable, every publish freezes an immutable RewardEventVersion.';
    displayName: 'Reward Event';
    pluralName: 'reward-events';
    singularName: 'reward-event';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    currentVersion: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<0>;
    draft: Schema.Attribute.JSON;
    endAt: Schema.Attribute.DateTime;
    key: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 60;
      }>;
    kind: Schema.Attribute.Enumeration<['CLAIMABLE', 'REFERRAL']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'CLAIMABLE'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.reward-event'
    > &
      Schema.Attribute.Private;
    ownerStaffId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    priority: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<100>;
    publishedAt: Schema.Attribute.DateTime;
    revision: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<1>;
    startAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['DRAFT', 'PUBLISHED', 'PAUSED', 'ARCHIVED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'DRAFT'>;
    timezone: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }> &
      Schema.Attribute.DefaultTo<'Asia/Bangkok'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiRewardRewardEventVersion
  extends Struct.CollectionTypeSchema {
  collectionName: 'reward_event_versions';
  info: {
    description: 'Immutable published rule snapshot. Earned participants keep the version they qualified under.';
    displayName: 'Reward Event Version';
    pluralName: 'reward-event-versions';
    singularName: 'reward-event-version';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    config: Schema.Attribute.JSON & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    eventId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.reward-event-version'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    publishedBy: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    termsVersion: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer & Schema.Attribute.Required;
    versionKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
  };
}

export interface ApiRewardRewardGrant extends Struct.CollectionTypeSchema {
  collectionName: 'reward_grants';
  info: {
    description: 'What a claim (or a referral milestone) gave a user. Credits are consumed into a CreditLot at grant; trials and coupons wait for Activate/Use.';
    displayName: 'Reward Grant';
    pluralName: 'reward-grants';
    singularName: 'reward-grant';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    beneficiaryId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    canonicalRef: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    claimId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    definitionSnapshot: Schema.Attribute.JSON & Schema.Attribute.Required;
    eventId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    eventVersion: Schema.Attribute.Integer;
    grantKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 160;
      }>;
    kind: Schema.Attribute.Enumeration<
      ['CREDIT', 'SUBSCRIPTION_TRIAL', 'COUPON', 'CAMPAIGN_CAPACITY', 'BADGE']
    > &
      Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::reward.reward-grant'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    redeemBy: Schema.Attribute.DateTime;
    redeemedAt: Schema.Attribute.DateTime;
    referralId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    revokedReason: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    source: Schema.Attribute.Enumeration<['EVENT', 'REFERRAL', 'STAFF']> &
      Schema.Attribute.Required;
    status: Schema.Attribute.Enumeration<
      ['AVAILABLE', 'RESERVED', 'REDEEMED', 'EXPIRED', 'REVOKED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'AVAILABLE'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSiteSettingSiteSetting extends Struct.SingleTypeSchema {
  collectionName: 'site_settings';
  info: {
    description: 'SEO & analytics for the public website: Google Analytics / Tag Manager and Google Search Console. Changes reach the site within a minute.';
    displayName: 'Site settings';
    pluralName: 'site-settings';
    singularName: 'site-setting';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    analyticsEnabled: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<true>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    googleAnalyticsId: Schema.Attribute.String;
    googleSiteVerification: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 400;
      }>;
    googleTagManagerId: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::site-setting.site-setting'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    requireCookieConsent: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<true>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSocialConnectionSocialAuthRequest
  extends Struct.CollectionTypeSchema {
  collectionName: 'social_auth_requests';
  info: {
    description: "One OAuth attempt to connect a brand's accounts. The state sent to Meta/TikTok is stored only as a hash, is single-use and expires after 15 minutes. Meta Pages waiting to be chosen are kept encrypted for that time.";
    displayName: 'Social auth request';
    pluralName: 'social-auth-requests';
    singularName: 'social-auth-request';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    choicesEnc: Schema.Attribute.Text & Schema.Attribute.Private;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    errorCode: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    expiresAt: Schema.Attribute.DateTime & Schema.Attribute.Required;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::social-connection.social-auth-request'
    > &
      Schema.Attribute.Private;
    provider: Schema.Attribute.Enumeration<['meta', 'tiktok']> &
      Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    stateHash: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    status: Schema.Attribute.Enumeration<
      ['pending', 'exchanging', 'choosing', 'completed', 'failed']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'pending'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    user: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
  };
}

export interface ApiSocialConnectionSocialConnection
  extends Struct.CollectionTypeSchema {
  collectionName: 'social_connections';
  info: {
    description: "A brand's connected Facebook Page, Instagram professional account or TikTok account (plannity-context-social-publishing.md \u00A73). One per brand and platform. Tokens are encrypted and never leave the server.";
    displayName: 'Social connection';
    pluralName: 'social-connections';
    singularName: 'social-connection';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    accessTokenEnc: Schema.Attribute.Text & Schema.Attribute.Private;
    avatarUrl: Schema.Attribute.Text;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    connectedAt: Schema.Attribute.DateTime;
    connectedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    connectionKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    displayName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
    externalAccountId: Schema.Attribute.String & Schema.Attribute.Required;
    lastCheck: Schema.Attribute.JSON;
    lastCheckedAt: Schema.Attribute.DateTime;
    lastCheckError: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    lastCheckOk: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::social-connection.social-connection'
    > &
      Schema.Attribute.Private;
    parentAccountId: Schema.Attribute.String;
    platform: Schema.Attribute.Enumeration<
      ['facebook', 'instagram', 'tiktok']
    > &
      Schema.Attribute.Required;
    provider: Schema.Attribute.Enumeration<['meta', 'tiktok']> &
      Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    refreshExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    refreshTokenEnc: Schema.Attribute.Text & Schema.Attribute.Private;
    scopes: Schema.Attribute.JSON;
    status: Schema.Attribute.Enumeration<['connected', 'reconnect_required']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'connected'>;
    tokenExpiresAt: Schema.Attribute.DateTime & Schema.Attribute.Private;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 200;
      }>;
  };
}

export interface ApiSocialConnectionTiktokAccess
  extends Struct.CollectionTypeSchema {
  collectionName: 'tiktok_access_requests';
  info: {
    description: "While Plannity's TikTok app is in sandbox mode only accounts added as target users in the TikTok developer portal can sign in. A brand owner/admin sends their TikTok username; staff add it in the portal by hand and mark it ADDED here, which unlocks Connect for that brand.";
    displayName: 'TikTok access request';
    pluralName: 'tiktok-accesses';
    singularName: 'tiktok-access';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    brandId: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    decidedAt: Schema.Attribute.DateTime;
    decidedBy: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::social-connection.tiktok-access'
    > &
      Schema.Attribute.Private;
    note: Schema.Attribute.Text;
    publishedAt: Schema.Attribute.DateTime;
    requestedBy: Schema.Attribute.Integer & Schema.Attribute.Required;
    staffNote: Schema.Attribute.Text;
    staffNotifiedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['PENDING', 'ADDED', 'REJECTED', 'CANCELLED', 'REMOVED']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'PENDING'>;
    tiktokUsername: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface ApiSubscriptionAddOnSubscriptionAddOn
  extends Struct.CollectionTypeSchema {
  collectionName: 'subscription_add_ons';
  info: {
    description: 'One month of cover for one extra owned brand (\u0E3F99) \u2014 or an unused slot waiting for a new brand (brand empty). Renewals start where the previous month ends. Brands without cover are locked (read-only), never deleted.';
    displayName: 'Brand Slot';
    pluralName: 'subscription-add-ons';
    singularName: 'subscription-add-on';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::subscription-add-on.subscription-add-on'
    > &
      Schema.Attribute.Private;
    orderKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    periodEnd: Schema.Attribute.DateTime & Schema.Attribute.Required;
    periodStart: Schema.Attribute.DateTime & Schema.Attribute.Required;
    providerReference: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    quantity: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMax<
        {
          min: 1;
        },
        number
      >;
    status: Schema.Attribute.Enumeration<['active', 'cancelled']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'active'>;
    type: Schema.Attribute.Enumeration<['brand']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'brand'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiSubscriptionSubscription
  extends Struct.CollectionTypeSchema {
  collectionName: 'subscriptions';
  info: {
    description: "One paid month of a plan for an account (pricing.md). Created when a plan order is marked paid; the account's plan = the highest active period covering now. Set status to cancelled to revoke.";
    displayName: 'Subscription';
    pluralName: 'subscriptions';
    singularName: 'subscription';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::subscription.subscription'
    > &
      Schema.Attribute.Private;
    orderKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    owner: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    periodEnd: Schema.Attribute.DateTime & Schema.Attribute.Required;
    periodStart: Schema.Attribute.DateTime & Schema.Attribute.Required;
    planKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 24;
      }>;
    providerReference: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<['active', 'cancelled']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'active'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiTaskEventTaskEvent extends Struct.CollectionTypeSchema {
  collectionName: 'task_events';
  info: {
    description: 'Append-only history of a task: who moved it, from what, to what, when.';
    displayName: 'Task Event';
    pluralName: 'task-events';
    singularName: 'task-event';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    action: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    actor: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    actorName: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 120;
      }>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    fromStatus: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 30;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'api::task-event.task-event'
    > &
      Schema.Attribute.Private;
    note: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    publishedAt: Schema.Attribute.DateTime;
    task: Schema.Attribute.Relation<'manyToOne', 'api::task.task'>;
    toStatus: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 30;
      }>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface ApiTaskTask extends Struct.CollectionTypeSchema {
  collectionName: 'tasks';
  info: {
    description: "Design work assigned on a post (Team/Studio brands). Separate from the post's own status; history is kept, never deleted.";
    displayName: 'Task';
    pluralName: 'tasks';
    singularName: 'task';
  };
  options: {
    draftAndPublish: false;
  };
  attributes: {
    activeKey: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.Unique;
    assignedBy: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.user'
    >;
    assignee: Schema.Attribute.Relation<
      'manyToOne',
      'api::brand-membership.brand-membership'
    >;
    brand: Schema.Attribute.Relation<'manyToOne', 'api::brand.brand'>;
    briefSnapshot: Schema.Attribute.Text;
    briefVersion: Schema.Attribute.Integer;
    completedAt: Schema.Attribute.DateTime;
    content: Schema.Attribute.Relation<'manyToOne', 'api::content.content'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    dueDate: Schema.Attribute.Date;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<'oneToMany', 'api::task.task'> &
      Schema.Attribute.Private;
    note: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    positionKey: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 40;
      }>;
    priority: Schema.Attribute.Enumeration<['normal', 'high']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'normal'>;
    publishedAt: Schema.Attribute.DateTime;
    reviewNote: Schema.Attribute.Text &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 1000;
      }>;
    status: Schema.Attribute.Enumeration<
      [
        'todo',
        'in_progress',
        'in_review',
        'changes_requested',
        'completed',
        'cancelled',
      ]
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'todo'>;
    type: Schema.Attribute.Enumeration<['design']> &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'design'>;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    version: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<1>;
  };
}

export interface PluginContentReleasesRelease
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_releases';
  info: {
    displayName: 'Release';
    pluralName: 'releases';
    singularName: 'release';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    actions: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release-action'
    >;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    failureReason: Schema.Attribute.Enumeration<
      ['missed_schedule', 'failed_before_upgrade']
    >;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    publishedAt: Schema.Attribute.DateTime;
    releaseCondition: Schema.Attribute.Enumeration<
      ['all_or_nothing', 'allow_partial']
    > &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'all_or_nothing'>;
    releasedAt: Schema.Attribute.DateTime;
    scheduledAt: Schema.Attribute.DateTime;
    status: Schema.Attribute.Enumeration<
      ['ready', 'blocked', 'failed', 'done', 'partial', 'empty']
    > &
      Schema.Attribute.Required;
    timezone: Schema.Attribute.String;
    totalPublishedEntries: Schema.Attribute.Integer;
    totalSkippedEntries: Schema.Attribute.Integer;
    totalUnpublishedEntries: Schema.Attribute.Integer;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginContentReleasesReleaseAction
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_release_actions';
  info: {
    displayName: 'Release Action';
    pluralName: 'release-actions';
    singularName: 'release-action';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentType: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    entryDocumentId: Schema.Attribute.String;
    isEntryValid: Schema.Attribute.Boolean;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::content-releases.release-action'
    > &
      Schema.Attribute.Private;
    outcome: Schema.Attribute.Enumeration<
      [
        'published',
        'unpublished',
        'skipped_invalid',
        'skipped_not_approved',
        'skipped_error',
        'skipped_held',
        'skipped_missed',
      ]
    >;
    publishedAt: Schema.Attribute.DateTime;
    reason: Schema.Attribute.JSON;
    release: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::content-releases.release'
    >;
    type: Schema.Attribute.Enumeration<['publish', 'unpublish']> &
      Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginI18NLocale extends Struct.CollectionTypeSchema {
  collectionName: 'i18n_locale';
  info: {
    collectionName: 'locales';
    description: '';
    displayName: 'Locale';
    pluralName: 'locales';
    singularName: 'locale';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    code: Schema.Attribute.String & Schema.Attribute.Unique;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::i18n.locale'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.SetMinMax<
        {
          max: 50;
          min: 1;
        },
        number
      >;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflow
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows';
  info: {
    description: '';
    displayName: 'Workflow';
    name: 'Workflow';
    pluralName: 'workflows';
    singularName: 'workflow';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    contentTypes: Schema.Attribute.JSON &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'[]'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    stageRequiredToPublish: Schema.Attribute.Relation<
      'oneToOne',
      'plugin::review-workflows.workflow-stage'
    >;
    stages: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow-stage'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginReviewWorkflowsWorkflowStage
  extends Struct.CollectionTypeSchema {
  collectionName: 'strapi_workflows_stages';
  info: {
    description: '';
    displayName: 'Stages';
    name: 'Workflow Stage';
    pluralName: 'workflow-stages';
    singularName: 'workflow-stage';
  };
  options: {
    draftAndPublish: false;
    version: '1.1.0';
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    color: Schema.Attribute.String & Schema.Attribute.DefaultTo<'#4945FF'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::review-workflows.workflow-stage'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String;
    permissions: Schema.Attribute.Relation<'manyToMany', 'admin::permission'>;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    workflow: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::review-workflows.workflow'
    >;
  };
}

export interface PluginUploadFile extends Struct.CollectionTypeSchema {
  collectionName: 'files';
  info: {
    description: '';
    displayName: 'File';
    pluralName: 'files';
    singularName: 'file';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    alternativeText: Schema.Attribute.Text;
    caption: Schema.Attribute.Text;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    ext: Schema.Attribute.String;
    focalPoint: Schema.Attribute.JSON;
    folder: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'> &
      Schema.Attribute.Private;
    folderPath: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    formats: Schema.Attribute.JSON;
    hash: Schema.Attribute.String & Schema.Attribute.Required;
    height: Schema.Attribute.Integer;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::upload.file'
    > &
      Schema.Attribute.Private;
    mime: Schema.Attribute.String & Schema.Attribute.Required;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    previewUrl: Schema.Attribute.Text;
    provider: Schema.Attribute.String & Schema.Attribute.Required;
    provider_metadata: Schema.Attribute.JSON;
    publishedAt: Schema.Attribute.DateTime;
    related: Schema.Attribute.Relation<'morphToMany'>;
    size: Schema.Attribute.Decimal & Schema.Attribute.Required;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    url: Schema.Attribute.Text & Schema.Attribute.Required;
    width: Schema.Attribute.Integer;
  };
}

export interface PluginUploadFolder extends Struct.CollectionTypeSchema {
  collectionName: 'upload_folders';
  info: {
    displayName: 'Folder';
    pluralName: 'folders';
    singularName: 'folder';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    children: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.folder'>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    files: Schema.Attribute.Relation<'oneToMany', 'plugin::upload.file'>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::upload.folder'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    parent: Schema.Attribute.Relation<'manyToOne', 'plugin::upload.folder'>;
    path: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 1;
      }>;
    pathId: Schema.Attribute.Integer &
      Schema.Attribute.Required &
      Schema.Attribute.Unique;
    publishedAt: Schema.Attribute.DateTime;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsPermission
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_permissions';
  info: {
    description: '';
    displayName: 'Permission';
    name: 'permission';
    pluralName: 'permissions';
    singularName: 'permission';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    action: Schema.Attribute.String & Schema.Attribute.Required;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.permission'
    > &
      Schema.Attribute.Private;
    publishedAt: Schema.Attribute.DateTime;
    role: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.role'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
  };
}

export interface PluginUsersPermissionsRole
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_roles';
  info: {
    description: '';
    displayName: 'Role';
    name: 'role';
    pluralName: 'roles';
    singularName: 'role';
  };
  options: {
    draftAndPublish: false;
  };
  pluginOptions: {
    'content-manager': {
      visible: false;
    };
    'content-type-builder': {
      visible: false;
    };
  };
  attributes: {
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    description: Schema.Attribute.String;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.role'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
    permissions: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.permission'
    >;
    publishedAt: Schema.Attribute.DateTime;
    type: Schema.Attribute.String & Schema.Attribute.Unique;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    users: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.user'
    >;
  };
}

export interface PluginUsersPermissionsUser
  extends Struct.CollectionTypeSchema {
  collectionName: 'up_users';
  info: {
    description: '';
    displayName: 'User';
    name: 'user';
    pluralName: 'users';
    singularName: 'user';
  };
  options: {
    draftAndPublish: false;
    timestamps: true;
  };
  attributes: {
    avatar: Schema.Attribute.Media<'images'>;
    avatarSource: Schema.Attribute.Enumeration<
      ['upload', 'gravatar', 'google']
    >;
    avatarUrl: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    blocked: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    campboardPrefs: Schema.Attribute.JSON & Schema.Attribute.Private;
    confirmationToken: Schema.Attribute.String & Schema.Attribute.Private;
    confirmed: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    createdAt: Schema.Attribute.DateTime;
    createdBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    email: Schema.Attribute.Email &
      Schema.Attribute.Required &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    googleAvatarUrl: Schema.Attribute.String &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 500;
      }>;
    locale: Schema.Attribute.String & Schema.Attribute.Private;
    localizations: Schema.Attribute.Relation<
      'oneToMany',
      'plugin::users-permissions.user'
    > &
      Schema.Attribute.Private;
    name: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 80;
      }>;
    password: Schema.Attribute.Password &
      Schema.Attribute.Private &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 6;
      }>;
    provider: Schema.Attribute.String;
    publishedAt: Schema.Attribute.DateTime;
    resetPasswordToken: Schema.Attribute.String & Schema.Attribute.Private;
    role: Schema.Attribute.Relation<
      'manyToOne',
      'plugin::users-permissions.role'
    >;
    updatedAt: Schema.Attribute.DateTime;
    updatedBy: Schema.Attribute.Relation<'oneToOne', 'admin::user'> &
      Schema.Attribute.Private;
    username: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.Unique &
      Schema.Attribute.SetMinMaxLength<{
        minLength: 3;
      }>;
  };
}

declare module '@strapi/strapi' {
  export namespace Public {
    export interface ContentTypeSchemas {
      'admin::api-token': AdminApiToken;
      'admin::api-token-permission': AdminApiTokenPermission;
      'admin::audit-log': AdminAuditLog;
      'admin::permission': AdminPermission;
      'admin::role': AdminRole;
      'admin::session': AdminSession;
      'admin::transfer-token': AdminTransferToken;
      'admin::transfer-token-permission': AdminTransferTokenPermission;
      'admin::user': AdminUser;
      'api::activity-log.activity-log': ApiActivityLogActivityLog;
      'api::analytics.analytics-event': ApiAnalyticsAnalyticsEvent;
      'api::analytics.analytics-rollup': ApiAnalyticsAnalyticsRollup;
      'api::analytics.analytics-session': ApiAnalyticsAnalyticsSession;
      'api::announcement.announcement': ApiAnnouncementAnnouncement;
      'api::announcement.announcement-delivery': ApiAnnouncementAnnouncementDelivery;
      'api::announcement.announcement-user-state': ApiAnnouncementAnnouncementUserState;
      'api::app-setting.app-setting': ApiAppSettingAppSetting;
      'api::blog-post.blog-post': ApiBlogPostBlogPost;
      'api::brand-invitation.brand-invitation': ApiBrandInvitationBrandInvitation;
      'api::brand-membership.brand-membership': ApiBrandMembershipBrandMembership;
      'api::brand.brand': ApiBrandBrand;
      'api::campboard.campaign': ApiCampboardCampaign;
      'api::campboard.campaign-application': ApiCampboardCampaignApplication;
      'api::campboard.campaign-assignment': ApiCampboardCampaignAssignment;
      'api::campboard.campaign-dispute': ApiCampboardCampaignDispute;
      'api::campboard.campaign-invitation': ApiCampboardCampaignInvitation;
      'api::campboard.campaign-payment': ApiCampboardCampaignPayment;
      'api::campboard.campaign-review-event': ApiCampboardCampaignReviewEvent;
      'api::campboard.campaign-review-grant': ApiCampboardCampaignReviewGrant;
      'api::campboard.campaign-review-session': ApiCampboardCampaignReviewSession;
      'api::campboard.campaign-source': ApiCampboardCampaignSource;
      'api::campboard.campaign-template': ApiCampboardCampaignTemplate;
      'api::campboard.campaign-transfer': ApiCampboardCampaignTransfer;
      'api::campboard.creator-external-job': ApiCampboardCreatorExternalJob;
      'api::campboard.creator-profile': ApiCampboardCreatorProfile;
      'api::campboard.creator-rate-card': ApiCampboardCreatorRateCard;
      'api::campboard.creator-shortlist': ApiCampboardCreatorShortlist;
      'api::campboard.creator-social-account': ApiCampboardCreatorSocialAccount;
      'api::campboard.taxonomy-term': ApiCampboardTaxonomyTerm;
      'api::chat.chat-attachment': ApiChatChatAttachment;
      'api::chat.chat-conversation': ApiChatChatConversation;
      'api::chat.chat-message': ApiChatChatMessage;
      'api::chat.chat-mute': ApiChatChatMute;
      'api::chat.chat-read-cursor': ApiChatChatReadCursor;
      'api::chat.chat-report': ApiChatChatReport;
      'api::chat.chat-restriction': ApiChatChatRestriction;
      'api::content-revision.content-revision': ApiContentRevisionContentRevision;
      'api::content.content': ApiContentContent;
      'api::credit-ledger.credit-ledger': ApiCreditLedgerCreditLedger;
      'api::credit-wallet.credit-wallet': ApiCreditWalletCreditWallet;
      'api::design.brand-theme': ApiDesignBrandTheme;
      'api::feedback.feedback': ApiFeedbackFeedback;
      'api::feedback.feedback-reply': ApiFeedbackFeedbackReply;
      'api::generation-item.generation-item': ApiGenerationItemGenerationItem;
      'api::generation-job.generation-job': ApiGenerationJobGenerationJob;
      'api::holiday.holiday': ApiHolidayHoliday;
      'api::media.media-asset': ApiMediaMediaAsset;
      'api::media.media-folder': ApiMediaMediaFolder;
      'api::media.media-reference': ApiMediaMediaReference;
      'api::media.media-upload': ApiMediaMediaUpload;
      'api::media.media-version': ApiMediaMediaVersion;
      'api::media.storage-account': ApiMediaStorageAccount;
      'api::media.storage-control-log': ApiMediaStorageControlLog;
      'api::media.storage-grant': ApiMediaStorageGrant;
      'api::media.storage-job': ApiMediaStorageJob;
      'api::media.storage-ledger': ApiMediaStorageLedger;
      'api::notification.notification': ApiNotificationNotification;
      'api::notification.notification-preference': ApiNotificationNotificationPreference;
      'api::notification.notification-reminder': ApiNotificationNotificationReminder;
      'api::payment-attempt.payment-attempt': ApiPaymentAttemptPaymentAttempt;
      'api::payment-claim.payment-claim': ApiPaymentClaimPaymentClaim;
      'api::payment-event.payment-event': ApiPaymentEventPaymentEvent;
      'api::payment-order.payment-order': ApiPaymentOrderPaymentOrder;
      'api::platform.admin-audit': ApiPlatformAdminAudit;
      'api::platform.consumer-receipt': ApiPlatformConsumerReceipt;
      'api::platform.domain-outbox': ApiPlatformDomainOutbox;
      'api::platform.platform-staff': ApiPlatformPlatformStaff;
      'api::platform.review-case': ApiPlatformReviewCase;
      'api::platform.review-decision': ApiPlatformReviewDecision;
      'api::pricing.plan-tier': ApiPricingPlanTier;
      'api::pricing.pricing-setting': ApiPricingPricingSetting;
      'api::private-file.creator-document': ApiPrivateFileCreatorDocument;
      'api::private-file.document-download': ApiPrivateFileDocumentDownload;
      'api::private-file.document-request': ApiPrivateFileDocumentRequest;
      'api::private-file.file-policy': ApiPrivateFileFilePolicy;
      'api::promotion-inquiry.promotion-inquiry': ApiPromotionInquiryPromotionInquiry;
      'api::publish-destination.publish-destination': ApiPublishDestinationPublishDestination;
      'api::reward.coupon': ApiRewardCoupon;
      'api::reward.coupon-redemption': ApiRewardCouponRedemption;
      'api::reward.credit-lot': ApiRewardCreditLot;
      'api::reward.credit-lot-use': ApiRewardCreditLotUse;
      'api::reward.referral': ApiRewardReferral;
      'api::reward.referral-code': ApiRewardReferralCode;
      'api::reward.referral-milestone': ApiRewardReferralMilestone;
      'api::reward.reward-budget': ApiRewardRewardBudget;
      'api::reward.reward-claim': ApiRewardRewardClaim;
      'api::reward.reward-event': ApiRewardRewardEvent;
      'api::reward.reward-event-version': ApiRewardRewardEventVersion;
      'api::reward.reward-grant': ApiRewardRewardGrant;
      'api::site-setting.site-setting': ApiSiteSettingSiteSetting;
      'api::social-connection.social-auth-request': ApiSocialConnectionSocialAuthRequest;
      'api::social-connection.social-connection': ApiSocialConnectionSocialConnection;
      'api::social-connection.tiktok-access': ApiSocialConnectionTiktokAccess;
      'api::subscription-add-on.subscription-add-on': ApiSubscriptionAddOnSubscriptionAddOn;
      'api::subscription.subscription': ApiSubscriptionSubscription;
      'api::task-event.task-event': ApiTaskEventTaskEvent;
      'api::task.task': ApiTaskTask;
      'plugin::content-releases.release': PluginContentReleasesRelease;
      'plugin::content-releases.release-action': PluginContentReleasesReleaseAction;
      'plugin::i18n.locale': PluginI18NLocale;
      'plugin::review-workflows.workflow': PluginReviewWorkflowsWorkflow;
      'plugin::review-workflows.workflow-stage': PluginReviewWorkflowsWorkflowStage;
      'plugin::upload.file': PluginUploadFile;
      'plugin::upload.folder': PluginUploadFolder;
      'plugin::users-permissions.permission': PluginUsersPermissionsPermission;
      'plugin::users-permissions.role': PluginUsersPermissionsRole;
      'plugin::users-permissions.user': PluginUsersPermissionsUser;
    }
  }
}
