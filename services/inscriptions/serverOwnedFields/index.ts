import type { ServerOwnedFields } from './types.js';

/**
 * Inscription fields only the server writes (payment, notifications, campaigns, Meta, reviews).
 * Spread after the public body so a request can never send them: with `paymentStatus: 'paid'`
 * anyone could pass as a buyer, and with `reviewRequest.token` choose their own review link.
 */
export const SERVER_OWNED_FIELDS: ServerOwnedFields = {
  _id: undefined,
  fechaInscripcion: undefined,
  paymentStatus: undefined,
  paymentDate: undefined,
  paymentHistory: undefined,
  paymentSource: undefined,
  depositAmount: undefined,
  depositDate: undefined,
  isReserved: undefined,
  mpPreferenceId: undefined,
  accessEmailStatus: undefined,
  accessWhatsAppStatus: undefined,
  recoveryMessageSent: undefined,
  recoveryMessageAt: undefined,
  whatsappCampaignConsentAt: undefined,
  whatsappCampaignConsentEvidence: undefined,
  whatsappCampaignConsentRevokedAt: undefined,
  whatsappCampaignConsentRecordedBy: undefined,
  metaPurchaseFiredAt: undefined,
  metaViewContentFiredAt: undefined,
  metaInitiateCheckoutFiredAt: undefined,
  metaLeadFiredAt: undefined,
  reviewRequest: undefined,
};
