import { Router } from 'express';
import { createMediaLibraryController } from '../../controllers/MediaLibrary/index.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';
import { createMediaLibraryService } from '../../services/MediaLibrary/index.js';
import type { MediaLibraryService } from '../../services/MediaLibrary/types.js';

/** `/api/media`: biblioteca de imágenes de Cloudinary para el admin. */
export const createMediaLibraryRouter = (service: MediaLibraryService = createMediaLibraryService()): Router => {
  const router = Router();
  const controller = createMediaLibraryController(service);

  router.use(authenticateToken, requireAdmin);
  router.get('/', controller.listImages);
  router.delete('/', controller.deleteImage);

  return router;
};

export default createMediaLibraryRouter();
