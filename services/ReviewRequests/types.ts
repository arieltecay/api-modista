/** State of the review request of one inscription; no value means it was never asked. */
export type RequestStatus = 'sending' | 'sent' | 'failed' | 'bounced' | 'opted_out';
export type RequestKind = 'first' | 'reminder';

/** What the email needs; the sender never sees the rest of the inscription. */
export interface ReviewRequestEmail {
  inscriptionId: string;
  to: string;
  nombre: string;
  courseTitle: string;
  token: string;
  kind: RequestKind;
}

/** Sends one review request; injected so tests never reach a mail server. */
export type ReviewRequestSender = (email: ReviewRequestEmail) => Promise<void>;

export interface BatchOptions {
  now: Date;
  /** Most emails this run sends, first requests and reminders together. */
  limit: number;
  send: ReviewRequestSender;
}

export interface BatchResult {
  sent: number;
  reminders: number;
  failed: number;
}

export type ManualSendResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'not_allowed' | 'send_failed' };

/** One event from the mail provider, already mapped to what it means for us. */
export interface EmailEvent {
  inscriptionId: string;
  type: 'delivered' | 'opened' | 'clicked' | 'bounced' | 'opted_out';
  at: Date;
}

/** Filters of the "Envíos de mails" tab. `eligible` = would be sent by the next runs. */
export type RequestListStatus = 'eligible' | RequestStatus | 'reviewed';

export interface RequestListQuery {
  status: RequestListStatus;
  page: number;
  limit: number;
  courseId?: string;
}

export interface RequestRow {
  inscriptionId: string;
  buyerName: string;
  email: string;
  courseId: string;
  courseTitle: string;
  paymentDate: Date | null;
  status: RequestStatus | null;
  sentBy: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  openedAt: Date | null;
  clickedAt: Date | null;
  reminderSentAt: Date | null;
  reviewedAt: Date | null;
}

export interface RequestList {
  items: RequestRow[];
  total: number;
}

/** Funnel of the tab: who can be asked, who was asked and what they did. */
export interface RequestSummary {
  eligible: number;
  sending: number;
  sent: number;
  failed: number;
  bounced: number;
  optedOut: number;
  delivered: number;
  opened: number;
  clicked: number;
  reminded: number;
  reviewed: number;
}
