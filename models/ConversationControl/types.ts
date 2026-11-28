/** Who answers a conversation. Absent document = the bot. */
export interface ConversationControlDocument {
  platform: 'whatsapp' | 'instagram';
  /** Canonical id of the person: for WhatsApp, digits without the mobile 9 after 54. */
  platformId: string;
  mode: 'bot' | 'human';
  /** While `mode` is `human`, the bot stays quiet until this moment. */
  resumeAt?: Date;
}
