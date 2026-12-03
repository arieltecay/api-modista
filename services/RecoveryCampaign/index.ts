import axios from 'axios';
import Inscription from '../../models/Inscription.js';
import RecoveryCampaign from '../../models/RecoveryCampaign/index.js';
import WhatsAppContactPreference from '../../models/WhatsAppContactPreference/index.js';
import { sendWhatsAppTemplate, getWhatsAppTemplates } from '../whatsapp-official-service.js';
import { toWhatsAppNumber } from '../../utils/whatsappNumber.js';
import { isEligible } from './eligibility.js';
import { withDeadline } from './deadline.js';
import { hasContactPermission } from './permission.js';
import { isWithinSendingWindow } from './sendingWindow/index.js';

const recentCutoff = () => new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

export const listCandidates = async (course?: string, page = 1) => {
  const safeCourse = course?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const filter = { paymentStatus: 'pending', recoveryMessageSent: false, fechaInscripcion: { $gte: recentCutoff() }, ...(safeCourse ? { courseTitle: { $regex: safeCourse, $options: 'i' } } : {}) };
  const [rows, total] = await Promise.all([
    Inscription.find(filter).select('nombre apellido celular courseTitle courseId fechaInscripcion whatsappCampaignConsentAt whatsappCampaignConsentRevokedAt').sort({ fechaInscripcion: -1 }).skip((page - 1) * 20).limit(20).lean(),
    Inscription.countDocuments(filter),
  ]);
  const phones = rows.map(row => toWhatsAppNumber(row.celular));
  const preferences = await WhatsAppContactPreference.find({ phone: { $in: phones } }).lean();
  const byPhone = new Map(preferences.map(preference => [preference.phone, preference]));
  return { rows: rows.map(row => ({ ...row, contactPermission: hasContactPermission(byPhone.get(toWhatsAppNumber(row.celular)) ?? null) })), total, page };
};

export const recordConsent = async (id: string, evidence: string, adminId: string) => {
  const existing = await Inscription.findById(id);
  if (!existing) throw new Error('Inscripción inexistente');
  const at = new Date();
  await WhatsAppContactPreference.updateOne({ phone: toWhatsAppNumber(existing.celular) }, { $set: { optedInAt: at, optInEvidence: evidence } }, { upsert: true });
  const row = await Inscription.findByIdAndUpdate(id, { $set: { whatsappCampaignConsentAt: at, whatsappCampaignConsentEvidence: evidence, whatsappCampaignConsentRecordedBy: adminId }, $unset: { whatsappCampaignConsentRevokedAt: '' } }, { new: true });
  if (!row) throw new Error('Inscripción inexistente');
  return row;
};
export const revokeConsent = async (id: string) => {
  const existing = await Inscription.findById(id);
  if (!existing) throw new Error('Inscripción inexistente');
  await WhatsAppContactPreference.updateOne({ phone: toWhatsAppNumber(existing.celular) }, { $set: { optedOutAt: new Date() } }, { upsert: true });
  const row = await Inscription.findByIdAndUpdate(id, { $set: { whatsappCampaignConsentRevokedAt: new Date() } }, { new: true });
  if (!row) throw new Error('Inscripción inexistente');
};

export const createCampaign = async (ids: string[], templateName: string, languageCode: string, createdBy: string) => {
  const templates = await getWhatsAppTemplates();
  if (templateName !== 'recordatorio_inscripcion_v1' || !templates.some((template: { name: string; status?: string; language?: string }) => template.name === templateName && template.status === 'APPROVED' && template.language === languageCode)) throw new Error('La plantilla de recuperación no está aprobada');
  const rows = await Inscription.find({ _id: { $in: ids }, paymentStatus: 'pending' });
  if (rows.length !== ids.length || rows.some(row => !isEligible(row, new Date()))) throw new Error('Hay destinatarios que ya no son elegibles');
  const phones = rows.map(row => toWhatsAppNumber(row.celular));
  if (new Set(phones).size !== phones.length) throw new Error('Hay celulares repetidos');
  const preferences = await WhatsAppContactPreference.find({ phone: { $in: phones } }).lean();
  const allowed = new Set(preferences.filter(hasContactPermission).map(preference => preference.phone));
  if (phones.some(phone => !allowed.has(phone))) throw new Error('Falta permiso vigente para algún celular');
  return RecoveryCampaign.create({ templateName, languageCode, createdBy, recipients: rows.map(row => ({ inscriptionId: row._id, status: 'pending' })) });
};

