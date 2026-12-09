import type { Request, Response } from 'express';
import type { ZodError } from 'zod';
import {
  getCourseReviews,
  getReviewInvitation,
  listReviewsForAdmin,
  moderateReview,
  submitReview,
} from '../../services/Reviews/index.js';
import { optOutByToken } from '../../services/ReviewRequests/index.js';
import { isHoneypotTriggered } from '../inscriptions/honeypot.js';
import { adminListQuery, courseQuery, moderateBody, submitBody, tokenParam } from './schemas.js';

const NOT_FOUND = { success: false, message: 'El enlace no es válido' };

/** Names the offending field only; the input itself is never echoed back. */
const sendInvalid = (res: Response, error: ZodError): void => {
  const issue = error.issues[0];
  const message = issue.code === 'custom' ? issue.message : `Datos inválidos: ${issue.path.join('.') || 'cuerpo'}`;
  res.status(400).json({ success: false, message });
};

/** The review link is a key: never cached, never indexed. */
const setPrivate = (res: Response): void => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
};

export const reviewsController = {
  /** Public: approved reviews of a course with their average. */
  listCourseReviews: async (req: Request, res: Response): Promise<void> => {
    const parsed = courseQuery.safeParse(req.query);
    if (!parsed.success) return sendInvalid(res, parsed.error);

    const { courseId, page, limit } = parsed.data;
    res.status(200).json({ ...(await getCourseReviews(courseId, { page, limit })), page, limit });
  },

  /** Public, from the email link: course and public name, or 404 for any unknown token. */
  getInvitation: async (req: Request, res: Response): Promise<void> => {
    setPrivate(res);
    const token = tokenParam.safeParse(req.params.token);
    const invitation = token.success ? await getReviewInvitation(token.data) : null;
    if (!invitation) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    res.status(200).json(invitation);
  },

  /** Public, from the email link: stores the review as pending. A bot that fills the honeypot gets a fake 201. */
  submit: async (req: Request, res: Response): Promise<void> => {
    setPrivate(res);
    const token = tokenParam.safeParse(req.params.token);
    if (!token.success) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    if (isHoneypotTriggered(req.body)) {
      res.status(201).json({ success: true, status: 'pending' });
      return;
    }
    const parsed = submitBody.safeParse(req.body);
    if (!parsed.success) return sendInvalid(res, parsed.error);

    const { rating, comment, avatarId } = parsed.data;
    const result = await submitReview(token.data, { rating, comment, avatarId });
    if (result.ok) {
      res.status(201).json({ success: true, status: result.review.status });
    } else if (result.reason === 'already_reviewed') {
      res.status(409).json({ success: false, message: 'Ya dejaste tu reseña para este curso. ¡Gracias!' });
    } else {
      res.status(404).json(NOT_FOUND);
    }
  },

  /** Public, from the email footer: no more review requests to this email, for any course. */
  unsubscribe: async (req: Request, res: Response): Promise<void> => {
    setPrivate(res);
    const token = tokenParam.safeParse(req.params.token);
    if (!token.success || !(await optOutByToken(token.data))) {
      res.status(404).json(NOT_FOUND);
      return;
    }
    res.status(200).json({ success: true });
  },

  /** Admin: reviews of one status, with counts per status. */
  listForAdmin: async (req: Request, res: Response): Promise<void> => {
    const parsed = adminListQuery.safeParse(req.query);
    if (!parsed.success) return sendInvalid(res, parsed.error);

    res.status(200).json({ ...(await listReviewsForAdmin(parsed.data)), page: parsed.data.page, limit: parsed.data.limit });
  },

  /** Admin: approve, reject and/or reply. */
  moderate: async (req: Request, res: Response): Promise<void> => {
    const parsed = moderateBody.safeParse(req.body);
    if (!parsed.success) return sendInvalid(res, parsed.error);

    const review = await moderateReview(String(req.params.id), parsed.data, req.user?.email ?? 'admin');
    if (!review) {
      res.status(404).json({ success: false, message: 'Reseña no encontrada' });
      return;
    }
    res.status(200).json({ id: String(review._id), status: review.status, adminReply: review.adminReply ?? null });
  },
};
