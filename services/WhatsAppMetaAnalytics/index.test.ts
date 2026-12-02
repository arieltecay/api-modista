import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import axios from 'axios';
import { getMetaWhatsAppAnalytics } from './index.js';

const envKeys = ['META_ACCESS_TOKEN', 'META_WABA_ID'] as const;
const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const NOW = new Date('2026-12-01T15:00:00.000Z');
const RANGE = { from: new Date('2026-11-01T00:00:00.000Z'), to: new Date('2026-12-01T23:59:59.999Z'), now: NOW };
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

interface GraphCall { url: string; params: Record<string, string> }
let calls: GraphCall[];
let answer: (call: GraphCall) => unknown;

const graphError = (code: number) => Object.assign(new Error('Request failed with status code 400'), { response: { status: 400, data: { error: { code, message: 'secreto de Meta' } } } });

const pricingAnswer = {
  currency: 'USD',
  pricing_analytics: { data: [{ data_points: [
    { start: 1, end: 2, pricing_category: 'UTILITY', pricing_type: 'REGULAR', volume: 4, cost: 0.12 },
    { start: 2, end: 3, pricing_category: 'UTILITY', pricing_type: 'REGULAR', volume: 1, cost: 0.03 },
    { start: 2, end: 3, pricing_category: 'SERVICE', pricing_type: 'FREE_CUSTOMER_SERVICE', volume: 30, cost: 0 },
  ] }] },
};
const templates = Array.from({ length: 12 }, (_, index) => ({ id: `t${index + 1}`, name: `plantilla_${index + 1}` }));

beforeEach(() => {
  process.env.META_ACCESS_TOKEN = 'test-token';
  process.env.META_WABA_ID = 'waba-1';
  calls = [];
  answer = (call) => {
    if (call.url.endsWith('/waba-1')) return pricingAnswer;
    if (call.url.endsWith('/waba-1/message_templates')) return { data: templates };
    if (call.url.endsWith('/waba-1/template_analytics')) {
      const ids = call.params.template_ids.slice(1, -1).split(',');
      return { data: [{ data_points: ids.flatMap(id => [
        { template_id: id, start: 1, end: 2, sent: 2, delivered: 2, read: 1, cost: [{ type: 'amount_spent', value: 0.02 }, { type: 'cost_per_delivered', value: 0.01 }] },
        { template_id: id, start: 2, end: 3, sent: 1, delivered: 0, read: 0, clicked: [{ type: 'url_button', button_content: 'Ver', count: 3 }] },
      ]) }] };
    }
    throw new Error(`Unexpected Graph call: ${call.url}`);
  };
  mock.method(axios, 'get', async (url: string, config: { params: Record<string, string> }) => {
    const call = { url, params: config.params };
    calls.push(call);
    return { data: answer(call) };
  });
});
afterEach(() => {
  mock.restoreAll();
  for (const key of envKeys) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
});

test('asks Meta for daily cost and volume by category of the whole range, in the account currency', async () => {
  const { pricing } = await getMetaWhatsAppAnalytics(RANGE);

  const call = calls.find(item => item.url.endsWith('/waba-1'));
  assert.equal(call?.params.fields, `currency,pricing_analytics.start(${seconds(RANGE.from)}).end(${seconds(NOW)}).granularity(DAILY).dimensions(PRICING_CATEGORY,PRICING_TYPE)`);
  assert.deepEqual(pricing, {
    available: true,
    since: RANGE.from,
    currency: 'USD',
    volume: 35,
    cost: 0.15,
    byCategory: [{ category: 'SERVICE', volume: 30, cost: 0 }, { category: 'UTILITY', volume: 5, cost: 0.15 }],
    byType: [{ type: 'FREE_CUSTOMER_SERVICE', volume: 30, cost: 0 }, { type: 'REGULAR', volume: 5, cost: 0.15 }],
  });
});

test('adds up each template, ten ids per call, within the last 90 days', async () => {
  const { templates: report } = await getMetaWhatsAppAnalytics({ ...RANGE, from: new Date('2026-01-01T00:00:00.000Z') });

  const analyticsCalls = calls.filter(item => item.url.endsWith('/template_analytics'));
  assert.deepEqual(analyticsCalls.map(item => item.params.template_ids.slice(1, -1).split(',').length), [10, 2]);
  const since = new Date(NOW.getTime() - 89 * 24 * 60 * 60 * 1000);
  assert.equal(analyticsCalls[0].params.start, String(seconds(since)));
  assert.equal(analyticsCalls[0].params.end, String(seconds(NOW)));
  assert.equal(analyticsCalls[0].params.granularity, 'DAILY');
  assert.equal(analyticsCalls[0].params.metric_types, 'SENT,DELIVERED,READ,CLICKED,COST');
  assert.equal(report.available, true);
  if (!report.available) return;
  assert.equal(report.since.toISOString(), since.toISOString());
  assert.equal(report.items.length, 12);
  assert.deepEqual(report.items[0], { templateId: 't1', name: 'plantilla_1', sent: 3, delivered: 2, read: 1, clicked: 3, cost: 0.02 });
});

