import mongoose, { Schema } from 'mongoose';
import type { ConversationControlDocument } from './types.js';

const ConversationControlSchema = new Schema<ConversationControlDocument>({
  platform: { type: String, enum: ['whatsapp', 'instagram'], required: true },
  platformId: { type: String, required: true },
  mode: { type: String, enum: ['bot', 'human'], required: true },
  resumeAt: { type: Date },
}, { timestamps: true });

ConversationControlSchema.index({ platform: 1, platformId: 1 }, { unique: true });

export default mongoose.model<ConversationControlDocument>('ConversationControl', ConversationControlSchema);
