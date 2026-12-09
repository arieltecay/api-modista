import assert from 'node:assert/strict';
import test from 'node:test';
import { redactUrl } from './index.js';

test('the Brevo webhook secret never reaches the logs, whatever its shape', () => {
  assert.equal(redactUrl('/api/review-requests/email-events?secret=abc-123_XYZ'), '/api/review-requests/email-events?secret=[redacted]');
  assert.equal(redactUrl('/x?a=1&secret=s3cr%C3%A9t&b=2'), '/x?a=1&secret=[redacted]&b=2');
});

test('link tokens (invoice, review) are hidden too', () => {
  assert.equal(redactUrl(`/api/reviews/token/${'a'.repeat(64)}/unsubscribe`), '/api/reviews/token/[token]/unsubscribe');
});

test('other urls are left alone', () => {
  assert.equal(redactUrl('/api/courses?page=2'), '/api/courses?page=2');
});
