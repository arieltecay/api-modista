import type { Request, Response } from 'express';
import { z } from 'zod';
import { createCampaign, estimateCost, listCampaigns, listCandidates, recordConsent, revokeConsent, setCampaignPaused } from '../../services/RecoveryCampaign/index.js';

const createSchema = z.object({ inscriptionIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).min(1).max(100).refine(ids => new Set(ids).size === ids.length), templateName: z.string().min(1), languageCode: z.string().min(2) });
const querySchema = z.object({ course: z.string().trim().max(80).optional(), page: z.coerce.number().int().positive().default(1) });
const consentSchema = z.object({ evidence: z.string().trim().min(10).max(500) });
const idSchema = z.string().regex(/^[a-f\d]{24}$/i);

export const candidates = async (req: Request, res: Response) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ message: 'Filtro inválido' });
  res.json(await listCandidates(parsed.data.course, parsed.data.page));
};
export const campaigns = async (_req: Request, res: Response) => res.json(await listCampaigns());
export const estimate = async (req: Request, res: Response) => {
  const count = z.coerce.number().int().min(1).max(100).safeParse(req.query.count);
  const template = z.object({ templateName: z.string().min(1), languageCode: z.string().min(2) }).safeParse(req.query);
  if (!count.success || !template.success) return res.status(400).json({ message: 'Estimación inválida' });
  res.json(await estimateCost(count.data, template.data.templateName, template.data.languageCode));
};
export const consent = async (req: Request, res: Response) => {
  const id = idSchema.safeParse(req.params.id); const body = consentSchema.safeParse(req.body);
  if (!id.success || !body.success) return res.status(400).json({ message: 'Consentimiento inválido' });
  try { await recordConsent(id.data, body.data.evidence, req.user?.userId ?? 'admin'); res.status(204).end(); }
  catch { res.status(404).json({ message: 'Inscripción inexistente' }); }
};
export const removeConsent = async (req: Request, res: Response) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: 'ID inválido' });
  try { await revokeConsent(id.data); res.status(204).end(); }
  catch { res.status(404).json({ message: 'Inscripción inexistente' }); }
};
export const create = async (req: Request, res: Response) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Campaña inválida' });
  try { res.status(201).json(await createCampaign(parsed.data.inscriptionIds, parsed.data.templateName, parsed.data.languageCode, req.user?.userId ?? 'admin')); }
  catch (error) { res.status(409).json({ message: error instanceof Error ? error.message : 'No se pudo crear la campaña' }); }
};
export const pause = async (req: Request, res: Response) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: 'ID inválido' });
  const result = await setCampaignPaused(id.data, true);
  if (!result) return res.status(409).json({ message: 'La campaña no está en ejecución' });
  res.json(result);
};
export const resume = async (req: Request, res: Response) => {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ message: 'ID inválido' });
  const result = await setCampaignPaused(id.data, false);
  if (!result) return res.status(409).json({ message: 'La campaña no está pausada' });
  res.json(result);
};
