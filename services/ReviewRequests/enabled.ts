import { isCampaignEmailConfigured } from '../emailServices.js';

/**
 * The daily cron needs Brevo AND the explicit switch: with it on, every eligible buyer gets the email.
 * The admin's manual send needs only Brevo (`isCampaignEmailConfigured`), so one test email can go out first.
 */
export const isReviewRequestsEnabled = (): boolean => process.env.REVIEW_REQUESTS_ENABLED === 'true' && isCampaignEmailConfigured();
