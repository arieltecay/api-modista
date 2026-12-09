import type { EmailEvent } from './types.js';

/** Brevo echoes this header back in every webhook event of the message. */
export const REVIEW_REQUEST_HEADER = 'X-Mailin-custom';
const PREFIX = 'review:';
const OBJECT_ID = /^[a-f0-9]{24}$/i;

export const reviewRequestHeaderValue = (inscriptionId: string): string => `${PREFIX}${inscriptionId}`;

/**
 * Brevo event → what it means for the request. Apple's proxy opens (`proxy_open`) are left out:
 * Mail Privacy Protection fires them without the person reading anything. Soft bounces are retried by Brevo.
 */
const EVENT_TYPES: Record<string, EmailEvent['type']> = {
  delivered: 'delivered',
  opened: 'opened',
  unique_opened: 'opened',
  click: 'clicked',
  hard_bounce: 'bounced',
  invalid_email: 'bounced',
  blocked: 'bounced',
  spam: 'opted_out',
  unsubscribed: 'opted_out',
};

const eventTime = (event: Record<string, unknown>): Date => {
  if (typeof event.ts_epoch === 'number') return new Date(event.ts_epoch);
  if (typeof event.ts_event === 'number') return new Date(event.ts_event * 1000);
  return new Date();
};

const parseOne = (raw: unknown): EmailEvent | null => {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as Record<string, unknown>;
  const type = typeof event.event === 'string' ? EVENT_TYPES[event.event] : undefined;
  const custom = event[REVIEW_REQUEST_HEADER];
  if (!type || typeof custom !== 'string' || !custom.startsWith(PREFIX)) return null;

  const inscriptionId = custom.slice(PREFIX.length);
  return OBJECT_ID.test(inscriptionId) ? { inscriptionId, type, at: eventTime(event) } : null;
};

/** Brevo posts one event per call, or an array when batching is on; anything else is ignored. */
export const parseBrevoEvents = (payload: unknown): EmailEvent[] =>
  (Array.isArray(payload) ? payload : [payload]).map(parseOne).filter((event): event is EmailEvent => event !== null);
