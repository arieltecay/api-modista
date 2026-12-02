import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import axios from 'axios';
import type { Request, Response } from 'express';
import WhatsAppDelivery from '../../models/WhatsAppDelivery/index.js';
import { recordOutbound } from '../../services/WhatsAppDelivery/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { handleWhatsAppStatsError, whatsAppStatsController } from './index.js';

const envKeys = ['META_ACCESS_TOKEN', 'META_WABA_ID'] as const;
const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
let stopDb: () => Promise<void>;

before(async () => {
  stopDb = await startTestDb();
  await WhatsAppDelivery.init();
});
after(async () => {
  for (const key of envKeys) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
  await stopDb();
});
beforeEach(async () => {
  for (const key of envKeys) delete process.env[key];
  await WhatsAppDelivery.deleteMany({});
});
afterEach(() => mock.restoreAll());

const call = async (handler: (req: Request, res: Response) => Promise<void>, query: Record<string, string>) => {
  const result = { status: 0, body: undefined as unknown };
  const res = {
    status(code: number) { result.status = code; return res; },
    json(body: unknown) { result.body = body; return res; },
  } as unknown as Response;
  await handler({ query } as unknown as Request, res);
  // What Express sends: Dates become ISO strings.
  result.body = JSON.parse(JSON.stringify(result.body ?? null));
  return result;
};

test('counts the messages sent on the selected days, the end day included whole', async () => {
  await recordOutbound({ wamid: 'w1', kind: 'text', sentAt: new Date('2026-12-01T23:30:00.000Z') });
  await recordOutbound({ wamid: 'w2', kind: 'text', sentAt: new Date('2026-12-02T00:00:01.000Z') });

  const asAdminSends = await call(whatsAppStatsController.getDeliveries, { startDate: '2026-11-01', endDate: '2026-12-01T23:59:59.999Z' });
  const dateOnly = await call(whatsAppStatsController.getDeliveries, { startDate: '2026-11-01', endDate: '2026-12-01' });

  assert.equal(asAdminSends.status, 200);
  assert.deepEqual(asAdminSends.body, {
    sent: 1, delivered: 0, read: 0, failed: 0, billable: 0, untracked: 0, trackedSince: '2026-12-01T23:30:00.000Z', byCategory: [], byTemplate: [],
  });
  assert.deepEqual(dateOnly.body, asAdminSends.body);
});

test('a missing, malformed or reversed range is a 400', async () => {
  const queries: Array<Record<string, string>> = [{}, { startDate: 'ayer', endDate: '2026-12-01' }, { startDate: '2026-12-02', endDate: '2026-12-01' }];
  for (const query of queries) {
    const deliveries = await call(whatsAppStatsController.getDeliveries, query);
    const meta = await call(whatsAppStatsController.getMetaAnalytics, query);
    assert.deepEqual([deliveries.status, meta.status], [400, 400], JSON.stringify(query));
  }
});

test('the Meta report says when WhatsApp is not configured, without calling Meta', async () => {
  const graph = mock.method(axios, 'get', async () => { throw new Error('no network in tests'); });

  const result = await call(whatsAppStatsController.getMetaAnalytics, { startDate: '2026-11-01', endDate: '2026-12-01' });

  assert.equal(graph.mock.callCount(), 0);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { pricing: { available: false, reason: 'not_configured' }, templates: { available: false, reason: 'not_configured' } });
});

test('the Meta report sends the template window as an ISO date', async () => {
  process.env.META_ACCESS_TOKEN = 'test-token';
  process.env.META_WABA_ID = 'waba-1';
  mock.method(axios, 'get', async (url: string) => {
    if (url.endsWith('/message_templates')) return { data: { data: [] } };
    return { data: { currency: 'USD', pricing_analytics: { data: [] } } };
  });

  const result = await call(whatsAppStatsController.getMetaAnalytics, { startDate: '2026-11-01', endDate: '2026-11-30' });

  const body = result.body as { templates: { since: unknown } };
  assert.equal(body.templates.since, '2026-11-01T00:00:00.000Z');
});

test('a database failure answers a fixed 500, never the driver message', async () => {
  mock.method(WhatsAppDelivery, 'aggregate', () => { throw new Error('E11000 collection: whatsappdeliveries index: wamid_1'); });
  await assert.rejects(call(whatsAppStatsController.getDeliveries, { startDate: '2026-11-01', endDate: '2026-12-01' }));

  const result = { status: 0, body: undefined as unknown };
  const res = {
    status(code: number) { result.status = code; return res; },
    json(body: unknown) { result.body = body; return res; },
  } as unknown as Response;
  handleWhatsAppStatsError(new Error('E11000 collection: whatsappdeliveries index: wamid_1'), {} as Request, res, () => {});

  assert.deepEqual(result, { status: 500, body: { message: 'No se pudieron leer las estadísticas de WhatsApp' } });
});
