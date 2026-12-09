import { sendEmail } from '../emailServices.js';
import { escapeHtml } from '../fsTemplate.js';
import { REVIEW_REQUEST_HEADER, reviewRequestHeaderValue } from './brevo.js';
import type { RequestKind, ReviewRequestEmail, ReviewRequestSender } from './types.js';

const DEFAULT_FRONTEND_URL = 'https://modista-app.com';
const SIGNATURE = 'Mica';
const FROM_NAME = `${SIGNATURE} de Modista App`;
const STAR_COLOR = '#e0a526';

/** Plain-text pieces (subject) take raw values; HTML pieces take escaped ones. */
const COPY: Record<RequestKind, { subject: (name: string, course: string) => string; intro: (course: string) => string }> = {
  first: {
    subject: (name, course) => `${name}, ¿nos contás cómo te fue con "${course}"?`,
    intro: (course) => `Hace unos días empezaste <strong>"${course}"</strong> y nos encantaría que cuentes cómo te fue.`,
  },
  reminder: {
    subject: (name, course) => `${name}, todavía estás a tiempo de contarnos de "${course}"`,
    intro: (course) => `Hace unos días te escribimos por <strong>"${course}"</strong>. Si tenés un minuto, nos encantaría leer cómo te fue.`,
  },
};

/** The review page and its opt-out; the token is the only key to both. */
const reviewUrls = (token: string) => {
  const base = `${(process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL).replace(/\/+$/, '')}/resena/${token}`;
  return { reviewUrl: base, unsubscribeUrl: `${base}/baja` };
};

/** First word only, capitalized: buyers type `ARIEL` or `ariel` and the subject shows it. */
const firstName = (nombre: string): string => {
  const word = (nombre.trim().split(/\s+/)[0] || nombre).toLocaleLowerCase('es');
  return word.charAt(0).toLocaleUpperCase('es') + word.slice(1);
};

/** Five tappable stars: each opens the review page with that rating already chosen. */
const starLinks = (reviewUrl: string): string =>
  [1, 2, 3, 4, 5]
    .map(
      (rating) =>
        `<td style="padding: 0 4px;"><a href="${reviewUrl}?rating=${rating}" target="_blank" title="${rating} de 5" ` +
        `style="font-size: 40px; line-height: 1; color: ${STAR_COLOR}; text-decoration: none;">&#9733;</a></td>`
    )
    .join('');

/** Everything `sendEmail` needs; pure so it can be checked without sending. */
export const buildReviewRequestMessage = (email: ReviewRequestEmail) => {
  const copy = COPY[email.kind];
  const name = firstName(email.nombre);
  const { reviewUrl, unsubscribeUrl } = reviewUrls(email.token);
  return {
    to: email.to,
    subject: copy.subject(name, email.courseTitle),
    fromName: FROM_NAME,
    templateName: 'reviewRequest',
    channel: 'campaign' as const,
    headers: {
      [REVIEW_REQUEST_HEADER]: reviewRequestHeaderValue(email.inscriptionId),
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
    },
    data: {
      name: escapeHtml(name),
      intro: copy.intro(escapeHtml(email.courseTitle)),
      stars: starLinks(reviewUrl),
      signature: SIGNATURE,
      reviewUrl,
      unsubscribeUrl,
      year: String(new Date().getFullYear()),
    },
  };
};

export const sendReviewRequestEmail: ReviewRequestSender = (email) => sendEmail(buildReviewRequestMessage(email));
