import { Router } from 'express';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import * as controller from '../../controllers/RecoveryCampaign/index.js';
import { requireCronSecret } from '../../middleware/cronSecret.js';
import { processCampaignBatch } from '../../services/RecoveryCampaign/index.js';

export const adminRouter = Router();
adminRouter.use(authenticateToken, requireAdmin);
adminRouter.get('/candidates', controller.candidates);
adminRouter.get('/estimate', controller.estimate);
adminRouter.get('/', controller.campaigns);
adminRouter.post('/', controller.create);
adminRouter.post('/inscriptions/:id/consent', controller.consent);
adminRouter.delete('/inscriptions/:id/consent', controller.removeConsent);
adminRouter.post('/:id/pause', controller.pause);
adminRouter.post('/:id/resume', controller.resume);

export const cronRouter = Router();
cronRouter.get('/', requireCronSecret, async (_req, res) => {
  try { res.json(await processCampaignBatch()); }
  catch { res.status(500).json({ message: 'Error procesando campaña' }); }
});
