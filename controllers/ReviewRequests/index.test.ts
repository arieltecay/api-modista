import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import mongoose from 'mongoose';
import Inscription from '../../models/Inscription.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';
import type { ReviewRequestEmail } from '../../services/ReviewRequests/types.js';

let stopDb: () => Promise<void>;
let server: TestServer;
let adminHeaders: Record<string, string>;
let userHeaders: Record<string, string>;
const sent: ReviewRequestEmail[] = [];
let failSend = false;
let configured = true;
let autoSend = true;

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { default: jwt } = await import('jsonwebtoken');
  const { createReviewRequestsRouter, createReviewRequestsCronRouter } = await import('../../routes/ReviewRequests/index.js');
  const sign = (role: string) => jwt.sign({ userId: 'u1', email: 'admin@example.com', role }, 'test-secret');
  adminHeaders = { authorization: `Bearer ${sign('admin')}` };
  userHeaders = { authorization: `Bearer ${sign('user')}` };

  const deps = {
    send: async (email: ReviewRequestEmail) => {
      if (failSend) throw new Error('smtp down');
      sent.push(email);
    },
    isConfigured: () => configured,
    isAutoSendEnabled: () => autoSend,
  };
  stopDb = await startTestDb();
  await Inscription.init();
  server = await startTestServer((app) => {
    app.use('/api/review-requests', createReviewRequestsRouter(deps));
    app.use('/api/cron/review-requests', createReviewRequestsCronRouter(deps));
  });
});
after(async () => {
  await server.close();
  await stopDb();
});
beforeEach(async () => {
  await Inscription.deleteMany({});
  sent.length = 0;
  failSend = false;
  configured = true;
  autoSend = true;
  process.env.CRON_SECRET = 'cron-secret';
  process.env.EMAIL_WEBHOOK_SECRET = 'hook-secret';
});

let counter = 0;
const paid = (overrides: Record<string, unknown> = {}) => {
  counter += 1;
  return Inscription.create({
    nombre: 'Lucía',
    apellido: 'Pérez',
    email: `lucia${counter}@example.com`,
    celular: '3815551234',
    courseId: 'course-uuid',
    courseTitle: 'Curso Online de Modista',
    coursePrice: 20900,
    paymentStatus: 'paid',
    paymentDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    accessEmailStatus: 'accepted',
    ...overrides,
  });
};
const body = (response: { body: unknown }) => response.body as Record<string, any>;

// ---- admin ----

test('every admin endpoint requires an authenticated admin', async () => {
  const id = String(new mongoose.Types.ObjectId());
  for (const request of [
    (headers: Record<string, string>) => server.get('/api/review-requests/summary', headers),
    (headers: Record<string, string>) => server.get('/api/review-requests', headers),
    (headers: Record<string, string>) => server.post(`/api/review-requests/${id}/send`, {}, headers),
  ]) {
    assert.equal((await request({})).status, 401);
    assert.equal((await request(userHeaders)).status, 403);
  }
});

test('the summary says whether the campaign mail is configured', async () => {
  await paid();
  const response = await server.get('/api/review-requests/summary', adminHeaders);
  assert.equal(response.status, 200);
  assert.equal(body(response).configured, true);
  assert.equal(body(response).eligible, 1);
});

test('the list validates its filter', async () => {
  await paid();
  assert.equal(body(await server.get('/api/review-requests?status=eligible', adminHeaders)).total, 1);
  assert.equal((await server.get('/api/review-requests?status=nope', adminHeaders)).status, 400);
});

test('manual send: 200, then 404 / 409 / 502 for each failure', async () => {
  const inscription = await paid();
  const id = String(inscription._id);

  assert.equal((await server.post(`/api/review-requests/${id}/send`, {}, adminHeaders)).status, 200);
  assert.equal(sent.length, 1);
  assert.equal((await Inscription.findById(id).lean())?.reviewRequest?.sentBy, 'admin@example.com');

  assert.equal((await server.post(`/api/review-requests/${String(new mongoose.Types.ObjectId())}/send`, {}, adminHeaders)).status, 404);
  await Inscription.updateOne({ _id: id }, { $set: { 'reviewRequest.status': 'opted_out' } });
  assert.equal((await server.post(`/api/review-requests/${id}/send`, {}, adminHeaders)).status, 409);

  failSend = true;
  const other = await paid();
  assert.equal((await server.post(`/api/review-requests/${String(other._id)}/send`, {}, adminHeaders)).status, 502);
});

test('manual send is refused while the campaign mail is not configured', async () => {
  const inscription = await paid();
  configured = false;
  assert.equal((await server.post(`/api/review-requests/${String(inscription._id)}/send`, {}, adminHeaders)).status, 503);
  assert.equal(sent.length, 0);
});

test('with the automatic switch off, the admin can still send one request by hand', async () => {
  const inscription = await paid();
  autoSend = false;

  const cron = await server.get('/api/cron/review-requests', { authorization: 'Bearer cron-secret' });
  assert.deepEqual(body(cron), { success: true, skipped: 'disabled' });
  assert.equal(sent.length, 0);

  assert.equal((await server.post(`/api/review-requests/${String(inscription._id)}/send`, {}, adminHeaders)).status, 200);
  assert.equal(sent.length, 1);
});

// ---- provider webhook ----

test('the email webhook needs its secret and applies the events', async () => {
  const inscription = await paid({ reviewRequest: { status: 'sent', sentAt: new Date() } });
  const payload = { event: 'unique_opened', email: 'x@example.com', ts_epoch: Date.now(), 'X-Mailin-custom': `review:${String(inscription._id)}` };

  assert.equal((await server.post('/api/review-requests/email-events', payload)).status, 401);
  assert.equal((await server.post('/api/review-requests/email-events?secret=wrong', payload)).status, 401);
  // Same number of characters, different number of bytes: still a plain 401, never a 500.
  assert.equal((await server.post(`/api/review-requests/email-events?secret=${encodeURIComponent('hook-secrét')}`, payload)).status, 401);
  const response = await server.post('/api/review-requests/email-events?secret=hook-secret', payload);
  assert.equal(response.status, 200);
  assert.ok((await Inscription.findById(inscription._id).lean())?.reviewRequest?.openedAt);

  delete process.env.EMAIL_WEBHOOK_SECRET;
  assert.equal((await server.post('/api/review-requests/email-events?secret=hook-secret', payload)).status, 503);
});

// ---- cron ----

test('the cron needs CRON_SECRET, and does nothing while the campaign mail is not configured', async () => {
  await paid();
  const auth = { authorization: 'Bearer cron-secret' };

  assert.equal((await server.get('/api/cron/review-requests')).status, 401);
  configured = false;
  assert.deepEqual(body(await server.get('/api/cron/review-requests', auth)), { success: true, skipped: 'not_configured' });
  assert.equal(sent.length, 0);

  configured = true;
  const response = await server.get('/api/cron/review-requests', auth);
  assert.equal(response.status, 200);
  assert.deepEqual(body(response), { success: true, sent: 1, reminders: 0, failed: 0 });

  delete process.env.CRON_SECRET;
  assert.equal((await server.get('/api/cron/review-requests', auth)).status, 503);
});