test('templates without activity in the range are left out', async () => {
  const base = answer;
  answer = (call) => (call.url.endsWith('/template_analytics') ? { data: [{ data_points: [] }] } : base(call));

  const { templates: report } = await getMetaWhatsAppAnalytics(RANGE);

  assert.deepEqual(report, { available: true, since: RANGE.from, truncated: false, items: [] });
});

test('a template report Meta refuses does not hide the cost report, and Meta text is not passed on', async () => {
  const base = answer;
  answer = (call) => {
    if (call.url.endsWith('/template_analytics')) throw graphError(100);
    return base(call);
  };

  const result = await getMetaWhatsAppAnalytics(RANGE);

  assert.equal(result.pricing.available, true);
  assert.deepEqual(result.templates, { available: false, reason: 'meta_error', metaCode: 100 });
});

test('without WhatsApp credentials nothing is asked to Meta', async () => {
  delete process.env.META_WABA_ID;

  const result = await getMetaWhatsAppAnalytics(RANGE);

  assert.equal(calls.length, 0);
  assert.deepEqual(result, { pricing: { available: false, reason: 'not_configured' }, templates: { available: false, reason: 'not_configured' } });
});

const DAY_MS = 24 * 60 * 60 * 1000;

test('pricing starts at most one year back, where Meta still has data', async () => {
  const { pricing } = await getMetaWhatsAppAnalytics({ ...RANGE, from: new Date('2025-01-01T00:00:00.000Z') });

  const since = new Date(NOW.getTime() - 364 * DAY_MS);
  assert.ok(calls.find(item => item.url.endsWith('/waba-1'))?.params.fields.includes(`.start(${seconds(since)})`));
  assert.equal(pricing.available && pricing.since.toISOString(), since.toISOString());
});

test('a range that ended more than 90 days ago does not ask Meta for templates', async () => {
  const { pricing, templates: report } = await getMetaWhatsAppAnalytics({ from: new Date('2026-07-01T00:00:00.000Z'), to: new Date('2026-07-31T23:59:59.999Z'), now: NOW });

  assert.equal(pricing.available, true);
  assert.deepEqual(report, { available: false, reason: 'out_of_window' });
  assert.equal(calls.some(item => item.url.includes('template')), false);
});

test('a range that starts in the future asks Meta nothing', async () => {
  const result = await getMetaWhatsAppAnalytics({ from: new Date('2026-12-10T00:00:00.000Z'), to: new Date('2026-12-11T00:00:00.000Z'), now: NOW });

  assert.equal(calls.length, 0);
  assert.deepEqual(result, { pricing: { available: false, reason: 'out_of_window' }, templates: { available: false, reason: 'out_of_window' } });
});

