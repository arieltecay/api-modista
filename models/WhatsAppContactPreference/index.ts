import { Schema, model } from 'mongoose';

const schema = new Schema({
  phone: { type: String, required: true, unique: true },
  optedInAt: { type: Date },
  optInEvidence: { type: String, maxlength: 500 },
  optedOutAt: { type: Date },
}, { timestamps: true });

export default model('WhatsAppContactPreference', schema);
