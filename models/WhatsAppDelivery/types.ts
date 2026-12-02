/** How a message left: our text sender, our template sender, or a status for a message sent elsewhere. */
export type DeliveryKind = 'text' | 'template' | 'unknown';

/** What Meta says it charges for the message (per-message pricing). */
export interface DeliveryPricing {
  /** Lowercase as Meta sends it: `utility`, `service`, `marketing`, `authentication`... */
  category?: string;
  /** `regular` is charged; `free_customer_service` and `free_entry_point` are not. */
  type?: string;
  pricingModel?: string;
  billable?: boolean;
}

/** One message the business sent, followed by Meta's status webhooks. */
export interface WhatsAppDeliveryDocument {
  /** Meta message id (`wamid…`): the key status webhooks use. */
  wamid: string;
  kind: DeliveryKind;
  /** Earliest moment we know it was sent: our send, or the first status if it was sent elsewhere. */
  sentAt: Date;
  templateName?: string;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  /** Code and title only: Meta's details may quote the message. */
  error?: { code?: number; title?: string };
  pricing?: DeliveryPricing;
}
