import type { AnyBulkWriteOperation } from 'mongoose';
import WhatsAppDelivery from '../../models/WhatsAppDelivery/index.js';
import type { WhatsAppDeliveryDocument } from '../../models/WhatsAppDelivery/types.js';
import { logger } from '../logger.js';
import type { DeliveryRange, DeliveryStats, OutboundRecord, StatusEvent } from './types.js';

type Moment = 'deliveredAt' | 'readAt' | 'failedAt';

/** Webhook status → the moments it proves. A read implies delivery; `played` is a read voice note. */
const PROVES = new Map<string, Moment[]>([
  ['sent', []],
  ['delivered', ['deliveredAt']],
  ['read', ['deliveredAt', 'readAt']],
  ['played', ['deliveredAt', 'readAt']],
  ['failed', ['failedAt']],
]);
/** Before WhatsApp Cloud API existed: a timestamp like `0` would drag `sentAt` out of every range. */
const EARLIEST = Date.UTC(2020, 0, 1);
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;
const TRACKED_KINDS = ['text', 'template'];

/** Unix seconds as Meta sends them, or null when absent, malformed or out of any plausible range. */
const toDate = (unixSeconds: unknown, now: Date): Date | null => {
  if (typeof unixSeconds !== 'string' || !/^\d{1,12}$/.test(unixSeconds)) return null;
  const ms = Number(unixSeconds) * 1000;
  return ms >= EARLIEST && ms <= now.getTime() + FUTURE_TOLERANCE_MS ? new Date(ms) : null;
};

const toPricing = (pricing: StatusEvent['pricing']) => {
  if (!pricing || typeof pricing !== 'object') return undefined;
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  const type = text(pricing.type);
  return {
    category: text(pricing.category),
    type,
    pricingModel: text(pricing.pricing_model),
    // Meta is deprecating `billable`: `type` says it when present.
    billable: type ? type === 'regular' : pricing.billable === true,
  };
};

const toError = (errors: StatusEvent['errors']) => {
  const first = Array.isArray(errors) ? errors[0] : undefined;
  if (!first || typeof first !== 'object') return undefined;
  return {
    ...(Number.isInteger(first.code) ? { code: first.code } : {}),
    ...(typeof first.title === 'string' ? { title: first.title } : {}),
  };
};

/** Saves a send our code made. `$set` of kind/template wins over a status that arrived first. */
export const recordOutbound = async ({ wamid, kind, sentAt, templateName }: OutboundRecord): Promise<void> => {
  await WhatsAppDelivery.updateOne(
    { wamid },
    { $set: { kind, ...(templateName ? { templateName } : {}) }, $min: { sentAt } },
    { upsert: true },
  );
};

/** Longest a send waits for its tracking write: senders like campaigns race the whole send against a deadline. */
const TRACK_WAIT_MS = 3000;

