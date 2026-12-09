/** Every server-owned inscription field, forced to undefined so Mongoose applies its default. */
export interface ServerOwnedFields {
  _id: undefined;
  fechaInscripcion: undefined;
  paymentStatus: undefined;
  paymentDate: undefined;
  paymentHistory: undefined;
  paymentSource: undefined;
  depositAmount: undefined;
  depositDate: undefined;
  isReserved: undefined;
  mpPreferenceId: undefined;
  accessEmailStatus: undefined;
  accessWhatsAppStatus: undefined;
  recoveryMessageSent: undefined;
  recoveryMessageAt: undefined;
  whatsappCampaignConsentAt: undefined;
  whatsappCampaignConsentEvidence: undefined;
  whatsappCampaignConsentRevokedAt: undefined;
  whatsappCampaignConsentRecordedBy: undefined;
  metaPurchaseFiredAt: undefined;
  metaViewContentFiredAt: undefined;
  metaInitiateCheckoutFiredAt: undefined;
  metaLeadFiredAt: undefined;
  reviewRequest: undefined;
}
