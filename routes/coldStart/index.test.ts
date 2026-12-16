import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const { cache } = createRequire(import.meta.url);
const isLoaded = (library: string): boolean =>
  Object.keys(cache).some((file) => file.includes(`/node_modules/${library}/`));

test('starting the API does not load the Excel and geolocation libraries; the first lookup loads the latter', async () => {
  process.env.JWT_SECRET = 'test-secret'; // read when the auth middleware is imported
  await import('../index.js');

  assert.equal(isLoaded('express'), true, 'the check must see loaded libraries');
  assert.equal(isLoaded('exceljs'), false);
  assert.equal(isLoaded('geoip-lite'), false);

  const { getGeoLocationFromIp } = await import('../../services/geolocation/index.js');
  assert.equal(getGeoLocationFromIp('8.8.8.8').country, 'US');
  assert.equal(isLoaded('geoip-lite'), true);
});
