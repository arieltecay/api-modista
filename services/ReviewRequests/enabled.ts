import { isCampaignEmailConfigured } from '../emailServices.js';

/**
 * Review emails need Brevo AND the explicit switch: Brevo may be set up before the review page
 * (`/resena/:token`) is live, and every link would open a 404.
 */
export const isReviewRequestsEnabled = (): boolean => process.env.REVIEW_REQUESTS_ENABLED === 'true' && isCampaignEmailConfigured();
