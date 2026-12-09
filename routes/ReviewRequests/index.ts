import { Router } from 'express';
import { createReviewRequestsController } from '../../controllers/ReviewRequests/index.js';
import type { ReviewRequestDeps } from '../../controllers/ReviewRequests/types.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { isCampaignEmailConfigured } from '../../services/emailServices.js';
import { isReviewRequestsEnabled } from '../../services/ReviewRequests/enabled.js';
import { sendReviewRequestEmail } from '../../services/ReviewRequests/mail.js';

const defaultDeps: ReviewRequestDeps = {
  send: sendReviewRequestEmail,
  isConfigured: isCampaignEmailConfigured,
  isAutoSendEnabled: isReviewRequestsEnabled,
};

/** `/api/review-requests`: Brevo webhook (secret in the query) and the admin "Envíos de mails" tab. */
export const createReviewRequestsRouter = (deps: ReviewRequestDeps = defaultDeps): Router => {
  const controller = createReviewRequestsController(deps);
  const router = Router();

  router.post('/email-events', controller.emailEvents);

  router.use(authenticateToken, requireAdmin);
  router.get('/summary', controller.summary);
  router.get('/', controller.list);
  router.post('/:inscriptionId/send', controller.sendNow);

  return router;
};

/** `/api/cron/review-requests`: daily batch, protected with CRON_SECRET. */
export const createReviewRequestsCronRouter = (deps: ReviewRequestDeps = defaultDeps): Router => {
  const router = Router();
  router.get('/', createReviewRequestsController(deps).cron);
  return router;
};

export default createReviewRequestsRouter();
