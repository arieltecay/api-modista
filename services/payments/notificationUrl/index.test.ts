import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { getNotificationUrl } from './index.js';

const saved = { MP_NOTIFICATION_URL: process.env.MP_NOTIFICATION_URL, VITE_API_URL: process.env.VITE_API_URL };
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('asks MercadoPago for signed webhooks only, so it stops sending the legacy IPN feed that fails the signature', () => {
  process.env.MP_NOTIFICATION_URL = 'https://api.example.com';

  const url = new URL(getNotificationUrl());

  assert.equal(url.pathname, '/api/payment/webhook');
  assert.equal(url.searchParams.get('source_news'), 'webhooks');
});

test('normalizes a base that already includes the webhook path or trailing slashes', () => {
  for (const base of ['https://api.example.com/', 'https://api.example.com/api/payment/webhook', 'https://api.example.com/api/payment/webhook/']) {
    process.env.MP_NOTIFICATION_URL = base;
    assert.equal(getNotificationUrl(), 'https://api.example.com/api/payment/webhook?source_news=webhooks');
  }
});

test('falls back to VITE_API_URL and then to localhost', () => {
  delete process.env.MP_NOTIFICATION_URL;
  process.env.VITE_API_URL = 'https://fallback.example.com';
  assert.equal(getNotificationUrl(), 'https://fallback.example.com/api/payment/webhook?source_news=webhooks');

  delete process.env.VITE_API_URL;
  assert.equal(getNotificationUrl(), 'http://localhost:3001/api/payment/webhook?source_news=webhooks');
});

test('keeps a query the base already had and never duplicates the path', () => {
  process.env.MP_NOTIFICATION_URL = 'https://api.example.com/api/payment/webhook?env=prod';

  const url = new URL(getNotificationUrl());

  assert.equal(url.pathname, '/api/payment/webhook');
  assert.equal(url.searchParams.get('env'), 'prod');
  assert.equal(url.searchParams.get('source_news'), 'webhooks');
});

test('a base without protocol does not break checkout: it is treated as https', () => {
  process.env.MP_NOTIFICATION_URL = ' api.example.com ';
  assert.equal(getNotificationUrl(), 'https://api.example.com/api/payment/webhook?source_news=webhooks');
});
