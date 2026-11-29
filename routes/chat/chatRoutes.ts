import { Router } from 'express';
import * as chatController from '../../controllers/chat/chatController.js';
import * as botInstructionController from '../../controllers/chat/botInstructionController.js';
import * as botEnrollmentConfigController from '../../controllers/chat/botEnrollmentConfigController.js';
import { conversationControlController } from '../../controllers/ConversationControl/index.js';
import { authenticateToken, requireAdmin } from '../../middleware/authMiddleware.js';

const router = Router();

// Rutas de supervisión de chat
router.get('/', authenticateToken, chatController.getChats);
router.post('/read-all', authenticateToken, chatController.markAllAsRead);
router.get('/:platform/:platform_id', authenticateToken, chatController.getMessagesByPlatform);
router.post('/:platform/:platform_id/read', authenticateToken, chatController.markAsRead);
// Escribir como Modista también pausa a Mila: solo admin.
router.post('/:platform/:platform_id/messages', authenticateToken, requireAdmin, chatController.sendMessage);
router.get('/:platform/:platform_id/control', authenticateToken, requireAdmin, conversationControlController.getControl);
router.put('/:platform/:platform_id/control', authenticateToken, requireAdmin, conversationControlController.updateControl);
router.delete('/:platform/:platform_id/clear', authenticateToken, requireAdmin, chatController.clearChatHistory);
router.delete('/messages/:id', authenticateToken, requireAdmin, chatController.deleteMessage);

// Rutas de entrenamiento (Instrucciones)
router.get('/instructions', authenticateToken, requireAdmin, botInstructionController.getInstructions);
router.post('/instructions', authenticateToken, requireAdmin, botInstructionController.createInstruction);
router.put('/instructions/:id', authenticateToken, requireAdmin, botInstructionController.updateInstruction);
router.delete('/instructions/:id', authenticateToken, requireAdmin, botInstructionController.deleteInstruction);

// Consulta de inscripciones del bot (interruptor de WhatsApp y textos)
router.get('/enrollment-config', authenticateToken, requireAdmin, botEnrollmentConfigController.getEnrollmentConfig);
router.put('/enrollment-config', authenticateToken, requireAdmin, botEnrollmentConfigController.saveEnrollmentConfig);

export default router;

