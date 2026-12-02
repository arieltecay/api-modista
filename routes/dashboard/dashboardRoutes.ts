import { Router } from 'express';
import * as dashboardController from '../../controllers/dashboard/dashboardController.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { handleWhatsAppStatsError, whatsAppStatsController } from '../../controllers/WhatsAppStats/index.js';

const router = Router();

// Todas las rutas de dashboard requieren admin
router.use(authenticateToken, requireAdmin);

router.get('/stats', dashboardController.getGeneralStats);
router.get('/performance', dashboardController.getCoursePerformance);
router.get('/meta-whatsapp', whatsAppStatsController.getDeliveries, handleWhatsAppStatsError);
router.get('/whatsapp-meta-analytics', whatsAppStatsController.getMetaAnalytics, handleWhatsAppStatsError);
router.get('/messaging-stats', dashboardController.getMessagingStats);
router.get('/unread-messages', dashboardController.getUnreadMessagesCount);

export default router;
