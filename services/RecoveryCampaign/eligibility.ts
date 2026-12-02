export interface RecoveryCandidate {
  paymentStatus: string;
  recoveryMessageSent: boolean;
  whatsappCampaignConsentAt?: Date;
  whatsappCampaignConsentEvidence?: string;
  whatsappCampaignConsentRevokedAt?: Date;
  fechaInscripcion: Date;
  celular: string;
}

export const isEligible = (row: RecoveryCandidate, now: Date): boolean =>
  row.paymentStatus === 'pending' &&
  !row.recoveryMessageSent &&
  Boolean(row.whatsappCampaignConsentAt && row.whatsappCampaignConsentEvidence?.trim() && /^\d{10,15}$/.test(row.celular.replace(/\D/g, ''))) &&
  !row.whatsappCampaignConsentRevokedAt &&
  row.fechaInscripcion >= new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
