import type { Request, Response } from 'express';
import { z } from 'zod';
import { getControl, releaseControl, takeControl } from '../../services/ConversationControl/index.js';
import type { ConversationControlView } from '../../services/ConversationControl/types.js';

/** Instagram comes in a later phase: for now only WhatsApp conversations can be taken. */
const controlParams = z.object({ platform: z.literal('whatsapp'), platform_id: z.string().regex(/^\+?\d{8,15}$/) });
const controlBody = z.object({ mode: z.enum(['bot', 'human']) });

const toView = (control: ConversationControlView) => ({ mode: control.mode, resumeAt: control.resumeAt?.toISOString() ?? null });

export const conversationControlController = {
  /** Who answers this conversation now and, if it is a person, when the bot comes back. */
  getControl: async (req: Request, res: Response): Promise<void> => {
    const params = controlParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: 'Solo se puede tomar el control de números de WhatsApp' });
      return;
    }
    res.status(200).json(toView(await getControl('whatsapp', params.data.platform_id)));
  },

  /** `human` pauses the bot for 12 h (restarted by every manual reply); `bot` gives it back right away. */
  updateControl: async (req: Request, res: Response): Promise<void> => {
    const params = controlParams.safeParse(req.params);
    const body = controlBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: params.success ? 'Datos inválidos: mode' : 'Solo se puede tomar el control de números de WhatsApp' });
      return;
    }
    const { platform_id } = params.data;
    const control = body.data.mode === 'human' ? await takeControl('whatsapp', platform_id) : await releaseControl('whatsapp', platform_id);
    res.status(200).json(toView(control));
  },
};
