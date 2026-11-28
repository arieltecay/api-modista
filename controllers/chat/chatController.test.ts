import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Request, Response } from 'express';
import { getMessagesByPlatform } from './chatController.js';
import ConversationMessage from '../../models/ConversationMessage.js';
import { startTestDb } from '../../utils/testing/mongoMemoryServer.js';

let stopDb: () => Promise<void>;
before(async () => { stopDb = await startTestDb(); });
after(async () => stopDb());
beforeEach(async () => {
  await ConversationMessage.deleteMany({});
  await ConversationMessage.create({ platform: 'whatsapp', platform_id: '5493815550000', body: 'Hola', direction: 'inbound' });
});

const read = async (query: Record<string, string>) => {
  let payload: unknown;
  const res = { status() { return res; }, json(value: unknown) { payload = value; return res; } } as unknown as Response;
  await getMessagesByPlatform({ params: { platform: 'whatsapp', platform_id: '5493815550000' }, query } as unknown as Request, res);
  return payload as Array<{ body: string }>;
};
const unread = () => ConversationMessage.countDocuments({ isAdminRead: false });

test('opening a conversation marks its messages as read', async () => {
  assert.deepEqual((await read({})).map(message => message.body), ['Hola']);
  assert.equal(await unread(), 0);
});

test('a background refresh returns the messages but leaves them unread for the panel', async () => {
  assert.deepEqual((await read({ markRead: 'false' })).map(message => message.body), ['Hola']);
  assert.equal(await unread(), 1);
});
