import { Router } from 'express';
import upload from '../../middleware/uploadMiddleware.js';
import { uploadImage } from '../../controllers/upload/uploadController.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';

const router = Router();

/**
 * @route POST /api/upload
 * @desc Sube una imagen a Cloudinary.
 * @access Private/Admin
 * @params image - El archivo de imagen.
 * @params removeBackground - 'true' o 'false' para eliminación de fondo con IA.
 */
router.post('/', authenticateToken, requireAdmin, upload.single('image'), uploadImage);

// Borrar imágenes: DELETE /api/media (revisa antes que nadie la use).

export default router;
