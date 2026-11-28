import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import axios from 'axios';
import type { Request, Response } from 'express';
import { handleWebhook } from './whatsapp-controller.js';
import BotEnrollmentConfig from '../../models/BotEnrollmentConfig/index.js';
import BotInstruction from '../../models/BotInstruction.js';
import BotWebhookEvent from '../../models/BotWebhookEvent/index.js';
import ConversationControl from '../../models/ConversationControl/index.js';
import ConversationMessage from '../../models/ConversationMessage.js';
import Inscription from '../../models/Inscription.js';
import { takeControl } from '../../services/ConversationControl/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';

const SECRET = 'whatsapp-flow-secret';
const CUSTOMER = '5493815550000';
const envKeys = ['META_APP_SECRET', 'META_ACCESS_TOKEN', 'META_PHONE_NUMBER_ID', 'GEMINI_API_KEY'] as const;
const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const network = { gemini: 0, graph: [] as Array<{ to: string; text: { body: string } }>, onGemini: async () => {} };
let stopDb: () => Promise<void>;

before(async () => {
  process.env.META_APP_SECRET = SECRET;
  process.env.META_ACCESS_TOKEN = 'test-token';
  process.env.META_PHONE_NUMBER_ID = 'phone-id';
  process.env.GEMINI_API_KEY = 'test-gemini';
  stopDb = await startTestDb();
  await Promise.all([ConversationMessage.init(), BotWebhookEvent.init(), ConversationControl.init()]);
});
after(async () => {
  for (const key of envKeys) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
  await stopDb();
});
beforeEach(async () => {
  network.gemini = 0;
  network.graph = [];
  network.onGemini = async () => {};
  mock.method(axios, 'post', async (url: string, payload: never) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      network.gemini += 1;
      await network.onGemini();
      return { data: { candidates: [{ content: { parts: [{ text: 'Respuesta de IA' }] } }] } };
    }
    if (url.includes('graph.facebook.com')) {
      network.graph.push(payload);
      return { data: { messages: [{ id: `wamid-out-${network.graph.length}` }] } };
    }
    throw new Error(`Unexpected network call: ${url}`);
  });
  await Promise.all([
    BotWebhookEvent.deleteMany({}), ConversationMessage.deleteMany({}), ConversationControl.deleteMany({}),
    BotInstruction.deleteMany({}), BotEnrollmentConfig.deleteMany({}), Inscription.deleteMany({}),
  ]);
});
afterEach(() => mock.restoreAll());

const deliver = async (message: Record<string, unknown>) => {
  const payload = { object: 'whatsapp_business_account', entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messages: [message] } }] }] };
  const raw = Buffer.from(JSON.stringify(payload));
  const signature = `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`;
  const request = { body: JSON.parse(raw.toString()), rawBody: raw, headers: { 'x-hub-signature-256': signature } } as unknown as Request;
  let status = 200;
  const response = { status(code: number) { status = code; return response; }, send() { return response; }, sendStatus(code: number) { status = code; return response; } } as unknown as Response;
  await handleWebhook(request, response);
  return status;
};

const receiveText = (id: string, body: string) => deliver({ from: CUSTOMER, id, timestamp: '1', type: 'text', text: { body } });
const pressCvu = (id: string) => deliver({ from: CUSTOMER, id, timestamp: '1', type: 'button', button: { text: 'Copiar CVU', payload: 'cvu' } });
const outbound = () => ConversationMessage.find({ platform: 'whatsapp', direction: 'outbound' }).lean();

test('a bot reply is stored once, in the same conversation as the customer', async () => {
  assert.equal(await receiveText('wamid-1', 'Hola, qué cursos tienen?'), 200);

  assert.equal(network.graph.length, 1);
  const stored = await outbound();
  assert.deepEqual(stored.map(message => [message.platform_id, message.body]), [[CUSTOMER, 'Respuesta de IA']]);
});

