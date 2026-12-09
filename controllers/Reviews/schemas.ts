import { z } from 'zod';
import {
  REVIEW_AVATAR_IDS,
  REVIEW_COMMENT_MAX,
  REVIEW_COMMENT_MIN,
  REVIEW_RATING_MAX,
  REVIEW_RATING_MIN,
  REVIEW_REPLY_MAX,
  REVIEW_STATUSES,
} from '../../models/Review/rules.js';
import { HONEYPOT_FIELD } from '../inscriptions/honeypot.js';

const courseId = z.string().trim().min(1).max(64);
const page = z.coerce.number().int().min(1).default(1);

/** 256-bit hex token of the review link; anything else is answered as unknown. */
export const tokenParam = z.string().regex(/^[a-f0-9]{64}$/);

/** Only what the person chooses: the name is taken from the inscription, never from the body. */
export const submitBody = z.strictObject({
  rating: z.number().int().min(REVIEW_RATING_MIN).max(REVIEW_RATING_MAX),
  comment: z.string().trim().min(REVIEW_COMMENT_MIN).max(REVIEW_COMMENT_MAX),
  avatarId: z.string().refine((id) => REVIEW_AVATAR_IDS.includes(id), 'Avatar inválido'),
  /** Honeypot: handled before parsing; allowed here so an empty one is not an unknown key. */
  [HONEYPOT_FIELD]: z.string().optional(),
});

export const courseQuery = z.object({
  courseId,
  page,
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const adminListQuery = z.object({
  status: z.enum(REVIEW_STATUSES).default('pending'),
  courseId: courseId.optional(),
  page,
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Approve/reject and/or reply; `adminReply: null` removes the reply. A review never goes back to pending. */
export const moderateBody = z
  .strictObject({
    status: z.enum(['approved', 'rejected']).optional(),
    adminReply: z.string().trim().min(1).max(REVIEW_REPLY_MAX).nullable().optional(),
  })
  .refine((data) => data.status !== undefined || data.adminReply !== undefined, 'Indicá un estado o una respuesta');
