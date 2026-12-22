import assert from 'node:assert/strict';
import test, { before } from 'node:test';
import cloudinary from '../../config/cloudinaryConfig.js';
import { blockOutbound } from '../../utils/testing/noOutbound.js';
import { cloudinaryStore } from './cloudinaryStore.js';

const calls: Array<[string, unknown]> = [];
let searchResult: unknown;
let destroyResult = 'ok';

/** Imita la cadena de la Search API y anota cada llamada; nada sale a la red. */
const fakeSearch = {
  expression: (value: string) => {
    calls.push(['expression', value]);
    return fakeSearch;
  },
  sort_by: (field: string, direction: string) => {
    calls.push(['sort_by', [field, direction]]);
    return fakeSearch;
  },
  max_results: (value: number) => {
    calls.push(['max_results', value]);
    return fakeSearch;
  },
  next_cursor: (value: string) => {
    calls.push(['next_cursor', value]);
    return fakeSearch;
  },
  execute: async () => searchResult,
};

before(() => {
  blockOutbound();
  cloudinary.search = fakeSearch as unknown as typeof cloudinary.search;
  cloudinary.uploader.destroy = (async (publicId: string, options: unknown) => {
    calls.push(['destroy', [publicId, options]]);
    return { result: destroyResult };
  }) as typeof cloudinary.uploader.destroy;
});

const resource = { public_id: 'modista_app/a', secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/modista_app/a.jpg', width: 10, height: 20, created_at: '2026-12-01T00:00:00Z' };

test('lists the library folder newest first and maps the resources', async () => {
  calls.length = 0;
  searchResult = { resources: [resource], next_cursor: 'c2' };

  const page = await cloudinaryStore.list({ limit: 30 });

  assert.deepEqual(calls, [
    ['expression', 'asset_folder:modista_app AND resource_type:image'],
    ['sort_by', ['created_at', 'desc']],
    ['max_results', 30],
  ]);
  assert.deepEqual(page, {
    images: [{ publicId: 'modista_app/a', url: resource.secure_url, width: 10, height: 20, createdAt: resource.created_at }],
    nextCursor: 'c2',
  });
});

test('passes the cursor for the next page and ends with a null cursor', async () => {
  calls.length = 0;
  searchResult = { resources: [] };

  const page = await cloudinaryStore.list({ limit: 12, cursor: 'c2' });

  assert.deepEqual(calls[calls.length - 1], ['next_cursor', 'c2']);
  assert.equal(page.nextCursor, null);
});

test('deletes invalidating the CDN copy and maps the result', async () => {
  calls.length = 0;
  destroyResult = 'ok';
  assert.equal(await cloudinaryStore.remove('modista_app/a'), 'deleted');
  destroyResult = 'not found';
  assert.equal(await cloudinaryStore.remove('modista_app/b'), 'not_found');

  assert.deepEqual(calls, [
    ['destroy', ['modista_app/a', { invalidate: true }]],
    ['destroy', ['modista_app/b', { invalidate: true }]],
  ]);
});
