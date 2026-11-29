import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import jwt from 'jsonwebtoken';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';

const SECRET = 'auth-routes-test-secret';
const previousSecret = process.env.JWT_SECRET;
let stopDb: () => Promise<void>;
let server: TestServer;
let User: typeof import('../../models/User.js').default;

before(async () => {
  process.env.JWT_SECRET = SECRET;
  stopDb = await startTestDb();
  User = (await import('../../models/User.js')).default;
  const { default: authRoutes } = await import('./authRoutes.js');
  server = await startTestServer((app) => app.use('/api/auth', authRoutes));
});
after(async () => {
  await server.close();
  await stopDb();
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});
beforeEach(async () => { await User.deleteMany({}); });

const bearer = (role: 'admin' | 'user') =>
  ({ authorization: `Bearer ${jwt.sign({ userId: 'u1', email: 'x@example.com', role }, SECRET)}` });
const newAdmin = { email: 'intrusa@example.com', password: 'secreto123', name: 'Intrusa', role: 'admin' };

test('nobody can register without logging in, not even as a plain user', async () => {
  assert.equal((await server.post('/api/auth/register', newAdmin)).status, 401);
  assert.equal((await server.post('/api/auth/register', { ...newAdmin, role: undefined })).status, 401);
  assert.equal(await User.countDocuments(), 0);
});

test('a logged-in user who is not admin cannot create accounts', async () => {
  assert.equal((await server.post('/api/auth/register', newAdmin, bearer('user'))).status, 403);
  assert.equal(await User.countDocuments(), 0);
});

test('an admin can still create accounts', async () => {
  const response = await server.post('/api/auth/register', { ...newAdmin, email: 'equipo@example.com', role: 'user' }, bearer('admin'));

  assert.equal(response.status, 201);
  assert.equal((await User.findOne({ email: 'equipo@example.com' }).lean())?.role, 'user');
});

test('login stays public: an account created by an admin logs in without a token', async () => {
  await server.post('/api/auth/register', { ...newAdmin, email: 'equipo@example.com', role: 'user' }, bearer('admin'));

  const response = await server.post('/api/auth/login', { email: 'equipo@example.com', password: 'secreto123' });

  assert.equal(response.status, 200);
});
