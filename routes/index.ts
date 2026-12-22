import express from 'express';
import { rateLimit } from 'express-rate-limit';
const router = express.Router();

import notificationRoutes from './notification/index.js';
import paymentRoutes from './payment/paymentRoutes.js';
import coursesRoutes from './courses/coursesRoutes.js';
import emailRoutes from './email/emailRoutes.js';
import inscriptionsRoutes from './inscriptions/inscriptionsRoutes.js';
import workshopInscriptionsRoutes from './inscriptions/workshopInscriptionsRoutes.js';
import testimonialsRoute from './testimonials/testimonialsRoute.js';
import authRoutes from './auth/authRoutes.js';
import turnosRoutes from './turnos/turnosRoutes.js';
import tariffRoutes from './tariff/tariffRoutes.js';
import carouselRoutes from './carousel/carousel-routes.js';
import faqRoutes from './faq/faqRoutes.js';
import chatRoutes from './chat/chatRoutes.js';
import dashboardRoutes from './dashboard/dashboardRoutes.js';
import analyticsRoutes from './analytics/analyticsRoutes.js';
import landingRoutes from './landing/landingRoutes.js';
import funnelRoutes from './funnel.js';
import uploadRoutes from './upload/index.js';
import mediaLibraryRoutes from './MediaLibrary/index.js';
import cronRoutes from './cron.js';
import metaDlqRoutes from './admin/meta-dlq.js';
import privacyRoutes from './privacy/privacyRoutes.js';
import acquisitionRoutes from './Acquisition/index.js';
import acquisitionReportsRoutes from './admin/acquisition.js';
import invoicesRoutes from './invoices/index.js';
import invoicesCronRoutes from './invoices/cron.js';
import couponsRoutes from './Coupons/index.js';
import reviewsRoutes from './Reviews/index.js';
import reviewRequestsRoutes, { createReviewRequestsCronRouter } from './ReviewRequests/index.js';
import diagnosticsRoutes from './Diagnostics/index.js';
import { adminRouter as recoveryCampaignRoutes, cronRouter as recoveryCampaignCron } from './RecoveryCampaign/index.js';

// Rate limiter para endpoints públicos (lectura)
const publicLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Demasiadas solicitudes, intentá de nuevo en 15 minutos' }
});

// Aplicar rate limiting a rutas públicas de lectura
router.use('/courses', publicLimiter, coursesRoutes);
router.use('/faq', publicLimiter, faqRoutes);
router.use('/testimonials', publicLimiter, testimonialsRoute);
router.use('/carousel', publicLimiter, carouselRoutes);
router.use('/tariffs', publicLimiter, tariffRoutes);
router.use('/landings', publicLimiter, landingRoutes);

// Módulos de Venta y Campañas
router.use('/inscriptions', inscriptionsRoutes);
router.use('/workshop-inscriptions', workshopInscriptionsRoutes);
router.use('/funnel', funnelRoutes);
router.use('/acquisition', acquisitionRoutes);
router.use('/diagnostics', diagnosticsRoutes);

// Módulo de Upload (genérico para todos los recursos)
router.use('/upload', uploadRoutes);
// Biblioteca de imágenes ya subidas (elegir y borrar a mano)
router.use('/media', mediaLibraryRoutes);

// Módulos de Usuario y Autenticación
router.use('/auth', authRoutes);
router.use('/turnos', turnosRoutes);

// Módulos de Operaciones y Servicios
router.use('/notifications', notificationRoutes);
router.use('/notification', notificationRoutes);
router.use('/payment', paymentRoutes);
router.use('/invoices', invoicesRoutes);
router.use('/coupons', couponsRoutes);
router.use('/reviews', reviewsRoutes);
router.use('/review-requests', reviewRequestsRoutes);
router.use('/email', emailRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/privacy', privacyRoutes);
router.use('/chat', chatRoutes);
router.use('/recovery-campaigns', recoveryCampaignRoutes);

// Admin: Meta CAPI DLQ management
router.use('/admin/meta-dlq', metaDlqRoutes);
router.use('/admin/acquisition', acquisitionReportsRoutes);

// Cron jobs (Vercel Cron invoca estos endpoints; protegidos con CRON_SECRET)
router.use('/cron/invoices', invoicesCronRoutes);
router.use('/cron/recovery-campaigns', recoveryCampaignCron);
router.use('/cron/review-requests', createReviewRequestsCronRouter());
router.use('/cron', cronRoutes);

export default router;
