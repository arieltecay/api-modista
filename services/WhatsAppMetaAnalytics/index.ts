import axios from 'axios';
import { logger } from '../logger.js';
import type {
  Credentials, GraphList, MetaAnalyticsRange, MetaWhatsAppAnalytics, PricingBucket, PricingPoint, PricingReport,
  TemplatePoint, TemplateRef, TemplateReport, TemplateReportItem, UnavailableReport,
} from './types.js';

const GRAPH_URL = 'https://graph.facebook.com/v21.0';
const TIMEOUT_MS = 8000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Meta keeps 1 year of pricing and 90 days of template data, counted back from today; one day of margin each. */
const PRICING_LOOKBACK_MS = 364 * DAY_MS;
const TEMPLATE_LOOKBACK_MS = 89 * DAY_MS;
const TEMPLATE_IDS_PER_CALL = 10;
const TEMPLATE_PAGES_MAX = 5;
/** Meta sends 25 template points per page: 10 templates x 90 days fit in 36 pages. */
const TEMPLATE_ANALYTICS_PAGES_MAX = 40;
/** Template pages run one after another: past this the report is returned cut, not lost to a gateway timeout. */
const TEMPLATES_BUDGET_MS = 20_000;
const OUT_OF_WINDOW: UnavailableReport = { available: false, reason: 'out_of_window' };

const seconds = (date: Date) => String(Math.floor(date.getTime() / 1000));
/** Meta costs are floats: rounding to 1/10000 avoids sums like 0.15000000000000002. */
const round = (value: number) => Math.round(value * 10000) / 10000;
const sum = <T>(items: T[], value: (item: T) => number | undefined) => items.reduce((total, item) => total + (value(item) ?? 0), 0);

const metaError = (error: unknown): UnavailableReport => {
  const code = (error as { response?: { data?: { error?: { code?: unknown } } } }).response?.data?.error?.code;
  const metaCode = typeof code === 'number' ? code : undefined;
  logger.warn('[WhatsApp Analytics] Meta rechazó el pedido', { metaCode, message: (error as Error).message });
  return metaCode === undefined ? { available: false, reason: 'meta_error' } : { available: false, reason: 'meta_error', metaCode };
};

const graphGet = async <T>(path: string, token: string, params: Record<string, string>): Promise<T> => {
  const response = await axios.get<T>(`${GRAPH_URL}/${path}`, { params, headers: { Authorization: `Bearer ${token}` }, timeout: TIMEOUT_MS });
  return response.data;
};

/** Adds the points up by one dimension, sorted by its name. */
const groupBy = (points: PricingPoint[], key: (point: PricingPoint) => string | undefined) => {
  const buckets = new Map<string, PricingBucket>();
  for (const point of points) {
    const name = key(point) ?? 'UNKNOWN';
    const bucket = buckets.get(name) ?? { volume: 0, cost: 0 };
    buckets.set(name, { volume: bucket.volume + (point.volume ?? 0), cost: bucket.cost + (point.cost ?? 0) });
  }
  return [...buckets].sort(([a], [b]) => a.localeCompare(b)).map(([name, bucket]) => ({ name, volume: bucket.volume, cost: round(bucket.cost) }));
};

/** Cost and volume by pricing category and type, in the account currency. */
const getPricing = async ({ token, waba }: Credentials, since: Date, end: Date): Promise<PricingReport> => {
  try {
    const fields = `currency,pricing_analytics.start(${seconds(since)}).end(${seconds(end)}).granularity(DAILY).dimensions(PRICING_CATEGORY,PRICING_TYPE)`;
    const data = await graphGet<{ currency?: string; pricing_analytics?: { data?: Array<{ data_points?: PricingPoint[] }> } }>(waba, token, { fields });
    const points = (data.pricing_analytics?.data ?? []).flatMap(item => item.data_points ?? []);
    return {
      available: true,
      since,
      currency: data.currency ?? '',
      volume: sum(points, point => point.volume),
      cost: round(sum(points, point => point.cost)),
      byCategory: groupBy(points, point => point.pricing_category).map(({ name, ...bucket }) => ({ category: name, ...bucket })),
      byType: groupBy(points, point => point.pricing_type).map(({ name, ...bucket }) => ({ type: name, ...bucket })),
    };
  } catch (error) {
    return metaError(error);
  }
};

interface PageLimits {
  maxPages: number;
  /** Epoch ms after which no more pages are asked. */
  deadline?: number;
}

/**
 * Follows Graph cursors; `truncated` when Meta still had more (page limit, time budget, a next page without
 * cursor, or a failure after the first page). A failure on the first page is thrown.
 */
