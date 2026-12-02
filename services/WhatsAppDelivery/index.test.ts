import assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';
import WhatsAppDelivery from '../../models/WhatsAppDelivery/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { applyStatuses, getDeliveryStats, recordOutbound, trackOutbound } from './index.js';
import type { StatusEvent } from './types.js';

let stopDb: () => Promise<void>;
before(async () => {
  stopDb = await startTestDb();
  await WhatsAppDelivery.init();
});
after(async () => stopDb());
beforeEach(async () => { await WhatsAppDelivery.deleteMany({}); });

const SENT_AT = new Date('2026-12-01T12:00:00.000Z');
const NOW = new Date('2026-12-01T18:00:00.000Z');
const seconds = (date: Date, plus = 0) => String(Math.floor(date.getTime() / 1000) + plus);
const later = (ms: number) => new Date(SENT_AT.getTime() + ms);
const RANGE = { from: new Date('2026-12-01T00:00:00.000Z'), to: new Date('2026-12-02T00:00:00.000Z') };
const apply = (statuses: StatusEvent[]) => applyStatuses(statuses, NOW);

test('a read that arrives before its delivered still counts as delivered and read, once', async () => {
  await recordOutbound({ wamid: 'wamid.a', kind: 'text', sentAt: SENT_AT });

  await apply([{ id: 'wamid.a', status: 'read', timestamp: seconds(SENT_AT, 20) }]);
  await apply([{ id: 'wamid.a', status: 'delivered', timestamp: seconds(SENT_AT, 10) }]);
  await apply([{ id: 'wamid.a', status: 'read', timestamp: seconds(SENT_AT, 20) }]);

  const stored = await WhatsAppDelivery.findOne({ wamid: 'wamid.a' }).lean();
  assert.equal(stored?.deliveredAt?.toISOString(), later(10_000).toISOString());
  assert.equal(stored?.readAt?.toISOString(), later(20_000).toISOString());
  assert.equal(await WhatsAppDelivery.countDocuments(), 1);
  const stats = await getDeliveryStats(RANGE);
  assert.deepEqual([stats.sent, stats.delivered, stats.read, stats.failed], [1, 1, 1, 0]);
});

test('a failed message is counted as failed, not as sent, and keeps only the Meta code and title', async () => {
  await recordOutbound({ wamid: 'wamid.f', kind: 'template', templateName: 'inscripcion_pago_utilidad', sentAt: SENT_AT });

  await apply([{ id: 'wamid.f', status: 'failed', timestamp: seconds(SENT_AT, 5), errors: [{ code: 131049, title: 'Not delivered to maintain healthy ecosystem engagement.' }] }]);

  const stored = await WhatsAppDelivery.findOne({ wamid: 'wamid.f' }).lean();
  assert.deepEqual(stored?.error, { code: 131049, title: 'Not delivered to maintain healthy ecosystem engagement.' });
  const stats = await getDeliveryStats(RANGE);
  assert.deepEqual([stats.sent, stats.delivered, stats.failed], [0, 0, 1]);
  assert.deepEqual(stats.byTemplate, [{ templateName: 'inscripcion_pago_utilidad', sent: 0, delivered: 0, read: 0, failed: 1 }]);
});

test('pricing tells billable messages apart, by category, whichever status brings it', async () => {
  await recordOutbound({ wamid: 'wamid.u', kind: 'template', templateName: 'inscripcion_pago_utilidad', sentAt: SENT_AT });
  await recordOutbound({ wamid: 'wamid.s', kind: 'text', sentAt: SENT_AT });
  await recordOutbound({ wamid: 'wamid.old', kind: 'text', sentAt: SENT_AT });

  await apply([
    { id: 'wamid.u', status: 'delivered', timestamp: seconds(SENT_AT, 3), pricing: { billable: true, pricing_model: 'PMP', type: 'regular', category: 'utility' } },
    { id: 'wamid.s', status: 'sent', timestamp: seconds(SENT_AT, 1), pricing: { billable: false, pricing_model: 'PMP', type: 'free_customer_service', category: 'service' } },
    { id: 'wamid.old', status: 'sent', timestamp: seconds(SENT_AT, 1), pricing: { billable: true, pricing_model: 'CBP', category: 'service' } },
  ]);

  const stats = await getDeliveryStats(RANGE);
  assert.equal(stats.billable, 2);
  assert.deepEqual(stats.byCategory, [{ category: 'service', count: 2 }, { category: 'utility', count: 1 }]);
});

test('a status that arrives before the send is saved still ends up as that template, from its first moment', async () => {
  await apply([{ id: 'wamid.early', status: 'delivered', timestamp: seconds(SENT_AT, 2) }]);
  await recordOutbound({ wamid: 'wamid.early', kind: 'template', templateName: 'recupero', sentAt: later(3000) });

  const stored = await WhatsAppDelivery.findOne({ wamid: 'wamid.early' }).lean();
  assert.equal(stored?.kind, 'template');
  assert.equal(stored?.sentAt.toISOString(), later(2000).toISOString());
  assert.deepEqual((await getDeliveryStats(RANGE)).byTemplate, [{ templateName: 'recupero', sent: 1, delivered: 1, read: 0, failed: 0 }]);
});

