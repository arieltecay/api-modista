import express, { Router } from 'express';
import {
  getTestimonials,
  getAllTestimonials,
  createTestimonial,
  updateTestimonial,
  deleteTestimonial
} from '../../controllers/testimonials/index.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { homeCache } from '../../middleware/homeCache/index.js';

const router: Router = express.Router();

// Ruta pública para el frontend (GET puro, cacheable en borde)
router.get('/', homeCache, getTestimonials);

// Rutas protegidas para el admin
router.get('/all', authenticateToken, requireAdmin, getAllTestimonials);
router.post('/', authenticateToken, requireAdmin, createTestimonial);
router.put('/:id', authenticateToken, requireAdmin, updateTestimonial);
router.delete('/:id', authenticateToken, requireAdmin, deleteTestimonial);

export default router;
