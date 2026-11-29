import express, { Router } from 'express';
import { register, login } from '../../controllers/auth/authController.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';

const router: Router = express.Router();

// Solo una admin logueada crea cuentas: el controller toma `role` del body, así que público dejaba crear admins.
router.post('/register', authenticateToken, requireAdmin, register);

// Ruta para login
router.post('/login', login);

export default router;