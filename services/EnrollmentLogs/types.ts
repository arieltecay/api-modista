/** Which public form sent the enrollment. */
export type EnrollmentEndpoint = 'course' | 'landing';

/** One line per enrollment request in Axiom; never carries name, email or phone. */
export interface EnrollmentResultEntry {
  endpoint: EnrollmentEndpoint;
  status: number;
  /** Last step reached: consent, payload, create, done, honeypot or rate_limit. */
  stage: string;
  /** Omitted for rate_limit: the limiter answers before the enrollment starts. */
  durationMs?: number;
  /** Code shown to the person in the form, to match a WhatsApp complaint with this line. */
  attemptId?: string;
  inscriptionId?: string;
  /** Business message the form received (fixed server texts), cut to 200 characters. */
  reason?: string;
  /** Error class on failures (ValidationError, TypeError…), to tell bugs from expected rejections. */
  errorName?: string;
  /** Requests from that IP in the current window, on rate_limit lines. */
  used?: number;
}
