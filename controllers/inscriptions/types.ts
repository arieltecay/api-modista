import { IInscription } from '../../models/Inscription.js'; // Importamos la interfaz

// --- Interfaces para tipado ---

export interface CreateInscriptionBody {
  nombre: string;
  apellido: string;
  email: string;
  celular: string;
  courseId: string;
  courseTitle: string;
  coursePrice: number;
  turnoId?: string;
  couponCode?: string;
  sourceType?: 'app' | 'landing';
  landingPageId?: string;
  marketingSource?: string;
  utmParams?: any;
  sessionId?: string;
  metaFbc?: string;
  metaFbp?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
  metaMarketingConsent?: boolean;
}

export interface CreateLandingInscriptionBody {
  fullName: string;
  email: string;
  celular: string;
  courseId: string;
  courseTitle: string;
  coursePrice: number;
  landingPageId: string;
  couponCode?: string;
  marketingSource?: string;
  utmParams?: any;
  sessionId?: string;
  metaFbc?: string;
  metaFbp?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
  eventSourceUrl?: string;
  metaMarketingConsent?: boolean;
}

export interface GetInscriptionsQuery {
  page?: string;
  limit?: string;
  search?: string;
  sortBy?: string;
  sortOrder?: string;
  paymentStatusFilter?: string;
  courseFilter?: string;
  turnoFilter?: string;
  excludeWorkshops?: string; // 'true' | 'false'
}

export interface UpdateDepositBody {
  depositAmount: number;
}

export interface UpdatePaymentStatusBody {
  paymentStatus: 'pending' | 'paid';
  /** Confirmed amount received in this transfer. */
  amount?: number;
}

export interface ExportInscriptionsQuery {
  paymentStatusFilter?: 'all' | 'paid' | 'pending';
  search?: string;
  courseFilter?: string;
  turnoFilter?: string;
  excludeWorkshops?: string; // 'true' | 'false'
}

/** What a create-inscription handler knows when it answers; becomes an enrollment.result line. */
export interface EnrollmentOutcome {
  status: number;
  stage: string;
  inscriptionId?: unknown;
  /** Business message (fixed server text); never set for unexpected errors. */
  reason?: string;
  errorName?: string;
}
