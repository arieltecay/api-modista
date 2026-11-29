import type { NextFunction, Request, Response } from 'express';
import type { Options } from 'express-rate-limit';
import { endpointFromPath, readAttemptId, recordEnrollmentResult } from '../services/EnrollmentLogs/index.js';

/**
 * `handler` of the enrollment rate limiter. Only the first rejection of each IP window is logged:
 * enough to see shared IPs (mobile CGNAT) being blocked, without letting a bot flood Axiom.
 */
export const respondEnrollmentLimited = async (
  req: Request,
  res: Response,
  _next: NextFunction,
  options: Pick<Options, 'statusCode' | 'message'>,
): Promise<void> => {
  const usage = (req as Request & { rateLimit?: { used: number; limit: number } }).rateLimit;
  if (usage && usage.used === usage.limit + 1) {
    await recordEnrollmentResult({
      endpoint: endpointFromPath(req.path),
      status: options.statusCode,
      stage: 'rate_limit',
      attemptId: readAttemptId(req.body?.enrollmentAttemptId),
      used: usage.used,
    });
  }
  res.status(options.statusCode).json(options.message);
};