export const listCampaigns = () => RecoveryCampaign.find().sort({ createdAt: -1 }).limit(20).lean();
export const estimateCost = async (count: number, templateName: string, languageCode: string) => {
  const token = process.env.META_ACCESS_TOKEN;
  const waba = process.env.META_WABA_ID;
  if (!token || !waba) return { available: false as const };
  const end = Math.floor(Date.now() / 1000);
  const start = end - 30 * 24 * 60 * 60;
  try {
    const templates = await getWhatsAppTemplates();
    const template = templates.find((item: { name: string; language: string; status: string }) => item.name === templateName && item.language === languageCode && item.status === 'APPROVED');
    if (!template) return { available: false as const };
    const fields = `currency,pricing_analytics.start(${start}).end(${end}).granularity(DAILY).dimensions(PRICING_CATEGORY,PRICING_TYPE)`;
    const response = await axios.get(`https://graph.facebook.com/v21.0/${waba}`, { params: { fields }, headers: { Authorization: `Bearer ${token}` }, timeout: 8000 });
    const points = (response.data.pricing_analytics?.data ?? []).flatMap((item: { data_points?: Array<{ pricing_category?: string; volume?: number; cost?: number }> }) => item.data_points ?? []);
    const marketing = points.filter((point: { pricing_category?: string }) => point.pricing_category === template.category);
    const volume = marketing.reduce((sum: number, point: { volume?: number }) => sum + (point.volume ?? 0), 0);
    const cost = marketing.reduce((sum: number, point: { cost?: number }) => sum + (point.cost ?? 0), 0);
    return volume > 0 && response.data.currency ? { available: true as const, currency: response.data.currency as string, amount: Math.round(cost / volume * count * 100) / 100, basedOn: volume } : { available: false as const };
  } catch { return { available: false as const }; }
};
export const setCampaignPaused = (id: string, paused: boolean) => RecoveryCampaign.findOneAndUpdate({ _id: id, status: paused ? 'running' : 'paused' }, { $set: { status: paused ? 'paused' : 'running' } }, { new: true });

/** An uncertain in-flight send remains in needs_review; it is never retried blindly. Outside the sending window it does nothing. */
export const processCampaignBatch = async (send = sendWhatsAppTemplate, timeoutMs = 15_000, now = new Date()) => {
  if (!isWithinSendingWindow(now)) return { processed: 0 };
  const campaign = await RecoveryCampaign.findOneAndUpdate({ status: 'running', leaseUntil: { $lte: now }, 'recipients.status': 'pending' }, { $set: { leaseUntil: new Date(now.getTime() + 15 * 60_000) } }, { sort: { createdAt: 1 }, new: true });
  if (!campaign) {
    const stale = await RecoveryCampaign.findOne({ status: 'running', leaseUntil: { $lte: now }, 'recipients.status': { $ne: 'pending' } }).sort({ createdAt: 1 });
    if (stale) await RecoveryCampaign.findOneAndUpdate({ _id: stale._id, status: 'running', leaseUntil: { $lte: now }, 'recipients.status': { $ne: 'pending' } }, { $set: { status: stale.recipients.some(row => row.status === 'processing' || row.status === 'failed') ? 'needs_review' : 'complete' } });
    return { processed: 0 };
  }
  let processed = 0;
  try {
    for (const recipient of campaign.recipients) {
      if (processed >= 10 || campaign.status !== 'running') break;
      if (recipient.status !== 'pending') continue;
      const current = await RecoveryCampaign.findById(campaign._id).select('status');
      if (current?.status !== 'running') break;
      const inscription = await Inscription.findById(recipient.inscriptionId);
      const rowEligible = Boolean(inscription && isEligible(inscription, new Date()));
      const preference = rowEligible && inscription ? await WhatsAppContactPreference.findOne({ phone: toWhatsAppNumber(inscription.celular) }).lean() : null;
      if (!inscription || !rowEligible || !hasContactPermission(preference)) {
        recipient.status = 'skipped'; recipient.reason = 'Ya no es elegible'; await campaign.save(); processed++; continue;
      }
      // Persist before calling Meta: a crash cannot cause an automatic duplicate.
      recipient.status = 'processing'; recipient.attemptedAt = new Date(); await campaign.save();
      const claimed = await Inscription.findOneAndUpdate({ _id: inscription._id, paymentStatus: 'pending', recoveryMessageSent: false, whatsappCampaignConsentAt: { $exists: true }, whatsappCampaignConsentEvidence: { $exists: true, $ne: '' }, whatsappCampaignConsentRevokedAt: { $exists: false } }, { $set: { recoveryMessageSent: true, recoveryMessageAt: new Date() } });
      if (!claimed) { recipient.status = 'skipped'; recipient.reason = 'Ya no es elegible'; await campaign.save(); processed++; continue; }
      const components = [{ type: 'body', parameters: [
        { type: 'text', parameter_name: 'nombre_alumno', text: inscription.nombre },
        { type: 'text', parameter_name: 'nombre_curso', text: inscription.courseTitle },
      ] }];
      const sent = await withDeadline(send(inscription.celular, campaign.templateName, components, campaign.languageCode), timeoutMs);
      recipient.status = sent ? 'sent' : 'failed';
      if (!sent) recipient.reason = 'Entrega incierta; requiere revisión manual antes de cualquier reintento';
      await campaign.save(); processed++;
    }
    const latest = await RecoveryCampaign.findById(campaign._id).select('status');
    if (latest?.status === 'running' && !campaign.recipients.some(row => row.status === 'pending')) campaign.status = campaign.recipients.some(row => row.status === 'processing' || row.status === 'failed') ? 'needs_review' : 'complete';
    return { processed };
  } finally {
    campaign.leaseUntil = new Date(0);
    await campaign.save();
  }
};
