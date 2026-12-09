import assert from 'node:assert/strict';
import test from 'node:test';
import { REVIEW_REQUEST_HEADER, parseBrevoEvents, reviewRequestHeaderValue } from './brevo.js';

const ID = '64b7f0c2a1b2c3d4e5f60718';
const event = (name: string, overrides: Record<string, unknown> = {}) => ({
  event: name,
  email: 'lucia@example.com',
  ts_epoch: 1765373400000,
  'X-Mailin-custom': reviewRequestHeaderValue(ID),
  ...overrides,
});

test('the custom header Brevo echoes back identifies the inscription', () => {
  assert.equal(REVIEW_REQUEST_HEADER, 'X-Mailin-custom');
  assert.equal(reviewRequestHeaderValue(ID), `review:${ID}`);
});

test('Brevo events are mapped to what they mean for the request', () => {
  const at = new Date(1765373400000);
  assert.deepEqual(
    parseBrevoEvents([
      event('delivered'),
      event('opened'),
      event('unique_opened'),
      event('click'),
      event('hard_bounce'),
      event('invalid_email'),
      event('blocked'),
      event('spam'),
      event('unsubscribed'),
    ]).map((parsed) => [parsed.type, parsed.inscriptionId, parsed.at.getTime()]),
    [
      ['delivered', ID, at.getTime()],
      ['opened', ID, at.getTime()],
      ['opened', ID, at.getTime()],
      ['clicked', ID, at.getTime()],
      ['bounced', ID, at.getTime()],
      ['bounced', ID, at.getTime()],
      ['bounced', ID, at.getTime()],
      ['opted_out', ID, at.getTime()],
      ['opted_out', ID, at.getTime()],
    ]
  );
});

test('a single event object is accepted as well as a batch', () => {
  assert.equal(parseBrevoEvents(event('delivered')).length, 1);
});

test('events of other emails, unknown kinds, Apple proxy opens and soft bounces are ignored', () => {
  assert.deepEqual(
    parseBrevoEvents([
      event('delivered', { 'X-Mailin-custom': undefined }),
      event('delivered', { 'X-Mailin-custom': 'invoice:123' }),
      event('delivered', { 'X-Mailin-custom': 'review:not-an-id' }),
      event('proxy_open'),
      event('unique_proxy_open'),
      event('soft_bounce'),
      event('deferred'),
      'garbage',
      null,
    ]),
    []
  );
});

test('without a usable timestamp the event uses the time it arrived', () => {
  const [parsed] = parseBrevoEvents(event('delivered', { ts_epoch: undefined, ts_event: 1765373400 }));
  assert.equal(parsed.at.getTime(), 1765373400000);
  const [fallback] = parseBrevoEvents(event('delivered', { ts_epoch: undefined }));
  assert.ok(Math.abs(fallback.at.getTime() - Date.now()) < 5000);
});
