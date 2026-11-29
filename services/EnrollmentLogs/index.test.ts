import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { captureLogs } from '../../utils/testing/logCapture.js';
import { logger } from '../logger.js';
import { ENROLLMENT_RESULT_EVENT, logEnrollmentResult, readAttemptId, recordEnrollmentResult } from './index.js';

let capture = captureLogs();
afterEach(() => {
  capture.stop();
  capture = captureLogs();
});

test('accepts only the six-character code the form generates', () => {
  assert.equal(readAttemptId('K7Q2XB'), 'K7Q2XB');
  for (const value of ['k7q2xb', 'K7Q2', 'K7Q2XB9', 'K7Q2X$', 42, undefined, { $ne: null }]) {
    assert.equal(readAttemptId(value), undefined);
  }
});

test('the level follows the status so Axiom can filter failures', () => {
  logEnrollmentResult({ endpoint: 'course', status: 201, stage: 'done', durationMs: 900 });
  logEnrollmentResult({ endpoint: 'landing', status: 409, stage: 'create', durationMs: 120 });
  logEnrollmentResult({ endpoint: 'course', status: 500, stage: 'create', durationMs: 50 });

  assert.deepEqual(capture.byEvent(ENROLLMENT_RESULT_EVENT).map((record) => record.level), ['info', 'warn', 'error']);
});

test('keeps the reason short and never adds fields it was not given', () => {
  logEnrollmentResult({ endpoint: 'course', status: 400, stage: 'create', durationMs: 10, reason: 'x'.repeat(500) });

  const [record] = capture.byEvent(ENROLLMENT_RESULT_EVENT);
  assert.equal(String(record.reason).length, 200);
  assert.equal('email' in record, false);
  assert.equal('attemptId' in record, false);
});

test('recording a result never throws, even if the logger does', async () => {
  const original = logger.log;
  logger.log = (() => {
    throw new Error('logger down');
  }) as typeof logger.log;
  try {
    await assert.doesNotReject(recordEnrollmentResult({ endpoint: 'course', status: 201, stage: 'done', durationMs: 1 }));
  } finally {
    logger.log = original;
  }
});
