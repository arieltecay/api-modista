import { Schema, model, type InferSchemaType } from 'mongoose';

const recipientSchema = new Schema({
  inscriptionId: { type: Schema.Types.ObjectId, required: true },
  status: { type: String, enum: ['pending', 'processing', 'sent', 'failed', 'skipped'], default: 'pending', required: true },
  reason: { type: String },
  attemptedAt: { type: Date },
}, { _id: false });

const campaignSchema = new Schema({
  templateName: { type: String, required: true },
  languageCode: { type: String, required: true },
  status: { type: String, enum: ['running', 'paused', 'complete', 'needs_review'], default: 'running', required: true },
  recipients: { type: [recipientSchema], required: true },
  leaseUntil: { type: Date, default: () => new Date(0) },
  createdBy: { type: String, required: true },
}, { timestamps: true });

campaignSchema.index({ status: 1, leaseUntil: 1 });
export type RecoveryCampaignDocument = InferSchemaType<typeof campaignSchema>;
export default model('RecoveryCampaign', campaignSchema);
