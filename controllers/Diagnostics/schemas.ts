import { z } from 'zod';

/**
 * What the enrollment forms report when an attempt fails. Strict: an unknown field is rejected,
 * so personal data cannot reach the logs through this endpoint.
 */
export const enrollmentDiagnosticSchema = z.strictObject({
  attemptId: z.string().regex(/^[A-Z0-9]{6}$/),
  form: z.enum(['course', 'landing']),
  stage: z.enum(['api_failed', 'response_invalid', 'checkout_unavailable', 'form_load_failed']),
  kind: z.enum(['network', 'timeout', 'http', 'invalid_response', 'checkout_unavailable', 'chunk_load', 'unknown']),
  durationMs: z.number().int().min(0).max(600_000),
  online: z.boolean(),
  inApp: z.enum(['instagram', 'facebook', 'tiktok', 'webview', 'none']),
  storage: z.boolean(),
  /** Result of a quick request to the API after the failure; null when it could not be tried. */
  apiReachable: z.boolean().nullable(),
  status: z.number().int().min(100).max(599).optional(),
  message: z.string().max(200).optional(),
  connection: z.string().max(20).optional(),
  userAgent: z.string().max(300).optional(),
  build: z.string().max(40).optional(),
});
