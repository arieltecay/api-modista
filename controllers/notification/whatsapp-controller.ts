import crypto from 'crypto';
import { Request, Response } from 'express';
import { MetaWhatsAppWebhookPayload } from '../../types/whatsapp-official.js';
import { generateAIResponse } from '../../services/gemini-service.js';
import { answerEnrollmentMessage } from '../../services/BotEnrollment/index.js';
import { getWhatsAppFixedReply } from '../../services/BotReplyPolicy/index.js';
import { processBotWebhookMessage } from '../../services/BotWebhookEvent/index.js';
import { isBotPaused } from '../../services/ConversationControl/index.js';
import { sendWhatsAppMessage } from '../../services/whatsapp-official-service.js';
import { applyStatuses } from '../../services/WhatsAppDelivery/index.js';
import ConversationMessage from '../../models/ConversationMessage.js';
import { logger } from '../../services/logger.js';
import { 
  handlePurchaseIntent, 
  handlePaymentConfirmation, 
  handleCvuCopy, 
  handleAliasCopy,
  isPurchaseIntent,
  isPaymentConfirmation 
} from '../../services/whatsapp/whatsapp-bot-service.js';

export const verifyWebhook = (req: Request, res: Response) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === process.env.META_VERIFY_TOKEN) {
      logger.info('Webhook de WhatsApp verificado con éxito');
      res.status(200).send(challenge);
    } else {
      logger.warn('Intento de verificación de webhook fallido: Token inválido');
      res.sendStatus(403);
    }
  }
};

export const handleWebhook = async (req: Request, res: Response) => {
  try {
    const signature = req.headers['x-hub-signature-256'];
    if (!process.env.META_APP_SECRET) return res.sendStatus(503);
    if (typeof signature !== 'string' || !req.rawBody || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return res.sendStatus(401);
    const signatureHash = signature.slice('sha256='.length);
    const expectedHash = crypto
      .createHmac('sha256', process.env.META_APP_SECRET)
      .update(req.rawBody)
      .digest();

    if (!crypto.timingSafeEqual(Buffer.from(signatureHash, 'hex'), expectedHash)) {
      logger.warn('⚠️ Validación de firma HMAC fallida en Webhook de WhatsApp');
      return res.sendStatus(401);
    }

    const body: MetaWhatsAppWebhookPayload = req.body;

    if (body.object === 'whatsapp_business_account') {
      for (const entry of body.entry) {
        for (const change of entry.changes) {
          const value = change.value;
          
          if (value.messages) {
            for (const message of value.messages) {
              await processBotWebhookMessage('whatsapp', message.id, async () => {
                const from = message.from;
              
                if (message.type === 'button' && message.button) {
                  const buttonText = message.button.text;
                  // Queda en el panel como entrante: con el bot pausado es lo único que ve el admin.
                  await ConversationMessage.updateOne(
                    { platform: 'whatsapp', externalMessageId: message.id },
                    { $setOnInsert: { platform_id: from, body: `[Botón] ${buttonText}`, direction: 'inbound', status: 'delivered' } },
                    { upsert: true },
                  );
                  if (await isBotPaused('whatsapp', from)) return;
                
                  if (buttonText === 'Copiar CVU') {
                    await handleCvuCopy(from);
                    return;
                  }
                
                  if (buttonText === 'Copiar Alias') {
                    await handleAliasCopy(from);
                    return;
                  }
                }

                const textBody = message.text?.body;
              
                if (textBody) {
                  await ConversationMessage.updateOne(
                    { platform: 'whatsapp', externalMessageId: message.id },
                    { $setOnInsert: { platform_id: from, body: textBody, direction: 'inbound', status: 'delivered' } },
                    { upsert: true },
                  );

                  // Una persona atiende el chat: el mensaje queda sin leer en el panel y el bot no responde.
                  if (await isBotPaused('whatsapp', from)) return;

                  const enrollmentAnswer = await answerEnrollmentMessage('whatsapp', from, textBody);
                  if (enrollmentAnswer) {
                    const sent = await sendWhatsAppMessage(from, enrollmentAnswer);
                    if (!sent) throw new Error('No se pudo entregar la respuesta de inscripción por WhatsApp');
                    return;
                  }

                  const fixedReply = await getWhatsAppFixedReply(textBody);
                  if (fixedReply) {
                    const sent = await sendWhatsAppMessage(from, fixedReply);
                    if (!sent) throw new Error('No se pudo entregar la respuesta fija por WhatsApp');
                    return;
                  }

                  if (isPaymentConfirmation(textBody)) {
                    await handlePaymentConfirmation(from);
                    return;
                  }

                  if (isPurchaseIntent(textBody)) {
                    await handlePurchaseIntent(from);
                    return;
                  }
                
                  const aiResponse = await generateAIResponse(textBody, from, 'whatsapp');
                  // Gemini tarda unos segundos: si en ese tiempo alguien tomó el chat, no se le pisa.
                  if (await isBotPaused('whatsapp', from)) return;
                  const sent = await sendWhatsAppMessage(from, aiResponse);

                  if (!sent) throw new Error('No se pudo entregar la respuesta de Gemini por WhatsApp');
                }
              });
            }
          }

          if (value.statuses) {
            for (const status of value.statuses) {
              if (status.status === 'failed') {
                logger.error(`[WhatsApp] Error en mensaje ${status.id}`, { errors: status.errors });
              }
            }
            // A lost status only costs a number on the dashboard: answering 500 would make Meta resend the whole batch.
            await applyStatuses(value.statuses).catch((error: unknown) => {
              logger.error('[WhatsApp] No se pudieron guardar los estados de mensajes', { message: error instanceof Error ? error.message : String(error) });
            });
          }
        }
      }
      res.status(200).send('EVENT_RECEIVED');
    } else {
      logger.warn('Webhook recibido con objeto no reconocido:', { object: body.object });
      res.sendStatus(404);
    }
  } catch (error: any) {
    logger.error('Error procesando Webhook de Meta:', { message: error.message, stack: error.stack });
    res.sendStatus(500);
  }
};
