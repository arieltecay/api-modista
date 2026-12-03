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
  await CarouselConfig.create({
    title: 'Curso de camisas',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/camisas.jpg',
    imagePublicId: 'modista_app/camisas',
    link: '/cursos/abc',
    buttonText: 'Ver curso',
    order: 0,
  });
});
after(async () => {
  await server.close();
  await stopDb();
});

test('GET /active is cached at the CDN like the other public lists (browsers revalidate)', async () => {
  const response = await server.get('/api/carousel/active');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
});

test('GET /active returns only the public fields of each slide', async () => {
  const response = await server.get('/api/carousel/active');
  const [slide] = response.body as Record<string, unknown>[];

  assert.equal(slide.title, 'Curso de camisas');
  assert.equal(slide.link, '/cursos/abc');
  assert.equal(slide.imagePublicId, undefined);
  assert.equal(slide.isActive, undefined);
  assert.equal(slide.createdAt, undefined);
});