test('a purchase-intent reply is stored once, in the same conversation', async () => {
  await receiveText('wamid-2', 'Quiero comprar el curso');

  assert.equal(network.graph.length, 1);
  assert.deepEqual((await outbound()).map(message => message.platform_id), [CUSTOMER]);
});

test('a fixed rule reply is stored once, in the same conversation', async () => {
  await BotInstruction.create({ title: 'Acceso', content: 'x', order: 1, isActive: true, whatsappFixedReplyEnabled: true, whatsappKeywords: ['no puedo entrar'], whatsappFixedResponse: 'Probá con el link del mail' });

  await receiveText('wamid-2b', 'Hola, no puedo entrar al curso');

  assert.equal(network.gemini, 0);
  assert.deepEqual((await outbound()).map(message => [message.platform_id, message.body]), [[CUSTOMER, 'Probá con el link del mail']]);
});

test('an enrollment answer is stored once, in the same conversation', async () => {
  await BotEnrollmentConfig.create({ whatsappLookupEnabled: true });
  await Inscription.create({ nombre: 'Ana', apellido: 'Paz', email: 'ana@example.com', celular: '+54 9 381 555 0000', courseId: 'course-1', courseTitle: 'Una camisa', coursePrice: 100, paymentStatus: 'paid' });

  await receiveText('wamid-2c', 'Quiero saber de mi inscripción');

  const stored = await outbound();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].platform_id, CUSTOMER);
  assert.match(stored[0].body, /Una camisa/);
});

test('the payment button answers while the bot is active', async () => {
  await pressCvu('wamid-2d');

  assert.deepEqual(network.graph.map(payload => payload.text.body), ['0000003100069944243193']);
});

test('while a person handles the chat the bot stores the message and stays silent', async () => {
  await takeControl('whatsapp', CUSTOMER);

  assert.equal(await receiveText('wamid-3', 'Hola, sigo esperando'), 200);

  assert.equal(network.gemini, 0);
  assert.equal(network.graph.length, 0);
  const inbound = await ConversationMessage.find({ platform: 'whatsapp', direction: 'inbound' }).lean();
  assert.deepEqual(inbound.map(message => [message.platform_id, message.body, message.isAdminRead]), [[CUSTOMER, 'Hola, sigo esperando', false]]);
  assert.equal((await BotWebhookEvent.findOne({ messageId: 'wamid-3' }).lean())?.status, 'complete');
});

test('purchase replies and the payment buttons also stay silent while a person handles the chat', async () => {
  await takeControl('whatsapp', CUSTOMER);

  await receiveText('wamid-4', 'Quiero comprar, pasame el alias');
  await pressCvu('wamid-5');

  assert.equal(network.graph.length, 0);
});

test('a button press is stored for the admin, once, even while a person handles the chat', async () => {
  await takeControl('whatsapp', CUSTOMER);

  await pressCvu('wamid-5b');
  await pressCvu('wamid-5b');

  const inbound = await ConversationMessage.find({ platform: 'whatsapp', direction: 'inbound' }).lean();
  assert.deepEqual(inbound.map(message => [message.platform_id, message.body, message.isAdminRead]), [[CUSTOMER, '[Botón] Copiar CVU', false]]);
});

test('if a person takes the chat while Gemini is answering, the answer is not sent', async () => {
  network.onGemini = async () => { await takeControl('whatsapp', CUSTOMER); };

  assert.equal(await receiveText('wamid-6', 'Qué cursos hay en diciembre?'), 200);

  assert.equal(network.gemini, 1);
  assert.equal(network.graph.length, 0);
  assert.equal((await outbound()).length, 0);
});

test('once the 12 hours pass the bot answers again', async () => {
  await takeControl('whatsapp', CUSTOMER, new Date(Date.now() - 13 * 60 * 60 * 1000));

  await receiveText('wamid-7', 'Hola de nuevo');

  assert.equal(network.graph.length, 1);
});
