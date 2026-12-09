import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import type { Request, Response } from 'express';
import Course from '../../models/Course.js';
import Inscription from '../../models/Inscription.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { assertOutboundBlocked, blockOutbound } from '../../utils/testing/noOutbound.js';
import { captureLogs } from '../../utils/testing/logCapture.js';

let stopDb: () => Promise<void>;
let controller: typeof import('./inscriptionsController.js');
let capture: ReturnType<typeof captureLogs>;

before(async () => {
  blockOutbound();
  process.env.MERCADO_PAGO_ACCESS_TOKEN = 'test-token';
  process.env.META_CAPI_ACCESS_TOKEN = '';
  stopDb = await startTestDb();
  await Promise.all([Course.init(), Inscription.init()]);
  const { mpPreference } = await import('../../services/payments/mpClient.js');
  (mpPreference as { create: unknown }).create = async () => ({ id: 'pref-1', init_point: 'https://mp.test/pref-1' });
  controller = await import('./inscriptionsController.js');
  assertOutboundBlocked();
});
after(async () => stopDb());
beforeEach(async () => {
  capture?.stop();
  capture = captureLogs();
  await Promise.all([Course.deleteMany({}), Inscription.deleteMany({})]);
  await Course.create({
    uuid: '0b7e6d3a-4c1f-4f6e-9a2b-1d2c3e4f5a6b', title: 'Moldería', shortDescription: 's', longDescription: 'l', imageUrl: 'i', category: 'c', price: 20000,
  });
});

const call = async (handler: 'createInscription' | 'createLandingInscription', body: Record<string, unknown>) => {
  const out: { status: number; body?: unknown } = { status: 200 };
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(payload: unknown) {
      out.body = payload;
      return res;
    },
  } as unknown as Response;
  await controller[handler]({ body, headers: {} } as Request<{}, {}, never>, res);
  return out;
};

const courseBody = {
  nombre: 'Ana', apellido: 'Paz', email: 'ana@example.com', celular: '3815551234', courseId: '0b7e6d3a-4c1f-4f6e-9a2b-1d2c3e4f5a6b', enrollmentAttemptId: 'K7Q2XB',
};

const results = () => capture.byEvent('enrollment.result');

test('a created inscription logs its status, attempt code and timings, without personal data', async () => {
  const out = await call('createInscription', courseBody);

  assert.equal(out.status, 201);
  const [result] = results();
  assert.equal(result.status, 201);
  assert.equal(result.endpoint, 'course');
  assert.equal(result.attemptId, 'K7Q2XB');
  assert.equal(typeof result.inscriptionId, 'string');
  assert.equal(typeof result.durationMs, 'number');
  for (const field of ['email', 'celular', 'nombre', 'apellido']) assert.equal(field in result, false);

  const [checkout] = capture.byEvent('enrollment.checkout');
  for (const timing of ['validationMs', 'mercadoPagoMs', 'sideEffectsMs']) assert.equal(typeof checkout[timing], 'number');
});

test('the retry that answers "already enrolled" is logged as a 409 with its reason', async () => {
  await call('createInscription', courseBody);
  const out = await call('createInscription', { ...courseBody, enrollmentAttemptId: 'ZZ99YY' });

  assert.equal(out.status, 409);
  const all = results();
  const retry = all[all.length - 1];
  assert.equal(retry.level, 'warn');
  assert.equal(retry.status, 409);
  assert.equal(retry.attemptId, 'ZZ99YY');
  assert.match(String(retry.reason), /ya te encuentras inscripto/i);
});

test('an email the database rejects is logged with the status the form received', async () => {
  const out = await call('createInscription', { ...courseBody, email: 'ana+curso@example.com' });

  const [result] = results();
  assert.equal(result.status, out.status);
  assert.equal(result.stage, 'create');
});

test('the landing form is logged under its own endpoint, even when the body is broken', async () => {
  await call('createLandingInscription', { courseId: '0b7e6d3a-4c1f-4f6e-9a2b-1d2c3e4f5a6b' });

  const [result] = results();
  assert.equal(result.endpoint, 'landing');
  assert.ok(Number(result.status) >= 400);
  assert.equal(result.attemptId, undefined);
});

test('an unexpected error logs only its class, never its message (it can carry what the person typed)', async () => {
  await call('createInscription', { ...courseBody, celular: { typed: 'ana@example.com' } });

  const [result] = results();
  assert.ok(Number(result.status) >= 400);
  assert.equal(typeof result.errorName, 'string');
  assert.equal('reason' in result, false);
  assert.equal(JSON.stringify(result).includes('ana@example.com'), false);
});

test('a browser that autofills the old `website` field no longer blocks a real person (course and landing)', async () => {
  const course = await call('createInscription', { ...courseBody, website: 'https://autofill.example' });
  const landing = await call('createLandingInscription', {
    fullName: 'Eva Ruiz', email: 'eva@example.com', celular: '3815550000', courseId: courseBody.courseId, website: 'autofill',
  });

  for (const out of [course, landing]) {
    assert.equal(out.status, 201);
    assert.equal(typeof (out.body as { data?: { _id?: unknown } }).data?._id, 'object');
  }
  assert.equal(await Inscription.countDocuments(), 2);
  assert.equal(await Inscription.countDocuments({ website: { $exists: true } }), 0);
  assert.equal(results().some((r) => r.stage === 'honeypot'), false);
});

test('the hidden honeypot field still answers a fake success without creating anything', async () => {
  const landingBody = { fullName: 'Bot Bot', email: 'bot@example.com', celular: '3815550000', courseId: courseBody.courseId };
  for (const [handler, body] of [['createInscription', courseBody], ['createLandingInscription', landingBody]] as const) {
    const out = await call(handler, { ...body, alt_ref: 'spam' });
    assert.equal(out.status, 201);
    assert.deepEqual((out.body as { data: unknown }).data, { honeypot: true });
  }
  assert.equal(await Inscription.countDocuments(), 0);
  assert.deepEqual(results().map((r) => r.stage), ['honeypot', 'honeypot']);
});
