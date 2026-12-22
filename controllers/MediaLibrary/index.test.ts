import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';
import type { DeleteOutcome, MediaLibraryService, MediaPage } from '../../services/MediaLibrary/types.js';

let server: TestServer;
let adminHeaders: Record<string, string>;
let userHeaders: Record<string, string>;
const listCalls: Array<{ limit: number; cursor?: string }> = [];
const deleteCalls: string[] = [];

const PAGE: MediaPage = {
  items: [
    {
      publicId: 'modista_app/chica',
      url: 'https://res.cloudinary.com/demo/image/upload/v1/modista_app/chica.jpg',
      width: 800,
      height: 1000,
      createdAt: '2026-12-01T10:00:00Z',
      inUse: true,
    },
  ],
  nextCursor: 'next-1',
};

const OUTCOMES: Record<string, DeleteOutcome> = {
  'modista_app/used': 'in_use',
  'modista_app/free': 'deleted',
  'modista_app/gone': 'not_found',
};

const fakeService: MediaLibraryService = {
  listImages: async (options) => {
    listCalls.push(options);
    return PAGE;
  },
  deleteImage: async (publicId) => {
    deleteCalls.push(publicId);
    return OUTCOMES[publicId];
  },
};

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { default: jwt } = await import('jsonwebtoken');
  const { createMediaLibraryRouter } = await import('../../routes/MediaLibrary/index.js');
  const token = (role: string) => jwt.sign({ userId: 'u1', email: 'admin@example.com', role }, 'test-secret');
  adminHeaders = { authorization: `Bearer ${token('admin')}` };
  userHeaders = { authorization: `Bearer ${token('user')}` };
  server = await startTestServer((app) => app.use('/api/media', createMediaLibraryRouter(fakeService)));
});
after(async () => {
  await server.close();
});

test('only admins reach the library', async () => {
  assert.equal((await server.get('/api/media')).status, 401);
  assert.equal((await server.get('/api/media', userHeaders)).status, 403);
  assert.equal((await server.delete('/api/media?publicId=modista_app/free', userHeaders)).status, 403);
});

test('GET lists a page with the cursor and a default size', async () => {
  const first = await server.get('/api/media', adminHeaders);
  const next = await server.get('/api/media?limit=12&cursor=next-1', adminHeaders);

  assert.equal(first.status, 200);
  assert.deepEqual(first.body, PAGE);
  assert.equal(next.status, 200);
  assert.deepEqual(listCalls, [{ limit: 30 }, { limit: 12, cursor: 'next-1' }]);
});

test('GET rejects a page size out of range', async () => {
  assert.equal((await server.get('/api/media?limit=500', adminHeaders)).status, 400);
  assert.equal((await server.get('/api/media?limit=0', adminHeaders)).status, 400);
});

test('DELETE only accepts images of the library folder', async () => {
  const before = deleteCalls.length;
  assert.equal((await server.delete('/api/media', adminHeaders)).status, 400);
  assert.equal((await server.delete('/api/media?publicId=otra/foto', adminHeaders)).status, 400);
  assert.equal(deleteCalls.length, before);
});

test('DELETE answers 409 in use, 404 missing and 200 deleted', async () => {
  const used = await server.delete('/api/media?publicId=modista_app/used', adminHeaders);
  const gone = await server.delete('/api/media?publicId=modista_app/gone', adminHeaders);
  const free = await server.delete(`/api/media?publicId=${encodeURIComponent('modista_app/free')}`, adminHeaders);

  assert.equal(used.status, 409);
  assert.equal(gone.status, 404);
  assert.equal(free.status, 200);
  assert.deepEqual(free.body, { success: true });
});