/** `recordOutbound` for senders: a failed or slow write is logged and never fails or holds the send. */
export const trackOutbound = async (record: OutboundRecord, waitMs = TRACK_WAIT_MS): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const gaveUp = new Promise<'timeout'>(resolve => { timer = setTimeout(() => resolve('timeout'), waitMs); });
  try {
    const result = await Promise.race([recordOutbound(record), gaveUp]);
    if (result === 'timeout') logger.warn('[WhatsApp] El guardado del envío tardó demasiado; el envío sigue', { wamid: record.wamid, waitMs });
  } catch (error) {
    logger.error('[WhatsApp] No se pudo guardar el envío para seguir su estado', { wamid: record.wamid, message: error instanceof Error ? error.message : String(error) });
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Applies Meta status webhooks in any order and any number of times: each moment keeps its earliest value
 * (`$min`), so a late or repeated webhook changes nothing. Unknown ids start a record (sent elsewhere).
 * Malformed items are skipped one by one; the rest of the webhook is still applied.
 */
export const applyStatuses = async (statuses: StatusEvent[], now = new Date()): Promise<void> => {
  const operations: AnyBulkWriteOperation<WhatsAppDeliveryDocument>[] = [];
  for (const status of statuses) {
    const at = toDate(status?.timestamp, now);
    const proves = PROVES.get(status?.status);
    if (typeof status?.id !== 'string' || !status.id || !at || !proves) continue;

    const pricing = toPricing(status.pricing);
    const error = toError(status.errors);
    const $set = { ...(pricing ? { pricing } : {}), ...(error ? { error } : {}) };
    operations.push({
      updateOne: {
        filter: { wamid: status.id },
        update: {
          $min: Object.fromEntries([['sentAt', at], ...proves.map(moment => [moment, at])]),
          $setOnInsert: { kind: 'unknown' },
          ...(Object.keys($set).length > 0 ? { $set } : {}),
        },
        upsert: true,
      },
    });
  }
  if (operations.length === 0) return;
  const result = await WhatsAppDelivery.bulkWrite(operations, { ordered: false });
  const skipped = (result as { mongoose?: { validationErrors?: unknown[] } }).mongoose?.validationErrors?.length ?? 0;
  if (skipped > 0) logger.warn('[WhatsApp] Estados descartados por datos inválidos', { skipped });
};

const has = (field: string) => ({ $cond: [{ $ifNull: [`$${field}`, false] }, 1, 0] });
const notFailed = { $cond: [{ $ifNull: ['$failedAt', false] }, 0, 1] };

/** Messages our code sent in `[from, to]`, how far each got, what Meta charges and how each template did. */
export const getDeliveryStats = async ({ from, to }: DeliveryRange): Promise<DeliveryStats> => {
  const tracked = { kind: { $in: TRACKED_KINDS } };
  const [[result], first] = await Promise.all([
    WhatsAppDelivery.aggregate([
      { $match: { sentAt: { $gte: from, $lte: to } } },
      {
        $facet: {
          totals: [
            { $match: tracked },
            {
              $group: {
                _id: null,
                sent: { $sum: notFailed },
                delivered: { $sum: has('deliveredAt') },
                read: { $sum: has('readAt') },
                failed: { $sum: has('failedAt') },
                billable: { $sum: { $cond: [{ $eq: ['$pricing.billable', true] }, 1, 0] } },
              },
            },
          ],
          untracked: [{ $match: { kind: 'unknown' } }, { $count: 'count' }],
          byCategory: [
            { $match: { ...tracked, 'pricing.category': { $type: 'string' } } },
            { $group: { _id: '$pricing.category', count: { $sum: 1 } } },
            { $sort: { _id: 1 } },
            { $project: { _id: 0, category: '$_id', count: 1 } },
          ],
          byTemplate: [
            { $match: { kind: 'template', templateName: { $type: 'string' } } },
            {
              $group: {
                _id: '$templateName',
                sent: { $sum: notFailed },
                delivered: { $sum: has('deliveredAt') },
                read: { $sum: has('readAt') },
                failed: { $sum: has('failedAt') },
              },
            },
            { $sort: { sent: -1, _id: 1 } },
            { $project: { _id: 0, templateName: '$_id', sent: 1, delivered: 1, read: 1, failed: 1 } },
          ],
        },
      },
    ]),
    WhatsAppDelivery.findOne(tracked, { sentAt: 1 }).sort({ sentAt: 1 }).lean(),
  ]);
  const totals = result?.totals[0] ?? { sent: 0, delivered: 0, read: 0, failed: 0, billable: 0 };
  return {
    sent: totals.sent,
    delivered: totals.delivered,
    read: totals.read,
    failed: totals.failed,
    billable: totals.billable,
    untracked: result?.untracked[0]?.count ?? 0,
    trackedSince: first?.sentAt ?? null,
    byCategory: result?.byCategory ?? [],
    byTemplate: result?.byTemplate ?? [],
  };
};
