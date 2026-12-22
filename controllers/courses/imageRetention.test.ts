import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import cloudinary from '../../config/cloudinaryConfig.js';
import Course from '../../models/Course.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { startTestServer, type TestServer } from '../../utils/testing/httpServer.js';
import { blockOutbound } from '../../utils/testing/noOutbound.js';

const UUID = '33333333-2222-4333-8444-555555555555';
const destroyed: string[] = [];

let stopDb: () => Promise<void>;
let server: TestServer;
let adminHeaders: Record<string, string>;

before(async () => {
  blockOutbound();
  process.env.JWT_SECRET = 'test-secret';
  // Si el controller borrara en Cloudinary, quedaría registrado acá y nunca saldría a la red.
  cloudinary.uploader.destroy = (async (publicId: string) => {
    destroyed.push(publicId);
    return { result: 'ok' };
  }) as typeof cloudinary.uploader.destroy;
  const { default: jwt } = await import('jsonwebtoken');
  const { default: courseRoutes } = await import('../../routes/courses/coursesRoutes.js');
  adminHeaders = { authorization: `Bearer ${jwt.sign({ userId: 'u1', email: 'a@example.com', role: 'admin' }, 'test-secret')}` };
  stopDb = await startTestDb();
  server = await startTestServer((app) => app.use('/api/courses', courseRoutes));
  await Course.create({
    uuid: UUID,
    title: 'Batas',
    shortDescription: 's',
    longDescription: 'l',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/modista_app/old.jpg',
    imagePublicId: 'modista_app/old',
    category: 'online',
    price: 100,
  });
});
after(async () => {
  await server.close();
  await stopDb();
});

test('changing the image of a course keeps the old one in Cloudinary (it may be shared)', async () => {
  const response = await server.put(
    `/api/courses/${UUID}`,
    { imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/modista_app/new.jpg', imagePublicId: 'modista_app/new' },
    adminHeaders,
  );

  assert.equal(response.status, 200);
  assert.deepEqual(destroyed, []);
});

test('deleting a course keeps its image in Cloudinary', async () => {
  const response = await server.delete(`/api/courses/${UUID}`, adminHeaders);

  assert.equal(response.status, 200);
  assert.deepEqual(destroyed, []);
});