const graphPages = async <T>(path: string, token: string, params: Record<string, string>, { maxPages, deadline }: PageLimits) => {
  const items: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    if (deadline !== undefined && Date.now() >= deadline) return { items, truncated: true };
    let data: GraphList<T>;
    try {
      data = await graphGet<GraphList<T>>(path, token, { ...params, ...(after ? { after } : {}) });
    } catch (error) {
      if (page === 0) throw error;
      metaError(error);
      return { items, truncated: true };
    }
    items.push(...(data.data ?? []));
    if (!data.paging?.next) return { items, truncated: false };
    after = data.paging.cursors?.after;
    if (!after) return { items, truncated: true };
  }
  return { items, truncated: true };
};

/** Every template of the account, without repeated ids; `truncated` when the page limit cut the list. */
const listTemplates = async ({ token, waba }: Credentials): Promise<{ templates: TemplateRef[]; truncated: boolean }> => {
  const { items, truncated } = await graphPages<TemplateRef>(`${waba}/message_templates`, token, { fields: 'id,name', limit: '100' }, { maxPages: TEMPLATE_PAGES_MAX });
  return { templates: [...new Map(items.map(template => [template.id, template])).values()], truncated };
};

const addPoint = (item: TemplateReportItem, point: TemplatePoint) => {
  item.sent += point.sent ?? 0;
  item.delivered += point.delivered ?? 0;
  item.read += point.read ?? 0;
  item.clicked += sum(point.clicked ?? [], click => click.count);
  item.cost = round(item.cost + sum((point.cost ?? []).filter(cost => cost.type === 'amount_spent'), cost => cost.value));
};

/** Sent, delivered, read, clicked and spent per template; needs template insights enabled on the account. */
const getTemplates = async (credentials: Credentials, since: Date, end: Date, budgetMs: number): Promise<TemplateReport> => {
  try {
    const deadline = Date.now() + budgetMs;
    const listed = await listTemplates(credentials);
    let truncated = listed.truncated;
    const items = new Map(listed.templates.map(({ id, name }) => [id, { templateId: id, name, sent: 0, delivered: 0, read: 0, clicked: 0, cost: 0 }]));
    for (let index = 0; index < listed.templates.length; index += TEMPLATE_IDS_PER_CALL) {
      const ids = listed.templates.slice(index, index + TEMPLATE_IDS_PER_CALL).map(template => template.id);
      const pages = await graphPages<{ data_points?: TemplatePoint[] }>(`${credentials.waba}/template_analytics`, credentials.token, {
        start: seconds(since),
        end: seconds(end),
        granularity: 'DAILY',
        metric_types: 'SENT,DELIVERED,READ,CLICKED,COST',
        template_ids: `[${ids.join(',')}]`,
      }, { maxPages: TEMPLATE_ANALYTICS_PAGES_MAX, deadline });
      truncated ||= pages.truncated;
      for (const point of pages.items.flatMap(item => item.data_points ?? [])) {
        const item = items.get(point.template_id);
        if (item) addPoint(item, point);
      }
    }
    const active = [...items.values()].filter(item => item.sent > 0 || item.clicked > 0 || item.cost > 0);
    return { available: true, since, truncated, items: active };
  } catch (error) {
    return metaError(error);
  }
};

/** What Meta reports for the range: cost by category (up to 1 year back) and per-template results (90 days). */
export const getMetaWhatsAppAnalytics = async ({ from, to, now = new Date(), templatesBudgetMs = TEMPLATES_BUDGET_MS }: MetaAnalyticsRange): Promise<MetaWhatsAppAnalytics> => {
  const token = process.env.META_ACCESS_TOKEN;
  const waba = process.env.META_WABA_ID;
  if (!token || !waba) {
    return { pricing: { available: false, reason: 'not_configured' }, templates: { available: false, reason: 'not_configured' } };
  }
  const end = new Date(Math.min(to.getTime(), now.getTime()));
  const windowStart = (lookbackMs: number) => new Date(Math.max(from.getTime(), now.getTime() - lookbackMs));
  const pricingSince = windowStart(PRICING_LOOKBACK_MS);
  const templatesSince = windowStart(TEMPLATE_LOOKBACK_MS);
  const credentials = { token, waba };
  const [pricing, templates] = await Promise.all([
    pricingSince < end ? getPricing(credentials, pricingSince, end) : OUT_OF_WINDOW,
    templatesSince < end ? getTemplates(credentials, templatesSince, end, templatesBudgetMs) : OUT_OF_WINDOW,
  ]);
  return { pricing, templates };
};
