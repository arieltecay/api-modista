/** A send our code just made, with the id Meta returned. */
export interface OutboundRecord {
  wamid: string;
  kind: 'text' | 'template';
  sentAt: Date;
  templateName?: string;
}

/** One item of `value.statuses` in Meta's webhook, as received (untrusted shape). */
export interface StatusEvent {
  id: string;
  status: string;
  /** Unix seconds as a string. */
  timestamp: string;
  recipient_id?: string;
  pricing?: { billable?: boolean; pricing_model?: string; type?: string; category?: string };
  errors?: Array<{ code?: number; title?: string }>;
}

export interface DeliveryRange {
  from: Date;
  to: Date;
}

export interface TemplateDeliveryStats {
  templateName: string;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

/** Messages our code sent inside the range and how far each got. `sent` leaves the failed ones out. */
export interface DeliveryStats {
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  billable: number;
  /** Statuses of messages sent elsewhere (WhatsApp app, Meta inbox) or before tracking started. */
  untracked: number;
  /** First message we tracked; earlier ranges have no data. Null until the first send. */
  trackedSince: Date | null;
  byCategory: Array<{ category: string; count: number }>;
  byTemplate: TemplateDeliveryStats[];
}
