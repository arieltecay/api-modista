import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import mongoose from 'mongoose';
import Inscription from '../../models/Inscription.js';
import RateLimitHit from '../../models/RateLimitHit/index.js';
import Review from '../../models/Review/index.js';
import { issueReviewToken } from '../../services/Reviews/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';

let stopDb: () => Promise<void>;
let server: TestServer;
let adminHeaders: Record<string, string>;
let userHeaders: Record<string, string>;

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { default: jwt } = await import('jsonwebtoken');
  const { createReviewsRouter } = await import('../../routes/Reviews/index.js');
  const sign = (role: string) => jwt.sign({ userId: 'u1', email: 'admin@example.com', role }, 'test-secret');
  adminHeaders = { authorization: `Bearer ${sign('admin')}` };
  userHeaders = { authorization: `Bearer ${sign('user')}` };

  stopDb = await startTestDb();
  await Promise.all([Inscription.init(), Review.init()]);
  server = await startTestServer((app) => app.use('/api/reviews', createReviewsRouter()));
});
after(async () => {
  await server.close();
  await stopDb();
});
beforeEach(async () => {
  await Promise.all([Inscription.deleteMany({}), Review.deleteMany({}), RateLimitHit.deleteMany({})]);
});

let counter = 0;
const paidToken = async (courseId = 'course-uuid') => {
  counter += 1;
  const inscription = await Inscription.create({
    nombre: 'Lucía',
    apellido: 'Pérez',
    email: `lucia${counter}@example.com`,
    celular: '3815551234',
    courseId,
    courseTitle: 'Curso Online de Modista',
    coursePrice: 20900,
    paymentStatus: 'paid',
  });
  return (await issueReviewToken(String(inscription._id)))!;
};

const validBody = { rating: 5, comment: 'Aprendí muchísimo, gracias.', avatarId: 'avatar-01' };
const body = (response: { body: unknown }) => response.body as Record<string, any>;

// ---- public: token ----

test('the invitation of a valid token is private and never cached', async () => {
  const token = await paidToken();
  const response = await server.get(`/api/reviews/token/${token}`);

  assert.equal(response.status, 200);
  assert.deepEqual(body(response), {
    courseId: 'course-uuid',
    courseTitle: 'Curso Online de Modista',
    displayName: 'Lucía P.',
    alreadyReviewed: false,
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex');
});

test('a malformed or unknown token gets the same 404', async () => {
  for (const token of ['abc', 'f'.repeat(64)]) {
    assert.equal((await server.get(`/api/reviews/token/${token}`)).status, 404);
    assert.equal((await server.post(`/api/reviews/token/${token}`, validBody)).status, 404);
  }
});

test('posting a review answers 201 pending, and a second one 409', async () => {
  const token = await paidToken();

  const first = await server.post(`/api/reviews/token/${token}`, validBody);
  assert.equal(first.status, 201);
  assert.deepEqual(body(first), { success: true, status: 'pending' });

  assert.equal((await server.post(`/api/reviews/token/${token}`, validBody)).status, 409);
  assert.equal(await Review.countDocuments(), 1);
});

test('invalid reviews are rejected with 400 and nothing is stored', async () => {
  const token = await paidToken();
  const invalid: Array<Record<string, unknown>> = [
    { ...validBody, rating: 0 },
    { ...validBody, rating: 6 },
    { ...validBody, rating: 4.5 },
    { ...validBody, comment: 'corto' },
    { ...validBody, comment: 'x'.repeat(1001) },
    { ...validBody, avatarId: 'https://evil.example/me.png' },
    { ...validBody, displayName: 'Otro nombre' },
  ];

  for (const payload of invalid) {
    const response = await server.post(`/api/reviews/token/${token}`, payload);
    assert.equal(response.status, 400, JSON.stringify(payload));
    assert.equal(typeof body(response).message, 'string');
  }
  assert.equal(await Review.countDocuments(), 0);
});

test('a bot that fills the honeypot gets a fake success and nothing is stored', async () => {
  const token = await paidToken();
  const response = await server.post(`/api/reviews/token/${token}`, { ...validBody, alt_ref: 'http://bot' });

  assert.equal(response.status, 201);
  assert.equal(await Review.countDocuments(), 0);
  assert.equal(body(await server.get(`/api/reviews/token/${token}`)).alreadyReviewed, false);
});

// ---- public: course listing ----

test('the course listing needs a course and is cacheable', async () => {
  assert.equal((await server.get('/api/reviews')).status, 400);

  const response = await server.get('/api/reviews?courseId=course-uuid');
  assert.equal(response.status, 200);
  assert.deepEqual(body(response), { summary: { average: null, count: 0 }, items: [], total: 0, page: 1, limit: 10 });
  assert.match(response.headers.get('cache-control') ?? '', /s-maxage=/);
});

// ---- admin ----

test('every admin endpoint requires an authenticated admin', async () => {
  const id = String(new mongoose.Types.ObjectId());
  for (const request of [
    (headers: Record<string, string>) => server.get('/api/reviews/admin', headers),
    (headers: Record<string, string>) => server.patch(`/api/reviews/admin/${id}`, { status: 'approved' }, headers),
  ]) {
    assert.equal((await request({})).status, 401);
    assert.equal((await request(userHeaders)).status, 403);
  }
});

test('the admin approves a review and it shows on the course page', async () => {
  const token = await paidToken();
  await server.post(`/api/reviews/token/${token}`, validBody);

  const list = await server.get('/api/reviews/admin?status=pending', adminHeaders);
  assert.equal(list.status, 200);
  assert.deepEqual(body(list).counts, { pending: 1, approved: 0, rejected: 0 });
  const [item] = body(list).items;
  assert.equal(item.displayName, 'Lucía P.');
  assert.equal(item.buyerName, 'Lucía Pérez');

  const patched = await server.patch(`/api/reviews/admin/${item.id}`, { status: 'approved', adminReply: '¡Gracias, Lucía!' }, adminHeaders);
  assert.equal(patched.status, 200);
  assert.equal(body(patched).status, 'approved');

  const page = await server.get('/api/reviews?courseId=course-uuid');
  assert.deepEqual(body(page).summary, { average: 5, count: 1 });
  assert.equal(body(page).items[0].adminReply, '¡Gracias, Lucía!');
});

test('the admin patch validates its body and answers 404 for unknown reviews', async () => {
  const id = String(new mongoose.Types.ObjectId());
  assert.equal((await server.patch(`/api/reviews/admin/${id}`, {}, adminHeaders)).status, 400);
  assert.equal((await server.patch(`/api/reviews/admin/${id}`, { status: 'pending' }, adminHeaders)).status, 400);
  assert.equal((await server.patch(`/api/reviews/admin/${id}`, { rating: 5 }, adminHeaders)).status, 400);
  assert.equal((await server.patch(`/api/reviews/admin/${id}`, { status: 'approved' }, adminHeaders)).status, 404);
  assert.equal((await server.get('/api/reviews/admin?status=nope', adminHeaders)).status, 400);
});

// ---- public: opt-out ----

test('the opt-out link stops the emails; an unknown token is a 404', async () => {
  const token = await paidToken();

  assert.equal((await server.post(`/api/reviews/token/${token}/unsubscribe`, {})).status, 200);
  const inscription = await Inscription.findOne({ 'reviewRequest.token': token }).lean();
  assert.equal(inscription?.reviewRequest?.status, 'opted_out');
  assert.equal((await server.post(`/api/reviews/token/${'f'.repeat(64)}/unsubscribe`, {})).status, 404);
});
