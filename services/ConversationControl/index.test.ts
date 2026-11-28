import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import ConversationControl from '../../models/ConversationControl/index.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';
import { HUMAN_CONTROL_MS, getControl, isBotPaused, releaseControl, takeControl } from './index.js';

let stopDb: () => Promise<void>;
before(async () => {
  stopDb = await startTestDb();
  await ConversationControl.init();
});
after(async () => stopDb());
beforeEach(async () => { await ConversationControl.deleteMany({}); });

const NOW = new Date('2026-11-28T12:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

test('a conversation nobody took is answered by the bot', async () => {
  assert.deepEqual(await getControl('whatsapp', '5493815550000', NOW), { mode: 'bot', resumeAt: null });
  assert.equal(await isBotPaused('whatsapp', '5493815550000', NOW), false);
});

test('taking control pauses the bot for 12 hours', async () => {
  const control = await takeControl('whatsapp', '5493815550000', NOW);

  assert.deepEqual(control, { mode: 'human', resumeAt: later(HUMAN_CONTROL_MS) });
  assert.equal(HUMAN_CONTROL_MS, 12 * 60 * 60 * 1000);
  assert.equal(await isBotPaused('whatsapp', '5493815550000', later(HUMAN_CONTROL_MS - 1)), true);
});

test('the bot comes back by itself once the 12 hours pass', async () => {
  await takeControl('whatsapp', '5493815550000', NOW);

  assert.equal(await isBotPaused('whatsapp', '5493815550000', later(HUMAN_CONTROL_MS)), false);
  assert.deepEqual(await getControl('whatsapp', '5493815550000', later(HUMAN_CONTROL_MS)), { mode: 'bot', resumeAt: null });
});

test('each new manual reply restarts the 12 hours', async () => {
  await takeControl('whatsapp', '5493815550000', NOW);
  const renewed = await takeControl('whatsapp', '5493815550000', later(60_000));

  assert.deepEqual(renewed.resumeAt, later(60_000 + HUMAN_CONTROL_MS));
  assert.equal(await ConversationControl.countDocuments(), 1);
});

test('giving control back makes the bot answer again right away', async () => {
  await takeControl('whatsapp', '5493815550000', NOW);

  assert.deepEqual(await releaseControl('whatsapp', '5493815550000'), { mode: 'bot', resumeAt: null });
  assert.equal(await isBotPaused('whatsapp', '5493815550000', NOW), false);
});

test('the same WhatsApp number with or without the mobile 9 is one conversation', async () => {
  await takeControl('whatsapp', '54381 555-0000', NOW);

  assert.equal(await isBotPaused('whatsapp', '5493815550000', NOW), true);
});

test('control is kept per channel', async () => {
  await takeControl('whatsapp', '123', NOW);

  assert.equal(await isBotPaused('instagram', '123', NOW), false);
});
