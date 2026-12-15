'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/announcements/service');

test('safeUrl: in-app paths and https only', () => {
  assert.equal(A.safeUrl('/app/news'), '/app/news');
  assert.equal(A.safeUrl('/app/brands/abc?tab=channels'), '/app/brands/abc?tab=channels');
  assert.equal(A.safeUrl('https://plannity.space/help'), 'https://plannity.space/help');
  assert.equal(A.safeUrl(''), null);
  for (const bad of ['javascript:alert(1)', 'http://plannity.space', '//evil.example', '/app/../admin', '/admin', 'data:text/html,x', 'https://user:pw@evil.example', '/app//evil.example']) {
    assert.equal(A.safeUrl(bad), false, bad);
  }
});

test('sanitizeBody: strips HTML (and the contents of script/style blocks)', () => {
  assert.deepEqual(A.sanitizeBody('Hello <b>there</b>'), { body: 'Hello there' });
  assert.deepEqual(A.sanitizeBody('a<script>alert(1)</script>b'), { body: 'ab' });
  assert.deepEqual(A.sanitizeBody('<img src=x onerror=alert(1)>ok'), { body: 'ok' });
  assert.deepEqual(A.sanitizeBody('x<!-- hidden -->y'), { body: 'xy' });
});

test('sanitizeBody: refuses unsafe links in Markdown', () => {
  assert.deepEqual(A.sanitizeBody('[go](/app/calendar)'), { body: '[go](/app/calendar)' });
  assert.deepEqual(A.sanitizeBody('[go](https://plannity.space)'), { body: '[go](https://plannity.space)' });
  assert.equal(A.sanitizeBody('[x](javascript:alert(1))').error, 'unsafe_link');
  assert.equal(A.sanitizeBody('[x](http://evil.example)').error, 'unsafe_link');
  assert.equal(A.sanitizeBody('see data:text/html;base64,xx').error, 'unsafe_link');
});

test('validate: defaults, required title and board always included', () => {
  const { data, fieldErrors } = A.validate({ title: 'New calendar view', placements: ['banner', 'bogus'] });
  assert.deepEqual(fieldErrors, {});
  assert.equal(data.category, 'general');
  assert.equal(data.priority, 'normal');
  assert.deepEqual(data.placements, ['board', 'banner']);
  assert.equal(data.audienceType, 'ALL');
  assert.equal(A.validate({ title: 'x' }).fieldErrors.title, 'required');
});

test('validate: CTA needs both a safe link and a label', () => {
  assert.equal(A.validate({ title: 'Hello', ctaUrl: '/app/news' }).fieldErrors.ctaLabel, 'required');
  assert.equal(A.validate({ title: 'Hello', ctaLabel: 'Open' }).fieldErrors.ctaUrl, 'required');
  assert.equal(A.validate({ title: 'Hello', ctaUrl: 'javascript:x', ctaLabel: 'Open' }).fieldErrors.ctaUrl, 'unsafe_link');
  const ok = A.validate({ title: 'Hello', ctaUrl: '/app/news', ctaLabel: 'Open' });
  assert.deepEqual(ok.fieldErrors, {});
  assert.equal(ok.data.ctaUrl, '/app/news');
});

test('validate: audience rules', () => {
  assert.equal(A.validate({ title: 'Hello', audienceType: 'ROLES', audienceRoles: [] }).fieldErrors.audienceRoles, 'required');
  assert.deepEqual(A.validate({ title: 'Hello', audienceType: 'ROLES', audienceRoles: ['creator', 'creator', 'hacker'] }).data.audienceRoles, ['creator']);
  assert.equal(A.validate({ title: 'Hello', audienceType: 'USERS', audienceUserIds: [] }).fieldErrors.audienceUserIds, 'required');
  assert.equal(A.validate({ title: 'Hello', audienceType: 'USERS', audienceUserIds: Array.from({ length: 501 }, (_, i) => i + 1) }).fieldErrors.audienceUserIds, 'too_many');
  assert.deepEqual(A.validate({ title: 'Hello', audienceType: 'USERS', audienceUserIds: ['3', 3, -1, 'x'] }).data.audienceUserIds, [3]);
  // an unknown type falls back to everyone, and role lists are dropped
  const all = A.validate({ title: 'Hello', audienceType: 'EVERYONE', audienceRoles: ['creator'] }).data;
  assert.equal(all.audienceType, 'ALL');
  assert.equal(all.audienceRoles, null);
});

test('validate: expiry must be in the future', () => {
  assert.equal(A.validate({ title: 'Hello', expiresAt: '2000-01-01T00:00:00Z' }).fieldErrors.expiresAt, 'invalid');
  assert.equal(A.validate({ title: 'Hello', expiresAt: 'soon' }).fieldErrors.expiresAt, 'invalid');
  assert.ok(A.validate({ title: 'Hello', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }).data.expiresAt);
});

test('validate (partial): only the sent fields, with strict enums', () => {
  const r = A.validate({ priority: 'critical' }, { partial: true });
  assert.deepEqual(r.data, { priority: 'critical' });
  assert.equal(A.validate({ category: 'spam' }, { partial: true }).fieldErrors.category, 'invalid');
});

test('roleMatches: combined roles match any target', () => {
  assert.ok(A.roleMatches('brand_owner+creator', ['creator']));
  assert.ok(A.roleMatches('team_member', ['brand_owner', 'team_member']));
  assert.ok(!A.roleMatches('creator', ['brand_owner']));
  assert.ok(A.roleMatches(null, ['none']));
  assert.ok(A.roleMatches('', ['none']));
});
