import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import CarouselConfig from '../../models/carousel-config-model.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';

let stopDb: () => Promise<void>;
let server: TestServer;

before(async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  const { default: carouselRoutes } = await import('../../routes/carousel/carousel-routes.js');
  stopDb = await startTestDb();
  server = await startTestServer((app) => app.use('/api/carousel', carouselRoutes));
  const DAY = 24 * 60 * 60 * 1000;
  const slide = (title: string, order: number, extra: Record<string, unknown> = {}) => ({
    title,
    subtitle: 'Online',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/camisas.jpg',
    imagePublicId: `modista_app/${order}`,
    link: '/cursos/abc',
    buttonText: 'Ver curso',
    order,
    ...extra,
  });
  await CarouselConfig.create([
    slide('Segunda', 2),
    slide('Curso de camisas', 1),
    slide('Inactiva', 0, { isActive: false }),
    slide('Futura', 3, { publishAt: new Date(Date.now() + DAY) }),
    slide('Vencida', 4, { expireAt: new Date(Date.now() - DAY) }),
  ]);
});
after(async () => {
  await server.close();
  await stopDb();
});

test('GET /active is cached at the CDN briefly, so an expired or removed slide leaves the home within ~2.5 min', async () => {
  const response = await server.get('/api/carousel/active');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, s-maxage=60, stale-while-revalidate=30');
});

test('GET /active returns exactly the fields the home reads (the front drops a slide without image or link)', async () => {
  const response = await server.get('/api/carousel/active');
  const [slide] = response.body as Record<string, unknown>[];

  assert.deepEqual(Object.keys(slide).sort(), ['_id', 'buttonText', 'imageUrl', 'link', 'subtitle', 'title']);
});

test('GET /active returns only active slides within their dates, sorted by order', async () => {
  const response = await server.get('/api/carousel/active');
  const titles = (response.body as { title: string }[]).map((slide) => slide.title);

  assert.deepEqual(titles, ['Curso de camisas', 'Segunda']);
});
