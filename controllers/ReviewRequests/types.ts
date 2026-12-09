/** One review request email, as the sender receives it. */
export interface ReviewRequestDepsEmail {
  inscriptionId: string;
  to: string;
  nombre: string;
  courseTitle: string;
  token: string;
  kind: 'first' | 'reminder';
}

/** What the routes need from the outside; tests replace them. */
export interface ReviewRequestDeps {
  send: (email: ReviewRequestDepsEmail) => Promise<void>;
  /** Brevo is set up: enough for the admin to send one request by hand. */
  isConfigured: () => boolean;
  /** The daily cron may write to every eligible buyer (`REVIEW_REQUESTS_ENABLED`). */
  isAutoSendEnabled: () => boolean;
}
