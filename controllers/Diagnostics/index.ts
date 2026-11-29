import type { Request, Response } from 'express';
import { deliverLogs, logger } from '../../services/logger.js';
import { enrollmentDiagnosticSchema } from './schemas.js';
import type { EnrollmentDiagnostic } from './types.js';

export const ENROLLMENT_CLIENT_ERROR_EVENT = 'enrollment.client_error';

/** sendBeacon posts a string as text/plain; the relay posts JSON. */
const readBody = (body: unknown): unknown => {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

/** POST /api/diagnostics/enrollment: a failed enrollment attempt, as the browser saw it. */
export const postEnrollmentDiagnostic = async (req: Request, res: Response) => {
  const parsed = enrollmentDiagnosticSchema.safeParse(readBody(req.body));
  if (!parsed.success) return res.status(400).json({ success: false });

  const report: EnrollmentDiagnostic = parsed.data;
  logger.warn(ENROLLMENT_CLIENT_ERROR_EVENT, { event: ENROLLMENT_CLIENT_ERROR_EVENT, ...report });
  await deliverLogs();
  return res.status(204).end();
};