test('a played voice note counts as read', async () => {
  await recordOutbound({ wamid: 'wamid.v', kind: 'text', sentAt: SENT_AT });

  await apply([{ id: 'wamid.v', status: 'played', timestamp: seconds(SENT_AT, 9) }]);

  const stats = await getDeliveryStats(RANGE);
  assert.deepEqual([stats.delivered, stats.read], [1, 1]);
});

test('a message sent from elsewhere (e.g. the WhatsApp app) is counted apart, not as ours', async () => {
  await apply([{ id: 'wamid.x', status: 'read', timestamp: seconds(SENT_AT) }]);

  const stored = await WhatsAppDelivery.findOne({ wamid: 'wamid.x' }).lean();
  assert.equal(stored?.kind, 'unknown');
  const stats = await getDeliveryStats(RANGE);
  assert.deepEqual([stats.sent, stats.read, stats.untracked], [0, 0, 1]);
});

test('broken statuses are skipped and do not lose the valid ones of the same webhook', async () => {
  await recordOutbound({ wamid: 'wamid.ok', kind: 'text', sentAt: SENT_AT });
  await recordOutbound({ wamid: 'wamid.bad', kind: 'text', sentAt: SENT_AT });
  const broken = [
    { id: '', status: 'read', timestamp: seconds(SENT_AT) },
    { id: { $ne: null }, status: 'read', timestamp: seconds(SENT_AT) },
    { id: 'wamid.bad', status: 'constructor', timestamp: seconds(SENT_AT) },
    { id: 'wamid.bad', status: 'read', timestamp: 'no-es-una-fecha' },
    { id: 'wamid.bad', status: 'read', timestamp: '0' },
    { id: 'wamid.bad', status: 'read', timestamp: '9007199254740991' },
    { id: 'wamid.bad', status: 'read', timestamp: seconds(NOW, 2 * 24 * 60 * 60) },
  ] as unknown as StatusEvent[];

  await apply([...broken, { id: 'wamid.ok', status: 'failed', timestamp: seconds(SENT_AT, 1), errors: [{ code: 'abc' as unknown as number, title: 'x' }] }]);

  const bad = await WhatsAppDelivery.findOne({ wamid: 'wamid.bad' }).lean();
  assert.equal(bad?.readAt, undefined);
  assert.equal(bad?.sentAt.toISOString(), SENT_AT.toISOString());
  const ok = await WhatsAppDelivery.findOne({ wamid: 'wamid.ok' }).lean();
  assert.ok(ok?.failedAt);
  assert.deepEqual(ok?.error, { title: 'x' });
  assert.equal(await WhatsAppDelivery.countDocuments(), 2);
});

test('only messages sent inside the range are counted; trackedSince is the first message we sent', async () => {
  await recordOutbound({ wamid: 'wamid.in', kind: 'text', sentAt: SENT_AT });
  await recordOutbound({ wamid: 'wamid.out', kind: 'text', sentAt: new Date('2026-11-30T23:59:59.000Z') });
  await apply([{ id: 'wamid.ext', status: 'sent', timestamp: seconds(new Date('2026-11-01T00:00:00.000Z')) }]);

  const stats = await getDeliveryStats(RANGE);
  assert.equal(stats.sent, 1);
  assert.equal(stats.trackedSince?.toISOString(), '2026-11-30T23:59:59.000Z');
});

test('with nothing sent yet, trackedSince is null', async () => {
  assert.equal((await getDeliveryStats(RANGE)).trackedSince, null);
});

test('recording the same send twice keeps one message and stores no phone number', async () => {
  await recordOutbound({ wamid: 'wamid.d', kind: 'text', sentAt: SENT_AT });
  await recordOutbound({ wamid: 'wamid.d', kind: 'text', sentAt: SENT_AT });

  assert.equal(await WhatsAppDelivery.countDocuments(), 1);
  const stored = await WhatsAppDelivery.findOne({ wamid: 'wamid.d' }).lean();
  assert.equal('recipientId' in (stored ?? {}), false);
});

test('a tracking write that hangs does not hold the send: it gives up after its wait', async () => {
  const hanging = mock.method(WhatsAppDelivery, 'updateOne', () => new Promise(() => {}));
  try {
    const started = Date.now();
    await trackOutbound({ wamid: 'wamid.slow', kind: 'template', templateName: 'recordatorio_inscripcion_v1', sentAt: SENT_AT }, 20);
    assert.ok(Date.now() - started < 1000);
  } finally {
    hanging.mock.restore();
  }
});
