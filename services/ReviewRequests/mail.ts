import { sendEmail } from '../emailServices.js';
import { escapeHtml } from '../fsTemplate.js';
import { REVIEW_REQUEST_HEADER, reviewRequestHeaderValue } from './brevo.js';
import type { ReviewRequestEmail, ReviewRequestSender } from './types.js';

const DEFAULT_FRONTEND_URL = 'https://modista-app.com';

const COPY = {
  first: { subject: '¿Cómo te fue con tu curso?', heading: '¿Cómo te fue?', intro: 'Hace unos días empezaste' },
  reminder: { subject: 'Tu opinión nos ayuda mucho', heading: 'Te leemos', intro: 'Todavía estás a tiempo de contarnos qué te pareció' },
} as const;

/** The review page and its opt-out; the token is the only key to both. */
const reviewUrls = (token: string) => {
  const base = `${(process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL).replace(/\/+$/, '')}/resena/${token}`;
  return { reviewUrl: base, unsubscribeUrl: `${base}/baja` };
};

/** Everything `sendEmail` needs; pure so it can be checked without sending. */
export const buildReviewRequestMessage = (email: ReviewRequestEmail) => {
  const copy = COPY[email.kind];
  const { reviewUrl, unsubscribeUrl } = reviewUrls(email.token);
  return {
    to: email.to,
    subject: copy.subject,
    templateName: 'reviewRequest',
    channel: 'campaign' as const,
    headers: {
      [REVIEW_REQUEST_HEADER]: reviewRequestHeaderValue(email.inscriptionId),
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
    },
    data: {
      heading: copy.heading,
      intro: copy.intro,
      nombre: escapeHtml(email.nombre),
      courseTitle: escapeHtml(email.courseTitle),
      reviewUrl,
      unsubscribeUrl,
      year: String(new Date().getFullYear()),
    },
  };
};

export const sendReviewRequestEmail: ReviewRequestSender = (email) => sendEmail(buildReviewRequestMessage(email));
