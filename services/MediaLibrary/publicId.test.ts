import assert from 'node:assert/strict';
import test from 'node:test';
import { publicIdFromUrl } from './publicId.js';

test('reads the public id of a versioned URL and decodes spaces', () => {
  const url = 'https://res.cloudinary.com/demo/image/upload/v1775336562/modista_app/WhatsApp%20Image%202026-02-13%20at%2019-1775336560951.jpg';
  assert.equal(publicIdFromUrl(url), 'modista_app/WhatsApp Image 2026-02-13 at 19-1775336560951');
});

test('ignores transformations saved in the URL, with or without version', () => {
  assert.equal(publicIdFromUrl('https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/v12/modista_app/chica.jpg'), 'modista_app/chica');
  assert.equal(publicIdFromUrl('https://res.cloudinary.com/demo/image/upload/c_fill,g_auto/ar_0.8/modista_app/chica.webp'), 'modista_app/chica');
  assert.equal(publicIdFromUrl('https://res.cloudinary.com/demo/image/upload/modista_app/chica.jpg'), 'modista_app/chica');
});

test('returns null for URLs that are not Cloudinary uploads', () => {
  assert.equal(publicIdFromUrl('https://x/y.png'), null);
  assert.equal(publicIdFromUrl(''), null);
  assert.equal(publicIdFromUrl('https://res.cloudinary.com/demo/image/upload/'), null);
});
