export interface MetaAnalyticsRange {
  from: Date;
  to: Date;
  /** Injected in tests; Meta rejects an `end` in the future. */
  now?: Date;
  /** Time allowed for template pages before the report is returned cut; injected in tests. */
  templatesBudgetMs?: number;
}

/** Why a report is missing: no credentials, outside what Meta keeps, or Meta refused (its `code`, never its text). */
export type UnavailableReport =
  | { available: false; reason: 'not_configured' | 'out_of_window' }
  | { available: false; reason: 'meta_error'; metaCode?: number };

export interface PricingBucket {
  volume: number;
  cost: number;
}

/** Meta keeps pricing data for 1 year: `since` is where the report really starts. */
export type PricingReport =
  | (PricingBucket & {
    available: true;
    since: Date;
    currency: string;
    byCategory: Array<PricingBucket & { category: string }>;
    byType: Array<PricingBucket & { type: string }>;
  })
  | UnavailableReport;

export interface TemplateReportItem {
  templateId: string;
  name: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  cost: number;
}

/** Meta keeps template data for 90 days: `since` is where the report really starts. `truncated`: not every template was read. */
export type TemplateReport =
  | { available: true; since: Date; truncated: boolean; items: TemplateReportItem[] }
  | UnavailableReport;

export interface MetaWhatsAppAnalytics {
  pricing: PricingReport;
  templates: TemplateReport;
}

export interface Credentials {
  token: string;
  waba: string;
}

/** One `pricing_analytics` data point as Meta sends it. */
export interface PricingPoint {
  pricing_category?: string;
  pricing_type?: string;
  volume?: number;
  cost?: number;
}

/** One `template_analytics` data point as Meta sends it. */
export interface TemplatePoint {
  template_id: string;
  sent?: number;
  delivered?: number;
  read?: number;
  clicked?: Array<{ count?: number }>;
  cost?: Array<{ type?: string; value?: number }>;
}

export interface GraphList<T> {
  data?: T[];
  paging?: { next?: string; cursors?: { after?: string } };
}

export interface TemplateRef {
  id: string;
  name: string;
}
