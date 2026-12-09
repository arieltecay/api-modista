import { z } from 'zod';

export const summaryQuery = z.object({
  courseId: z.string().trim().min(1).max(64).optional(),
});

export const listQuery = z.object({
  status: z.enum(['eligible', 'sending', 'sent', 'failed', 'bounced', 'opted_out', 'reviewed']).default('eligible'),
  courseId: z.string().trim().min(1).max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
