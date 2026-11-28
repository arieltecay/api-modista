import ConversationControl from '../../models/ConversationControl/index.js';
import { toWhatsAppNumber } from '../../utils/whatsappNumber.js';
import type { ControlPlatform, ConversationControlView } from './types.js';

/** A manual reply keeps the bot quiet this long; each new reply starts it over. */
export const HUMAN_CONTROL_MS = 12 * 60 * 60 * 1000;

const BOT_CONTROL: ConversationControlView = { mode: 'bot', resumeAt: null };

/** The same WhatsApp person arrives as 549… (Meta) and may be stored as 54…: both are one conversation. */
const toPlatformId = (platform: ControlPlatform, platformId: string) =>
  platform === 'whatsapp' ? toWhatsAppNumber(platformId) : platformId;

/** Expiry is read, not scheduled: once `resumeAt` passes, the conversation is back with the bot. */
export const getControl = async (platform: ControlPlatform, platformId: string, now = new Date()): Promise<ConversationControlView> => {
  const control = await ConversationControl.findOne({ platform, platformId: toPlatformId(platform, platformId) })
    .select('mode resumeAt').lean();
  if (control?.mode !== 'human' || !control.resumeAt || control.resumeAt <= now) return BOT_CONTROL;
  return { mode: 'human', resumeAt: control.resumeAt };
};

export const isBotPaused = async (platform: ControlPlatform, platformId: string, now = new Date()) =>
  (await getControl(platform, platformId, now)).mode === 'human';

export const takeControl = async (platform: ControlPlatform, platformId: string, now = new Date()): Promise<ConversationControlView> => {
  const resumeAt = new Date(now.getTime() + HUMAN_CONTROL_MS);
  await ConversationControl.updateOne(
    { platform, platformId: toPlatformId(platform, platformId) },
    { $set: { mode: 'human', resumeAt } },
    { upsert: true },
  );
  return { mode: 'human', resumeAt };
};

export const releaseControl = async (platform: ControlPlatform, platformId: string): Promise<ConversationControlView> => {
  await ConversationControl.updateOne(
    { platform, platformId: toPlatformId(platform, platformId) },
    { $set: { mode: 'bot' }, $unset: { resumeAt: 1 } },
  );
  return BOT_CONTROL;
};
