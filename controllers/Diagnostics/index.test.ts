import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';
import { captureLogs } from '../../utils/testing/logCapture.js';
import diagnosticsRoutes from '../../routes/Diagnostics/index.js';

let server: TestServer;
let capture: ReturnType<typeof captureLogs>;

before(async () => {
  server = await startTestServer((app) => {
    app.set('trust proxy', 1);
    app.use('/api/diagnostics', diagnosticsRoutes);
  });
});
after(async () => server.close());
beforeEach(() => {
  capture?.stop();
  capture = captureLogs();
});

const report = {
  attemptId: 'K7Q2XB',
  form: 'course',
  stage: 'api_failed',
  kind: 'network',
  durationMs: 3200,
  online: true,
  inApp: 'instagram',
  storage: true,
  apiReachable: false,
  userAgent: 'Mozilla/5.0 Instagram 300.0',
};

const events = () => capture.byEvent('enrollment.client_error');

test('a failure reported by the browser reaches the logs and answers 204', async () => {
  const response = await server.post('/api/diagnostics/enrollment', report);

  assert.equal(response.status, 204);
  const [event] = events();
  assert.equal(event.level, 'warn');
  assert.equal(event.attemptId, 'K7Q2XB');
  assert.equal(event.kind, 'network');
  assert.equal(event.apiReachable, false);
});

test('also accepts the text/plain body that sendBeacon sends', async () => {
  const response = await server.postText('/api/diagnostics/enrollment', JSON.stringify({ ...report, kind: 'timeout' }));

  assert.equal(response.status, 204);
  assert.equal(events()[0]?.kind, 'timeout');
});

test('rejects unknown fields, so nobody can slip personal data into the logs', async () => {
  const response = await server.post('/api/diagnostics/enrollment', { ...report, email: 'ana@example.com' });

  assert.equal(response.status, 400);
  assert.equal(events().length, 0);
});

test('rejects broken or oversized reports without logging them', async () => {
  for (const body of [{ ...report, attemptId: 'nope' }, { ...report, message: 'x'.repeat(201) }, { ...report, durationMs: -1 }]) {
    assert.equal((await server.post('/api/diagnostics/enrollment', body)).status, 400);
  }
  const garbage = await server.postText('/api/diagnostics/enrollment', '{not json');
  assert.equal(garbage.status, 400);
  assert.equal(events().length, 0);
});
