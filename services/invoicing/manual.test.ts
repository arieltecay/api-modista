import assert from 'node:assert/strict';
import test from 'node:test';
import { manualInvoiceTotal } from './manual.js';

test('manual invoice uses the sum of confirmed transfers including partial payments', () => {
  assert.equal(manualInvoiceTotal([{ amount: 5000 }, { amount: 13500 }], 20900), 18500);
});

test('older manual payment without history uses the confirmed amount', () => {
  assert.equal(manualInvoiceTotal([], 20900, 18500), 18500);
});

test('older manual payment without an entered amount falls back to the course price', () => {
  assert.equal(manualInvoiceTotal([], 20900), 20900);
});

test('the recorded legacy deposit is included with a newly tracked transfer', () => {
  assert.equal(manualInvoiceTotal([{ amount: 13500 }], 20900, undefined, 18500), 18500);
});

test('amounts are summed as cents to avoid floating point rejection', () => {
  assert.equal(manualInvoiceTotal([{ amount: 0.1 }, { amount: 0.2 }], 1), 0.3);
});
