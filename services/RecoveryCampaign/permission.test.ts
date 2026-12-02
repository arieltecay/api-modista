import test from 'node:test';
import assert from 'node:assert/strict';
import { hasContactPermission } from './permission.js';

test('an opt-out suppresses every inscription for the phone until a later explicit opt-in', () => {
  const first = new Date('2026-12-01T10:00:00Z');
  const second = new Date('2026-12-01T11:00:00Z');
  assert.equal(hasContactPermission(null), false);
  assert.equal(hasContactPermission({ optedInAt: first, optedOutAt: second }), false);
  assert.equal(hasContactPermission({ optedInAt: second, optedOutAt: first }), true);
});
