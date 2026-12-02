import type { ErrorRequestHandler, Request, Response } from 'express';
import { z } from 'zod';
import { logger } from '../../services/logger.js';
import { getDeliveryStats } from '../../services/WhatsAppDelivery/index.js';
import { getMetaWhatsAppAnalytics } from '../../services/WhatsAppMetaAnalytics/index.js';
import type { StatsRange } from './types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const day = z.union([z.iso.date(), z.iso.datetime()]);
const rangeQuery = z.object({ startDate: day, endDate: day });

/** The admin sends `startDate` as a day and `endDate` as the last instant of a day; both forms are accepted. */
const parseRange = (query: unknown): StatsRange | null => {
  const parsed = rangeQuery.safeParse(query);
  if (!parsed.success) return null;
  const { startDate, endDate } = parsed.data;
  const from = new Date(startDate.length === 10 ? `${startDate}T00:00:00.000Z` : startDate);
  const to = endDate.length === 10 ? new Date(new Date(`${endDate}T00:00:00.000Z`).getTime() + DAY_MS - 1) : new Date(endDate);
  return from.getTime() <= to.getTime() ? { from, to } : null;
};

const INVALID_RANGE = { error: 'Rango inválido: startDate y endDate (YYYY-MM-DD), con startDate antes de endDate' };

export const whatsAppStatsController = {
  /** Our own count of messages sent in the range and how far each got (from Meta's status webhooks). */
  getDeliveries: async (req: Request, res: Response): Promise<void> => {
    const range = parseRange(req.query);
    if (!range) {
      res.status(400).json(INVALID_RANGE);
      return;
    }
    res.status(200).json(await getDeliveryStats(range));
  },

  /** What Meta charges by category and how each template did; each part says when it is unavailable. */
  getMetaAnalytics: async (req: Request, res: Response): Promise<void> => {
    const range = parseRange(req.query);
    if (!range) {
      res.status(400).json(INVALID_RANGE);
      return;
    }
    res.status(200).json(await getMetaWhatsAppAnalytics(range));
  },
};

/** Fixed message only: driver errors name collections and indexes. */
export const handleWhatsAppStatsError: ErrorRequestHandler = (error, _req, res, _next) => {
  logger.error('[WhatsApp Stats] Falló la lectura de estadísticas', { message: error instanceof Error ? error.message : String(error) });
  res.status(500).json({ message: 'No se pudieron leer las estadísticas de WhatsApp' });
};
