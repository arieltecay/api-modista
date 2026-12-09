import { Schema, model, Document, PaginateModel, Types } from 'mongoose';
import mongoosePaginate from 'mongoose-paginate-v2';

export interface IPayment {
  _id?: Types.ObjectId;
  amount: number;
  date: Date;
  paymentMethod?: string;
  notes?: string;
}

// Interface para tipar el documento de inscripción
export interface IInscription extends Document {
  nombre: string;
  apellido: string;
  email: string;
  celular: string;
  courseId: string;
  courseTitle: string;
  coursePrice: number;
  paymentStatus: 'pending' | 'paid' | 'partial';
  accessEmailStatus?: 'pending' | 'accepted' | 'failed' | 'unknown';
  accessWhatsAppStatus?: 'pending' | 'accepted' | 'failed' | 'unknown' | 'disabled';
  paymentDate?: Date;
  turnoId?: Types.ObjectId;
  depositAmount?: number;
  depositDate?: Date;
  isReserved?: boolean;
  fechaInscripcion: Date;
  paymentHistory: IPayment[];
  totalPaid: number;
  // MercadoPago
  mpPreferenceId?: string;
  paymentSource?: 'webhook' | 'manual' | 'link_static';
  couponId?: Types.ObjectId;
  couponCode?: string;
  listPrice?: number;
  discountAmount?: number;
  couponConfirmedAt?: Date;
  couponReservedAt?: Date;
  marketingSource?: string;
  utmParams?: Record<string, any>;
  sessionId?: string;
  sourceType: 'app' | 'landing';
  landingPageId?: Types.ObjectId;
  // Meta Conversions API (CAPI) Tracking
  metaMarketingConsent: boolean;
  metaMarketingConsentAt?: Date;
  metaMarketingConsentVersion?: string;
  metaFbc?: string;
  metaFbp?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
  recoveryMessageSent: boolean;
  recoveryMessageAt?: Date;
  whatsappCampaignConsentAt?: Date;
  whatsappCampaignConsentEvidence?: string;
  whatsappCampaignConsentRevokedAt?: Date;
  whatsappCampaignConsentRecordedBy?: string;
  metaPurchaseFiredAt?: Date;
  metaViewContentFiredAt?: Date;
  metaInitiateCheckoutFiredAt?: Date;
  metaLeadFiredAt?: Date;
  reviewRequest?: IReviewRequest;
}

/** Pedido de reseña por mail: una sola invitación por inscripción pagada. */
export interface IReviewRequest {
  /** Sin valor = nunca se pidió. */
  status?: 'sending' | 'sent' | 'failed' | 'bounced' | 'opted_out';
  /** Llave del link `/resena/<token>` (256 bits); `select: false`, nunca sale en listados. */
  token?: string;
  /** Cuándo un envío reservó la inscripción (`sending`); sirve para liberar un envío trabado. */
  claimedAt?: Date;
  /** Envíos intentados del primer pedido (el automático reintenta hasta 3). */
  attempts?: number;
  /** Email de la admin si el envío fue manual. */
  sentBy?: string;
  sentAt?: Date;
  deliveredAt?: Date;
  openedAt?: Date;
  clickedAt?: Date;
  reminderSentAt?: Date;
  reviewedAt?: Date;
}

// Interface para el modelo con paginación
interface IInscriptionModel extends PaginateModel<IInscription> { }

// Subdocumento para el historial de pagos (aditivo)
const PaymentSchema = new Schema<IPayment>({
  amount: { type: Number, required: true },
  date: { type: Date, default: Date.now },
  paymentMethod: { type: String, trim: true },
  notes: { type: String, trim: true },
});


