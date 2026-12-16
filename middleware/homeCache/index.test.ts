import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';

const HOME_CACHE = 'public, max-age=0, s-maxage=1800, stale-while-revalidate=300';

let stopDb: () => Promise<void>;
let server: TestServer;

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { default: courses } = await import('../../routes/courses/coursesRoutes.js');
  const { default: faq } = await import('../../routes/faq/faqRoutes.js');
  const { default: testimonials } = await import('../../routes/testimonials/testimonialsRoute.js');
  const { default: carousel } = await import('../../routes/carousel/carousel-routes.js');
  stopDb = await startTestDb();
  server = await startTestServer((app) => {
    app.use('/api/courses', courses);
    app.use('/api/faq', faq);
    app.use('/api/testimonials', testimonials);
    app.use('/api/carousel', carousel);
  });
});
after(async () => {
  await server.close();
  await stopDb();
});

for (const path of ['/api/courses', '/api/faq/active', '/api/testimonials', '/api/carousel/active']) {
  test(`GET ${path} stays 30 min at the CDN, so a home visit does not start one function per request`, async () => {
    const response = await server.get(path);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), HOME_CACHE);
  });
}

test('the course detail, which sends Meta events, is never cached at the CDN', async () => {
  const response = await server.get('/api/courses/unknown-course');

  assert.doesNotMatch(response.headers.get('cache-control') ?? '', /s-maxage/);
});
