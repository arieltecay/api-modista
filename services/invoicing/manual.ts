import mongoose from 'mongoose';
import Inscription from '../../models/Inscription.js';
import Invoice from '../../models/Invoice/index.js';
import { logger } from '../logger.js';
import { resolveIssueDeps } from './index.js';
import { issueInvoiceForInscription } from './issueInvoice.js';
import { sendInvoiceEmail } from './notify.js';

export type ManualInvoiceOutcome =
  | { kind: 'done' | 'existing'; invoiceId: string; status: 'pending' | 'authorized' | 'failed'; emailed: boolean }
  | { kind: 'not_found' | 'not_allowed' | 'invalid_total' }
  | { kind: 'disabled'; reason: string }
  | { kind: 'unavailable' };

/** The amount collected is recorded in the payment history when available; older manual payments need a confirmed total. */
export const manualInvoiceTotal = (payments: ReadonlyArray<{ amount: number }>, coursePrice: number, confirmedTotal?: number, recordedTotal?: number): number => {
  if (confirmedTotal !== undefined) return confirmedTotal;
  const paymentCents = payments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0);
  if (recordedTotal !== undefined && recordedTotal > 0) return Math.max(recordedTotal, paymentCents / 100);
  return paymentCents > 0 ? paymentCents / 100 : coursePrice;
};

export const invoiceStatusesByInscription = async (ids: string[]): Promise<Map<string, string>> => {
  const invoices = await Invoice.find({ inscriptionId: { $in: ids } }).select('inscriptionId status').lean();
  return new Map(invoices.map((invoice) => [String(invoice.inscriptionId), invoice.status]));
};

export const hasFiscalPaymentLock = async (id: string, status: string, source?: string): Promise<boolean> =>
  (status === 'paid' && source === 'manual') || (await invoiceStatusesByInscription([id])).has(id);

/** Called after the manual payment is saved, or by an admin for an older paid inscription. */
export const issueManualInvoice = async (inscriptionId: string, confirmedTotal?: number): Promise<ManualInvoiceOutcome> => {
  if (!mongoose.isValidObjectId(inscriptionId)) return { kind: 'not_found' };
  try {
    const inscription = await Inscription.findById(inscriptionId).lean();
    if (!inscription) return { kind: 'not_found' };
    if (inscription.paymentStatus !== 'paid' || inscription.paymentSource !== 'manual') return { kind: 'not_allowed' };

    const existing = await Invoice.findOne({ inscriptionId }).select('status').lean();
    if (existing) return { kind: 'existing', invoiceId: String(existing._id), status: existing.status, emailed: false };

    const total = manualInvoiceTotal(inscription.paymentHistory ?? [], inscription.coursePrice, confirmedTotal, inscription.depositAmount);
    if (!Number.isFinite(total) || total <= 0 || Math.abs(total * 100 - Math.round(total * 100)) > 0.000001) return { kind: 'invalid_total' };
    const resolved = resolveIssueDeps();
    if ('reason' in resolved) return { kind: 'disabled', reason: resolved.reason };

    const result = await issueInvoiceForInscription({
      inscriptionId,
      total,
      description: inscription.courseTitle,
      receiverName: `${inscription.nombre} ${inscription.apellido}`,
      receiverEmail: inscription.email,
    }, resolved.deps);
    const emailed = result.status === 'authorized' && result.issued ? await sendInvoiceEmail(result.invoiceId) : false;
    return { kind: 'done', invoiceId: result.invoiceId, status: result.status, emailed };
  } catch (error) {
    logger.error('[Invoicing] No se pudo iniciar la factura manual', {
      inscriptionId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { kind: 'unavailable' };
  }
};
