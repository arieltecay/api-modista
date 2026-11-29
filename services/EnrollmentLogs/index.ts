import { deliverLogs, logger } from '../logger.js';
import type { EnrollmentEndpoint, EnrollmentResultEntry } from './types.js';

export const ENROLLMENT_RESULT_EVENT = 'enrollment.result';
export const ENROLLMENT_CHECKOUT_EVENT = 'enrollment.checkout';

const ATTEMPT_ID = /^[A-Z0-9]{6}$/;
const REASON_LIMIT = 200;

/** The form sends a random six-character code; anything else is dropped, never logged. */
export const readAttemptId = (value: unknown): string | undefined =>
  typeof value === 'string' && ATTEMPT_ID.test(value) ? value : undefined;

export const endpointFromPath = (path: string): EnrollmentEndpoint => (path.endsWith('/landing') ? 'landing' : 'course');

const levelFor = (status: number): 'info' | 'warn' | 'error' => {
  if (status >= 500) return 'error';
  return status >= 400 ? 'warn' : 'info';
};

/** Writes the line; fields left undefined are not sent. */
export const logEnrollmentResult = (entry: EnrollmentResultEntry): void => {
  const fields = Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined));
  if (typeof entry.reason === 'string') fields.reason = entry.reason.slice(0, REASON_LIMIT);
  logger.log(levelFor(entry.status), ENROLLMENT_RESULT_EVENT, { event: ENROLLMENT_RESULT_EVENT, ...fields });
};

/** Logs the result and makes sure it reaches Axiom. Logging never breaks the answer to the form. */
export const recordEnrollmentResult = async (entry: EnrollmentResultEntry): Promise<void> => {
  try {
    logEnrollmentResult(entry);
    await deliverLogs();
  } catch (logFailure) {
    console.error('[recordEnrollmentResult] Could not log the enrollment result', logFailure);
  }
};
