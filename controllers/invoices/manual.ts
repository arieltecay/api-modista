import type { Request, Response } from 'express';
import { z } from 'zod';
import { issueManualInvoice } from '../../services/invoicing/manual.js';

const bodySchema = z.object({ total: z.number().finite().positive() }).strict();

/** Admin backfill for a confirmed transfer that has no invoice yet. */
export const issueManualInvoiceController = async (req: Request, res: Response): Promise<void> => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: 'Importe inválido' });
    return;
  }
  const outcome = await issueManualInvoice(String(req.params.id), parsed.data.total);
  if (outcome.kind === 'not_found') res.status(404).json({ message: 'Inscripción no encontrada' });
  else if (outcome.kind === 'not_allowed') res.status(409).json({ message: 'Solo se factura una inscripción manual pagada' });
  else if (outcome.kind === 'existing') res.status(409).json({ message: 'La factura ya existe; usá Reintentar o Reenviar en Facturas', invoiceId: outcome.invoiceId });
  else if (outcome.kind === 'invalid_total') res.status(400).json({ message: 'Importe recibido inválido' });
  else if (outcome.kind === 'disabled') res.status(503).json({ message: `Facturación deshabilitada: ${outcome.reason}` });
  else if (outcome.kind === 'unavailable') res.status(503).json({ message: 'ARCA no está disponible; intentá nuevamente' });
  else res.status(200).json(outcome);
};
