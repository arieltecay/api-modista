import { Router } from 'express';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import * as controller from '../../controllers/RecoveryCampaign/index.js';
import type { NextFunction, Request, Response } from 'express';
import { processCampaignBatch } from '../../services/RecoveryCampaign/index.js';
import { acceptsRecoveryCronSecret } from './secret.js';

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
const requireRecoveryCronSecret = (req: Request, res: Response, next: NextFunction): void => {
  const recoverySecret = process.env.RECOVERY_CRON_SECRET;
  const vercelSecret = process.env.CRON_SECRET;
  if (!recoverySecret && !vercelSecret) { res.status(503).json({ message: 'Secreto de cron no configurado' }); return; }
  if (!acceptsRecoveryCronSecret(req.headers.authorization, recoverySecret, vercelSecret)) { res.status(401).json({ message: 'No autorizado' }); return; }
  next();
};
cronRouter.get('/', requireRecoveryCronSecret, async (_req, res) => {
  try { res.json(await processCampaignBatch()); }
  catch { res.status(500).json({ message: 'Error procesando campaña' }); }
});
