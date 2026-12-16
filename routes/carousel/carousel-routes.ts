import express from 'express';
import CarouselController from '../../controllers/carousel/carousel-controller.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { homeCache } from '../../middleware/homeCache/index.js';

const router = express.Router();

// Public routes
// Una slide vencida o quitada puede seguir en la home ~36 min (memoria 60 s + CDN 30 min + 5 min).
router.get('/active', homeCache, CarouselController.getActiveSlides);

// Protected admin routes
router.get('/', authenticateToken, requireAdmin, CarouselController.getAllSlides);
router.post('/', authenticateToken, requireAdmin, CarouselController.createSlide);
router.patch('/:id', authenticateToken, requireAdmin, CarouselController.updateSlide);
router.delete('/:id', authenticateToken, requireAdmin, CarouselController.deleteSlide);
router.post('/reorder', authenticateToken, requireAdmin, CarouselController.reorderSlides);

export default router;
