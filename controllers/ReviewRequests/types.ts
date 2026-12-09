/** One review request email, as the sender receives it. */
export interface ReviewRequestDepsEmail {
  inscriptionId: string;
  to: string;
  nombre: string;
  courseTitle: string;
  token: string;
  kind: 'first' | 'reminder';
}

/** What the routes need from the outside; tests replace both. */
export interface ReviewRequestDeps {
  send: (email: ReviewRequestDepsEmail) => Promise<void>;
  isConfigured: () => boolean;
}
