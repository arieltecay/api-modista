import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import { captureLogs } from '../utils/testing/logCapture.js';
import { respondEnrollmentLimited } from './enrollmentLimit.js';

let capture = captureLogs();
afterEach(() => {
  capture.stop();
  capture = captureLogs();
});

const limitedRequest = (used: number, path = '/landing') =>
  ({ path, body: { enrollmentAttemptId: 'AB12CD' }, rateLimit: { used, limit: 10 } }) as unknown as Request;

const fakeResponse = () => {
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    status(code: number) {
      sent.status = code;
      return res;
    },
    json(body: unknown) {
      sent.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, sent };
};

const options = { statusCode: 429, message: { success: false } };
const next = (() => undefined) as NextFunction;
const results = () => capture.byEvent('enrollment.result');

test('the first request over the limit is logged as a 429 and still answered', async () => {
  const { res, sent } = fakeResponse();
  await respondEnrollmentLimited(limitedRequest(11), res, next, options);

  assert.equal(sent.status, 429);
  assert.deepEqual(sent.body, { success: false });
  const [record] = results();
  assert.equal(record.status, 429);
  assert.equal(record.endpoint, 'landing');
  assert.equal(record.stage, 'rate_limit');
  assert.equal(record.attemptId, 'AB12CD');
  assert.equal(record.used, 11);
});

test('later rejections in the same window are answered without a log line each (a bot cannot flood Axiom)', async () => {
  for (const used of [12, 13, 500]) {
    const { res, sent } = fakeResponse();
    await respondEnrollmentLimited(limitedRequest(used, '/'), res, next, options);
    assert.equal(sent.status, 429);
  }
  assert.equal(results().length, 0);
});
