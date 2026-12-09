import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';

let server: TestServer;
let userHeaders: Record<string, string>;

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { default: jwt } = await import('jsonwebtoken');
  const { default: testimonialsRoute } = await import('./testimonialsRoute.js');
  userHeaders = { authorization: `Bearer ${jwt.sign({ userId: 'u1', email: 'user@example.com', role: 'user' }, 'test-secret')}` };
  server = await startTestServer((app) => app.use('/api/testimonials', testimonialsRoute));
});
after(async () => server.close());

test('a logged-in user who is not an admin cannot manage testimonials', async () => {
  assert.equal((await server.get('/api/testimonials/all', userHeaders)).status, 403);
  assert.equal((await server.post('/api/testimonials', { name: 'x', description: 'y' }, userHeaders)).status, 403);
});
