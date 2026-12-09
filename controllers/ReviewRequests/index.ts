import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { parseBrevoEvents } from '../../services/ReviewRequests/brevo.js';
import { CRON_BATCH_LIMIT } from '../../services/ReviewRequests/config.js';
import {
  applyEmailEvents,
  getRequestSummary,
  listRequests,
  runReviewRequestBatch,
  sendReviewRequestNow,
} from '../../services/ReviewRequests/index.js';
import { logger } from '../../services/logger.js';
import { listQuery, summaryQuery } from './schemas.js';
import type { ReviewRequestDeps } from './types.js';

const MANUAL_FAILURE = {
  not_found: { status: 404, message: 'Inscripción no encontrada' },
  not_allowed: { status: 409, message: 'No se puede enviar: sin pago, se dio de baja, rebotó, ya dejó su reseña o hay un envío en curso' },
  send_failed: { status: 502, message: 'El proveedor de mail rechazó el envío' },
} as const;

const NOT_CONFIGURED = { success: false, message: 'El mail de campañas (Brevo) no está configurado' };

/** Constant-time comparison of digests: equal length always, whatever bytes come in. */
const digest = (value: string) => crypto.createHash('sha256').update(value).digest();
const sameSecret = (given: unknown, expected: string): boolean =>
  typeof given === 'string' && crypto.timingSafeEqual(digest(given), digest(expected));

export const createReviewRequestsController = ({ send, isConfigured, isAutoSendEnabled }: ReviewRequestDeps) => ({
  /** Admin: the funnel of the "Envíos de mails" tab and whether sending is possible at all. */
  summary: async (req: Request, res: Response): Promise<void> => {
    const parsed = summaryQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: 'Datos inválidos: courseId' });
      return;
    }
    res.status(200).json({ configured: isConfigured(), ...(await getRequestSummary({ now: new Date(), courseId: parsed.data.courseId })) });
  },

  /** Admin: people in one state (`eligible`, `sent`, `reviewed`…). */
  list: async (req: Request, res: Response): Promise<void> => {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: `Datos inválidos: ${parsed.error.issues[0].path.join('.')}` });
      return;
    }
    res.status(200).json({ ...(await listRequests(parsed.data, new Date())), page: parsed.data.page, limit: parsed.data.limit });
  },

  /** Admin: send (or resend) the request to one inscription now. */
  sendNow: async (req: Request, res: Response): Promise<void> => {
    if (!isConfigured()) {
      res.status(503).json(NOT_CONFIGURED);
      return;
    }
    const result = await sendReviewRequestNow(String(req.params.inscriptionId), req.user?.email ?? 'admin', { now: new Date(), send });
    if (result.ok) {
      res.status(200).json({ success: true });
      return;
    }
    const failure = MANUAL_FAILURE[result.reason];
    res.status(failure.status).json({ success: false, message: failure.message });
  },

  /** Brevo webhook (`?secret=`): delivered, opened, clicked, bounced, complaints. Always 200 once authenticated. */
  emailEvents: async (req: Request, res: Response): Promise<void> => {
    const secret = process.env.EMAIL_WEBHOOK_SECRET;
    if (!secret) {
      res.status(503).json({ success: false, message: 'EMAIL_WEBHOOK_SECRET no configurado' });
      return;
    }
    if (!sameSecret(req.query.secret, secret)) {
      res.status(401).json({ success: false, message: 'No autorizado' });
      return;
    }
    const applied = await applyEmailEvents(parseBrevoEvents(req.body));
    res.status(200).json({ success: true, applied });
  },

  /** Vercel Cron (`Authorization: Bearer CRON_SECRET`): one daily batch. */
  cron: async (req: Request, res: Response): Promise<void> => {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      res.status(503).json({ success: false, message: 'CRON_SECRET no configurado' });
      return;
    }
    if (!sameSecret(req.headers.authorization, `Bearer ${secret}`)) {
      res.status(401).json({ success: false, message: 'No autorizado' });
      return;
    }
    if (!isConfigured()) {
      logger.warn('review_request.batch skipped: campaign email not configured');
      res.status(200).json({ success: true, skipped: 'not_configured' });
      return;
    }
    if (!isAutoSendEnabled()) {
      res.status(200).json({ success: true, skipped: 'disabled' });
      return;
    }
    const result = await runReviewRequestBatch({ now: new Date(), limit: CRON_BATCH_LIMIT, send });
    res.status(200).json({ success: true, ...result });
  },
});
