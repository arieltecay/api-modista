import assert from 'node:assert/strict';
import test, { after, afterEach, before } from 'node:test';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';

const SECRET = 'chat-routes-test-secret';
const previousSecret = process.env.JWT_SECRET;
let stopDb: () => Promise<void>;
let server: TestServer;
let ConversationControl: typeof import('../../models/ConversationControl/index.js').default;

before(async () => {
  process.env.JWT_SECRET = SECRET;
  stopDb = await startTestDb();
  ConversationControl = (await import('../../models/ConversationControl/index.js')).default;
  const { default: chatRoutes } = await import('./chatRoutes.js');
  server = await startTestServer((app) => app.use('/api/chat', chatRoutes));
});
after(async () => {
  await server.close();
  await stopDb();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
afterEach(() => test.mock.restoreAll());

const bearer = (role: 'admin' | 'user') =>
  ({ authorization: `Bearer ${jwt.sign({ userId: 'u1', email: 'x@example.com', role }, SECRET)}` });

test('only an admin can write to a customer, which also pauses the bot', async () => {
  const graph = test.mock.method(axios, 'post', async () => { throw new Error('No debe llamar a Meta'); });

  assert.equal((await server.post('/api/chat/whatsapp/5493815550000/messages', { body: 'Hola' })).status, 401);
  assert.equal((await server.post('/api/chat/whatsapp/5493815550000/messages', { body: 'Hola' }, bearer('user'))).status, 403);

  assert.equal(graph.mock.callCount(), 0);
  assert.equal(await ConversationControl.countDocuments(), 0);
});
