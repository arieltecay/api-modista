import type { Types } from 'mongoose';

export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type ReviewFlag = 'profanity' | 'link' | 'contact';

/** A review as stored in Mongo (lean). */
export interface StoredReview {
  _id: Types.ObjectId;
  inscriptionId: Types.ObjectId;
  courseId: string;
  rating: number;
  comment: string;
  displayName: string;
  avatarId: string;
  status: ReviewStatus;
  flags: ReviewFlag[];
  adminReply: string | null;
  moderatedBy: string | null;
  moderatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What the person sends from the review link. */
export interface ReviewInput {
  rating: number;
  comment: string;
  avatarId: string;
}

/** What the review link shows before the form. */
export interface ReviewInvitation {
  courseId: string;
  courseTitle: string;
  displayName: string;
  alreadyReviewed: boolean;
}

export type SubmitReviewResult =
  | { ok: true; review: StoredReview }
  | { ok: false; reason: 'not_found' | 'already_reviewed' };

/** A review as the course page shows it: no inscription, email or moderation data. */
export interface PublicReview {
  id: string;
  rating: number;
  comment: string;
  displayName: string;
  avatarId: string;
  adminReply: string | null;
  createdAt: Date;
}

export interface CourseReviews {
  /** `average` is rounded to one decimal; null while there are no approved reviews. */
  summary: { average: number | null; count: number };
  items: PublicReview[];
  total: number;
}

export interface Pagination {
  page: number;
  limit: number;
}

export interface AdminReviewQuery extends Pagination {
  status: ReviewStatus;
  courseId?: string;
}

/** A review as the moderator sees it: with who wrote it and for which course. */
export interface AdminReview extends PublicReview {
  courseId: string;
  status: ReviewStatus;
  flags: ReviewFlag[];
  moderatedBy: string | null;
  moderatedAt: Date | null;
  buyerName: string;
  email: string;
  courseTitle: string;
}

export interface AdminReviewList {
  items: AdminReview[];
  total: number;
  counts: Record<ReviewStatus, number>;
}

/** `adminReply: null` removes the reply. */
export interface ReviewModeration {
  status?: Exclude<ReviewStatus, 'pending'>;
  adminReply?: string | null;
}
