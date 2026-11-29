export type ControlPlatform = 'whatsapp' | 'instagram';

/** What the bot and the admin need to know: `resumeAt` is null whenever the bot answers. */
export interface ConversationControlView {
  mode: 'bot' | 'human';
  resumeAt: Date | null;
}
