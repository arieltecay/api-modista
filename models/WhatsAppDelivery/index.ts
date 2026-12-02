import mongoose, { Schema } from 'mongoose';
import type { WhatsAppDeliveryDocument } from './types.js';

const WhatsAppDeliverySchema = new Schema<WhatsAppDeliveryDocument>({
  wamid: { type: String, required: true },
  kind: { type: String, enum: ['text', 'template', 'unknown'], required: true },
  sentAt: { type: Date, required: true },
  templateName: { type: String },
  deliveredAt: { type: Date },
  readAt: { type: Date },
  failedAt: { type: Date },
  error: { _id: false, code: Number, title: String },
  pricing: { _id: false, category: String, type: { type: String }, pricingModel: String, billable: Boolean },
}, { timestamps: true });

WhatsAppDeliverySchema.index({ wamid: 1 }, { unique: true });
WhatsAppDeliverySchema.index({ sentAt: 1 });

export default mongoose.model<WhatsAppDeliveryDocument>('WhatsAppDelivery', WhatsAppDeliverySchema);
