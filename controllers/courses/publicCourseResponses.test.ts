import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import Course from '../../models/Course.js';
import LandingPage from '../../models/LandingPage.js';
import { cache } from '../../utils/cache.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';
import { blockOutbound } from '../../utils/testing/noOutbound.js';

const UUID = '11111111-2222-4333-8444-555555555555';
const PAID_LINK = 'https://drive.example/paid-content';

let stopDb: () => Promise<void>;
let server: TestServer;

before(async () => {
  blockOutbound();
  // `GET /courses/:id` sends a Meta event: without a pixel it never leaves the process.
  process.env.META_PIXEL_ID = '';
  process.env.META_CAPI_ACCESS_TOKEN = '';
  process.env.JWT_SECRET = 'test-secret';
  const { default: courseRoutes } = await import('../../routes/courses/coursesRoutes.js');
  const { default: landingRoutes } = await import('../../routes/landing/landingRoutes.js');
  stopDb = await startTestDb();
  server = await startTestServer((app) => {
    app.use('/api/courses', courseRoutes);
    app.use('/api/landings', landingRoutes);
  });
  await Course.create({
    uuid: UUID,
    title: 'Batas para todos',
    shortDescription: 'Batas paso a paso',
    longDescription: 'Todo el curso',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/batas.jpg',
    category: 'online',
    price: 15000,
    coursePaid: PAID_LINK,
  });
  await LandingPage.create({ title: 'Batas', slug: 'batas', courseId: UUID, status: 'active' });
});
after(async () => {
  await server.close();
  await stopDb();
});

const assertNoPaidLink = (body: unknown, where: string) =>
  assert.equal(JSON.stringify(body).includes(PAID_LINK), false, `${where} must not expose coursePaid`);

test('GET /api/courses never lists the paid-content link', async () => {
  const response = await server.get('/api/courses');
  assert.equal(response.status, 200);
  assert.equal((response.body as unknown[]).length, 1);
  assertNoPaidLink(response.body, 'course list');
});

test('GET /api/courses/:id hides it, also when the detail comes from the shared cache', async () => {
  for (const round of ['db', 'cache']) {
    const response = await server.get(`/api/courses/${UUID}`);
    assert.equal(response.status, 200);
    assert.equal((response.body as { title: string }).title, 'Batas para todos');
    assertNoPaidLink(response.body, `course detail (${round})`);
  }
});

test('GET /api/landings/slug/:slug/full hides it in the landing course', async () => {
  // The detail test filled the shared `course_detail_*` key: start empty so the landing reads the database.
  cache.clear();
  for (const round of ['db', 'cache']) {
    const response = await server.get('/api/landings/slug/batas/full');
    assert.equal(response.status, 200);
    assertNoPaidLink(response.body, `landing full (${round})`);
  }
});

test('the course keeps its paid-content link for the post-payment flow', async () => {
  const course = await Course.findOne({ uuid: UUID }).lean();
  assert.equal(course?.coursePaid, PAID_LINK);
});
