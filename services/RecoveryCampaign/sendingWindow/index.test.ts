import test from 'node:test';
import assert from 'node:assert/strict';
import { isWithinSendingWindow } from './index.js';

test('recovery messages go out from 09:00 to 19:59 Argentina time', () => {
  assert.equal(isWithinSendingWindow(new Date('2026-12-03T11:59:00Z')), false, '08:59 ART');
  assert.equal(isWithinSendingWindow(new Date('2026-12-03T12:00:00Z')), true, '09:00 ART');
  assert.equal(isWithinSendingWindow(new Date('2026-12-03T22:59:00Z')), true, '19:59 ART');
  assert.equal(isWithinSendingWindow(new Date('2026-12-03T23:00:00Z')), false, '20:00 ART');
  assert.equal(isWithinSendingWindow(new Date('2026-12-04T03:00:00Z')), false, '00:00 ART');
});
