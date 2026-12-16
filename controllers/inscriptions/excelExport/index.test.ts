import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import mongoose from 'mongoose';
import { startTestDb } from '../../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../../utils/testing/httpServer.js';

let stopDb: () => Promise<void>;
let server: TestServer;

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { exportInscriptions } = await import('../inscriptionsController.js');
  const { exportWorkshopInscriptions } = await import('../workshopInscriptionsController.js');
  stopDb = await startTestDb();
  server = await startTestServer((app) => {
    app.get('/export', exportInscriptions);
    app.get('/workshops/:workshopId/export', exportWorkshopInscriptions);
  });
});
after(async () => {
  await server.close();
  await stopDb();
});

for (const path of ['/export', `/workshops/${new mongoose.Types.ObjectId()}/export`]) {
  test(`GET ${path.replace(/[a-f0-9]{24}/, ':id')} still downloads an Excel file with the library loaded on demand`, async () => {
    const response = await server.get(path);

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /spreadsheetml/);
  });
}
