import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptsRecoveryCronSecret } from './secret.js';

test('recovery cron accepts only configured secrets', () => {
  assert.equal(acceptsRecoveryCronSecret('Bearer new-secret', 'new-secret', 'old-secret'), true);
  assert.equal(acceptsRecoveryCronSecret('Bearer old-secret', 'new-secret', 'old-secret'), true);
  assert.equal(acceptsRecoveryCronSecret('Bearer undefined', undefined, 'old-secret'), false);
  assert.equal(acceptsRecoveryCronSecret('Bearer old-secret', undefined, undefined), false);
});
