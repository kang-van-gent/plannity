'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeRow, check, parseDate, parseTime } = require('../src/services/content-import');

test('import: a complete row becomes a manual draft with every field', () => {
  const r = normalizeRow({
    title: '  Songkran promo ', platforms: 'Facebook + IG', format: 'Reel', date: '2027-04-13', time: '9:30', status: '',
    objective: 'Conversion', pillar: 'Promotion', caption: 'Line 1\r\nLine 2', hashtags: 'songkran, #spa  #thai', cta: 'Book now',
  });
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.platforms, ['facebook', 'instagram']);
  assert.deepEqual(r.data, {
    source: 'manual', title: 'Songkran promo', platform: 'facebook', format: 'short_video', scheduledDate: '2027-04-13', scheduledTime: '09:30',
    status: 'draft', objective: 'conversion', pillar: 'Promotion', caption: 'Line 1\nLine 2', cta: 'Book now', hashtags: ['#songkran', '#spa', '#thai'],
  });
});

test('import: required, invalid and not-allowed values are reported per field', () => {
  assert.deepEqual(normalizeRow({}).errors, { title: 'required', platforms: 'required', format: 'required' });
  const bad = normalizeRow({ title: 'x'.repeat(201), platforms: 'facebook, myspace', format: 'gif', date: '31/02/2027', time: '25:00', status: 'published', objective: 'fame' });
  assert.deepEqual(bad.errors, { title: 'too_long', platforms: 'invalid', format: 'invalid', date: 'invalid', time: 'invalid', status: 'not_allowed', objective: 'invalid' });
  assert.equal(normalizeRow({ title: 'a', platforms: 'tiktok', format: 'video', status: 'scheduled' }).errors.date, 'needs_date');
  assert.equal(normalizeRow({ title: 'a', platforms: 'tiktok', format: 'video', time: '10:00' }).errors.time, 'needs_date');
  assert.equal(normalizeRow({ title: 'a', platforms: 'x', format: 'text', hashtags: Array.from({ length: 31 }, (_, i) => `t${i}`).join(' ') }).errors.hashtags, 'too_many');
});

test('import: Thai and export-file wording is understood', () => {
  const r = normalizeRow({ title: 'โปรสงกรานต์', platforms: 'facebook + instagram', format: 'วิดีโอ', status: 'รอตรวจ', date: '13/04/2570' });
  assert.deepEqual(r.errors, {});
  assert.deepEqual([r.data.format, r.data.status, r.data.scheduledDate], ['short_video', 'in_review', '2027-04-13']);
});

test('import: dates and times', () => {
  assert.equal(parseDate('2027-1-5'), '2027-01-05');
  assert.equal(parseDate('5/1/2027'), '2027-01-05');
  assert.equal(parseDate('2027-01-05T00:00:00.000Z'), '2027-01-05');
  assert.equal(parseDate('29/02/2027'), null);
  assert.equal(parseDate('tomorrow'), null);
  assert.equal(parseTime('0930'), '09:30');
  assert.equal(parseTime('18.05'), '18:05');
  assert.equal(parseTime('7pm'), null);
});

test('import: check flags duplicates of existing posts and of earlier rows, without blocking them', async () => {
  const strapi = { documents: () => ({ findMany: async () => [{ title: 'Old post', scheduledDate: '2027-04-01' }] }) };
  const rows = [
    { title: 'Old post', platforms: 'facebook', format: 'static', date: '2027-04-01' },
    { title: 'New', platforms: 'facebook', format: 'static' },
    { title: 'new', platforms: 'facebook', format: 'static' },
    { title: '', platforms: 'facebook', format: 'static' },
  ];
  const r = await check(strapi, { brandDocumentId: 'b1', rows });
  assert.deepEqual(r.rows.map((x) => [x.row, x.ok, x.warnings]), [[1, true, ['duplicate']], [2, true, []], [3, true, ['duplicate']], [4, false, []]]);
  assert.deepEqual([r.valid, r.invalid], [3, 1]);
});
