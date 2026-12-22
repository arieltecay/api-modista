import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import CarouselConfig from '../../models/carousel-config-model.js';
import Course from '../../models/Course.js';
import Testimonial from '../../models/Testimonial.js';
import User from '../../models/User.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { createMediaLibraryService } from './index.js';
import type { ImagePage, ImageStore, StoredImage } from './types.js';

let stopDb: () => Promise<void>;

before(async () => {
  stopDb = await startTestDb();
});
after(async () => {
  await stopDb();
});
beforeEach(async () => {
  await Promise.all([Course.deleteMany({}), CarouselConfig.deleteMany({}), User.deleteMany({}), Testimonial.deleteMany({})]);
});

const image = (publicId: string): StoredImage => ({
  publicId,
  url: `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.jpg`,
  width: 800,
  height: 1000,
  createdAt: '2026-12-01T10:00:00Z',
});

const fakeStore = (page: ImagePage, missing: string[] = []) => {
  const listCalls: Array<{ limit: number; cursor?: string }> = [];
  const removed: string[] = [];
  const store: ImageStore = {
    list: async (options) => {
      listCalls.push(options);
      return page;
    },
    remove: async (publicId) => {
      if (missing.includes(publicId)) return 'not_found';
      removed.push(publicId);
      return 'deleted';
    },
  };
  return { store, listCalls, removed };
};

let courseCount = 0;
const createCourse = (fields: Record<string, unknown>) =>
  Course.create({ uuid: `00000000-0000-4000-8000-${String(++courseCount).padStart(12, '0')}`, title: 'Curso', shortDescription: 's', longDescription: 'l', category: 'online', price: 100, ...fields });

const createSlide = (publicId: string) =>
  CarouselConfig.create({ title: 'Slide', imageUrl: image(publicId).url, imagePublicId: publicId, link: '/cursos', buttonText: 'Ver' });

test('lists a page of images and marks the ones a course, slide or user uses', async () => {
  const ids = ['modista_app/course', 'modista_app/legacy', 'modista_app/slide', 'modista_app/user', 'modista_app/free'];
  const { store, listCalls } = fakeStore({ images: ids.map(image), nextCursor: 'next-1' });
  await createCourse({ imageUrl: image(ids[0]).url, imagePublicId: ids[0] });
  // Cursos viejos guardan solo la URL: también cuentan como uso.
  await createCourse({ imageUrl: 'https://res.cloudinary.com/demo/image/upload/v9/modista_app/legacy.png' });
  await createSlide(ids[2]);
  await User.create({ email: 'a@example.com', password: 'secret1', name: 'Ana', imagePublicId: ids[3] });

  const page = await createMediaLibraryService(store).listImages({ limit: 5, cursor: 'abc' });

  assert.deepEqual(listCalls, [{ limit: 5, cursor: 'abc' }]);
  assert.equal(page.nextCursor, 'next-1');
  assert.deepEqual(
    page.items.map(({ publicId, inUse }) => [publicId, inUse]),
    [
      ['modista_app/course', true],
      ['modista_app/legacy', true],
      ['modista_app/slide', true],
      ['modista_app/user', true],
      ['modista_app/free', false],
    ],
  );
  assert.equal(page.items[0].url, image(ids[0]).url);
});

test('the images the website uses in its code count as in use', async () => {
  const { store, removed } = fakeStore({ images: [image('modista_app/HomeMica')], nextCursor: null });
  const service = createMediaLibraryService(store);

  assert.equal((await service.listImages({ limit: 1 })).items[0].inUse, true);
  assert.equal(await service.deleteImage('modista_app/Micaela MARCA DE AGUA'), 'in_use');
  assert.deepEqual(removed, []);
});

test('images pasted in a course description or a testimonial avatar count as in use', async () => {
  const ids = ['modista_app/in-text', 'modista_app/avatar', 'modista_app/free'];
  const { store } = fakeStore({ images: ids.map(image), nextCursor: null });
  await createCourse({
    imageUrl: 'https://x/y.png',
    longDescription: `Mirá el molde:\n[img:molde](https://res.cloudinary.com/demo/image/upload/f_auto/v3/modista_app/in-text.jpg) y seguí.`,
  });
  await Testimonial.create({ name: 'Ana', description: 'Genial', avatarUrl: 'https://res.cloudinary.com/demo/image/upload/v1/modista_app/avatar.png' });

  const page = await createMediaLibraryService(store).listImages({ limit: 3 });

  assert.deepEqual(page.items.map(({ inUse }) => inUse), [true, true, false]);
});

test('never deletes an image in use', async () => {
  const { store, removed } = fakeStore({ images: [], nextCursor: null });
  await createSlide('modista_app/slide');

  assert.equal(await createMediaLibraryService(store).deleteImage('modista_app/slide'), 'in_use');
  assert.deepEqual(removed, []);
});

test('deletes an unused image and reports a missing one', async () => {
  const { store, removed } = fakeStore({ images: [], nextCursor: null }, ['modista_app/gone']);
  const service = createMediaLibraryService(store);

  assert.equal(await service.deleteImage('modista_app/free'), 'deleted');
  assert.equal(await service.deleteImage('modista_app/gone'), 'not_found');
  assert.deepEqual(removed, ['modista_app/free']);
});