const InscriptionSchema = new Schema<IInscription>({
  nombre: {
    type: String,
    required: [true, 'El nombre es obligatorio'],
    trim: true,
  },
  apellido: {
    type: String,
    required: [true, 'El apellido es obligatorio'],
    trim: true,
  },
  email: {
    type: String,
    required: [true, 'El email es obligatorio'],
    trim: true,
    unique: false,
    match: [
      /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
      'Por favor, introduce un email válido',
    ],
  },
  celular: {
    type: String,
    required: [true, 'El número de celular es obligatorio'],
    trim: true,
  },
  courseId: {
    type: String,
    required: [true, 'El ID del curso es obligatorio'],
    trim: true,
  },
  courseTitle: {
    type: String,
    required: [true, 'El título del curso es obligatorio'],
    trim: true,
  },
  coursePrice: {
    type: Number,
    required: [true, 'El precio del curso es obligatorio'],
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'paid', 'partial'],
    default: 'pending',
  },
  accessEmailStatus: { type: String, enum: ['pending', 'accepted', 'failed', 'unknown'] },
  accessWhatsAppStatus: { type: String, enum: ['pending', 'accepted', 'failed', 'unknown', 'disabled'] },
  paymentDate: {
    type: Date,
  },
  turnoId: {
    type: Schema.Types.ObjectId,
    ref: 'Turno',
    required: false,
  },
  depositAmount: {
    type: Number,
    default: 0,
  },
  depositDate: {
    type: Date,
  },
  isReserved: {
    type: Boolean,
    default: false,
  },
  fechaInscripcion: {
    type: Date,
    default: Date.now,
  },
  sourceType: {
    type: String,
    enum: ['app', 'landing'],
    default: 'app',
    index: true
  },
  landingPageId: {
    type: Schema.Types.ObjectId,
    ref: 'LandingPage',
    required: false,
    index: true
  },
  // Atribución de Marketing
  marketingSource: {
    type: String,
    default: 'organic',
    trim: true
  },
  utmParams: {
    type: Schema.Types.Mixed,
    default: {}
  },
  sessionId: {
    type: String,
    default: null,
    index: true,
  },
  // Meta Conversions API (CAPI) Tracking
  metaMarketingConsent: {
    type: Boolean,
    default: false,
  },
  metaMarketingConsentAt: {
    type: Date,
    default: null,
  },
  metaMarketingConsentVersion: {
    type: String,
    default: null,
  },
  metaFbc: {
    type: String,
    default: null
  },
  metaFbp: {
    type: String,
    default: null
  },
  clientIpAddress: {
    type: String,
    default: null
  },
  clientUserAgent: {
    type: String,
    default: null
  },
  eventSourceUrl: {
    type: String,
    default: null
  },
  recoveryMessageSent: {
    type: Boolean,
    default: false
  },
  recoveryMessageAt: {
    type: Date,
    default: null
  },
  whatsappCampaignConsentAt: { type: Date },
  whatsappCampaignConsentEvidence: { type: String, maxlength: 500 },
  whatsappCampaignConsentRevokedAt: { type: Date },
  whatsappCampaignConsentRecordedBy: { type: String },
  metaPurchaseFiredAt: { type: Date, default: null, index: true },
  metaViewContentFiredAt: { type: Date, default: null },
  metaInitiateCheckoutFiredAt: { type: Date, default: null },
  metaLeadFiredAt: { type: Date, default: null },
  // Nuevo campo de historial de pagos
  paymentHistory: {
    type: [PaymentSchema],
    default: [],
  },
  // MercadoPago
  mpPreferenceId: {
    type: String,
    default: null,
  },
  paymentSource: {
    type: String,
    enum: ['webhook', 'manual', 'link_static'],
    default: null,
  },
  // Cupón de descuento: `coursePrice` queda como precio final; `listPrice` es el de lista.
  couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', index: true },
  couponCode: { type: String },
  listPrice: { type: Number },
  discountAmount: { type: Number },
  // Se setea una sola vez al confirmar el uso (pago aprobado); es el candado de idempotencia.
  couponConfirmedAt: { type: Date },
  // Desde cuándo el cupón reserva un lugar (60 min); se renueva al reintentar el pago.
  couponReservedAt: { type: Date },
  // Pedido de reseña (ver services/Reviews): se crea al emitir el token, no por defecto.
  reviewRequest: {
    status: { type: String, enum: ['sending', 'sent', 'failed', 'bounced', 'opted_out'] },
    token: { type: String, select: false },
    claimedAt: { type: Date },
    attempts: { type: Number },
    sentBy: { type: String },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
    openedAt: { type: Date },
    clickedAt: { type: Date },
    reminderSentAt: { type: Date },
    reviewedAt: { type: Date },
  },
}, {
  // Habilitar campos virtuales para que se incluyan en las respuestas JSON
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual para calcular el total pagado (aditivo)
InscriptionSchema.virtual('totalPaid').get(function() {
  if (this.paymentHistory && this.paymentHistory.length > 0) {
    return this.paymentHistory.reduce((total, payment) => total + payment.amount, 0);
  }
  // Fallback al depositAmount si no hay historial, para datos antiguos
  return this.depositAmount || 0;
});


// Índices para optimizar consultas
InscriptionSchema.index({ paymentStatus: 1, fechaInscripcion: -1 });
InscriptionSchema.index({ nombre: 1, apellido: 1, email: 1 });

InscriptionSchema.index({ email: 1, courseId: 1 }, { unique: true });
InscriptionSchema.index(
  { 'reviewRequest.token': 1 },
  { unique: true, partialFilterExpression: { 'reviewRequest.token': { $type: 'string' } } }
);

InscriptionSchema.plugin(mongoosePaginate);

const Inscription = model<IInscription, IInscriptionModel>('Inscription', InscriptionSchema);

export default Inscription;
