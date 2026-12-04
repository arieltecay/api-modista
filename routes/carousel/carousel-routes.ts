import express from 'express';
import CarouselController from '../../controllers/carousel/carousel-controller.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { publicCache } from '../../middleware/publicCache.js';

const router = express.Router();

// Public routes
// SWR corto: una slide vencida o quitada deja la home en ~2,5 min (memoria 60 s + CDN 60 s + 30 s).
router.get('/active', publicCache(60, 30), CarouselController.getActiveSlides);

// Protected admin routes
router.get('/', authenticateToken, requireAdmin, CarouselController.getAllSlides);
router.post('/', authenticateToken, requireAdmin, CarouselController.createSlide);
router.patch('/:id', authenticateToken, requireAdmin, CarouselController.updateSlide);
router.delete('/:id', authenticateToken, requireAdmin, CarouselController.deleteSlide);
router.post('/reorder', authenticateToken, requireAdmin, CarouselController.reorderSlides);

export default router;