test('templates are read page by page, without repeating ids, and a cut list says so', async () => {
  let pages = 0;
  const base = answer;
  answer = (call) => {
    if (!call.url.endsWith('/message_templates')) return base(call);
    pages += 1;
    assert.equal(call.params.after, pages === 1 ? undefined : `c${pages - 1}`);
    return { data: [{ id: 't1', name: 'plantilla_1' }, { id: `p${pages}`, name: `pagina_${pages}` }], paging: { next: 'https://graph/next', cursors: { after: `c${pages}` } } };
  };

  const { templates: report } = await getMetaWhatsAppAnalytics(RANGE);

  assert.equal(pages, 5);
  const ids = calls.filter(item => item.url.endsWith('/template_analytics')).flatMap(item => item.params.template_ids.slice(1, -1).split(','));
  assert.deepEqual(ids, ['t1', 'p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(report.available && report.truncated, true);
  assert.equal(report.available && report.items.find(item => item.templateId === 't1')?.sent, 3);
});

test('a refused cost report does not hide the templates, and a timeout has no Meta code', async () => {
  const base = answer;
  answer = (call) => {
    if (call.url.endsWith('/waba-1')) throw Object.assign(new Error('timeout of 8000ms exceeded'), { code: 'ECONNABORTED' });
    return base(call);
  };

  const result = await getMetaWhatsAppAnalytics(RANGE);

  assert.deepEqual(result.pricing, { available: false, reason: 'meta_error' });
  assert.equal(result.templates.available, true);
});

test('template data is read page by page (Meta sends 25 points per page) and every page is added up', async () => {
  answer = (call) => {
    if (call.url.endsWith('/message_templates')) return { data: [{ id: 't1', name: 'plantilla_1' }, { id: 't2', name: 'plantilla_2' }] };
    if (!call.url.endsWith('/template_analytics')) return pricingAnswer;
    // Real shape seen in production: the first page only had days without sends of one template.
    if (!call.params.after) return { data: [{ data_points: [{ template_id: 't1', sent: 0, delivered: 0, read: 0, cost: [{ type: 'amount_spent' }] }] }], paging: { next: 'https://graph/next', cursors: { after: 'c1' } } };
    assert.equal(call.params.start, String(seconds(RANGE.from)));
    if (call.params.after === 'c1') return { data: [{ data_points: [{ template_id: 't1', sent: 4, delivered: 4, read: 2, cost: [{ type: 'amount_spent', value: 0.1 }] }] }], paging: { next: 'https://graph/next', cursors: { after: 'c2' } } };
    return { data: [{ data_points: [{ template_id: 't2', sent: 1, delivered: 1, read: 0 }] }], paging: { cursors: { after: 'c3' } } };
  };

  const { templates: report } = await getMetaWhatsAppAnalytics(RANGE);

  assert.deepEqual(calls.filter(item => item.url.endsWith('/template_analytics')).map(item => item.params.after), [undefined, 'c1', 'c2']);
  assert.deepEqual(report, {
    available: true,
    since: RANGE.from,
    truncated: false,
    items: [
      { templateId: 't1', name: 'plantilla_1', sent: 4, delivered: 4, read: 2, clicked: 0, cost: 0.1 },
      { templateId: 't2', name: 'plantilla_2', sent: 1, delivered: 1, read: 0, clicked: 0, cost: 0 },
    ],
  });
});

test('template data that never stops paging is cut at a limit and the report says so', async () => {
  const base = answer;
  answer = (call) => {
    const data = base(call) as Record<string, unknown>;
    return call.url.endsWith('/template_analytics') ? { ...data, paging: { next: 'https://graph/next', cursors: { after: 'siempre' } } } : data;
  };

  const { templates: report } = await getMetaWhatsAppAnalytics(RANGE);

  assert.equal(calls.filter(item => item.url.endsWith('/template_analytics')).length, 2 * 40);
  assert.equal(report.available && report.truncated, true);
});


test('template pages stop when the time budget runs out, and the report says it is cut', async () => {
  const { pricing, templates: report } = await getMetaWhatsAppAnalytics({ ...RANGE, templatesBudgetMs: 0 });

  assert.equal(calls.filter(item => item.url.endsWith('/template_analytics')).length, 0);
  assert.equal(pricing.available, true);
  assert.deepEqual(report, { available: true, since: RANGE.from, truncated: true, items: [] });
});

test('a page that fails after others were read keeps what was read and says it is cut', async () => {
  answer = (call) => {
    if (call.url.endsWith('/message_templates')) return { data: [{ id: 't1', name: 'plantilla_1' }] };
    if (!call.url.endsWith('/template_analytics')) return pricingAnswer;
    if (call.params.after) throw graphError(4);
    return { data: [{ data_points: [{ template_id: 't1', sent: 4, delivered: 4, read: 1 }] }], paging: { next: 'https://graph/next', cursors: { after: 'c1' } } };
  };

  const { templates: report } = await getMetaWhatsAppAnalytics(RANGE);

  assert.deepEqual(report, { available: true, since: RANGE.from, truncated: true, items: [{ templateId: 't1', name: 'plantilla_1', sent: 4, delivered: 4, read: 1, clicked: 0, cost: 0 }] });
});

test('a next page without a cursor to reach it counts as cut', async () => {
  const base = answer;
  answer = (call) => {
    const data = base(call) as Record<string, unknown>;
    return call.url.endsWith('/template_analytics') ? { ...data, paging: { next: 'https://graph/next' } } : data;
  };

  const { templates: report } = await getMetaWhatsAppAnalytics(RANGE);

  assert.equal(report.available && report.truncated, true);
});
