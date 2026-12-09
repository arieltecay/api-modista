/**
 * Url safe for the logs: link tokens (invoice, review: 64 hex) and the Brevo webhook `secret` query
 * are keys, so they never reach Axiom.
 */
export const redactUrl = (url: string): string =>
  url.replace(/[a-f0-9]{64}/g, '[token]').replace(/([?&]secret=)[^&#]*/g, '$1[redacted]');
