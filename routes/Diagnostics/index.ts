import express, { Router } from 'express';
import { postEnrollmentDiagnostic } from '../../controllers/Diagnostics/index.js';
import { diagnosticsGlobalLimiter, diagnosticsLimiter } from '../../middleware/rateLimiters.js';

const router: Router = express.Router();

// Público: lo llama el relay de modista-app.com (Cloudflare) o, en desarrollo, el navegador.
router.post('/enrollment', diagnosticsLimiter, diagnosticsGlobalLimiter, express.text({ type: 'text/plain', limit: '4kb' }), postEnrollmentDiagnostic);

export default router;
