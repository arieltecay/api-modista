import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, mock, test } from 'node:test';
import axios from 'axios';
import type { Request, Response } from 'express';
import { conversationControlController } from './index.js';
import { sendMessage } from '../chat/chatController.js';
import ConversationControl from '../../models/ConversationControl/index.js';
import ConversationMessage from '../../models/ConversationMessage.js';
import { HUMAN_CONTROL_MS, isBotPaused, takeControl } from '../../services/ConversationControl/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';

const CUSTOMER = '5493815550000';
const envKeys = ['META_ACCESS_TOKEN', 'META_PHONE_NUMBER_ID'] as const;
const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
const graph = { calls: 0, fails: false };
let stopDb: () => Promise<void>;

before(async () => {
  process.env.META_ACCESS_TOKEN = 'test-token';
  process.env.META_PHONE_NUMBER_ID = 'phone-id';
  stopDb = await startTestDb();
  await Promise.all([ConversationMessage.init(), ConversationControl.init()]);
});
after(async () => {
  for (const key of envKeys) {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  }
  await stopDb();
});
beforeEach(async () => {
  graph.calls = 0;
  graph.fails = false;
  mock.method(axios, 'post', async (url: string) => {
    if (!url.includes('graph.facebook.com')) throw new Error(`Unexpected network call: ${url}`);
    graph.calls += 1;
    if (graph.fails) throw new Error('Graph down');
    return { data: { messages: [{ id: 'wamid-out' }] } };
  });
  await Promise.all([ConversationMessage.deleteMany({}), ConversationControl.deleteMany({})]);
});
afterEach(() => mock.restoreAll());

const call = async (handler: (req: Request, res: Response) => unknown, params: Record<string, string>, body: unknown = {}) => {
  let status = 200;
  let payload: unknown;
  const res = {
    status(code: number) { status = code; return res; },
    json(value: unknown) { payload = value; return res; },
  } as unknown as Response;
  await handler({ params, body } as unknown as Request, res);
  return { status, body: JSON.parse(JSON.stringify(payload ?? null)) };
};

const whatsapp = { platform: 'whatsapp', platform_id: CUSTOMER };

test('a manual WhatsApp reply pauses the bot for 12 hours and is stored once', async () => {
  const before = Date.now();
  const sent = await call(sendMessage, whatsapp, { body: 'Hola, soy Mica' });

  assert.deepEqual(sent, { status: 201, body: { sent: true } });
  assert.equal(await isBotPaused('whatsapp', CUSTOMER), true);
  const stored = await ConversationMessage.find({ direction: 'outbound' }).lean();
  assert.deepEqual(stored.map(message => message.platform_id), [CUSTOMER]);

  const control = await call(conversationControlController.getControl, whatsapp);
  assert.equal(control.body.mode, 'human');
  assert.ok(Date.parse(control.body.resumeAt) >= before + HUMAN_CONTROL_MS);
});

test('a failed manual reply still keeps the bot quiet, so it does not answer over the person', async () => {
  graph.fails = true;

  const sent = await call(sendMessage, whatsapp, { body: 'Hola' });

  assert.equal(sent.status, 500);
  assert.equal(await isBotPaused('whatsapp', CUSTOMER), true);
});

test('the admin can take the chat without writing and give it back to the bot', async () => {
  const taken = await call(conversationControlController.updateControl, whatsapp, { mode: 'human' });
  assert.equal(taken.status, 200);
  assert.equal(taken.body.mode, 'human');
  assert.equal(typeof taken.body.resumeAt, 'string');

  const released = await call(conversationControlController.updateControl, whatsapp, { mode: 'bot' });
  assert.deepEqual(released, { status: 200, body: { mode: 'bot', resumeAt: null } });
  assert.equal(await isBotPaused('whatsapp', CUSTOMER), false);
});

test('an expired takeover reads as the bot answering', async () => {
  await takeControl('whatsapp', CUSTOMER, new Date(Date.now() - HUMAN_CONTROL_MS - 1000));

  assert.deepEqual(await call(conversationControlController.getControl, whatsapp), { status: 200, body: { mode: 'bot', resumeAt: null } });
});

test('only WhatsApp numbers can be taken for now, with a valid mode', async () => {
  const instagram = await call(conversationControlController.updateControl, { platform: 'instagram', platform_id: 'ig-1' }, { mode: 'human' });
  assert.equal(instagram.status, 400);
  assert.equal((await call(conversationControlController.getControl, { platform: 'instagram', platform_id: 'ig-1' })).status, 400);

  const notANumber = await call(conversationControlController.updateControl, { platform: 'whatsapp', platform_id: 'abc' }, { mode: 'human' });
  assert.equal(notANumber.status, 400);

  const invalid = await call(conversationControlController.updateControl, whatsapp, { mode: 'robot' });
  assert.equal(invalid.status, 400);
  assert.equal(await ConversationControl.countDocuments(), 0);
});
