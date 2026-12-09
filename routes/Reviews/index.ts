import { Router } from 'express';
import { reviewsController } from '../../controllers/Reviews/index.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { publicCache } from '../../middleware/publicCache.js';
import { reviewListLimiter, reviewTokenLimiter } from '../../middleware/rateLimiters.js';

export const createReviewsRouter = (): Router => {
  const router = Router();

  // Público: reseñas aprobadas de un curso (GET puro, cacheable en el borde).
  router.get('/', reviewListLimiter, publicCache(), reviewsController.listCourseReviews);
  // Público con token: el link del mail. Sin token válido no hay formulario.
  router.get('/token/:token', reviewTokenLimiter, reviewsController.getInvitation);
  router.post('/token/:token', reviewTokenLimiter, reviewsController.submit);
  router.post('/token/:token/unsubscribe', reviewTokenLimiter, reviewsController.unsubscribe);

  router.use('/admin', authenticateToken, requireAdmin);
  router.get('/admin', reviewsController.listForAdmin);
  router.patch('/admin/:id', reviewsController.moderate);

  return router;
};

export default createReviewsRouter();
